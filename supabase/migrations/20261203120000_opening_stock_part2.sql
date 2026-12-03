-- PROP-016 part 2 of 4 (OPN-001 chunk 2; docs/39 FR-OPN-003–005, 011): opening stock for slit coils, at five stages:
-- slit (not washed), in the tank, washed, on the mill and rolled. Owner 30 Nov: "move step by step for this so we
-- complete incremental working ota in chunks".
--
-- An opening slit coil is a big_slitting_children row with is_opening, no Big slitting operation and its own thickness.
-- The later stages add the run rows the normal screens read (docs/39 Data):
--   in_tank  a washing run "in_washing" with the coil in the tank (weight before = entered); normal Weigh out finishes it
--   washed   a finished washing run (weight after = entered)
--   on_mill  as washed + a rolling run "rolling" (thickness and width in = entered); normal Finish rolling finishes it
--   rolled   as washed + a finished rolling run (actual thickness = thickness in = entered)
-- Run rows carry is_opening, are started (and finished) by the admin, at the save time. Cold rolling reads the coil's own
-- thickness when it has no parent.
begin;

-- 1. Columns ------------------------------------------------------------------------------------------------------
alter table public.big_slitting_children add column is_opening boolean not null default false;
alter table public.big_slitting_children add column thickness_mm numeric(12,3) check (thickness_mm > 0);
alter table public.big_slitting_children alter column operation_id drop not null;
alter table public.big_slitting_children add constraint big_slitting_children_opening check (
  is_opening = (operation_id is null) and (not is_opening or (child_type = 'coil' and thickness_mm is not null)));

alter table public.washing_runs add column is_opening boolean not null default false;
alter table public.rolling_runs add column is_opening boolean not null default false;
-- An opening rolled coil has one known thickness: thickness in = actual (docs/39 Data).
alter table public.rolling_runs drop constraint rolling_runs_thinner;
alter table public.rolling_runs add constraint rolling_runs_thinner
  check (actual_thickness_mm is null or actual_thickness_mm < thickness_in_mm or is_opening);

-- The app reads this column to know part 2 is applied (src/features/opening/repository.ts).
alter table public.opening_stock_items add column child_id uuid references public.big_slitting_children(id) on delete restrict;
alter table public.opening_stock_items add constraint opening_stock_items_slit
  check (stage not in ('slit','in_tank','washed','on_mill','rolled') or child_id is not null);

-- 2. Stages and lines ---------------------------------------------------------------------------------------------
-- The stages open_stock_save takes; later parts replace only this list.
create or replace function private.opening_stage_shipped(p_stage text)
returns boolean language sql immutable set search_path=''
as $$ select p_stage in ('coils','slit','in_tank','washed','on_mill','rolled') $$;

-- Every shipped stage so far takes ID, thickness, width and weight (FR-OPN-004); unchanged from part 1.
create or replace function private.opening_check_line(p_stage text, p_line jsonb, p_n integer, p_taken text[])
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_errors jsonb := '[]'::jsonb;
  v_code text := btrim(coalesce(p_line->>'code', ''));
begin
  if v_code = '' then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'code', 'message', 'Enter the ID.');
  elsif length(v_code) > 40 then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'code', 'message', 'Use at most 40 characters.');
  elsif lower(v_code) = any(p_taken) or private.opening_code_taken(v_code) then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'code', 'message', 'Already used. Check the tag.');
  end if;
  if private.opening_num(p_line->'thickness_mm', 3) is null then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'thickness_mm', 'message', 'Enter the thickness in mm (above 0, at most 3 decimals).');
  end if;
  if private.opening_num(p_line->'width_mm', 3) is null then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'width_mm', 'message', 'Enter the width in mm (above 0, at most 3 decimals).');
  end if;
  if private.opening_num(p_line->'weight_kg', 3) is null then
    v_errors := v_errors || jsonb_build_object('line', p_n, 'field', 'weight_kg', 'message', 'Enter the weight in kg (above 0, at most 3 decimals).');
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

  else
    raise exception 'This stage isn''t in the app yet';
  end if;

  insert into public.opening_stock_items(stage, code, thickness_mm, width_mm, weight_kg, parent_coil_id, child_id, save_key, created_by)
  values (p_stage, v_code, v_thickness, v_width, v_weight, v_parent, v_child, p_key, v_me)
  returning id into v_item;
  return v_item;
end;
$$;

revoke all on function private.opening_stage_shipped(text), private.opening_check_line(text, jsonb, integer, text[]),
  private.opening_write_line(text, jsonb, uuid) from public, anon, authenticated;

-- 3. The write path: unchanged from part 1 except that the stage list now comes from private.opening_stage_shipped ---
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

-- 4. Cold rolling: an opening slit coil has no parent; its own thickness is the thickness in (FR-ROL-004) ----------
-- Patched in place from the live definition (it carries the access guard added in 20261129130000).
do $$
declare
  v_def text := pg_get_functiondef('public.start_rolling(uuid,timestamptz,text,text,uuid)'::regprocedure);
  v_new text := replace(v_def, '    where o.id = v_child.operation_id;',
    '    where o.id = v_child.operation_id;' || chr(10) || '  v_thickness := coalesce(v_thickness, v_child.thickness_mm);');
begin
  if v_new = v_def then raise exception 'start_rolling: parent thickness read not found'; end if;
  execute v_new;
end;
$$;

commit;
