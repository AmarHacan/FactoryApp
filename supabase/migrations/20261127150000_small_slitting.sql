begin;

-- Small slitting V2 (PROP-013, DEC-041, docs/29): "small slit will be exactly like big slitting", with a rolled
-- child coil as the parent and strips as the outputs. Bookkeeping only: one save records the whole coil and
-- completes it (0 kg left or within the shared Big Slitting tolerance; anything left within it becomes
-- automatic Tolerance waste). Waste has no width. The rolled coil becomes `consumed`; strips are `available`
-- for Pipe making. Codes are unique, ignoring case, across receiving entries, parent coils, Big Slitting
-- children and Small slitting outputs.

-- 1. Tables ----------------------------------------------------------------------------------------------
create table public.small_slitting_operations (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null unique references public.big_slitting_children(id) on delete restrict,
  thickness_mm numeric(12,3) not null check (thickness_mm > 0),
  width_mm numeric(12,3) not null check (width_mm > 0),
  weight_in_kg numeric(18,3) not null check (weight_in_kg > 0),
  operation_date date not null,
  reference text,
  remarks text,
  status text not null default 'completed' check (status = 'completed'),
  completed_at timestamptz not null,
  completion_tolerance_pct numeric(6,3) not null check (completion_tolerance_pct >= 0 and completion_tolerance_pct <= 100),
  idempotency_key uuid not null unique,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint small_slitting_operations_reference_nonblank check (reference is null or length(btrim(reference)) > 0)
);
create index small_slitting_operations_date_idx on public.small_slitting_operations(operation_date desc, created_at desc);

create table public.small_slitting_outputs (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null references public.small_slitting_operations(id) on delete restrict,
  code text not null check (length(btrim(code)) > 0),
  output_type text not null check (output_type in ('strip','waste')),
  width_mm numeric(12,3),
  thickness_mm numeric(12,3) not null check (thickness_mm > 0),
  weight_kg numeric(18,3) not null check (weight_kg > 0),
  is_tolerance_waste boolean not null default false,
  weight_source text,
  status text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  -- Strips have a width above 0; waste never has a width (FR-SSL-020).
  constraint small_slitting_outputs_width_rule check (
    (output_type = 'strip' and width_mm is not null and width_mm > 0) or (output_type = 'waste' and width_mm is null)),
  constraint small_slitting_outputs_tolerance_waste check (not is_tolerance_waste or output_type = 'waste'),
  -- How a strip weight was set (FR-SSL-019): prefilled from its width, or typed. Null for waste.
  constraint small_slitting_outputs_weight_source check (
    (output_type = 'strip' and weight_source in ('width','typed')) or (output_type = 'waste' and weight_source is null)),
  constraint small_slitting_outputs_status check (
    (output_type = 'strip' and status in ('available','consumed')) or (output_type = 'waste' and status = 'recorded'))
);
create unique index small_slitting_outputs_code_ci_uidx on public.small_slitting_outputs(lower(btrim(code)));
create index small_slitting_outputs_operation_idx on public.small_slitting_outputs(operation_id);
create index small_slitting_outputs_available_idx on public.small_slitting_outputs(created_at desc) where output_type = 'strip' and status = 'available';

-- 2. Movement ledger ---------------------------------------------------------------------------------------
alter table public.coil_movements add column small_slitting_operation_id uuid references public.small_slitting_operations(id) on delete restrict;
alter table public.coil_movements add column small_slitting_output_id uuid references public.small_slitting_outputs(id) on delete restrict;
alter table public.coil_movements drop constraint coil_movements_movement_type_check;
alter table public.coil_movements add constraint coil_movements_movement_type_check
  check (movement_type in ('receipt','slitting_consumption','slitting_output','washing','rolling',
    'small_slitting_consumption','small_slitting_output'));
alter table public.coil_movements drop constraint coil_movements_target_check;
alter table public.coil_movements add constraint coil_movements_target_check check (
  (movement_type in ('receipt','slitting_consumption') and parent_coil_id is not null and child_id is null) or
  (movement_type = 'slitting_output' and child_id is not null and parent_coil_id is null) or
  (movement_type = 'washing' and child_id is not null and parent_coil_id is null and washing_run_id is not null) or
  (movement_type = 'rolling' and child_id is not null and parent_coil_id is null and rolling_run_id is not null) or
  (movement_type = 'small_slitting_consumption' and child_id is not null and parent_coil_id is null and small_slitting_operation_id is not null) or
  (movement_type = 'small_slitting_output' and small_slitting_output_id is not null and child_id is null and parent_coil_id is null
    and small_slitting_operation_id is not null)
);
create index coil_movements_small_slitting_idx on public.coil_movements(small_slitting_operation_id) where small_slitting_operation_id is not null;

