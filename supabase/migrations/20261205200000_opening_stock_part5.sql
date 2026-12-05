-- PROP-016 part 5 (OPN-001 chunk 5; docs/39 FR-OPN-009, Data "Edit / delete until used"): See, edit and delete opening
-- items of every stage (coils, the five slit-coil stages, strips, strip on a machine, pipe bundles). Owner 30 Nov: "move
-- step by step for this so we complete incremental working ota in chunks"; PM 3 Dec: see / edit / delete comes last.
--
-- An item can be changed or deleted only until normal work uses it (private.opening_in_use). Delete is soft: the coil,
-- slit coil or strip is marked is_deleted (its ID is free again) and a coil or slit coil gets an opening_reversal ledger
-- row; the opening wash and rolling rows written for it are removed; a strip on a machine is taken off the way Unload
-- strip (waiting) or Remove strip (running) does, and a running process left empty with no bundles is cancelled.
-- Edit = delete + write again in one transaction (same stage; a strip stays on its machine). A pipe bundle is deleted
-- softly too (its ID is free again) and edited in place: pipes, weight and ID; its mold and gauge stay, and an ID the app
-- gave stays unless another is typed (its day number can't be given twice). A corrected bundle is in use.
begin;

-- 1. Opening write flag: the wash and rolling guards let opening functions remove the rows they wrote --------------
create or replace function private.opening_write(p_on boolean)
returns void language sql set search_path=''
as $$ select set_config('factoryapp.opening_write', case when p_on then 'on' else 'off' end, true) $$;
revoke all on function private.opening_write(boolean) from public, anon, authenticated;

create function private.tmp_opening_bypass(p_fn regprocedure)
returns void language plpgsql set search_path=''
as $$
declare v_def text := pg_get_functiondef(p_fn); v_new text;
begin
  v_new := regexp_replace(v_def, '(\n[ \t]*begin[ \t\r]*\n)',
    '\1  -- Opening stock removes the rows it wrote (PROP-016 part 5).' || chr(10)
    || '  if tg_op = ''DELETE'' and coalesce(current_setting(''factoryapp.opening_write'', true), ''off'') = ''on'' then return old; end if;'
    || chr(10), 'i');
  if v_new = v_def then raise exception 'Opening bypass of %: no begin line', p_fn; end if;
  execute v_new;
end;
$$;
select private.tmp_opening_bypass('public.guard_washing_run()');
select private.tmp_opening_bypass('public.guard_washing_run_coil()');
select private.tmp_opening_bypass('public.guard_rolling_run()');
drop function private.tmp_opening_bypass(regprocedure);

-- 2. Deleted items free their ID -------------------------------------------------------------------------------------
alter table public.small_slitting_outputs add column is_deleted boolean not null default false;
alter table public.small_slitting_outputs add constraint small_slitting_outputs_deleted_opening check (not is_deleted or is_opening);
drop index public.small_slitting_outputs_code_ci_uidx;
create unique index small_slitting_outputs_code_ci_uidx on public.small_slitting_outputs(lower(btrim(code))) where not is_deleted;
drop index public.parent_coils_coil_code_ci_uidx;
create unique index parent_coils_coil_code_ci_uidx on public.parent_coils(lower(btrim(coil_code))) where not is_deleted;
alter table public.pipe_bundles add column is_deleted boolean not null default false;
alter table public.pipe_bundles add constraint pipe_bundles_deleted_opening check (not is_deleted or is_opening);
alter table public.pipe_bundles drop constraint pipe_bundles_bundle_code_key;
create unique index pipe_bundles_bundle_code_uidx on public.pipe_bundles(bundle_code) where not is_deleted;

create or replace function private.opening_code_taken(p_code text)
returns boolean language sql stable security definer set search_path=''
as $$
  select public.coil_code_in_use(p_code)
    or exists(select 1 from public.pipe_bundles where lower(btrim(bundle_code)) = lower(btrim(p_code)) and not is_deleted)
$$;
revoke all on function private.opening_code_taken(text) from public, anon, authenticated;

-- A saved bundle is fixed except for Correct bundle (from 20261128120000); opening functions may also change an opening
-- bundle's ID and delete it.
create or replace function private.pipe_guard_bundle()
returns trigger language plpgsql set search_path=''
as $$
declare v_free text[] := array['pipes_qty','weight_kg','per_pipe_kg','tolerance_state','corrected'];
begin
  if old.is_opening and coalesce(current_setting('factoryapp.opening_write', true), 'off') = 'on' then
    v_free := v_free || array['bundle_code','bundle_day','bundle_no','is_deleted'];
  end if;
  if (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free) then
    raise exception 'A saved bundle cannot be changed; correct its pipes or weight instead';
  end if;
  return new;
end;
$$;

-- A deleted opening strip leaves every list (Ready strips, mold widths, ID look-up) without the app asking for the new
-- column; See reads through open_stock_items.
drop policy "Authenticated users can view small slitting outputs" on public.small_slitting_outputs;
create policy "Authenticated users can view small slitting outputs" on public.small_slitting_outputs
  for select to authenticated using (not is_deleted);
-- The same for a deleted opening bundle (Inventory, Home counts, bundle look-up).
drop policy "Authenticated users can view pipe_bundles" on public.pipe_bundles;
create policy "Authenticated users can view pipe_bundles" on public.pipe_bundles
  for select to authenticated using (not is_deleted);

create or replace function public.coil_code_in_use(p_code text)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.receiving_drafts where lower(btrim(coil_id)) = lower(btrim(p_code)) and deleted_at is null)
    or exists(select 1 from public.parent_coils where lower(btrim(coil_code)) = lower(btrim(p_code)) and not is_deleted)
    or exists(select 1 from public.big_slitting_children where lower(btrim(child_code)) = lower(btrim(p_code)) and not is_deleted)
    or exists(select 1 from public.small_slitting_outputs where lower(btrim(code)) = lower(btrim(p_code)) and not is_deleted);
