-- PROP-021 (PIP-021; docs/35 FR-PIP-004, 004a, 029, 041, 042, §5 "30 Nov changes"): Start process, Unload strip and
-- Add pipe production. Runs after 20261201130000_access_catalog_pipe_making_start (generated), which adds the keys
-- pipe_making.start_process and pipe_making.add_production. Functions replaced here start from their latest definition
-- on main (20261128120000_pipe_making as patched by 20261129130000_app_users_switch); set_machine_setup is patched in
-- place so the R-66-1 mold share lock stays.

begin;

-- 1. Waiting runs: strips loaded, not started (started_at/by null) ------------------------------------------------------
alter table public.pipe_runs alter column started_at drop not null;
alter table public.pipe_runs alter column started_at drop default;
alter table public.pipe_runs alter column started_by drop not null;
alter table public.pipe_runs drop constraint pipe_runs_status_check;
alter table public.pipe_runs add constraint pipe_runs_status_check check (status in ('waiting','in_process','finished','cancelled'));
alter table public.pipe_runs drop constraint pipe_runs_status_fields;
alter table public.pipe_runs add constraint pipe_runs_status_fields check (
  (status = 'waiting' and started_at is null and started_by is null and start_idempotency_key is null
    and finished_at is null and cancelled_at is null and waste_weight_kg is null) or
  (status <> 'waiting' and started_at is not null and started_by is not null) and (
    (status = 'in_process' and finished_at is null and cancelled_at is null and waste_weight_kg is null) or
    (status = 'finished' and finished_at is not null and finished_by is not null and waste_weight_kg is not null and cancelled_at is null) or
    (status = 'cancelled' and cancelled_at is not null and cancelled_by is not null and finished_at is null and waste_weight_kg is null)));
-- One open run (waiting or running) per machine (FR-PIP-005).
drop index public.pipe_runs_one_running_uidx;
create unique index pipe_runs_one_open_uidx on public.pipe_runs(machine_id) where status in ('waiting','in_process');

