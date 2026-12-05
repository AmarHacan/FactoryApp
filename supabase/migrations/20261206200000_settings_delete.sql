-- PROP-023 (DEL-001, FR-SET-014/015/016): delete a mold, gauge or machine that was never used.
--  * Used = any row in any table refers to it through a foreign key (processes, strips, bundles, opening items, change
--    history, gauges of a mold, operators of a machine), or, for a machine, it still has a mold. The list of tables is
--    read from the foreign keys themselves, so the check and the database's own guard (on delete restrict) always agree.
--    pipe_settings_log has no foreign key: its "created" row is not use.
--  * public.settings_delete_state(kind) gives can_delete for every row of a list; public.settings_delete(kind, id)
--    locks the row, checks the same rule, writes the audit row and hard-deletes it. Both need the Add / edit key.
--  * The audit is app_access_log (as for roles); its entity check now takes mold, gauge and machine.

-- 1. Audit -------------------------------------------------------------------------------------------------------------
alter table public.app_access_log drop constraint app_access_log_entity_check;
alter table public.app_access_log add constraint app_access_log_entity_check
  check (entity in ('user', 'role', 'mold', 'gauge', 'machine'));

-- 2. Guard ---------------------------------------------------------------------------------------------------------------
-- From 20261201130100_pipe_making_start.sql; adds: a mold, gauge or machine may be deleted by settings_delete only.
create or replace function private.pipe_guard()
returns trigger language plpgsql set search_path=''
as $$
declare v_deletable boolean;
begin
  -- Current-state rows (assignments, a bundle's share of a strip, a leftover still on a machine) may be removed by
  -- their functions; a waiting run (and its strip rows) only when Unload empties it (PROP-021); an unused mold, gauge
  -- or machine only by settings_delete (PROP-023). OLD's columns are read only in the branch for its own table: this
  -- trigger runs on every pipe table.
  if tg_op = 'DELETE' then
    if tg_table_name in ('pipe_machine_operators','pipe_bundle_allocations','pipe_machine_carryover') then
      v_deletable := true;
    elsif tg_table_name = 'pipe_runs' then
      v_deletable := old.status = 'waiting';
    elsif tg_table_name = 'pipe_run_strips' then
      v_deletable := exists(select 1 from public.pipe_runs r where r.id = old.run_id and r.status = 'waiting');
    elsif tg_table_name in ('pipe_molds','pipe_gauges','pipe_machines') then
      v_deletable := coalesce(current_setting('factoryapp.settings_delete', true), 'off') = 'on';
    else
      v_deletable := false;
    end if;
    if not v_deletable then raise exception 'Pipe making records cannot be deleted'; end if;
  end if;
  if coalesce(current_setting('factoryapp.pipe_write', true), 'off') <> 'on' then
    raise exception 'Pipe making records change only through their functions';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- 3. Use ----------------------------------------------------------------------------------------------------------------
create or replace function private.settings_table(p_kind text)
returns regclass language sql stable set search_path=''
as $$
  select case p_kind when 'mold' then 'public.pipe_molds'::regclass when 'gauge' then 'public.pipe_gauges'::regclass
    when 'machine' then 'public.pipe_machines'::regclass end
$$;

-- Why an item can't be deleted: null (unused), 'gauges' (a mold that still has gauges) or 'used'.
create or replace function private.settings_use(p_kind text, p_id uuid)
returns text language plpgsql stable security definer set search_path=''
as $$
declare
  v_fk record;
  v_used boolean;
begin
  if p_kind = 'mold' and exists(select 1 from public.pipe_gauges where mold_id = p_id) then return 'gauges'; end if;
  if p_kind = 'machine' and exists(select 1 from public.pipe_machines where id = p_id and (mold_id is not null or gauge_id is not null)) then
    return 'used';
  end if;
  -- Every single-column foreign key to the item's id, in any table.
  for v_fk in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = private.settings_table(p_kind) and cardinality(c.conkey) = 1
  loop
    execute format('select exists(select 1 from %s where %I = $1)', v_fk.tbl, v_fk.col) into v_used using p_id;
    if v_used then return 'used'; end if;
  end loop;
  return null;
end;
$$;

-- The name the app shows: mold code, "mold code · gauge name", machine name.
create or replace function private.settings_label(p_kind text, p_id uuid)
returns text language sql stable security definer set search_path=''
as $$
  select case p_kind
    when 'mold' then (select code from public.pipe_molds where id = p_id)
    when 'gauge' then (select m.code || ' · ' || g.name from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id where g.id = p_id)
    when 'machine' then (select name from public.pipe_machines where id = p_id)
  end
$$;

-- The kind's Add / edit key: molds.edit, gauges.edit or machines.edit.
create or replace function private.settings_edit_key(p_kind text)
returns text language plpgsql immutable set search_path=''
as $$
begin
  if p_kind is null or p_kind not in ('mold','gauge','machine') then raise exception 'Unknown kind'; end if;
  return p_kind || 's.edit';
end;
$$;

-- 4. Reads and delete ----------------------------------------------------------------------------------------------------
-- can_delete for every mold, gauge or machine (FR-SET-014/015/016); reason is 'gauges' or 'used' when it can't.
create or replace function public.settings_delete_state(p_kind text)
returns table (id uuid, can_delete boolean, reason text) language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access(private.settings_edit_key(p_kind)) then perform private.raise_no_access(); end if;
  return query execute format(
    'select t.id, u.reason is null, u.reason from %s t cross join lateral (select private.settings_use($1, t.id) as reason) u',
    private.settings_table(p_kind)) using p_kind;
end;
$$;

create or replace function public.settings_delete(p_kind text, p_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_old jsonb;
  v_label text;
  v_use text;
begin
  if not private.require_access(private.settings_edit_key(p_kind)) then perform private.raise_no_access(); end if;
  -- The lock: a process, gauge or operator can't take the item (their foreign keys need a key-share lock) until this ends.
  execute format('select to_jsonb(t) from %s t where t.id = $1 for update', private.settings_table(p_kind)) into v_old using p_id;
  if v_old is null then raise exception 'This % no longer exists.', p_kind; end if;
  v_label := private.settings_label(p_kind, p_id);
  v_use := private.settings_use(p_kind, p_id);
  if v_use = 'gauges' then raise exception '% has gauges. Delete its gauges first.', v_label; end if;
  if v_use is not null then raise exception '% is used, so it can''t be deleted. Turn Active off to hide it.', v_label; end if;
  perform private.access_log(p_kind, p_id, 'delete', v_old || jsonb_build_object('label', v_label), null);
  perform private.pipe_write(true);
  perform set_config('factoryapp.settings_delete', 'on', true);
  begin
    execute format('delete from %s where id = $1', private.settings_table(p_kind)) using p_id;
  exception when foreign_key_violation then
    raise exception '% is used, so it can''t be deleted. Turn Active off to hide it.', v_label;
  end;
  perform set_config('factoryapp.settings_delete', 'off', true);
  perform private.pipe_write(false);
end;
$$;

revoke all on function private.settings_table(text), private.settings_use(text, uuid), private.settings_label(text, uuid),
  private.settings_edit_key(text) from public, anon, authenticated;
revoke all on function public.settings_delete_state(text), public.settings_delete(text, uuid) from public, anon;
grant execute on function public.settings_delete_state(text), public.settings_delete(text, uuid) to authenticated;