$$;
revoke all on function public.coil_code_in_use(text) from public, anon, authenticated;

-- Receiving and Big Slitting may take the ID of a deleted opening strip (unchanged otherwise from 20261127150000).
create or replace function public.guard_code_not_small_slitting()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_code text;
begin
  -- Separate statements: each table only has its own code column.
  if tg_table_name = 'receiving_drafts' then v_code := new.coil_id; else v_code := new.child_code; end if;
  if v_code is not null and exists(select 1 from public.small_slitting_outputs
      where lower(btrim(code)) = lower(btrim(v_code)) and not is_deleted) then
    if tg_table_name = 'receiving_drafts' then raise exception 'Coil ID already exists'; end if;
    raise exception 'Child ID already exists: %', btrim(v_code);
  end if;
  return new;
end;
$$;

-- A deleted opening strip can't be loaded (load_pipe_strip as in part 3, with this check added).
do $$
declare
  v_def text := pg_get_functiondef('public.load_pipe_strip(uuid,uuid,uuid)'::regprocedure);
  v_new text := replace(v_def, 'if not found or v_strip.output_type <> ''strip'' then',
    'if not found or v_strip.output_type <> ''strip'' or v_strip.is_deleted then');
begin
  if v_new = v_def then raise exception 'load_pipe_strip: strip check not found'; end if;
  execute v_new;
end;
$$;

-- 3. In use, and removing --------------------------------------------------------------------------------------------
-- The strip on a machine of an opening item: its open (not removed, not closed) row, if any.
create or replace function private.opening_run_strip(p_item public.opening_stock_items)
returns public.pipe_run_strips language sql stable security definer set search_path=''
as $$ select * from public.pipe_run_strips where strip_id = p_item.strip_id and removed_at is null and closed_at is null $$;

-- True once normal work has used an opening item (FR-OPN-009): anything after its opening state.
create or replace function private.opening_in_use(p_item public.opening_stock_items)
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare
  v_rs public.pipe_run_strips%rowtype;
  v_status text;
