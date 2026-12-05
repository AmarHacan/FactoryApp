-- PROP-016 part 4 (OPN-001 chunk 4; docs/39 FR-OPN-003, 007, 011, Data): opening stock for pipe bundles. Owner 30 Nov:
-- "move step by step for this so we complete incremental working ota in chunks"; owner 5 Dec: "assign both" (chunk 4 =
-- Pipe bundles, chunk 5 = see / edit / delete).
--
-- An opening bundle is a pipe_bundles row with is_opening and no process (run_id null). It carries its own copy of the
-- mold and gauge (the same fields a process copies at Start, FR-PIP-032), so Inventory groups it by size and checks its
-- weight per pipe against the gauge's tolerance. No strip allocation and no ledger row: nothing before it counts
-- (FR-OPN-011). An empty ID gets the next DDMMYY-n of the factory day (FR-PIP-014); a typed ID in that form dated today
-- or later is refused, since the counter would hand it out again (PM 30 Nov, point 8). Past dates are allowed.
-- Correct bundle works on an opening bundle (design OS-PIP-BUNDLE-LIVE): with no process, only the bundle changes and
-- the correction is booked to 'opening' (lead 5 Dec, PM to confirm).
begin;

-- 1. Columns ------------------------------------------------------------------------------------------------------
alter table public.pipe_bundles
  add column is_opening boolean not null default false,
  add column mold_id uuid references public.pipe_molds(id) on delete restrict,
  add column mold_code text,
  add column mold_width_mm numeric(10,2),
  add column mold_length_mm numeric(10,2),
  add column mold_strip_width_mm numeric(10,2),
  add column gauge_id uuid references public.pipe_gauges(id) on delete restrict,
  add column gauge_name text,
  add column gauge_from_mm numeric(6,3),
  add column gauge_to_mm numeric(6,3),
  add column std_weight_per_pipe_kg numeric(18,3),
  add column std_weight_min_kg numeric(18,3),
  add column std_weight_max_kg numeric(18,3);
alter table public.pipe_bundles alter column run_id drop not null;
-- A typed opening ID has no day number; a counter-made one has both.
alter table public.pipe_bundles alter column bundle_day drop not null;
alter table public.pipe_bundles alter column bundle_no drop not null;
alter table public.pipe_bundles add constraint pipe_bundles_opening check (
  is_opening = (run_id is null)
  and (bundle_day is null) = (bundle_no is null)
  and (is_opening or bundle_day is not null)
  and (not is_opening or (mold_id is not null and mold_code is not null and mold_strip_width_mm is not null
    and gauge_id is not null and gauge_name is not null)));

alter table public.pipe_bundle_corrections drop constraint pipe_bundle_corrections_booked_to_check;
alter table public.pipe_bundle_corrections add constraint pipe_bundle_corrections_booked_to_check
  check (booked_to in ('left_in_process','waste','opening'));

-- The app reads bundle_id to know part 4 is applied (src/features/opening/repository.ts).
alter table public.opening_stock_items add column bundle_id uuid references public.pipe_bundles(id) on delete restrict;
alter table public.opening_stock_items add constraint opening_stock_items_bundles check ((stage = 'bundles') = (bundle_id is not null));

-- 2. Tolerance: one rule for a process's copy and an opening bundle's copy (FR-PIP-007) ------------------------------
create or replace function private.pipe_tolerance(p_std numeric, p_min numeric, p_max numeric, p_pipes integer, p_weight numeric)
returns text language plpgsql immutable set search_path=''
as $$
declare v_per numeric := round(p_weight / p_pipes, 3);
begin
  if p_std is null then return null; end if;
  if p_min is not null and v_per < p_min then return 'below'; end if;
  if p_max is not null and v_per > p_max then return 'above'; end if;
  return 'within';
end;
$$;

create or replace function private.pipe_tolerance_state(p_run public.pipe_runs, p_pipes integer, p_weight numeric)
returns text language sql immutable set search_path=''
as $$ select private.pipe_tolerance(p_run.std_weight_per_pipe_kg, p_run.std_weight_min_kg, p_run.std_weight_max_kg, p_pipes, p_weight) $$;

