-- PROP-016 part 3 (OPN-001 chunk 3; docs/39 FR-OPN-003, 004, 006, 011): opening stock for strips, at two stages:
-- strips not piped, and a strip on a machine (part used). Owner 30 Nov: "move step by step for this so we complete
-- incremental working ota in chunks"; PM 3 Dec: chunk 3 = Strips + Strip on a machine (bundles and edit / delete later).
--
-- An opening strip is a small_slitting_outputs strip with is_opening and no Small slitting operation; its weight left
-- (remaining_kg) is the entered weight, set by the existing insert trigger. A strip on a machine is then loaded the way
-- Load strip loads it (FR-OPN-006, revised 3 Dec): with no open run, PROP-021's private.pipe_open_run opens a waiting run
-- (leftovers first) and the operator taps Start; on a running process it is added; a machine whose run is waiting is
-- refused for that line. Loading posts no ledger row, as in Pipe making. Load strip and opening share one loader,
-- private.pipe_load_on_machine (R-78-2), and load_pipe_strip is replaced from its latest definition (20261201130100)
-- with its checks unchanged.
begin;

-- 1. Columns ------------------------------------------------------------------------------------------------------
alter table public.small_slitting_outputs add column is_opening boolean not null default false;
alter table public.small_slitting_outputs alter column operation_id drop not null;
alter table public.small_slitting_outputs add constraint small_slitting_outputs_opening
  check (is_opening = (operation_id is null) and (not is_opening or output_type = 'strip'));

-- The app reads strip_id to know part 3 is applied (src/features/opening/repository.ts).
alter table public.opening_stock_items add column strip_id uuid references public.small_slitting_outputs(id) on delete restrict;
alter table public.opening_stock_items add column machine_id uuid references public.pipe_machines(id) on delete restrict;
alter table public.opening_stock_items add constraint opening_stock_items_strips check (
  (stage not in ('strips','on_machine') or strip_id is not null) and ((stage = 'on_machine') = (machine_id is not null)));

-- 2. Loading a strip on a machine (shared by Load strip and opening stock) -------------------------------------------
-- The caller has locked the machine and the strip, checked them, and turned private.pipe_write on. Puts the strip on the
-- machine's open run, or on a waiting run opened by pipe_open_run (leftovers first); never starts a run.
create or replace function private.pipe_load_on_machine(p_machine public.pipe_machines, p_strip public.small_slitting_outputs, p_key uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_run public.pipe_runs%rowtype;
  v_run_id uuid;
  v_seq integer;
  v_bundles integer;
  v_loaded public.pipe_run_strips%rowtype;
begin
  select * into v_run from public.pipe_runs where machine_id = p_machine.id and status in ('waiting','in_process') for update;
  if not found then
    -- Two statements: a query can't see a row inserted by a function it calls (same snapshot).
    v_run_id := private.pipe_open_run(p_machine);
    select * into v_run from public.pipe_runs where id = v_run_id;
  end if;
  select coalesce(max(seq), 0) + 1 into v_seq from public.pipe_run_strips where run_id = v_run.id;
  select count(*) into v_bundles from public.pipe_bundles where run_id = v_run.id;
  insert into public.pipe_run_strips(run_id, strip_id, seq, strip_code, strip_thickness_mm, strip_width_mm, strip_weight_kg,
    start_kg, bundles_at_load, loaded_by, load_idempotency_key)
  values (v_run.id, p_strip.id, v_seq, p_strip.code, p_strip.thickness_mm, p_strip.width_mm, p_strip.weight_kg,
    p_strip.remaining_kg, v_bundles, auth.uid(), p_key)
  returning * into v_loaded;
  update public.small_slitting_outputs set status = 'in_process' where id = p_strip.id;
  return jsonb_build_object('run_id', v_run.id, 'run_strip_id', v_loaded.id, 'seq', v_seq, 'status', v_run.status);
end;
$$;

-- Load strip (FR-PIP-004, 004a): unchanged from 20261201130100 except that the loading is the shared helper above.
create or replace function public.load_pipe_strip(p_strip_id uuid, p_machine_id uuid, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_machine public.pipe_machines%rowtype;
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
  v_strip public.small_slitting_outputs%rowtype;
  v_existing public.pipe_run_strips%rowtype;
  v_result jsonb;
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
  v_result := private.pipe_load_on_machine(v_machine, v_strip, p_idempotency_key);
  perform private.pipe_write(false);
  return v_result;
end;
$$;

-- 3. Stages and lines ---------------------------------------------------------------------------------------------
-- Why a strip of this size can't go on this machine now (FR-OPN-006), as [{line, field, message}]: not active with a mold
-- and gauge, strips waiting, width or thickness. Used when checking a line and again after the machine is locked.
create or replace function private.opening_machine_errors(p_machine public.pipe_machines, p_width numeric, p_thickness numeric, p_n integer)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_errors jsonb := '[]'::jsonb;
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
begin
  if p_machine.id is null or not p_machine.is_active or p_machine.mold_id is null or p_machine.gauge_id is null then
    return jsonb_build_array(jsonb_build_object('line', p_n, 'field', 'machine_id', 'message', 'Choose a machine with a mold and gauge set.'));
  end if;
  if exists(select 1 from public.pipe_runs where machine_id = p_machine.id and status = 'waiting') then
    return jsonb_build_array(jsonb_build_object('line', p_n, 'field', 'machine_id', 'message',
      p_machine.name || ' has strips waiting. Start or unload them first.'));
  end if;
  select * into v_mold from public.pipe_molds where id = p_machine.mold_id;
  select * into v_gauge from public.pipe_gauges where id = p_machine.gauge_id;
  if p_width is not null and p_width <> v_mold.strip_width_mm then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'width_mm', 'message',
      p_machine.name || ' takes ' || trim_scale(v_mold.strip_width_mm) || ' mm strips.');
  end if;
  if p_thickness is not null and (p_thickness < v_gauge.thickness_from_mm or p_thickness > v_gauge.thickness_to_mm) then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'thickness_mm', 'message',
      p_machine.name || ' takes ' || trim_scale(v_gauge.thickness_from_mm) || ' to ' || trim_scale(v_gauge.thickness_to_mm) || ' mm strips.');
  end if;
  return v_errors;