begin
  case p_item.stage
    when 'coils' then
      return exists(select 1 from public.parent_coils where id = p_item.parent_coil_id and status <> 'available')
        or exists(select 1 from public.big_slitting_operations where parent_coil_id = p_item.parent_coil_id);
    when 'slit' then
      return exists(select 1 from public.washing_run_coils where child_id = p_item.child_id)
        or exists(select 1 from public.rolling_runs where child_id = p_item.child_id)
        or exists(select 1 from public.big_slitting_children where id = p_item.child_id and status <> 'available');
    when 'in_tank' then
      return exists(select 1 from public.washing_run_coils where child_id = p_item.child_id and out_at is not null);
    when 'washed' then
      return exists(select 1 from public.rolling_runs where child_id = p_item.child_id);
    when 'on_mill' then
      return exists(select 1 from public.rolling_runs where child_id = p_item.child_id and status <> 'rolling');
    when 'rolled' then
      return exists(select 1 from public.small_slitting_operations where child_id = p_item.child_id)
        or exists(select 1 from public.big_slitting_children where id = p_item.child_id and status <> 'available');
    when 'strips' then
      return exists(select 1 from public.small_slitting_outputs where id = p_item.strip_id and status <> 'available')
        or exists(select 1 from public.pipe_run_strips where strip_id = p_item.strip_id);
    when 'on_machine' then
      -- Still on the run it was loaded on, nothing taken from it, and (once running) no bundle since: what Unload and
      -- Remove strip allow.
      if (select count(*) from public.pipe_run_strips where strip_id = p_item.strip_id) <> 1 then return true; end if;
      v_rs := private.opening_run_strip(p_item);
      if v_rs.id is null or v_rs.used_kg > 0 or v_rs.waste_kg > 0 then return true; end if;
      select status into v_status from public.pipe_runs where id = v_rs.run_id;
      return v_status = 'in_process'
        and (select count(*) from public.pipe_bundles where run_id = v_rs.run_id) <> v_rs.bundles_at_load;
    when 'bundles' then
      -- Correct bundle has changed it.
      return exists(select 1 from public.pipe_bundle_corrections where bundle_id = p_item.bundle_id)
        or exists(select 1 from public.pipe_bundles where id = p_item.bundle_id and (corrected or run_id is not null));
    else
      return true;
  end case;
end;
$$;