-- 3. Correct bundle: unchanged from 20261128120000 (access check from 20261129130000) except an opening bundle -------
create or replace function public.correct_pipe_bundle(
  p_bundle_id uuid, p_pipes_qty integer, p_weight_kg numeric, p_reason text, p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_bundle public.pipe_bundles%rowtype;
  v_run public.pipe_runs%rowtype;
  v_correction_id uuid;
  v_delta numeric(18,3);
  v_rest numeric(18,3);
  v_take numeric(18,3);
  v_reason text := nullif(btrim(p_reason), '');
  v_rs record;
begin
  if not private.require_access('pipe_making.correct_bundle') then perform private.raise_no_access(); end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  select id into v_correction_id from public.pipe_bundle_corrections where idempotency_key = p_idempotency_key;
  if found then return v_correction_id; end if;
  if v_reason is null then raise exception 'Enter a reason for the correction'; end if;
  if length(v_reason) > 200 then raise exception 'The reason allows at most 200 characters'; end if;
  if p_pipes_qty is null or p_pipes_qty <= 0 then raise exception 'Pipes must be a whole number above 0'; end if;
  if p_weight_kg is null or p_weight_kg <= 0 then raise exception 'Weight must be above 0'; end if;
  perform private.pipe_check_scale(p_weight_kg, 3, 'Weight');

  select * into v_bundle from public.pipe_bundles where id = p_bundle_id;
  if not found then raise exception 'Bundle not found'; end if;
  select * into v_run from public.pipe_runs where id = v_bundle.run_id for update;
  select * into v_bundle from public.pipe_bundles where id = p_bundle_id for update;
  if v_bundle.pipes_qty = p_pipes_qty and v_bundle.weight_kg = p_weight_kg then raise exception 'Nothing to correct'; end if;
  v_delta := p_weight_kg - v_bundle.weight_kg;

  perform private.pipe_write(true);
  -- Opening bundle (PROP-016 part 4): no process, so only the bundle changes; nothing before it counts (FR-OPN-011).
  if v_bundle.run_id is null then
    insert into public.pipe_bundle_corrections(bundle_id, old_pipes_qty, new_pipes_qty, old_weight_kg, new_weight_kg, booked_to,
      reason, corrected_by, idempotency_key)
    values (v_bundle.id, v_bundle.pipes_qty, p_pipes_qty, v_bundle.weight_kg, p_weight_kg, 'opening', v_reason, auth.uid(), p_idempotency_key)
    returning id into v_correction_id;
    update public.pipe_bundles set pipes_qty = p_pipes_qty, weight_kg = p_weight_kg, corrected = true,
      tolerance_state = private.pipe_tolerance(v_bundle.std_weight_per_pipe_kg, v_bundle.std_weight_min_kg, v_bundle.std_weight_max_kg,
        p_pipes_qty, p_weight_kg)
    where id = v_bundle.id;
    perform private.pipe_write(false);
    return v_correction_id;
  end if;

  insert into public.pipe_bundle_corrections(bundle_id, old_pipes_qty, new_pipes_qty, old_weight_kg, new_weight_kg, booked_to,
    reason, corrected_by, idempotency_key)
  values (v_bundle.id, v_bundle.pipes_qty, p_pipes_qty, v_bundle.weight_kg, p_weight_kg,
    case when v_run.status = 'in_process' then 'left_in_process' else 'waste' end, v_reason, auth.uid(), p_idempotency_key)
  returning id into v_correction_id;

  if v_delta > 0 and v_run.status = 'in_process' then
    if v_delta > private.pipe_left(v_run.id) then
      raise exception 'Only % kg left in the process', trim_scale(private.pipe_left(v_run.id));
    end if;
    perform private.pipe_allocate(v_run.id, v_bundle.id, v_delta, v_correction_id);
  elsif v_delta > 0 then
    if v_delta > v_run.waste_weight_kg then
      raise exception 'Waste would go below 0: only % kg waste on this process', trim_scale(v_run.waste_weight_kg);
    end if;
    -- Waste turns into bundle weight, from the strips whose waste was booked latest first: the waste gives the kg back
    -- to the strip (in) and the bundle takes it (out), so the strip's weight left does not change.
    v_rest := v_delta;
    for v_rs in select rs.* from public.pipe_run_strips rs where rs.run_id = v_run.id and rs.waste_kg > 0 order by rs.seq desc for update loop
      exit when v_rest <= 0;
      v_take := least(v_rest, v_rs.waste_kg);
      update public.pipe_run_strips set waste_kg = waste_kg - v_take, used_kg = used_kg + v_take where id = v_rs.id;
      perform private.pipe_add_share(v_bundle.id, v_rs.id, v_take);
      insert into public.coil_movements(movement_type, small_slitting_output_id, pipe_run_id, pipe_bundle_id, pipe_bundle_correction_id, quantity_kg, actor_id)
      values ('pipe_making_correction_in', v_rs.strip_id, v_run.id, null, v_correction_id, v_take, auth.uid()),
             ('pipe_making_correction_out', v_rs.strip_id, v_run.id, v_bundle.id, v_correction_id, v_take, auth.uid());
      v_rest := v_rest - v_take;
    end loop;
    update public.pipe_runs set waste_weight_kg = waste_weight_kg - v_delta where id = v_run.id;
  elsif v_delta < 0 then
    -- Give the weight back from this bundle's shares, latest strip first.
    v_rest := -v_delta;
    for v_rs in
      select rs.id, rs.strip_id, a.kg from public.pipe_bundle_allocations a
      join public.pipe_run_strips rs on rs.id = a.run_strip_id
      where a.bundle_id = v_bundle.id order by rs.seq desc
    loop
      exit when v_rest <= 0;
      v_take := least(v_rest, v_rs.kg);
      perform private.pipe_take_share(v_bundle.id, v_rs.id, v_take);
      insert into public.coil_movements(movement_type, small_slitting_output_id, pipe_run_id, pipe_bundle_id, pipe_bundle_correction_id, quantity_kg, actor_id)
      values ('pipe_making_correction_in', v_rs.strip_id, v_run.id, v_bundle.id, v_correction_id, v_take, auth.uid());
      if v_run.status = 'in_process' then
        update public.pipe_run_strips set used_kg = used_kg - v_take where id = v_rs.id;
        update public.small_slitting_outputs set remaining_kg = remaining_kg + v_take, status = 'in_process' where id = v_rs.strip_id;
      else
        -- After completion the returned kg becomes waste.
        update public.pipe_run_strips set used_kg = used_kg - v_take, waste_kg = waste_kg + v_take where id = v_rs.id;
        insert into public.coil_movements(movement_type, small_slitting_output_id, pipe_run_id, pipe_bundle_correction_id, quantity_kg, actor_id)
        values ('pipe_making_correction_out', v_rs.strip_id, v_run.id, v_correction_id, v_take, auth.uid());
      end if;
      v_rest := v_rest - v_take;
    end loop;
    if v_run.status <> 'in_process' then
      update public.pipe_runs set waste_weight_kg = waste_weight_kg - v_delta where id = v_run.id;
    end if;
  end if;

  update public.pipe_bundles set pipes_qty = p_pipes_qty, weight_kg = p_weight_kg, corrected = true,
    tolerance_state = private.pipe_tolerance_state(v_run, p_pipes_qty, p_weight_kg)
  where id = v_bundle.id;
  perform private.pipe_write(false);
  return v_correction_id;
end;
$$;

-- 4. Stages and lines ---------------------------------------------------------------------------------------------
-- An ID's problems as [{line, field, message}]: too long, or used anywhere (case and spaces ignored), or on an earlier line.
create or replace function private.opening_code_errors(p_code text, p_n integer, p_taken text[])
returns jsonb language sql stable security definer set search_path=''
as $$
  select case
    when length(p_code) > 40 then jsonb_build_array(jsonb_build_object('line', p_n, 'field', 'code', 'message', 'Use at most 40 characters.'))
    when lower(p_code) = any(p_taken) or private.opening_code_taken(p_code)
      then jsonb_build_array(jsonb_build_object('line', p_n, 'field', 'code', 'message', 'Already used. Check the tag.'))
    else '[]'::jsonb end
$$;

-- FR-OPN-007: an ID the app would give (DDMMYY-n, a real date) dated today or later in the factory time zone.
create or replace function private.opening_app_bundle_code(p_code text)
returns boolean language plpgsql stable set search_path=''
as $$
declare v_day date;
begin
  if p_code !~ '^\d{6}-\d+$' then return false; end if;
  begin
    v_day := make_date(2000 + substr(p_code, 5, 2)::integer, substr(p_code, 3, 2)::integer, substr(p_code, 1, 2)::integer);
  exception when others then
    return false;  -- not a date: an ordinary ID
  end;
  return v_day >= public.pipe_factory_date(now());
end;
$$;

-- A whole number above 0, or null when the text isn't one.
create or replace function private.opening_whole(p_value jsonb)
returns integer language plpgsql immutable set search_path=''
as $$
declare v_text text := btrim(coalesce(p_value #>> '{}', ''));
begin
  if v_text !~ '^\d{1,9}$' or v_text::integer <= 0 then return null; end if;
  return v_text::integer;
end;
$$;

-- FR-OPN-007: the mold and gauge given once for all lines (sent on each line): an active mold and an active gauge of it.
create or replace function private.opening_bundle_setup_errors(p_line jsonb, p_n integer)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if coalesce(p_line->>'mold_id', '') ~* v_uuid then select * into v_mold from public.pipe_molds where id = (p_line->>'mold_id')::uuid; end if;
  if v_mold.id is null or not v_mold.is_active then
    return jsonb_build_array(jsonb_build_object('line', p_n, 'field', 'mold_id', 'message', 'Choose the mold.'));
  end if;
  if coalesce(p_line->>'gauge_id', '') ~* v_uuid then select * into v_gauge from public.pipe_gauges where id = (p_line->>'gauge_id')::uuid; end if;
  if v_gauge.id is null or not v_gauge.is_active or v_gauge.mold_id <> v_mold.id then
    return jsonb_build_array(jsonb_build_object('line', p_n, 'field', 'gauge_id', 'message', 'Choose a gauge of mold ' || v_mold.code || '.'));
  end if;
  return '[]'::jsonb;
end;
$$;

create or replace function private.opening_stage_shipped(p_stage text)
returns boolean language sql immutable set search_path=''
as $$ select p_stage in ('coils','slit','in_tank','washed','on_mill','rolled','strips','on_machine','bundles') $$;

-- p_taken: lower-case IDs of the earlier lines, and '#machine:{id}' for their machines (FR-OPN-006: once each).
-- From 20261203180000; the ID checks are now opening_code_errors, and bundles are checked by their own rules.
create or replace function private.opening_check_line(p_stage text, p_line jsonb, p_n integer, p_taken text[])
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_errors jsonb := '[]'::jsonb;
  v_code text := btrim(coalesce(p_line->>'code', ''));
  v_thickness numeric := private.opening_num(p_line->'thickness_mm', 3);
  v_width numeric := private.opening_num(p_line->'width_mm', 3);
  v_machine public.pipe_machines%rowtype;
begin
  if p_stage = 'bundles' then
    -- FR-OPN-007: mold and gauge, an optional ID, pipes and weight.
    v_errors := private.opening_bundle_setup_errors(p_line, p_n);
    if v_code <> '' and private.opening_app_bundle_code(v_code) then
      v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'code', 'message',
        'IDs like 301126-4 are given by the app. Leave it empty to get one.');
    elsif v_code <> '' then
      v_errors := v_errors || private.opening_code_errors(v_code, p_n, p_taken);
    end if;
    if private.opening_whole(p_line->'pipes_qty') is null then
      v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'pipes_qty', 'message', 'Enter the pipes (a whole number above 0).');
    end if;
    if private.opening_num(p_line->'weight_kg', 3) is null then
      v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'weight_kg', 'message', 'Enter the weight in kg (above 0, at most 3 decimals).');
    end if;
    return v_errors;
  end if;

  if v_code = '' then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'code', 'message', 'Enter the ID.');
  else
    v_errors := v_errors || private.opening_code_errors(v_code, p_n, p_taken);
  end if;
  if v_thickness is null then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'thickness_mm', 'message', 'Enter the thickness in mm (above 0, at most 3 decimals).');
  end if;
  if v_width is null then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'width_mm', 'message', 'Enter the width in mm (above 0, at most 3 decimals).');
  end if;
  if private.opening_num(p_line->'weight_kg', 3) is null then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'weight_kg', 'message', 'Enter the weight in kg (above 0, at most 3 decimals).');
  end if;

  if p_stage = 'on_machine' then
    if coalesce(p_line->>'machine_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select * into v_machine from public.pipe_machines where id = (p_line->>'machine_id')::uuid;
    end if;
    if v_machine.id is not null and ('#machine:' || v_machine.id) = any(p_taken) then
      v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'machine_id', 'message', v_machine.name || ' is on another line.');
    else
      v_errors := v_errors || private.opening_machine_errors(v_machine, v_width, v_thickness, p_n);
    end if;
  end if;
  return v_errors;
