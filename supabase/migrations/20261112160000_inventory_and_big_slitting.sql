begin;

create table public.inventory_coils (
  id uuid primary key default gen_random_uuid(),
  coil_id text not null,
  thickness_mm numeric(12,3) not null check (thickness_mm > 0),
  width_mm numeric(12,3) not null check (width_mm > 0),
  weight_kg numeric(18,3) not null check (weight_kg > 0),
  status text not null check (status in ('available', 'consumed')),
  source_receiving_draft_id uuid unique references public.receiving_drafts(id) on delete restrict,
  parent_coil_id uuid references public.inventory_coils(id) on delete restrict,
  root_coil_id uuid references public.inventory_coils(id) on delete restrict,
  source_operation_id uuid,
  received_at timestamptz,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint inventory_coils_coil_id_nonblank check (length(btrim(coil_id)) > 0),
  constraint inventory_coils_origin_check check (
    (source_receiving_draft_id is not null and parent_coil_id is null and root_coil_id is null)
    or (source_receiving_draft_id is null and parent_coil_id is not null and root_coil_id is not null and source_operation_id is not null)
  )
);
create unique index inventory_coils_coil_id_ci_uidx on public.inventory_coils (lower(btrim(coil_id)));
create index inventory_coils_available_idx on public.inventory_coils (received_at desc, created_at desc) where status = 'available';

create table public.big_slitting_operations (
  id uuid primary key default gen_random_uuid(),
  operation_date date not null,
  reference text,
  parent_coil_id uuid not null references public.inventory_coils(id) on delete restrict,
  input_weight_kg numeric(18,3) not null check (input_weight_kg > 0),
  child_output_weight_kg numeric(18,3) not null check (child_output_weight_kg > 0),
  trim_width_mm numeric(12,3) not null default 0 check (trim_width_mm >= 0),
  trim_weight_kg numeric(18,3) not null default 0 check (trim_weight_kg >= 0),
  variance_kg numeric(18,3) generated always as (input_weight_kg - child_output_weight_kg - trim_weight_kg) stored,
  remarks text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  idempotency_key uuid not null unique
);
create index big_slitting_operations_date_idx on public.big_slitting_operations(operation_date desc, created_at desc);

alter table public.inventory_coils
  add constraint inventory_coils_source_operation_fk
  foreign key (source_operation_id) references public.big_slitting_operations(id) on delete restrict;

create table public.big_slitting_outputs (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null references public.big_slitting_operations(id) on delete restrict,
  inventory_coil_id uuid not null unique references public.inventory_coils(id) on delete restrict,
  coil_id text not null,
  width_mm numeric(12,3) not null check (width_mm > 0),
  weight_kg numeric(18,3) not null check (weight_kg > 0),
  created_at timestamptz not null default now()
);
create index big_slitting_outputs_operation_idx on public.big_slitting_outputs(operation_id);

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  movement_type text not null check (movement_type in ('receipt', 'slitting_consumption', 'slitting_output')),
  inventory_coil_id uuid not null references public.inventory_coils(id) on delete restrict,
  operation_id uuid references public.big_slitting_operations(id) on delete restrict,
  quantity_kg numeric(18,3) not null check (quantity_kg > 0),
  actor_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  occurred_at timestamptz not null default now()
);
create index inventory_movements_coil_idx on public.inventory_movements(inventory_coil_id, occurred_at desc);

alter table public.inventory_coils enable row level security;
alter table public.big_slitting_operations enable row level security;
alter table public.big_slitting_outputs enable row level security;
alter table public.inventory_movements enable row level security;

create policy "Authenticated users can view inventory coils" on public.inventory_coils
  for select to authenticated using (true);
create policy "Authenticated users can view Big Slitting operations" on public.big_slitting_operations
  for select to authenticated using (true);
create policy "Authenticated users can view Big Slitting outputs" on public.big_slitting_outputs
  for select to authenticated using (true);
create policy "Authenticated users can view inventory movements" on public.inventory_movements
  for select to authenticated using (true);

revoke all on public.inventory_coils, public.big_slitting_operations, public.big_slitting_outputs, public.inventory_movements from anon, authenticated;
grant select on public.inventory_coils, public.big_slitting_operations, public.big_slitting_outputs, public.inventory_movements to authenticated;

create or replace function public.post_receiving_draft(p_receiving_draft_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.receiving_drafts%rowtype;
  v_inventory_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_draft from public.receiving_drafts
   where id = p_receiving_draft_id and deleted_at is null for update;
  if not found then raise exception 'Receiving entry not found or deleted'; end if;
  if exists (select 1 from public.inventory_coils where source_receiving_draft_id = v_draft.id) then
    select id into v_inventory_id from public.inventory_coils where source_receiving_draft_id = v_draft.id;
    return v_inventory_id;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(lower(btrim(v_draft.coil_id)), 0));
  if exists (select 1 from public.inventory_coils where lower(btrim(coil_id)) = lower(btrim(v_draft.coil_id))) then
    raise exception 'Coil ID already exists in inventory';
  end if;
  insert into public.inventory_coils(coil_id, thickness_mm, width_mm, weight_kg, status, source_receiving_draft_id, received_at)
  values(v_draft.coil_id, v_draft.thickness_mm, v_draft.width_mm, v_draft.weight_kg, 'available', v_draft.id, v_draft.created_at)
  returning id into v_inventory_id;
  insert into public.inventory_movements(movement_type, inventory_coil_id, quantity_kg)
  values('receipt', v_inventory_id, v_draft.weight_kg);
  return v_inventory_id;
end;
$$;