-- Removes one opening item (soft); the caller holds the opening lock and has checked it is not in use. p_keep_run: on an
-- edit the running process stays as it is, since the strip is loaded again at once.
create or replace function private.opening_remove(p_item public.opening_stock_items, p_keep_run boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_rs public.pipe_run_strips%rowtype;
  v_status text;
  v_wash uuid;
begin
  perform private.opening_write(true);
  if p_item.parent_coil_id is not null then
    update public.parent_coils set is_deleted = true where id = p_item.parent_coil_id;
    insert into public.coil_movements(movement_type, parent_coil_id, quantity_kg, actor_id)
    values ('opening_reversal', p_item.parent_coil_id, p_item.weight_kg, auth.uid());
  end if;
  if p_item.child_id is not null then
    -- The opening wash and rolling rows exist only for this coil, and nothing else points at them yet.
    delete from public.rolling_runs where child_id = p_item.child_id and is_opening;
    select c.run_id into v_wash from public.washing_run_coils c join public.washing_runs r on r.id = c.run_id
    where c.child_id = p_item.child_id and r.is_opening;
    if v_wash is not null then
      delete from public.washing_run_coils where run_id = v_wash;
      delete from public.washing_runs where id = v_wash;
    end if;
    update public.big_slitting_children set is_deleted = true where id = p_item.child_id;
    insert into public.coil_movements(movement_type, child_id, quantity_kg, actor_id)
    values ('opening_reversal', p_item.child_id, p_item.weight_kg, auth.uid());
  end if;
  if p_item.stage = 'on_machine' then
    v_rs := private.opening_run_strip(p_item);
    select status into v_status from public.pipe_runs where id = v_rs.run_id;
    if v_status = 'waiting' then
      perform public.unload_pipe_strip(p_item.strip_id);
    else
      perform public.remove_pipe_strip(v_rs.id);
      -- docs/39 OS-PIP-MACHINE-DELETE: the machine's process is cancelled if nothing else is loaded.
      if not p_keep_run
        and not exists(select 1 from public.pipe_run_strips where run_id = v_rs.run_id and removed_at is null and closed_at is null)
        and not exists(select 1 from public.pipe_bundles where run_id = v_rs.run_id) then
        perform public.cancel_pipe_run(v_rs.run_id);
      end if;
    end if;
  end if;
  if p_item.strip_id is not null then
    update public.small_slitting_outputs set is_deleted = true where id = p_item.strip_id;
  end if;
  if p_item.bundle_id is not null then
    perform private.pipe_write(true);
    update public.pipe_bundles set is_deleted = true where id = p_item.bundle_id;
    perform private.pipe_write(false);
  end if;
  update public.opening_stock_items set deleted_at = now(), deleted_by = auth.uid() where id = p_item.id;
  perform private.opening_write(false);
end;
$$;

-- Locks an item and what it stands for, in the order the normal functions lock them (machine, then strip; coil rows).
create or replace function private.opening_lock(p_item_id uuid)
returns public.opening_stock_items language plpgsql security definer set search_path=''
as $$
declare v_item public.opening_stock_items%rowtype;
begin
  -- One opening change at a time (as open_stock_save), so IDs stay unique.
  perform pg_advisory_xact_lock(hashtextextended('opening_stock', 0));
  select * into v_item from public.opening_stock_items where id = p_item_id and deleted_at is null for update;
  if not found then raise exception 'This item was already deleted.'; end if;
  if v_item.machine_id is not null then perform 1 from public.pipe_machines where id = v_item.machine_id for update; end if;
  if v_item.parent_coil_id is not null then perform 1 from public.parent_coils where id = v_item.parent_coil_id for update; end if;
  if v_item.child_id is not null then perform 1 from public.big_slitting_children where id = v_item.child_id for update; end if;
  if v_item.strip_id is not null then perform 1 from public.small_slitting_outputs where id = v_item.strip_id for update; end if;
  if v_item.bundle_id is not null then perform 1 from public.pipe_bundles where id = v_item.bundle_id for update; end if;
  return v_item;
end;
$$;

-- FR-OPN-009 for a pipe bundle, in place: the ID (empty or the same keeps it), pipes and weight; tolerance from the
-- bundle's copy of its gauge. Returns {id} or {errors} (nothing changed). The caller holds the lock.
create or replace function private.opening_update_bundle(p_item public.opening_stock_items, p_line jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_bundle public.pipe_bundles%rowtype;
  v_code text := btrim(coalesce(p_line->>'code', ''));
  v_pipes integer := private.opening_whole(p_line->'pipes_qty');
  v_weight numeric := private.opening_num(p_line->'weight_kg', 3);
  v_errors jsonb := '[]'::jsonb;
  v_same boolean;
begin
  select * into v_bundle from public.pipe_bundles where id = p_item.bundle_id;
  v_same := v_code = '' or lower(v_code) = lower(btrim(v_bundle.bundle_code));
  if not v_same and private.opening_app_bundle_code(v_code) then
    v_errors := v_errors || jsonb_build_object('line', 1, 'field', 'code', 'message', 'IDs like 301126-4 are given by the app. Leave it empty to get one.');
  elsif not v_same then
    v_errors := v_errors || private.opening_code_errors(v_code, 1, '{}');
  end if;
  if v_pipes is null then
    v_errors := v_errors || jsonb_build_object('line', 1, 'field', 'pipes_qty', 'message', 'Enter the pipes (a whole number above 0).');
  end if;
  if v_weight is null then
    v_errors := v_errors || jsonb_build_object('line', 1, 'field', 'weight_kg', 'message', 'Enter the weight in kg (above 0, at most 3 decimals).');
  end if;
  if jsonb_array_length(v_errors) > 0 then return jsonb_build_object('errors', v_errors); end if;

  if v_same then v_code := v_bundle.bundle_code; end if;
  perform private.opening_write(true);
  perform private.pipe_write(true);
  update public.pipe_bundles set bundle_code = v_code,
    bundle_day = case when v_same then bundle_day end, bundle_no = case when v_same then bundle_no end,
    pipes_qty = v_pipes, weight_kg = v_weight,
    tolerance_state = private.pipe_tolerance(std_weight_per_pipe_kg, std_weight_min_kg, std_weight_max_kg, v_pipes, v_weight)
  where id = v_bundle.id;
  perform private.pipe_write(false);
  perform private.opening_write(false);
  update public.opening_stock_items set code = v_code, weight_kg = v_weight where id = p_item.id;
  return jsonb_build_object('id', p_item.id);
end;
$$;

revoke all on function private.opening_update_bundle(public.opening_stock_items, jsonb) from public, anon, authenticated;
revoke all on function private.opening_run_strip(public.opening_stock_items), private.opening_in_use(public.opening_stock_items),
  private.opening_remove(public.opening_stock_items, boolean), private.opening_lock(uuid) from public, anon, authenticated;

-- 4. See, edit, delete (Admin only) ------------------------------------------------------------------------------------
-- FR-OPN-009: a stage's opening items, newest first, with whether normal work has used them.
create or replace function public.open_stock_items(p_stage text)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  perform private.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', i.id, 'code', i.code, 'thickness_mm', i.thickness_mm, 'width_mm', i.width_mm,
      'weight_kg', i.weight_kg, 'machine_id', i.machine_id, 'machine_name', m.name, 'created_at', i.created_at,
      'pipes_qty', b.pipes_qty, 'mold_code', b.mold_code, 'gauge_name', b.gauge_name,
      'in_use', private.opening_in_use(i)) order by i.created_at desc, i.code)
    from public.opening_stock_items i left join public.pipe_machines m on m.id = i.machine_id
      left join public.pipe_bundles b on b.id = i.bundle_id
    where i.stage = p_stage and i.deleted_at is null), '[]'::jsonb);
