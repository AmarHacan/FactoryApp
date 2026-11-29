-- PROP-015 part 3 of 3 (DEC-047; FR-USR-012, 015, 016; users-frd §3 "Save functions", "Pipe making", "Back-fill").
-- 1. Back-fill an app_users row for every existing account, with extra access to every view and work operation of the
--    six work processes, so nothing changes for anyone on the day this ships.
-- 2. Move private.pipe_admins to the Admin role and private.pipe_dgms to extra access (works whether PROP-014 was
--    applied earlier, with rows, or in the same deploy, empty).
-- 3. Every save function calls private.require_access('<operation key>'). Existing functions are patched in place
--    from their current definition (pg_get_functiondef), so their bodies are not copied here; each patch must match
--    exactly once or the migration fails.
-- 4. Pipe making checks use operation keys; pipe_role, pipe_require_role, pipe_admins and pipe_dgms are removed.
-- The first admin is named by the owner at apply time (WorkLog USR-003); it is not part of this file.
begin;

-- 1. Back-fill ------------------------------------------------------------------------------------------------------
-- Username from an email: the local part, lowercased, other characters set to "_", 3–20 long, a number added if taken.
create or replace function private.backfill_username(p_email text)
returns text language plpgsql stable security definer set search_path=''
as $$
declare v_base text; v_name text; v_n integer := 1;
begin
  v_base := regexp_replace(lower(split_part(coalesce(p_email, ''), '@', 1)), '[^a-z0-9._]', '_', 'g');
  if v_base = '' then v_base := 'user'; end if;
  v_base := left(v_base, 20);
  if char_length(v_base) < 3 then v_base := rpad(v_base, 3, '_'); end if;
  v_name := v_base;
  while exists(select 1 from public.app_users where lower(username) = v_name) loop
    v_n := v_n + 1;
    v_name := left(v_base, 20 - char_length(v_n::text)) || v_n::text;
  end loop;
  return v_name;
end;
$$;
revoke all on function private.backfill_username(text) from public, anon, authenticated;

do $$
declare v_user record; v_username text; v_full text; v_first text; v_last text;
begin
  for v_user in
    select u.id, u.email::text as email, u.raw_user_meta_data from auth.users u
    where not exists(select 1 from public.app_users a where a.user_id = u.id)
    order by u.created_at, u.id
  loop
    v_username := private.backfill_username(v_user.email);
    v_full := btrim(coalesce(v_user.raw_user_meta_data->>'full_name', ''));
    if v_full = '' then
      v_first := v_username; v_last := v_username;
    elsif position(' ' in v_full) > 0 then
      v_first := split_part(v_full, ' ', 1); v_last := btrim(substr(v_full, position(' ' in v_full) + 1));
    else
      v_first := v_full; v_last := v_username;
    end if;
    insert into public.app_users(user_id, first_name, last_name, username)
    values (v_user.id, btrim(left(v_first, 40)), btrim(left(v_last, 40)), v_username);
    -- Extra access: every view and work operation of the six work processes (not Correct bundle, no setup).
    insert into public.app_user_access(user_id, access_key)
    select v_user.id, c.key from public.app_access_catalog c
    where c.is_active
      and c.process in ('receiving', 'big_slitting', 'washing', 'cold_rolling', 'small_slitting', 'pipe_making')
      and c.key <> 'pipe_making.correct_bundle';
    perform private.access_log('user', v_user.id, 'backfill', null, private.user_state(v_user.id));
  end loop;
end;
$$;

-- 2. Pipe making lists -> roles and extra access --------------------------------------------------------------------
-- Former DGMs: every view, plus Correct bundle, Set mold & gauge and Assign operators.
insert into public.app_user_access(user_id, access_key)
select d.user_id, c.key from private.pipe_dgms d
join public.app_users u on u.user_id = d.user_id
cross join public.app_access_catalog c
where c.is_active and (c.kind = 'section' or c.key in ('pipe_making.correct_bundle', 'machines.set_mold_gauge', 'operators.assign'))
  and not exists(select 1 from private.pipe_admins a where a.user_id = d.user_id)
on conflict do nothing;
-- Former admins: the Admin role alone.
delete from public.app_user_access ua using private.pipe_admins a where ua.user_id = a.user_id;
insert into public.app_user_roles(user_id, role_id)
select a.user_id, r.id from private.pipe_admins a join public.app_users u on u.user_id = a.user_id
join public.app_roles r on r.is_admin
on conflict do nothing;

