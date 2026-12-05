-- PROP-025 (ROL-001, docs/28 FR-ROL-006, 008, 010, 013, 017, 018; DEC-055): Cold rolling weighs the coil at Finish.
-- Owner 5 Dec 2026: "NEED TO ADD ACTUAL WEIGHT IN COLD ROLLING END AND DIFFERENCE AS WASTE SHOW WHICH WILL APPEAR IN REPORT
-- AND DASHBOARD LATER". Small slitting starts from the weight after rolling; heavier than the weight in is refused.
--  * rolling_runs gains weight_in_kg (the weight after washing, copied at finish), weight_out_kg (typed) and waste_kg
--    (= in − out), all required on a finished row and never changed. DAT-001 (20261207100000) removes the old test data
--    first, so no finished row lacks them; on a database that still has such rows this migration stops.
--  * finish_rolling takes p_weight_out_kg; the rolling movement's quantity is the weight after rolling.
--  * add_small_slitting_outputs starts from rolling_runs.weight_out_kg (was the wash weight).
--  * An opening rolled coil (docs/39) has its typed weight as weight in and out (no waste).
begin;

-- 1. Columns and rules ------------------------------------------------------------------------------------------------
alter table public.rolling_runs
  add column weight_in_kg numeric(18,3),
  add column weight_out_kg numeric(18,3),
  add column waste_kg numeric(18,3);
alter table public.rolling_runs add constraint rolling_runs_weight check (
  (status = 'rolling' and weight_in_kg is null and weight_out_kg is null and waste_kg is null)
  or (status = 'finished' and weight_in_kg is not null and weight_out_kg is not null and waste_kg is not null
    and weight_out_kg > 0 and weight_out_kg <= weight_in_kg and waste_kg = weight_in_kg - weight_out_kg)
);