end;
$$;

-- FR-OPN-009: change an item normal work hasn't used. Returns {id} or {errors: [{line: 1, field, message}]} (nothing
-- changed). Same stage; a strip on a machine stays on its machine.
create or replace function public.open_stock_update(p_item_id uuid, p_line jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_item public.opening_stock_items%rowtype;
  v_line jsonb := coalesce(p_line, '{}'::jsonb);
  v_errors jsonb;
  v_new uuid;
begin
  perform private.require_admin();
  v_item := private.opening_lock(p_item_id);
  if private.opening_in_use(v_item) then raise exception '% is already in use and can''t be changed here.', v_item.code; end if;
  if v_item.stage = 'bundles' then return private.opening_update_bundle(v_item, v_line); end if;
  if v_item.stage = 'on_machine' then v_line := v_line || jsonb_build_object('machine_id', v_item.machine_id); end if;
  begin
    -- Removed first, so the item's own ID and machine are free for the check; problems undo the removal.
    perform private.opening_remove(v_item, true);
    v_errors := private.opening_check_line(v_item.stage, v_line, 1, '{}');
    if jsonb_array_length(v_errors) > 0 then raise exception using errcode = 'OPN01', message = v_errors::text; end if;
    v_new := private.opening_write_line(v_item.stage, v_line, v_item.save_key);
  exception when sqlstate 'OPN01' then
    return jsonb_build_object('errors', sqlerrm::jsonb);
  end;
  return jsonb_build_object('id', v_new);
end;
$$;

-- FR-OPN-009: delete an item normal work hasn't used (confirmed in the app first).
create or replace function public.open_stock_delete(p_item_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_item public.opening_stock_items%rowtype;
begin
  perform private.require_admin();
  v_item := private.opening_lock(p_item_id);
  if private.opening_in_use(v_item) then raise exception '% is already in use and can''t be changed here.', v_item.code; end if;
  perform private.opening_remove(v_item, false);
end;
$$;

revoke all on function public.open_stock_items(text), public.open_stock_update(uuid, jsonb), public.open_stock_delete(uuid)
  from public, anon;
grant execute on function public.open_stock_items(text), public.open_stock_update(uuid, jsonb), public.open_stock_delete(uuid)
  to authenticated;

commit;