-- 3. Patch helpers (dropped at the end) ----------------------------------------------------------------------------
create function private.tmp_patch(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql set search_path=''
as $$
declare v_def text := pg_get_functiondef(p_fn); v_count integer;
begin
  v_count := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
  if v_count <> 1 then raise exception 'Patch of %: expected 1 match of "%", found %', p_fn, p_old, v_count; end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- Add the access check as the first statement of a PL/pgSQL body.
create function private.tmp_guard(p_fn regprocedure, p_key text)
returns void language plpgsql set search_path=''
as $$
declare v_def text := pg_get_functiondef(p_fn); v_new text;
begin
  if (select l.lanname from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang where p.oid = p_fn) <> 'plpgsql' then
    raise exception 'Guard of %: not plpgsql', p_fn;
  end if;
  if not exists(select 1 from public.app_access_catalog where key = p_key and kind = 'operation') then
    raise exception 'Guard of %: unknown operation key %', p_fn, p_key;
  end if;
  v_new := regexp_replace(v_def, '(\n[ \t]*begin[ \t\r]*\n)',
    '\1  if not private.require_access(' || quote_literal(p_key) || ') then perform private.raise_no_access(); end if;' || chr(10), 'i');
  if v_new = v_def then raise exception 'Guard of %: no begin line', p_fn; end if;
  execute v_new;
end;
$$;

-- Work processes (FR-USR-015 step 6).
select private.tmp_guard('public.post_receiving_draft(uuid)', 'receiving.receive_coil');
select private.tmp_guard('public.add_big_slitting_children(date,text,uuid,jsonb,text,uuid)', 'big_slitting.slit_coil');
select private.tmp_guard('public.complete_big_slitting_operation(uuid)', 'big_slitting.slit_coil');
select private.tmp_guard('public.start_washing(uuid[],timestamptz,text,text,uuid)', 'washing.start');
select private.tmp_guard('public.save_washing_weights(uuid,jsonb,uuid)', 'washing.weigh_out');
select private.tmp_guard('public.start_rolling(uuid,timestamptz,text,text,uuid)', 'cold_rolling.start');
select private.tmp_guard('public.finish_rolling(uuid,timestamptz,numeric,numeric,uuid)', 'cold_rolling.finish');
select private.tmp_guard('public.add_small_slitting_outputs(date,text,uuid,jsonb,text,uuid)', 'small_slitting.slit_coil');

-- Receiving inserts its entry directly (RLS insert policy), so a trigger checks Receive coil.
create or replace function private.receiving_draft_require_access()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  -- Only app requests carry a user; migrations and the service role (no user) are trusted.
  if auth.uid() is not null and not private.require_access('receiving.receive_coil') then perform private.raise_no_access(); end if;
  return new;
end;
$$;
revoke all on function private.receiving_draft_require_access() from public, anon, authenticated;
create trigger receiving_drafts_require_access before insert on public.receiving_drafts
  for each row execute function private.receiving_draft_require_access();

-- 4. Pipe making (FR-USR-012) ----------------------------------------------------------------------------------------
-- Operator actions: the operation key, and the machine must be assigned to the caller (FR-PIP-018); Admin can do
-- everything, so it needs no assignment.
create or replace function private.pipe_require_operate(p_machine_id uuid, p_key text)
returns void language plpgsql stable security definer set search_path=''
as $$
declare v_name text;
begin
  if not private.require_access(p_key) then perform private.raise_no_access(); end if;
  if private.is_admin(auth.uid()) then return; end if;
  if exists(select 1 from public.pipe_machine_operators where user_id = auth.uid() and machine_id = p_machine_id) then return; end if;
  select name into v_name from public.pipe_machines where id = p_machine_id;
  raise exception 'You aren''t assigned to %', coalesce(v_name, 'this machine');
end;
$$;
revoke all on function private.pipe_require_operate(uuid, text) from public, anon, authenticated;

select private.tmp_patch('public.load_pipe_strip(uuid,uuid,uuid)',
  'perform private.pipe_require_operate(p_machine_id);', 'perform private.pipe_require_operate(p_machine_id, ''pipe_making.load_strip'');');
select private.tmp_patch('public.remove_pipe_strip(uuid)',
  'perform private.pipe_require_operate(v_run.machine_id);', 'perform private.pipe_require_operate(v_run.machine_id, ''pipe_making.load_strip'');');
select private.tmp_patch('public.add_pipe_bundle(uuid,integer,numeric,uuid)',
  'perform private.pipe_require_operate(p_machine_id);', 'perform private.pipe_require_operate(p_machine_id, ''pipe_making.add_bundle'');');
select private.tmp_patch('public.finish_pipe_run(uuid,integer,text,text,numeric,text,text,uuid)',
  'perform private.pipe_require_operate(v_run.machine_id);', 'perform private.pipe_require_operate(v_run.machine_id, ''pipe_making.end_complete'');');
select private.tmp_patch('public.cancel_pipe_run(uuid)',
  'perform private.pipe_require_operate(v_run.machine_id);', 'perform private.pipe_require_operate(v_run.machine_id, ''pipe_making.end_complete'');');

select private.tmp_patch('public.correct_pipe_bundle(uuid,integer,numeric,text,uuid)',
  'perform private.pipe_require_role(array[''admin'',''dgm'']);',
  'if not private.require_access(''pipe_making.correct_bundle'') then perform private.raise_no_access(); end if;');
select private.tmp_patch('public.save_pipe_machine(uuid,text,text,boolean)',
  'perform private.pipe_require_role(array[''admin'']);',
  'if not private.require_access(''machines.edit'') then perform private.raise_no_access(); end if;');
select private.tmp_patch('public.save_pipe_mold(uuid,text,numeric,numeric,numeric,boolean)',
  'perform private.pipe_require_role(array[''admin'']);',
  'if not private.require_access(''molds.edit'') then perform private.raise_no_access(); end if;');
select private.tmp_patch('public.save_pipe_gauge(uuid,uuid,text,numeric,numeric,numeric,numeric,numeric,boolean)',
  'perform private.pipe_require_role(array[''admin'']);',
  'if not private.require_access(''gauges.edit'') then perform private.raise_no_access(); end if;');
select private.tmp_patch('public.set_machine_setup(uuid,uuid,uuid)',
  'perform private.pipe_require_role(array[''admin'',''dgm'']);',
  'if not private.require_access(''machines.set_mold_gauge'') then perform private.raise_no_access(); end if;');
select private.tmp_patch('public.assign_pipe_operator(uuid,uuid)',
  'perform private.pipe_require_role(array[''admin'',''dgm'']);',
  'if not private.require_access(''operators.assign'') then perform private.raise_no_access(); end if;');
select private.tmp_patch('public.unassign_pipe_operator(uuid,uuid)',
  'perform private.pipe_require_role(array[''admin'',''dgm'']);',
  'if not private.require_access(''operators.assign'') then perform private.raise_no_access(); end if;');

-- Operator candidates: active users with Load strip (Admin needs no machine, so it isn't listed).
create or replace function public.list_pipe_operator_candidates()
returns table(user_id uuid, display_name text, machine_ids uuid[], machine_names text[])
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('operators.list') then perform private.raise_no_access(); end if;
  return query
  select a.user_id, a.first_name || ' ' || a.last_name,
    coalesce(array_agg(m.id order by m.name) filter (where m.id is not null), '{}'),
    coalesce(array_agg(m.name order by m.name) filter (where m.id is not null), '{}')
  from public.app_users a
  left join public.pipe_machine_operators o on o.user_id = a.user_id
  left join public.pipe_machines m on m.id = o.machine_id
  where a.is_active and private.user_has_key(a.user_id, 'pipe_making.load_strip') and not private.is_admin(a.user_id)
  group by a.user_id, a.first_name, a.last_name
  order by count(m.id) > 0, 2;
end;
$$;

-- The caller's Pipe making view, derived from their keys (FR-USR-012): edit setup -> admin; set setup or assign -> dgm;
-- Load strip with a machine -> operator; any Pipe making view -> viewer; else none.
create or replace function public.my_pipe_access()
returns table(role text, machine_ids uuid[])
language sql stable security definer set search_path=''
as $$
  select
    case
      when private.require_access('machines.edit') or private.require_access('molds.edit') or private.require_access('gauges.edit') then 'admin'
      when private.require_access('machines.set_mold_gauge') or private.require_access('operators.assign') then 'dgm'
      when private.require_access('pipe_making.load_strip')
        and exists(select 1 from public.pipe_machine_operators where user_id = auth.uid()) then 'operator'
      when private.require_access('pipe_making.my_machines') or private.require_access('pipe_making.on_machine')
        or private.require_access('pipe_making.inventory') then 'viewer'
      else 'none' end,
    coalesce((select array_agg(o.machine_id order by m.name) from public.pipe_machine_operators o
      join public.pipe_machines m on m.id = o.machine_id where o.user_id = auth.uid()), '{}')
  where auth.uid() is not null
$$;

-- Remove the old lists and their helpers; fail if anything still calls them.
do $$
begin
  if exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.proname not in ('pipe_role', 'pipe_require_role', 'pipe_require_operate')
              and (p.prosrc like '%pipe_require_role%' or p.prosrc like '%pipe_role(%' or p.prosrc like '%pipe_admins%'
                   or p.prosrc like '%pipe_dgms%' or p.prosrc ~ 'pipe_require_operate\([a-z_.]+\);')) then
    raise exception 'A function still uses the old Pipe making role checks';
  end if;
end;
$$;
drop function private.pipe_require_role(text[]);
drop function private.pipe_require_operate(uuid);
drop function private.pipe_role(uuid);
drop table private.pipe_admins;
drop table private.pipe_dgms;

drop function private.tmp_patch(regprocedure, text, text);
drop function private.tmp_guard(regprocedure, text);

commit;