end;
$$;

-- An opening bundle (FR-OPN-007): no process, a copy of the mold and gauge, tolerance from that copy. An empty ID takes
-- the next number of the factory day, as Add bundle does. Returns the bundle.
create or replace function private.opening_write_bundle(p_line jsonb)
returns public.pipe_bundles language plpgsql security definer set search_path=''
as $$
declare
  v_code text := btrim(coalesce(p_line->>'code', ''));
  v_pipes integer := private.opening_whole(p_line->'pipes_qty');
  v_weight numeric := private.opening_num(p_line->'weight_kg', 3);
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
  v_day date;
  v_no integer;
  v_bundle public.pipe_bundles%rowtype;
begin
  select * into v_mold from public.pipe_molds where id = (p_line->>'mold_id')::uuid;
  select * into v_gauge from public.pipe_gauges where id = (p_line->>'gauge_id')::uuid;
  perform private.pipe_write(true);
  if v_code = '' then
    v_day := public.pipe_factory_date(now());
    insert into public.pipe_bundle_day_counters(day, last_no) values (v_day, 1)
    on conflict (day) do update set last_no = public.pipe_bundle_day_counters.last_no + 1
    returning last_no into v_no;
    v_code := to_char(v_day, 'DDMMYY') || '-' || v_no;
  end if;
  insert into public.pipe_bundles(run_id, bundle_code, bundle_day, bundle_no, pipes_qty, weight_kg, tolerance_state, created_by,
    idempotency_key, is_opening, mold_id, mold_code, mold_width_mm, mold_length_mm, mold_strip_width_mm, gauge_id, gauge_name,
    gauge_from_mm, gauge_to_mm, std_weight_per_pipe_kg, std_weight_min_kg, std_weight_max_kg)
  values (null, v_code, v_day, v_no, v_pipes, v_weight,
    private.pipe_tolerance(v_gauge.std_weight_per_pipe_kg, v_gauge.std_weight_min_kg, v_gauge.std_weight_max_kg, v_pipes, v_weight),
    auth.uid(), gen_random_uuid(), true, v_mold.id, v_mold.code, v_mold.width_mm, v_mold.length_mm, v_mold.strip_width_mm, v_gauge.id,
    v_gauge.name, v_gauge.thickness_from_mm, v_gauge.thickness_to_mm, v_gauge.std_weight_per_pipe_kg, v_gauge.std_weight_min_kg,
    v_gauge.std_weight_max_kg)
  returning * into v_bundle;
  perform private.pipe_write(false);
  return v_bundle;