-- 3. One code space across every table (FR-SSL-014) -----------------------------------------------------------
-- True when a code is used by a receiving entry, parent coil, Big Slitting child or Small slitting output.
create or replace function public.coil_code_in_use(p_code text)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.receiving_drafts where lower(btrim(coil_id)) = lower(btrim(p_code)) and deleted_at is null)
    or exists(select 1 from public.parent_coils where lower(btrim(coil_code)) = lower(btrim(p_code)) and not is_deleted)
    or exists(select 1 from public.big_slitting_children where lower(btrim(child_code)) = lower(btrim(p_code)) and not is_deleted)
    or exists(select 1 from public.small_slitting_outputs where lower(btrim(code)) = lower(btrim(p_code)));
$$;
revoke all on function public.coil_code_in_use(text) from public, anon, authenticated;

-- Receiving entries and Big Slitting records must not take a Small slitting code. Their own functions already
-- check the other tables; these triggers add the new one without rewriting them.
create or replace function public.guard_code_not_small_slitting()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_code text;
begin
  -- Separate statements: each table only has its own code column.
  if tg_table_name = 'receiving_drafts' then v_code := new.coil_id; else v_code := new.child_code; end if;
  if v_code is not null and exists(select 1 from public.small_slitting_outputs where lower(btrim(code)) = lower(btrim(v_code))) then
    if tg_table_name = 'receiving_drafts' then raise exception 'Coil ID already exists'; end if;
    raise exception 'Child ID already exists: %', btrim(v_code);
  end if;
  return new;
end;
$$;
create trigger receiving_drafts_code_not_small_slitting
before insert on public.receiving_drafts
for each row execute function public.guard_code_not_small_slitting();
create trigger big_slitting_children_code_not_small_slitting
before insert on public.big_slitting_children
for each row execute function public.guard_code_not_small_slitting();

-- Big Slitting's automatic waste code also skips Small slitting codes (otherwise unchanged from 20261124170000).
create or replace function public.big_slitting_next_waste_code(p_operation_id uuid, p_parent_code text)
returns text language plpgsql set search_path=''
as $$
declare
  v_prefix text := lower(btrim(p_parent_code) || '-W');
  v_n integer;
  v_code text;
begin
  select coalesce(max(substr(btrim(child_code), length(v_prefix) + 1)::integer), 0) + 1 into v_n
    from public.big_slitting_children
    where operation_id = p_operation_id and not is_deleted
      and lower(left(btrim(child_code), length(v_prefix))) = v_prefix
      and substr(btrim(child_code), length(v_prefix) + 1) ~ '^[0-9]{1,9}$';
  loop
    v_code := btrim(p_parent_code) || '-W' || v_n;
    perform pg_advisory_xact_lock(hashtextextended(lower(v_code), 0));
    exit when not public.coil_code_in_use(v_code);
    v_n := v_n + 1;
  end loop;
  return v_code;
end;
$$;
revoke all on function public.big_slitting_next_waste_code(uuid, text) from public, anon, authenticated;

-- Next free {coil}-W{n} for Small slitting's automatic Tolerance waste.
create or replace function public.small_slitting_next_waste_code(p_operation_id uuid, p_coil_code text)
returns text language plpgsql set search_path=''
as $$
declare
  v_prefix text := lower(btrim(p_coil_code) || '-W');
  v_n integer;
  v_code text;
begin
  select coalesce(max(substr(btrim(code), length(v_prefix) + 1)::integer), 0) + 1 into v_n
    from public.small_slitting_outputs
    where operation_id = p_operation_id
      and lower(left(btrim(code), length(v_prefix))) = v_prefix
      and substr(btrim(code), length(v_prefix) + 1) ~ '^[0-9]{1,9}$';
  loop
    v_code := btrim(p_coil_code) || '-W' || v_n;
    perform pg_advisory_xact_lock(hashtextextended(lower(v_code), 0));
    exit when not public.coil_code_in_use(v_code);
    v_n := v_n + 1;
  end loop;
  return v_code;
end;
$$;
revoke all on function public.small_slitting_next_waste_code(uuid, text) from public, anon, authenticated;