create or replace function public.create_big_slitting(
  p_operation_date date,
  p_reference text,
  p_parent_coil_id uuid,
  p_outputs jsonb,
  p_trim_width_mm numeric default 0,
  p_trim_weight_kg numeric default 0,
  p_remarks text default null,
  p_idempotency_key uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent public.inventory_coils%rowtype;
  v_operation_id uuid;
  v_existing_id uuid;
  v_output jsonb;
  v_coil_id text;
  v_width numeric(12,3);
  v_weight numeric(18,3);
  v_total_weight numeric(18,3) := 0;
  v_total_width numeric(12,3) := 0;
  v_child_id uuid;
  v_child_count integer := 0;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_operation_date is null then raise exception 'Operation date is required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 1));
  select id into v_existing_id from public.big_slitting_operations where idempotency_key = p_idempotency_key;
  if found then return v_existing_id; end if;
  if jsonb_typeof(p_outputs) <> 'array' or jsonb_array_length(p_outputs) < 1 then
    raise exception 'At least one output coil is required';
  end if;
  if coalesce(p_trim_width_mm, 0) < 0 or coalesce(p_trim_weight_kg, 0) < 0 then
    raise exception 'Trim measurements cannot be negative';
  end if;
  if (coalesce(p_trim_width_mm, 0) = 0) <> (coalesce(p_trim_weight_kg, 0) = 0) then
    raise exception 'Enter both trim width and measured trim weight, or leave both at zero';
  end if;

  select * into v_parent from public.inventory_coils where id = p_parent_coil_id for update;
  if not found then raise exception 'Parent coil not found'; end if;
  if v_parent.status <> 'available' then raise exception 'Parent coil has already been consumed'; end if;

  for v_output in select value from jsonb_array_elements(p_outputs)
  loop
    v_coil_id := nullif(btrim(v_output->>'coil_id'), '');
    if v_coil_id is null then raise exception 'Every child coil requires a Coil ID'; end if;
    if (v_output->>'width_mm') is null or (v_output->>'weight_kg') is null then raise exception 'Every child coil requires width and measured weight'; end if;
    v_width := (v_output->>'width_mm')::numeric;
    v_weight := (v_output->>'weight_kg')::numeric;
    if v_width <= 0 or v_weight <= 0 then raise exception 'Child coil width and weight must be positive'; end if;
    v_total_width := v_total_width + v_width;
    v_total_weight := v_total_weight + v_weight;
    v_child_count := v_child_count + 1;
  end loop;
  if v_total_width + coalesce(p_trim_width_mm, 0) > v_parent.width_mm then
    raise exception 'Total child width plus trim width exceeds parent coil width';
  end if;
  if v_total_weight <= 0 then raise exception 'Total child output weight must be positive'; end if;

  for v_output in
    select value from jsonb_array_elements(p_outputs)
    order by lower(btrim(value->>'coil_id'))
  loop
    v_coil_id := btrim(v_output->>'coil_id');
    perform pg_advisory_xact_lock(hashtextextended(lower(v_coil_id), 0));
    if exists (select 1 from public.inventory_coils where lower(btrim(coil_id)) = lower(v_coil_id))
      or exists (select 1 from public.receiving_drafts where lower(btrim(coil_id)) = lower(v_coil_id)) then
      raise exception 'Coil ID already exists: %', v_coil_id;
    end if;
  end loop;

  if exists (
    select 1 from (
      select lower(btrim(value->>'coil_id')) as normalized_id
      from jsonb_array_elements(p_outputs)
    ) ids group by normalized_id having count(*) > 1
  ) then raise exception 'Child Coil IDs must be unique'; end if;

  insert into public.big_slitting_operations(
    operation_date, reference, parent_coil_id, input_weight_kg, child_output_weight_kg,
    trim_width_mm, trim_weight_kg, remarks, idempotency_key
  ) values (
    p_operation_date, nullif(btrim(p_reference), ''), v_parent.id, v_parent.weight_kg, v_total_weight,
    coalesce(p_trim_width_mm, 0), coalesce(p_trim_weight_kg, 0), nullif(btrim(p_remarks), ''), p_idempotency_key
  ) returning id into v_operation_id;

  update public.inventory_coils set status = 'consumed', consumed_at = now() where id = v_parent.id;
  insert into public.inventory_movements(movement_type, inventory_coil_id, operation_id, quantity_kg)
  values('slitting_consumption', v_parent.id, v_operation_id, v_parent.weight_kg);

  for v_output in select value from jsonb_array_elements(p_outputs)
  loop
    v_coil_id := btrim(v_output->>'coil_id');
    v_width := (v_output->>'width_mm')::numeric;
    v_weight := (v_output->>'weight_kg')::numeric;
    insert into public.inventory_coils(
      coil_id, thickness_mm, width_mm, weight_kg, status, parent_coil_id, root_coil_id, source_operation_id, received_at
    ) values (
      v_coil_id, v_parent.thickness_mm, v_width, v_weight, 'available', v_parent.id,
      coalesce(v_parent.root_coil_id, v_parent.id), v_operation_id, now()
    ) returning id into v_child_id;
    insert into public.big_slitting_outputs(operation_id, inventory_coil_id, coil_id, width_mm, weight_kg)
    values(v_operation_id, v_child_id, v_coil_id, v_width, v_weight);
    insert into public.inventory_movements(movement_type, inventory_coil_id, operation_id, quantity_kg)
    values('slitting_output', v_child_id, v_operation_id, v_weight);
  end loop;

  return v_operation_id;
end;
$$;

revoke all on function public.post_receiving_draft(uuid) from public, anon;
revoke all on function public.create_big_slitting(date, text, uuid, jsonb, numeric, numeric, text, uuid) from public, anon;
grant execute on function public.post_receiving_draft(uuid) to authenticated;
grant execute on function public.create_big_slitting(date, text, uuid, jsonb, numeric, numeric, text, uuid) to authenticated;

commit;