end;
$$;

-- Writes one checked line and returns its opening_stock_items id. From 20261203180000, plus bundles.
create or replace function private.opening_write_line(p_stage text, p_line jsonb, p_key uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_code text := btrim(p_line->>'code');
  v_thickness numeric := private.opening_num(p_line->'thickness_mm', 3);
  v_width numeric := private.opening_num(p_line->'width_mm', 3);
  v_weight numeric := private.opening_num(p_line->'weight_kg', 3);
  v_now timestamptz := now();
  v_me uuid := auth.uid();
  v_parent uuid;
  v_child uuid;
  v_wash uuid;
  v_strip public.small_slitting_outputs%rowtype;
  v_machine public.pipe_machines%rowtype;
  v_bundle public.pipe_bundles%rowtype;
  v_problem jsonb;
  v_item uuid;
begin
  if p_stage = 'coils' then
    insert into public.parent_coils(coil_code, thickness_mm, width_mm, original_weight_kg, status, created_by, is_opening)
    values (v_code, v_thickness, v_width, v_weight, 'available', v_me, true) returning id into v_parent;
    insert into public.coil_movements(movement_type, parent_coil_id, quantity_kg, actor_id) values ('opening', v_parent, v_weight, v_me);

  elsif p_stage in ('slit','in_tank','washed','on_mill','rolled') then
    insert into public.big_slitting_children(child_code, child_type, operation_id, status, width_mm, weight_kg, thickness_mm, created_by, is_opening)
    values (v_code, 'coil', null, 'available', v_width, v_weight, v_thickness, v_me, true) returning id into v_child;
    insert into public.coil_movements(movement_type, child_id, quantity_kg, actor_id) values ('opening', v_child, v_weight, v_me);
    if p_stage = 'in_tank' then
      insert into public.washing_runs(reference, status, started_at, started_by, idempotency_key, is_opening)
      values ('Opening', 'in_washing', v_now, v_me, gen_random_uuid(), true) returning id into v_wash;
      insert into public.washing_run_coils(run_id, child_id, weight_before_kg) values (v_wash, v_child, v_weight);
    elsif p_stage in ('washed','on_mill','rolled') then
      insert into public.washing_runs(reference, status, started_at, finished_at, started_by, idempotency_key, is_opening)
      values ('Opening', 'finished', v_now, v_now, v_me, gen_random_uuid(), true) returning id into v_wash;
      insert into public.washing_run_coils(run_id, child_id, weight_before_kg, weight_after_kg, out_at, weighed_by, weighed_at, save_idempotency_key)
      values (v_wash, v_child, v_weight, v_weight, v_now, v_me, v_now, gen_random_uuid());
      if p_stage = 'on_mill' then
        insert into public.rolling_runs(child_id, thickness_in_mm, width_in_mm, status, started_at, started_by, reference, idempotency_key, is_opening)
        values (v_child, v_thickness, v_width, 'rolling', v_now, v_me, 'Opening', gen_random_uuid(), true);
      elsif p_stage = 'rolled' then
        insert into public.rolling_runs(child_id, thickness_in_mm, width_in_mm, actual_thickness_mm, width_out_mm, status, started_at,
          finished_at, started_by, finished_by, reference, idempotency_key, finish_idempotency_key, is_opening)
        values (v_child, v_thickness, v_width, v_thickness, v_width, 'finished', v_now, v_now, v_me, v_me, 'Opening',
          gen_random_uuid(), gen_random_uuid(), true);
      end if;
    end if;

  elsif p_stage in ('strips','on_machine') then
    -- remaining_kg = weight_kg is set by small_slitting_outputs_set_remaining.
    insert into public.small_slitting_outputs(operation_id, code, output_type, width_mm, thickness_mm, weight_kg, weight_source, status, created_by, is_opening)
    values (null, v_code, 'strip', v_width, v_thickness, v_weight, 'typed', 'available', v_me, true)
    returning * into v_strip;

    if p_stage = 'on_machine' then
      -- Lock the machine and check it again (R-78-3: its setup or run may have changed since the line was checked), then
      -- load the strip the way Load strip does.
      select * into v_machine from public.pipe_machines where id = (p_line->>'machine_id')::uuid for update;
      v_problem := private.opening_machine_errors(v_machine, v_width, v_thickness, 0);
      if jsonb_array_length(v_problem) > 0 then raise exception '%', v_problem->0->>'message'; end if;
      perform private.pipe_write(true);
      perform private.pipe_load_on_machine(v_machine, v_strip, gen_random_uuid());
      perform private.pipe_write(false);
    end if;

  elsif p_stage = 'bundles' then
    v_bundle := private.opening_write_bundle(p_line);
    v_code := v_bundle.bundle_code;
    v_thickness := null;
    v_width := null;

  else
    raise exception 'This stage isn''t in the app yet';
  end if;

  insert into public.opening_stock_items(stage, code, thickness_mm, width_mm, weight_kg, parent_coil_id, child_id, strip_id, machine_id,
    bundle_id, save_key, created_by)
  values (p_stage, v_code, v_thickness, v_width, v_weight, v_parent, v_child, v_strip.id, v_machine.id, v_bundle.id, p_key, v_me)
  returning id into v_item;
  return v_item;
end;
$$;

revoke all on function private.pipe_tolerance(numeric, numeric, numeric, integer, numeric),
  private.opening_code_errors(text, integer, text[]), private.opening_app_bundle_code(text), private.opening_whole(jsonb),
  private.opening_bundle_setup_errors(jsonb, integer), private.opening_write_bundle(jsonb),
  private.opening_stage_shipped(text), private.opening_check_line(text, jsonb, integer, text[]),
  private.opening_write_line(text, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.correct_pipe_bundle(uuid, integer, numeric, text, uuid) from public, anon;
grant execute on function public.correct_pipe_bundle(uuid, integer, numeric, text, uuid) to authenticated;

-- open_stock_save is unchanged from 20261203180000: it reads opening_stage_shipped, opening_check_line and
-- opening_write_line, replaced above.

commit;
