-- PROP-016 part 1 of 4 (OPN-001 chunk 1; docs/39 FR-OPN-001–004, 008, 010–012): opening stock, the base and the first
-- stage "Coils not slit". Owner 30 Nov: "move step by step for this so we complete incremental working ota in chunks".
-- Parts 2–4 add the other stages (slit coils; strips, machines and bundles) and edit / delete, each with its own
-- migration replacing private.opening_check_line, private.opening_write_line and the stage list in open_stock_save.
--
-- An opening coil is a parent_coils row with is_opening and no receiving entry, so Big Slitting uses it with the normal
-- rules. Every entered item is also a row in opening_stock_items (stage, what was entered, link), which the Opening
-- stock screens count and list.
begin;

-- 1. Columns and ledger ------------------------------------------------------------------------------------------
alter table public.parent_coils add column is_opening boolean not null default false;
alter table public.parent_coils add constraint parent_coils_opening check (not is_opening or source_receiving_draft_id is null);

-- One opening row per coil (docs/39 Data, "Ledger"); 'opening_reversal' is for deleting one (part 4).
alter table public.coil_movements drop constraint coil_movements_movement_type_check;
alter table public.coil_movements add constraint coil_movements_movement_type_check
  check (movement_type in ('receipt','slitting_consumption','slitting_output','washing','rolling',
    'small_slitting_consumption','small_slitting_output','pipe_making','pipe_making_waste',
    'pipe_making_correction_in','pipe_making_correction_out','opening','opening_reversal'));
alter table public.coil_movements drop constraint coil_movements_target_check;
alter table public.coil_movements add constraint coil_movements_target_check check (
  (movement_type in ('receipt','slitting_consumption') and parent_coil_id is not null and child_id is null) or
  (movement_type = 'slitting_output' and child_id is not null and parent_coil_id is null) or
  (movement_type = 'washing' and child_id is not null and parent_coil_id is null and washing_run_id is not null) or
  (movement_type = 'rolling' and child_id is not null and parent_coil_id is null and rolling_run_id is not null) or
  (movement_type = 'small_slitting_consumption' and child_id is not null and parent_coil_id is null and small_slitting_operation_id is not null) or
  (movement_type = 'small_slitting_output' and small_slitting_output_id is not null and child_id is null and parent_coil_id is null
    and small_slitting_operation_id is not null) or
  (movement_type = 'pipe_making' and small_slitting_output_id is not null and pipe_run_id is not null and pipe_bundle_id is not null
    and pipe_bundle_correction_id is null and child_id is null and parent_coil_id is null) or
  (movement_type = 'pipe_making_waste' and small_slitting_output_id is not null and pipe_run_id is not null
    and pipe_bundle_correction_id is null and child_id is null and parent_coil_id is null) or
  (movement_type in ('pipe_making_correction_in','pipe_making_correction_out') and small_slitting_output_id is not null
    and pipe_run_id is not null and pipe_bundle_correction_id is not null and child_id is null and parent_coil_id is null) or
  (movement_type in ('opening','opening_reversal') and (parent_coil_id is null) <> (child_id is null)
    and small_slitting_output_id is null and pipe_bundle_id is null and pipe_run_id is null)
);

-- 2. What was entered, per stage ------------------------------------------------------------------------------------
-- Links to the other stages' rows are added by the part that ships that stage.
create table public.opening_stock_items (
  id uuid primary key default gen_random_uuid(),
  stage text not null check (stage in ('coils','slit','in_tank','washed','on_mill','rolled','strips','on_machine','bundles')),
  code text not null check (length(btrim(code)) > 0),
  thickness_mm numeric(12,3),
  width_mm numeric(12,3),
  weight_kg numeric(18,3) not null check (weight_kg > 0),
  parent_coil_id uuid references public.parent_coils(id) on delete restrict,
  save_key uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete restrict,
  constraint opening_stock_items_coils check (stage <> 'coils' or parent_coil_id is not null),
  constraint opening_stock_items_deleted check ((deleted_at is null) = (deleted_by is null))
);
create index opening_stock_items_stage_idx on public.opening_stock_items(stage, created_at desc) where deleted_at is null;

-- One row per Save (FR-OPN-012): the same key returns the first result.
create table public.opening_stock_saves (
  idempotency_key uuid primary key,
  stage text not null,
  item_ids uuid[] not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict
);

alter table public.opening_stock_items enable row level security;
alter table public.opening_stock_saves enable row level security;
revoke all on public.opening_stock_items, public.opening_stock_saves from anon, authenticated;
-- FR-OPN-001: the Opening stock screens are Admin only. Process lists read the normal tables and their is_opening flag.
create policy "Admins can view opening stock items" on public.opening_stock_items for select to authenticated
  using (private.is_admin(auth.uid()));
grant select on public.opening_stock_items to authenticated;

-- 3. Helpers --------------------------------------------------------------------------------------------------------
-- An ID used anywhere: receiving entries, parent coils, slit coils, strips (coil_code_in_use) and pipe bundles.
create or replace function private.opening_code_taken(p_code text)
returns boolean language sql stable security definer set search_path=''
as $$
  select public.coil_code_in_use(p_code)
    or exists(select 1 from public.pipe_bundles where lower(btrim(bundle_code)) = lower(btrim(p_code)))
$$;

-- A number above 0 with at most p_decimals decimals, or null when the text isn't one.
create or replace function private.opening_num(p_value jsonb, p_decimals integer)
returns numeric language plpgsql immutable set search_path=''
as $$
declare v_text text := btrim(coalesce(p_value #>> '{}', ''));
begin
  if v_text !~ '^\d+(\.\d+)?$' then return null; end if;
  if length(split_part(v_text, '.', 2)) > p_decimals then return null; end if;
  if v_text::numeric <= 0 then return null; end if;
  return v_text::numeric;
end;
$$;

-- Checks one line and returns its problems as [{line, field, message}]. p_taken: lower-case IDs of the earlier lines.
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
  v_parent uuid;
  v_item uuid;
begin
  if p_stage <> 'coils' then raise exception 'This stage isn''t in the app yet'; end if;
  insert into public.parent_coils(coil_code, thickness_mm, width_mm, original_weight_kg, status, created_by, is_opening)
  values (v_code, v_thickness, v_width, v_weight, 'available', auth.uid(), true) returning id into v_parent;
  insert into public.coil_movements(movement_type, parent_coil_id, quantity_kg, actor_id) values ('opening', v_parent, v_weight, auth.uid());
  insert into public.opening_stock_items(stage, code, thickness_mm, width_mm, weight_kg, parent_coil_id, save_key, created_by)
  values (p_stage, v_code, v_thickness, v_width, v_weight, v_parent, p_key, auth.uid())
  returning id into v_item;
  return v_item;
end;
$$;

revoke all on function private.opening_code_taken(text), private.opening_num(jsonb, integer),
  private.opening_check_line(text, jsonb, integer, text[]), private.opening_write_line(text, jsonb, uuid)
  from public, anon, authenticated;

-- 4. The write path (Admin only) ------------------------------------------------------------------------------------
-- FR-OPN-004, 008, 012: up to 50 lines in one transaction. Problems come back per line ({errors: [{line, field,
-- message}]}) and nothing is written; a key already saved returns its first result ({ids, count}).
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
  if auth.uid() is null or not private.is_admin(auth.uid()) then perform private.raise_no_access(); end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  -- Stages shipped so far (part 1).
  if p_stage is null or p_stage not in ('coils') then raise exception 'This stage isn''t in the app yet'; end if;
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

commit;