-- 2. Guards ----------------------------------------------------------------------------------------------------------------
-- Unload may remove a carry-over row and an emptied waiting run with its unloaded strip rows; nothing else is deleted.
create or replace function private.pipe_guard()
returns trigger language plpgsql set search_path=''
as $$
declare v_deletable boolean;
begin
  -- Current-state rows (assignments, a bundle's share of a strip, a leftover still on a machine) may be removed by
  -- their functions; a waiting run (and its strip rows) only when Unload empties it (PROP-021). OLD's columns are
  -- read only in the branch for its own table: this trigger runs on every pipe table.
  if tg_op = 'DELETE' then
    if tg_table_name in ('pipe_machine_operators','pipe_bundle_allocations','pipe_machine_carryover') then
      v_deletable := true;
    elsif tg_table_name = 'pipe_runs' then
      v_deletable := old.status = 'waiting';
    elsif tg_table_name = 'pipe_run_strips' then
      v_deletable := exists(select 1 from public.pipe_runs r where r.id = old.run_id and r.status = 'waiting');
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

create or replace function private.pipe_guard_run()
returns trigger language plpgsql set search_path=''
as $$
begin
  if old.status not in ('waiting','in_process') and (to_jsonb(new) - 'waste_weight_kg') is distinct from (to_jsonb(old) - 'waste_weight_kg') then
    raise exception 'A completed or cancelled process cannot be changed';
  end if;
  return new;
end;
$$;

-- 3. Helpers -----------------------------------------------------------------------------------------------------------
-- Copies the machine's mold and gauge onto an open run (FR-PIP-032): at creation and again at Start.
create or replace function private.pipe_copy_setup(p_run_id uuid, p_machine public.pipe_machines)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
begin
  select * into v_mold from public.pipe_molds where id = p_machine.mold_id;
  if p_machine.gauge_id is not null then select * into v_gauge from public.pipe_gauges where id = p_machine.gauge_id; end if;
  update public.pipe_runs set mold_id = v_mold.id, mold_code = v_mold.code, mold_width_mm = v_mold.width_mm,
    mold_length_mm = v_mold.length_mm, mold_strip_width_mm = v_mold.strip_width_mm, gauge_id = v_gauge.id,
    gauge_name = v_gauge.name, gauge_from_mm = v_gauge.thickness_from_mm, gauge_to_mm = v_gauge.thickness_to_mm,
    std_weight_per_pipe_kg = v_gauge.std_weight_per_pipe_kg, std_weight_min_kg = v_gauge.std_weight_min_kg,
    std_weight_max_kg = v_gauge.std_weight_max_kg
  where id = p_run_id;
end;
$$;

-- Opens a waiting run on a locked machine; strips still loaded from an earlier process come first (seq 1…, FR-PIP-029).
-- Replaces the body of pipe_start_run, which started the run at once.
drop function private.pipe_start_run(public.pipe_machines, uuid);
create or replace function private.pipe_open_run(p_machine public.pipe_machines)
returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_mold public.pipe_molds%rowtype;
  v_run_id uuid;
  v_carry record;
  v_seq integer := 0;
  v_strip public.small_slitting_outputs%rowtype;
begin
  select * into v_mold from public.pipe_molds where id = p_machine.mold_id;
  insert into public.pipe_runs(machine_id, mold_id, mold_code, mold_strip_width_mm, status)
  values (p_machine.id, v_mold.id, v_mold.code, v_mold.strip_width_mm, 'waiting')
  returning id into v_run_id;
  perform private.pipe_copy_setup(v_run_id, p_machine);
  for v_carry in
    select c.* from public.pipe_machine_carryover c where c.machine_id = p_machine.id and c.picked_up_at is null
    order by c.created_at, c.id for update
  loop
    select * into v_strip from public.small_slitting_outputs where id = v_carry.strip_id for update;
    v_seq := v_seq + 1;
    insert into public.pipe_run_strips(run_id, strip_id, seq, strip_code, strip_thickness_mm, strip_width_mm, strip_weight_kg,
      start_kg, carried_over, loaded_by)
    values (v_run_id, v_strip.id, v_seq, v_strip.code, v_strip.thickness_mm, v_strip.width_mm, v_strip.weight_kg,
      v_strip.remaining_kg, true, auth.uid());
    update public.pipe_machine_carryover set picked_up_run_id = v_run_id, picked_up_at = now() where id = v_carry.id;
  end loop;
  return v_run_id;
end;
$$;

revoke all on function private.pipe_copy_setup(uuid, public.pipe_machines), private.pipe_open_run(public.pipe_machines)
  from public, anon, authenticated;

-- 4. Load strip (FR-PIP-004, 004a): puts the strip on the machine's open run, opening a waiting run if none; never starts.
create or replace function public.load_pipe_strip(p_strip_id uuid, p_machine_id uuid, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_machine public.pipe_machines%rowtype;
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
  v_strip public.small_slitting_outputs%rowtype;
  v_run public.pipe_runs%rowtype;
  v_run_id uuid;
  v_seq integer;
  v_bundles integer;
  v_existing public.pipe_run_strips%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  select * into v_existing from public.pipe_run_strips where load_idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('run_id', v_existing.run_id, 'run_strip_id', v_existing.id, 'seq', v_existing.seq,
      'status', (select status from public.pipe_runs where id = v_existing.run_id));
  end if;

  select * into v_machine from public.pipe_machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  perform private.pipe_require_operate(p_machine_id, 'pipe_making.load_strip');
  if not v_machine.is_active then raise exception '% is inactive', v_machine.name; end if;
  if v_machine.mold_id is null then raise exception 'No mold on %. Ask your supervisor.', v_machine.name; end if;
  select * into v_mold from public.pipe_molds where id = v_machine.mold_id;

  select * into v_strip from public.small_slitting_outputs where id = p_strip_id for update;
  if not found or v_strip.output_type <> 'strip' then raise exception 'Strip not found'; end if;
  if v_strip.status <> 'available' then raise exception '% was just used by someone else.', v_strip.code; end if;
  if v_strip.width_mm <> v_mold.strip_width_mm then
    raise exception 'Mold % takes % mm strips.', v_mold.code, trim_scale(v_mold.strip_width_mm);
  end if;
  if v_machine.gauge_id is not null then
    select * into v_gauge from public.pipe_gauges where id = v_machine.gauge_id;
    if v_strip.thickness_mm < v_gauge.thickness_from_mm or v_strip.thickness_mm > v_gauge.thickness_to_mm then
      raise exception 'Gauge % takes % to % mm strips', v_gauge.name, trim_scale(v_gauge.thickness_from_mm), trim_scale(v_gauge.thickness_to_mm);
    end if;
  end if;

  perform private.pipe_write(true);
  select * into v_run from public.pipe_runs where machine_id = p_machine_id and status in ('waiting','in_process') for update;
  if not found then
    -- Two statements: a query can't see a row inserted by a function it calls (same snapshot).
    v_run_id := private.pipe_open_run(v_machine);
    select * into v_run from public.pipe_runs where id = v_run_id;
  end if;
  select coalesce(max(seq), 0) + 1 into v_seq from public.pipe_run_strips where run_id = v_run.id;
  select count(*) into v_bundles from public.pipe_bundles where run_id = v_run.id;
  insert into public.pipe_run_strips(run_id, strip_id, seq, strip_code, strip_thickness_mm, strip_width_mm, strip_weight_kg,
    start_kg, bundles_at_load, loaded_by, load_idempotency_key)
  values (v_run.id, v_strip.id, v_seq, v_strip.code, v_strip.thickness_mm, v_strip.width_mm, v_strip.weight_kg,
    v_strip.remaining_kg, v_bundles, auth.uid(), p_idempotency_key)
  returning * into v_existing;
  update public.small_slitting_outputs set status = 'in_process' where id = v_strip.id;
  perform private.pipe_write(false);
  return jsonb_build_object('run_id', v_run.id, 'run_strip_id', v_existing.id, 'seq', v_seq, 'status', v_run.status);
end;
$$;

-- 5. Start process (FR-PIP-041): the waiting run (or the leftover alone) starts now, with the server time.
create or replace function public.start_pipe_run(p_machine_id uuid, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_machine public.pipe_machines%rowtype;
  v_run public.pipe_runs%rowtype;
  v_run_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  select * into v_run from public.pipe_runs where start_idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('run_id', v_run.id, 'started_at', v_run.started_at); end if;

  select * into v_machine from public.pipe_machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  perform private.pipe_require_operate(p_machine_id, 'pipe_making.start_process');
  if not v_machine.is_active then raise exception '% is inactive', v_machine.name; end if;

  perform private.pipe_write(true);
  select * into v_run from public.pipe_runs where machine_id = p_machine_id and status in ('waiting','in_process') for update;
  if found and v_run.status = 'in_process' then raise exception '% was just started by someone else.', v_machine.name; end if;
  if not found then
    if not exists(select 1 from public.pipe_machine_carryover where machine_id = p_machine_id and picked_up_at is null) then
      raise exception 'Load a strip first';
    end if;
    v_run_id := private.pipe_open_run(v_machine);
    select * into v_run from public.pipe_runs where id = v_run_id;
  end if;
  perform private.pipe_copy_setup(v_run.id, v_machine);
  update public.pipe_runs set status = 'in_process', started_at = now(), started_by = auth.uid(),
    start_idempotency_key = p_idempotency_key
  where id = v_run.id
  returning * into v_run;
  perform private.pipe_write(false);
  return jsonb_build_object('run_id', v_run.id, 'started_at', v_run.started_at);
end;
$$;

-- 6. Unload strip (FR-PIP-029, 041; Undo of a waiting load, FR-PIP-004a): before Start only. The strip goes back to
-- Ready strips with its weight left; a leftover also leaves the machine's carry-over; an emptied waiting run is deleted.
create or replace function public.unload_pipe_strip(p_strip_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_machine_id uuid;
  v_machine public.pipe_machines%rowtype;
  v_rs public.pipe_run_strips%rowtype;
  v_run public.pipe_runs%rowtype;
  v_carry public.pipe_machine_carryover%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- Find the machine without locks, then lock it first (same order as Start and set_machine_setup) and read again.
  select r.machine_id into v_machine_id from public.pipe_run_strips rs join public.pipe_runs r on r.id = rs.run_id
  where rs.strip_id = p_strip_id and rs.removed_at is null and rs.closed_at is null;
  if v_machine_id is null then
    select machine_id into v_machine_id from public.pipe_machine_carryover where strip_id = p_strip_id and picked_up_at is null;
  end if;
  if v_machine_id is null then
    if exists(select 1 from public.small_slitting_outputs where id = p_strip_id and output_type = 'strip' and status = 'available') then
      return;  -- already unloaded (retry)
    end if;
    raise exception 'This strip is not loaded on a machine';
  end if;
  select * into v_machine from public.pipe_machines where id = v_machine_id for update;
  perform private.pipe_require_operate(v_machine_id, 'pipe_making.load_strip');

  perform private.pipe_write(true);
  select * into v_run from public.pipe_runs where machine_id = v_machine_id and status in ('waiting','in_process') for update;
  if found then
    if v_run.status = 'in_process' then
      raise exception 'The process on % has started. Unload is only before Start.', v_machine.name;
    end if;
    select * into v_rs from public.pipe_run_strips
    where run_id = v_run.id and strip_id = p_strip_id and removed_at is null and closed_at is null for update;
    if not found then raise exception 'This strip is not loaded on %', v_machine.name; end if;
    update public.pipe_run_strips set removed_at = now(), removed_by = auth.uid() where id = v_rs.id;
    if v_rs.carried_over then
      delete from public.pipe_machine_carryover where strip_id = p_strip_id and picked_up_run_id = v_run.id;
    end if;
    if not exists(select 1 from public.pipe_run_strips where run_id = v_run.id and removed_at is null) then
      delete from public.pipe_run_strips where run_id = v_run.id;
      delete from public.pipe_runs where id = v_run.id;
    end if;
  else
    select * into v_carry from public.pipe_machine_carryover
    where machine_id = v_machine_id and strip_id = p_strip_id and picked_up_at is null for update;
    if not found then raise exception 'This strip is not loaded on %', v_machine.name; end if;
    delete from public.pipe_machine_carryover where id = v_carry.id;
  end if;
  update public.small_slitting_outputs set status = 'available' where id = p_strip_id;
  perform private.pipe_write(false);
end;
$$;

-- 7. Remove strip (Undo while running) stays for in_process runs only; a waiting strip is unloaded instead.
do $$
declare
  v_def text := pg_get_functiondef('public.remove_pipe_strip(uuid)'::regprocedure);
  v_new text := replace(v_def, 'if v_rs.removed_at is not null then return; end if;',
    'if v_rs.removed_at is not null then return; end if;' || chr(10)
    || '  if v_run.status = ''waiting'' then raise exception ''The process hasn''''t started: unload % instead.'', v_rs.strip_code; end if;');
begin
  if v_new = v_def then raise exception 'remove_pipe_strip: removed check not found'; end if;
  execute v_new;
end;
$$;

-- 8. Add bundle (FR-PIP-007, 014, 028, 042): only on a running process. Assigned with Add bundle, or anyone with
-- Add pipe production on any running machine. No longer starts a run from the carry-over (Start does).
create or replace function public.add_pipe_bundle(p_machine_id uuid, p_pipes_qty integer, p_weight_kg numeric, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_machine public.pipe_machines%rowtype;
  v_run public.pipe_runs%rowtype;
  v_bundle public.pipe_bundles%rowtype;
  v_left numeric(18,3);
  v_day date := public.pipe_factory_date(now());
  v_no integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  select * into v_bundle from public.pipe_bundles where idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('bundle_id', v_bundle.id, 'bundle_code', v_bundle.bundle_code, 'run_id', v_bundle.run_id); end if;
  if p_pipes_qty is null or p_pipes_qty <= 0 then raise exception 'Pipes must be a whole number above 0'; end if;
  if p_weight_kg is null or p_weight_kg <= 0 then raise exception 'Weight must be above 0'; end if;
  perform private.pipe_check_scale(p_weight_kg, 3, 'Weight');

  select * into v_machine from public.pipe_machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  if not private.require_access('pipe_making.add_production') then
    perform private.pipe_require_operate(p_machine_id, 'pipe_making.add_bundle');
  end if;
  perform private.pipe_write(true);
  select * into v_run from public.pipe_runs where machine_id = p_machine_id and status = 'in_process' for update;
  if not found then raise exception 'Start the process first.'; end if;

  v_left := private.pipe_left(v_run.id);
  if p_weight_kg > v_left then raise exception 'Only % kg left in the process. Load another strip first.', trim_scale(v_left); end if;

  insert into public.pipe_bundle_day_counters(day, last_no) values (v_day, 1)
  on conflict (day) do update set last_no = public.pipe_bundle_day_counters.last_no + 1
  returning last_no into v_no;
  insert into public.pipe_bundles(run_id, bundle_code, bundle_day, bundle_no, pipes_qty, weight_kg, tolerance_state, created_by, idempotency_key)
  values (v_run.id, to_char(v_day, 'DDMMYY') || '-' || v_no, v_day, v_no, p_pipes_qty, p_weight_kg,
    private.pipe_tolerance_state(v_run, p_pipes_qty, p_weight_kg), auth.uid(), p_idempotency_key)
  returning * into v_bundle;
  perform private.pipe_allocate(v_run.id, v_bundle.id, p_weight_kg, null);
  perform private.pipe_write(false);
  return jsonb_build_object('bundle_id', v_bundle.id, 'bundle_code', v_bundle.bundle_code, 'run_id', v_run.id);
end;
$$;

-- 9. Setup while waiting: set_machine_setup also refuses while strips wait on the machine (patched in place; R-66-1).
do $$
declare
  v_def text := pg_get_functiondef('public.set_machine_setup(uuid,uuid,uuid)'::regprocedure);
  v_old text := 'if exists(select 1 from public.pipe_machine_carryover where machine_id = p_machine_id and picked_up_at is null) then';
  v_new text := replace(v_def, v_old,
    'if exists(select 1 from public.pipe_runs where machine_id = p_machine_id and status = ''waiting'') then' || chr(10)
    || '    raise exception ''Unload the strips on % before changing the mold.'', v_machine.name;' || chr(10)
    || '  end if;' || chr(10) || '  ' || v_old);
begin
  if v_new = v_def then raise exception 'set_machine_setup: carry-over check not found'; end if;
  if v_new not like '%from public.pipe_molds where id = p_mold_id for share;%' then
    raise exception 'set_machine_setup: the mold share lock is missing (R-66-1)';
  end if;
  if strpos(v_new, 'from public.pipe_molds where id = p_mold_id') > strpos(v_new, 'from public.pipe_gauges where id = p_gauge_id') then
    raise exception 'set_machine_setup: the mold must be read before the gauge (R-66-1)';
  end if;
  execute v_new;
end;
$$;

-- 10. Deactivate while loaded (FR-PIP-022, 1 Dec): a machine with strips waiting on it, or still loaded from an
-- earlier process, can't be made inactive (patched in place before the update, next to the running-process check).
do $$
declare
  v_def text := pg_get_functiondef('public.save_pipe_machine(uuid,text,text,boolean)'::regprocedure);
  v_old text := 'update public.pipe_machines set name = v_name, note = v_note, is_active = coalesce(p_is_active, true),';
  v_new text := replace(v_def, v_old,
    'if not coalesce(p_is_active, true) and v_old.is_active' || chr(10)
    || '      and (exists(select 1 from public.pipe_runs where machine_id = v_id and status = ''waiting'')' || chr(10)
    || '        or exists(select 1 from public.pipe_machine_carryover where machine_id = v_id and picked_up_at is null)) then' || chr(10)
    || '      raise exception ''% has strips loaded. Unload them first.'', v_old.name;' || chr(10)
    || '    end if;' || chr(10) || '    ' || v_old);
begin
  if v_new = v_def then raise exception 'save_pipe_machine: machine update not found'; end if;
  execute v_new;
end;
$$;

-- 11. Grants ---------------------------------------------------------------------------------------------------------------
revoke all on function public.start_pipe_run(uuid, uuid), public.unload_pipe_strip(uuid) from public, anon;
grant execute on function public.start_pipe_run(uuid, uuid), public.unload_pipe_strip(uuid) to authenticated;

commit;