-- 4. Save: one save records the whole rolled coil and completes it (FR-SSL-004–017) ----------------------------
create or replace function public.add_small_slitting_outputs(
  p_operation_date date,
  p_reference text,
  p_child_id uuid,
  p_outputs jsonb,
  p_remarks text,
  p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_child public.big_slitting_children%rowtype;
  v_rolling public.rolling_runs%rowtype;
  v_operation_id uuid;
  v_weight_in numeric(18,3);
  v_tolerance numeric(6,3);
  v_item jsonb;
  v_type text;
  v_code text;
  v_width numeric(12,3);
  v_weight numeric(18,3);
  v_source text;
  v_total numeric(18,3) := 0;
  v_left numeric(18,3);
  v_codes text[] := '{}';
  v_output_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_operation_date is null or p_idempotency_key is null then raise exception 'Operation date and idempotency key are required'; end if;
  if p_outputs is null or jsonb_typeof(p_outputs) <> 'array' or jsonb_array_length(p_outputs) < 1 then
    raise exception 'Add at least one strip or waste record';
  end if;

  -- Lock the rolled coil so two saves cannot both slit it.
  select * into v_child from public.big_slitting_children where id = p_child_id for update;
  if not found or v_child.is_deleted then raise exception 'Coil not found'; end if;

  -- A retried request returns the operation it already created.
  select id into v_operation_id from public.small_slitting_operations where child_id = p_child_id;
  if found then
    if exists(select 1 from public.small_slitting_operations where id = v_operation_id and idempotency_key = p_idempotency_key) then
      return v_operation_id;
    end if;
    raise exception 'Coil % is already small slit', v_child.child_code;
  end if;

  if v_child.child_type <> 'coil' or v_child.status <> 'available' then raise exception 'Coil % is not available', v_child.child_code; end if;
  select * into v_rolling from public.rolling_runs where child_id = p_child_id;
  if not found then raise exception 'Coil % has not been rolled', v_child.child_code; end if;
  if v_rolling.status <> 'finished' then raise exception 'Coil % is still in rolling', v_child.child_code; end if;

  -- Weight in = the weight after its wash (rolling doesn't weigh); size = the rolled size (FR-SSL-006).
  select weight_after_kg into v_weight_in from public.washing_run_coils
    where child_id = p_child_id and out_at is not null order by out_at desc, weighed_at desc limit 1;
  if v_weight_in is null then raise exception 'Coil % has no weight after washing', v_child.child_code; end if;

  for v_item in select value from jsonb_array_elements(p_outputs) loop
    v_type := v_item->>'output_type';
    if v_type is null or v_type not in ('strip','waste') then raise exception 'Each record must be a strip or waste'; end if;
    v_code := nullif(btrim(v_item->>'code'), '');
    if v_code is null then raise exception 'Every strip and waste record requires an ID'; end if;
    v_weight := (v_item->>'weight_kg')::numeric;
    if v_weight is null or v_weight <= 0 then raise exception 'Every weight must be above 0'; end if;
    if v_type = 'strip' then
      v_width := (v_item->>'width_mm')::numeric;
      if v_width is null or v_width <= 0 then raise exception 'Every strip width must be above 0'; end if;
    elsif nullif(v_item->>'width_mm', '') is not null then
      raise exception 'Waste has no width';
    end if;
    if lower(v_code) = any(v_codes) then raise exception '% ID already exists: %', initcap(v_type), v_code; end if;
    v_codes := v_codes || lower(v_code);
    perform pg_advisory_xact_lock(hashtextextended(lower(v_code), 0));
    if public.coil_code_in_use(v_code) then raise exception '% ID already exists: %', initcap(v_type), v_code; end if;
    v_total := v_total + v_weight;
  end loop;

  if v_total > v_weight_in then
    raise exception 'Total strip and waste weight (%) exceeds the coil weight (%)', v_total, v_weight_in;
  end if;
  -- Bookkeeping only (FR-SSL-009): the weight left must be 0 kg or within the shared tolerance.
  v_left := v_weight_in - v_total;
  select tolerance_pct into v_tolerance from public.big_slitting_settings where id;
  v_tolerance := coalesce(v_tolerance, 0);
  if v_left > 0 and v_left * 100 > v_weight_in * v_tolerance then
    raise exception 'Weight left after this save (% kg) is more than the % percent tolerance. Record the rest to finish this coil', v_left, v_tolerance;
  end if;

  insert into public.small_slitting_operations(child_id, thickness_mm, width_mm, weight_in_kg, operation_date, reference, remarks,
    status, completed_at, completion_tolerance_pct, idempotency_key, created_by)
  values (p_child_id, v_rolling.actual_thickness_mm, v_rolling.width_out_mm, v_weight_in, p_operation_date,
    nullif(btrim(p_reference), ''), nullif(btrim(p_remarks), ''), 'completed', now(), v_tolerance, p_idempotency_key, auth.uid())
  returning id into v_operation_id;

  for v_item in select value from jsonb_array_elements(p_outputs) loop
    v_type := v_item->>'output_type';
    v_source := case when v_type = 'strip' then coalesce(nullif(v_item->>'weight_source', ''), 'typed') end;
    if v_source is not null and v_source not in ('width','typed') then raise exception 'Weight source must be width or typed'; end if;
    insert into public.small_slitting_outputs(operation_id, code, output_type, width_mm, thickness_mm, weight_kg, weight_source, status, created_by)
    values (v_operation_id, btrim(v_item->>'code'), v_type,
      case when v_type = 'strip' then (v_item->>'width_mm')::numeric end,
      v_rolling.actual_thickness_mm, (v_item->>'weight_kg')::numeric, v_source,
      case when v_type = 'strip' then 'available' else 'recorded' end, auth.uid())
    returning id into v_output_id;
    if v_type = 'strip' then
      insert into public.coil_movements(movement_type, small_slitting_operation_id, small_slitting_output_id, quantity_kg, actor_id)
      values ('small_slitting_output', v_operation_id, v_output_id, (v_item->>'weight_kg')::numeric, auth.uid());
    end if;
  end loop;

  -- Weight left within the tolerance becomes automatic Tolerance waste (FR-SSL-009).
  if v_left > 0 then
    insert into public.small_slitting_outputs(operation_id, code, output_type, width_mm, thickness_mm, weight_kg, is_tolerance_waste, weight_source, status, created_by)
    values (v_operation_id, public.small_slitting_next_waste_code(v_operation_id, v_child.child_code), 'waste', null,
      v_rolling.actual_thickness_mm, v_left, true, null, 'recorded', auth.uid());
  end if;

  insert into public.coil_movements(movement_type, child_id, small_slitting_operation_id, quantity_kg, actor_id)
  values ('small_slitting_consumption', p_child_id, v_operation_id, v_weight_in, auth.uid());
  -- The rolled coil is used up (FR-SSL-017).
  update public.big_slitting_children set status = 'consumed' where id = p_child_id;
  return v_operation_id;
end;
$$;

-- 5. Immutability ----------------------------------------------------------------------------------------------
create or replace function public.guard_small_slitting_operation()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'Small slitting records cannot be deleted'; end if;
  raise exception 'A completed small slitting operation cannot be changed';
end;
$$;
create trigger small_slitting_operations_immutable
before update or delete on public.small_slitting_operations
for each row execute function public.guard_small_slitting_operation();

-- Outputs are fixed once saved; only a strip's status may go from available to consumed (Pipe making).
create or replace function public.guard_small_slitting_output()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'Small slitting records cannot be deleted'; end if;
  if new.id is distinct from old.id or new.operation_id is distinct from old.operation_id
    or new.code is distinct from old.code or new.output_type is distinct from old.output_type
    or new.width_mm is distinct from old.width_mm or new.thickness_mm is distinct from old.thickness_mm
    or new.weight_kg is distinct from old.weight_kg or new.is_tolerance_waste is distinct from old.is_tolerance_waste
    or new.weight_source is distinct from old.weight_source or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at then
    raise exception 'Saved strip and waste records are immutable';
  end if;
  if new.status is distinct from old.status and not (old.output_type = 'strip' and old.status = 'available' and new.status = 'consumed') then
    raise exception 'Only an available strip can become consumed';
  end if;
  return new;
end;
$$;
create trigger small_slitting_outputs_immutable
before update or delete on public.small_slitting_outputs
for each row execute function public.guard_small_slitting_output();

-- 6. RLS and grants ----------------------------------------------------------------------------------------------
alter table public.small_slitting_operations enable row level security;
alter table public.small_slitting_outputs enable row level security;
create policy "Authenticated users can view small slitting operations" on public.small_slitting_operations for select to authenticated using (true);
create policy "Authenticated users can view small slitting outputs" on public.small_slitting_outputs for select to authenticated using (true);
revoke all on public.small_slitting_operations, public.small_slitting_outputs from anon, authenticated;
grant select on public.small_slitting_operations, public.small_slitting_outputs to authenticated;

revoke all on function public.add_small_slitting_outputs(date, text, uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.add_small_slitting_outputs(date, text, uuid, jsonb, text, uuid) to authenticated;

commit;