-- 2. Patch helper (dropped at the end): one regex match in a function's definition, replaced -------------------------
create function private.tmp_patch(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql set search_path=''
as $$
declare v_def text := pg_get_functiondef(p_fn); v_count integer;
begin
  select count(*) into v_count from regexp_matches(v_def, p_old, 'g');
  if v_count <> 1 then raise exception 'Patch of %: expected 1 match of "%", found %', p_fn, p_old, v_count; end if;
  execute regexp_replace(v_def, p_old, p_new);
end;
$$;

-- 3. A finished rolling's weights are final (FR-ROL-018) ------------------------------------------------------------
select private.tmp_patch('public.guard_rolling_run()',
  'or new\.width_out_mm is distinct from old\.width_out_mm',
  'or new.width_out_mm is distinct from old.width_out_mm
    or new.weight_in_kg is distinct from old.weight_in_kg
    or new.weight_out_kg is distinct from old.weight_out_kg
    or new.waste_kg is distinct from old.waste_kg');

-- 4. Finish with the actual weight (FR-ROL-006, 008, 013, 018) -------------------------------------------------------
drop function public.finish_rolling(uuid, timestamptz, numeric, numeric, uuid);
create function public.finish_rolling(
  p_run_id uuid,
  p_finished_at timestamptz,
  p_actual_thickness_mm numeric,
  p_width_mm numeric,
  p_weight_out_kg numeric,
  p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_run public.rolling_runs%rowtype;
  v_code text;
  v_weight_in numeric(18,3);
begin
  if not private.require_access('cold_rolling.finish') then perform private.raise_no_access(); end if;
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;

  select * into v_run from public.rolling_runs where id = p_run_id for update;
  if not found then raise exception 'Rolling not found'; end if;
  -- A retried request returns without changing anything.
  if v_run.finish_idempotency_key = p_idempotency_key then return p_run_id; end if;
  if v_run.status <> 'rolling' then raise exception 'This rolling is already finished'; end if;

  select child_code into v_code from public.big_slitting_children where id = v_run.child_id;

  if p_finished_at is null then raise exception 'End time is required'; end if;
  if p_finished_at < v_run.started_at then raise exception 'End time must be after the start time'; end if;
  if p_finished_at > now() + interval '1 minute' then raise exception 'End time cannot be in the future'; end if;

  if p_actual_thickness_mm is null or p_actual_thickness_mm <= 0 or p_actual_thickness_mm <> round(p_actual_thickness_mm, 3) then
    raise exception 'Actual thickness must be a number above 0 with at most 3 decimals';
  end if;
  if p_actual_thickness_mm >= v_run.thickness_in_mm then
    raise exception 'Actual thickness must be thinner than % mm', trim_scale(v_run.thickness_in_mm);
  end if;
  if p_width_mm is null or p_width_mm <= 0 or p_width_mm <> round(p_width_mm, 3) then
    raise exception 'Width must be a number above 0 with at most 3 decimals';
  end if;

  -- Weight in = the weight after the coil's last wash; the weight after rolling is typed from the scale.
  select weight_after_kg into v_weight_in from public.washing_run_coils
    where child_id = v_run.child_id and out_at is not null
    order by out_at desc, weighed_at desc limit 1;
  if v_weight_in is null then raise exception 'Coil % has no weight after washing', v_code; end if;
  if p_weight_out_kg is null then raise exception 'Enter actual weight'; end if;
  if p_weight_out_kg <= 0 or p_weight_out_kg <> round(p_weight_out_kg, 3) then
    raise exception 'Actual weight must be a number above 0 with at most 3 decimals';
  end if;
  if p_weight_out_kg > v_weight_in then
    raise exception 'Weight can''t be more than % kg', trim_scale(v_weight_in);
  end if;

  update public.rolling_runs
    set status = 'finished', finished_at = p_finished_at, finished_by = auth.uid(),
        actual_thickness_mm = p_actual_thickness_mm, width_out_mm = p_width_mm,
        weight_in_kg = v_weight_in, weight_out_kg = p_weight_out_kg, waste_kg = v_weight_in - p_weight_out_kg,
        finish_idempotency_key = p_idempotency_key
    where id = p_run_id;
  insert into public.coil_movements(movement_type, child_id, rolling_run_id, quantity_kg, actor_id, occurred_at)
  values ('rolling', v_run.child_id, p_run_id, p_weight_out_kg, auth.uid(), p_finished_at);
  return p_run_id;
end;
$$;
revoke all on function public.finish_rolling(uuid, timestamptz, numeric, numeric, numeric, uuid) from public, anon;
grant execute on function public.finish_rolling(uuid, timestamptz, numeric, numeric, numeric, uuid) to authenticated;

-- 5. Small slitting starts from the weight after rolling (FR-ROL-008) -----------------------------------------------
select private.tmp_patch('public.add_small_slitting_outputs(date,text,uuid,jsonb,text,uuid)',
  '-- Weight in = the weight after its wash \(rolling doesn''t weigh\); size = the rolled size \(FR-SSL-006\)\.\s+'
    || 'select weight_after_kg into v_weight_in from public\.washing_run_coils\s+'
    || 'where child_id = p_child_id and out_at is not null order by out_at desc, weighed_at desc limit 1;\s+'
    || 'if v_weight_in is null then raise exception ''Coil % has no weight after washing'', v_child\.child_code; end if;',
  '-- Weight in = the weight after rolling (PROP-025, FR-ROL-008); size = the rolled size (FR-SSL-006).
  v_weight_in := v_rolling.weight_out_kg;
  if v_weight_in is null then raise exception ''Coil % has no weight after rolling'', v_child.child_code; end if;');

-- 6. Opening stock: a rolled coil's typed weight is its weight in and out, no waste (docs/39) ------------------------
select private.tmp_patch('private.opening_write_line(text,jsonb,uuid)',
  'finished_at, started_by, finished_by, reference, idempotency_key, finish_idempotency_key, is_opening\)',
  'finished_at, started_by, finished_by, reference, idempotency_key, finish_idempotency_key, is_opening, weight_in_kg, weight_out_kg, waste_kg)');
select private.tmp_patch('private.opening_write_line(text,jsonb,uuid)',
  'gen_random_uuid\(\), gen_random_uuid\(\), true\);',
  'gen_random_uuid(), gen_random_uuid(), true, v_weight, v_weight, 0);');

drop function private.tmp_patch(regprocedure, text, text);

commit;