end;
$$;

create or replace function private.opening_stage_shipped(p_stage text)
returns boolean language sql immutable set search_path=''
as $$ select p_stage in ('coils','slit','in_tank','washed','on_mill','rolled','strips','on_machine') $$;

-- p_taken: lower-case IDs of the earlier lines, and '#machine:{id}' for their machines (FR-OPN-006: once each).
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
  if v_code = '' then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'code', 'message', 'Enter the ID.');
  elsif length(v_code) > 40 then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'code', 'message', 'Use at most 40 characters.');
  elsif lower(v_code) = any(p_taken) or private.opening_code_taken(v_code) then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'code', 'message', 'Already used. Check the tag.');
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

-- Writes one checked line and returns its opening_stock_items id.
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

  else
    raise exception 'This stage isn''t in the app yet';
  end if;

  insert into public.opening_stock_items(stage, code, thickness_mm, width_mm, weight_kg, parent_coil_id, child_id, strip_id, machine_id,
    save_key, created_by)
  values (p_stage, v_code, v_thickness, v_width, v_weight, v_parent, v_child, v_strip.id, v_machine.id, p_key, v_me)
  returning id into v_item;
  return v_item;
end;
$$;

revoke all on function private.opening_stage_shipped(text), private.opening_check_line(text, jsonb, integer, text[]),
  private.opening_write_line(text, jsonb, uuid), private.opening_machine_errors(public.pipe_machines, numeric, numeric, integer),
  private.pipe_load_on_machine(public.pipe_machines, public.small_slitting_outputs, uuid) from public, anon, authenticated;
revoke all on function public.load_pipe_strip(uuid, uuid, uuid) from public, anon;
grant execute on function public.load_pipe_strip(uuid, uuid, uuid) to authenticated;

-- 4. The write path: as in part 2, and each line's machine is taken too (FR-OPN-006) -------------------------------
create or replace function public.open_stock_save(p_stage text, p_lines jsonb, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_saved public.opening_stock_saves%rowtype;
  v_errors jsonb := '[]'::jsonb;
  v_line jsonb;
  v_n integer := 0;
  v_taken text[] := '{}';
  v_ids uuid[] := '{}';
  v_code text;
begin
  perform private.require_admin();
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  if p_stage is null or not private.opening_stage_shipped(p_stage) then raise exception 'This stage isn''t in the app yet'; end if;
  select * into v_saved from public.opening_stock_saves where idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('ids', to_jsonb(v_saved.item_ids), 'count', cardinality(v_saved.item_ids)); end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one line'; end if;
  if jsonb_array_length(p_lines) > 50 then raise exception 'At most 50 lines per save'; end if;

  -- One opening save at a time, so two saves can't take the same ID (docs/39 Data).
  perform pg_advisory_xact_lock(hashtextextended('opening_stock', 0));
  -- A double tap waits on the lock above; once the first save is in, the second returns its result (R-70-2).
  select * into v_saved from public.opening_stock_saves where idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('ids', to_jsonb(v_saved.item_ids), 'count', cardinality(v_saved.item_ids)); end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_n := v_n + 1;
    v_errors := v_errors || private.opening_check_line(p_stage, v_line, v_n, v_taken);
    v_code := lower(btrim(coalesce(v_line->>'code', '')));
    if v_code <> '' then v_taken := v_taken || v_code; end if;
    if coalesce(v_line->>'machine_id', '') <> '' then v_taken := v_taken || ('#machine:' || lower(v_line->>'machine_id')); end if;
  end loop;
  if jsonb_array_length(v_errors) > 0 then return jsonb_build_object('errors', v_errors); end if;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_ids := v_ids || private.opening_write_line(p_stage, v_line, p_idempotency_key);
  end loop;
  insert into public.opening_stock_saves(idempotency_key, stage, item_ids, created_by)
  values (p_idempotency_key, p_stage, v_ids, auth.uid());
  return jsonb_build_object('ids', to_jsonb(v_ids), 'count', cardinality(v_ids));
end;
$$;

revoke all on function public.open_stock_save(text, jsonb, uuid) from public, anon;
grant execute on function public.open_stock_save(text, jsonb, uuid) to authenticated;

commit;
