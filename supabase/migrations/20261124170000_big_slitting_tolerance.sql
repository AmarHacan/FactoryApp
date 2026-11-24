begin;

-- Big Slitting tolerance (PROP-009; DEC-033, DEC-034; FR-SLT-015, 016, 025-029; docs/26).
-- * One tolerance setting (percent of the parent weight, default 1). No app user can write it; until
--   roles exist it changes only through a reviewed migration (DEC-033).
-- * An operation completes when the weight left is 0 kg, or above 0 and within the tolerance:
--   weight left x 100 <= parent weight x tolerance %, compared exactly (no rounding).
--   The rest is recorded automatically as one Tolerance waste record (no width) in the same transaction.
-- * complete_big_slitting_operation() completes an operation that is already within the tolerance
--   (saved before the tolerance existed, or after the % was raised): the "Complete {parent}" button (FR-SLT-027).
-- * Waste IDs are unique like coil IDs (FR-SLT-028).
-- * A completed operation can never be reopened, and keeps the tolerance % it completed under (FR-SLT-029).

-- 1. Tolerance setting --------------------------------------------------------------------------
create table public.big_slitting_settings (
  id boolean primary key default true check (id),
  tolerance_pct numeric(6,3) not null default 1 check (tolerance_pct >= 0 and tolerance_pct <= 100),
  updated_at timestamptz not null default now()
);
insert into public.big_slitting_settings(id, tolerance_pct) values (true, 1);
alter table public.big_slitting_settings enable row level security;
create policy "Authenticated users can view Big Slitting settings" on public.big_slitting_settings
  for select to authenticated using (true);
revoke all on public.big_slitting_settings from anon, authenticated;
grant select on public.big_slitting_settings to authenticated;

-- 2. Tolerance waste rows: waste without width, flagged --------------------------------------------
alter table public.big_slitting_children add column is_tolerance_waste boolean not null default false;
alter table public.big_slitting_children alter column width_mm drop not null;
alter table public.big_slitting_children add constraint big_slitting_children_width_rule check (
  (is_tolerance_waste and child_type = 'waste' and width_mm is null)
  or (not is_tolerance_waste and width_mm is not null)
);

-- Keep the new flag immutable with the rest of a saved record.
create or replace function public.guard_big_slitting_child_immutability()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op='DELETE' then raise exception 'Posted child records cannot be physically deleted'; end if;
  if new.id is distinct from old.id
    or new.child_code is distinct from old.child_code
    or new.child_type is distinct from old.child_type
    or new.operation_id is distinct from old.operation_id
    or new.created_at is distinct from old.created_at
    or new.created_by is distinct from old.created_by
    or new.width_mm is distinct from old.width_mm
    or new.weight_kg is distinct from old.weight_kg
    or new.idempotency_key is distinct from old.idempotency_key
    or new.is_tolerance_waste is distinct from old.is_tolerance_waste then
    raise exception 'Posted child identity and measurements are immutable';
  end if;
  return new;
end;
$$;

-- 3. Unique waste IDs (FR-SLT-028) ------------------------------------------------------------------
-- Saved records can't be changed, so repeated IDs from before this migration can't be fixed here.
-- Stop with the list instead of guessing; nothing is applied if this fails.
do $$
declare v_repeated text;
begin
  select string_agg(code, ', ' order by code) into v_repeated
  from (select lower(btrim(child_code)) as code from public.big_slitting_children
        where not is_deleted group by 1 having count(*) > 1) repeated;
  if v_repeated is not null then
    raise exception 'Repeated Big Slitting child or waste IDs need a product-owner decision before this migration: %', v_repeated;
  end if;
end $$;
create unique index big_slitting_children_code_ci_uidx
  on public.big_slitting_children(lower(btrim(child_code))) where not is_deleted;

-- 4. Tolerance kept on the operation; completion is final (FR-SLT-029) --------------------------------
alter table public.big_slitting_operations add column completion_tolerance_pct numeric(6,3)
  check (completion_tolerance_pct is null or (completion_tolerance_pct >= 0 and completion_tolerance_pct <= 100));
-- Operations completed before the tolerance completed at exactly 0 kg, under no tolerance.
update public.big_slitting_operations set completion_tolerance_pct = 0 where status = 'completed';

create or replace function public.guard_big_slitting_operation_completion()
returns trigger language plpgsql set search_path=''
as $$
begin
  if old.status = 'completed' and new.status is distinct from 'completed' then
    raise exception 'A completed Big Slitting operation cannot be reopened';
  end if;
  if old.status = 'completed' and (new.completed_at is distinct from old.completed_at
    or new.completion_tolerance_pct is distinct from old.completion_tolerance_pct) then
    raise exception 'A completed Big Slitting operation cannot be changed';
  end if;
  return new;
end;
$$;
create trigger big_slitting_operations_completion_final
before update on public.big_slitting_operations
for each row execute function public.guard_big_slitting_operation_completion();

-- 5. Internal helpers (not callable by app users) -----------------------------------------------------
-- Next free {parent}-W{n}: one after the highest {parent}-W{n} already in this operation (the same rule the
-- app uses for suggestions, FR-SLT-013), skipping any ID already used by a receiving entry, parent coil or
-- child record (ignoring case).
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
    exit when not exists(select 1 from public.big_slitting_children where lower(btrim(child_code)) = lower(v_code) and not is_deleted)
      and not exists(select 1 from public.parent_coils where lower(btrim(coil_code)) = lower(v_code) and not is_deleted)
      and not exists(select 1 from public.receiving_drafts where lower(btrim(coil_id)) = lower(v_code) and deleted_at is null);
    v_n := v_n + 1;
  end loop;
  return v_code;
end;
$$;

-- Records the weight left as Tolerance waste and completes the operation. The caller holds the parent lock.
create or replace function public.big_slitting_complete_with_tolerance(
  p_operation_id uuid, p_parent_id uuid, p_parent_code text, p_weight_left numeric, p_tolerance_pct numeric, p_idempotency_key uuid
) returns void language plpgsql set search_path=''
as $$
declare v_child_id uuid;
begin
  if p_weight_left > 0 then
    insert into public.big_slitting_children(child_code, child_type, operation_id, created_by, status, width_mm, weight_kg, idempotency_key, is_tolerance_waste)
    values (public.big_slitting_next_waste_code(p_operation_id, p_parent_code), 'waste', p_operation_id, auth.uid(), 'recorded', null, p_weight_left, p_idempotency_key, true)
    returning id into v_child_id;
    insert into public.coil_movements(movement_type, parent_coil_id, operation_id, quantity_kg, actor_id)
    values ('slitting_consumption', p_parent_id, p_operation_id, p_weight_left, auth.uid());
  end if;
  update public.parent_coils set status = 'consumed' where id = p_parent_id;
  update public.big_slitting_operations set
    child_output_weight_kg = (select coalesce(sum(weight_kg), 0) from public.big_slitting_children where operation_id = p_operation_id and not is_deleted),
    status = 'completed', completed_at = now(), completion_tolerance_pct = p_tolerance_pct
  where id = p_operation_id;
end;
$$;

revoke all on function public.big_slitting_next_waste_code(uuid, text) from public, anon, authenticated;
revoke all on function public.big_slitting_complete_with_tolerance(uuid, uuid, text, numeric, numeric, uuid) from public, anon, authenticated;

-- 6. Save records: unique waste IDs, completion within the tolerance ------------------------------------
-- Unchanged from 20261123170000 otherwise: parent lock, idempotency key, unique IDs, width and weight > 0,
-- no width ceiling, weight ceiling. CREATE OR REPLACE keeps the existing grants.
create or replace function public.add_big_slitting_children(
  p_operation_date date,
  p_reference text,
  p_parent_coil_id uuid,
  p_children jsonb,
  p_remarks text default null,
  p_idempotency_key uuid default gen_random_uuid()
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_parent public.parent_coils%rowtype;
  v_operation public.big_slitting_operations%rowtype;
  v_operation_id uuid;
  v_item jsonb;
  v_code text;
  v_type text;
  v_width numeric(12,3);
  v_weight numeric(18,3);
  v_posted_weight numeric(18,3):=0;
  v_total_weight numeric(18,3):=0;
  v_remaining numeric(18,3);
  v_tolerance numeric(6,3);
  v_child_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_operation_date is null or p_idempotency_key is null then raise exception 'Operation date and idempotency key are required'; end if;
  if jsonb_typeof(p_children)<>'array' or jsonb_array_length(p_children)<1 then raise exception 'Add at least one child coil or waste record'; end if;
  select * into v_parent from public.parent_coils where id=p_parent_coil_id and not is_deleted for update;
  if not found then raise exception 'Parent coil not found'; end if;
  select id into v_operation_id from public.big_slitting_operations where parent_coil_id=v_parent.id;
  if found and exists(select 1 from public.big_slitting_children where operation_id=v_operation_id and idempotency_key=p_idempotency_key) then
    return v_operation_id;
  end if;
  if v_parent.status not in ('available','reserved') then raise exception 'Parent coil is fully consumed'; end if;

  for v_item in select value from jsonb_array_elements(p_children) loop
    v_type:=coalesce(v_item->>'child_type','coil');
    if v_type not in ('coil','waste') then raise exception 'Child type must be coil or waste'; end if;
    v_width:=(v_item->>'width_mm')::numeric;
    v_weight:=(v_item->>'weight_kg')::numeric;
    if v_width is null or v_weight is null or v_width<=0 or v_weight<=0 then raise exception 'Every child width and weight must be positive'; end if;
    v_posted_weight:=v_posted_weight+v_weight;
    v_code:=nullif(btrim(v_item->>'child_code'),'');
    if v_type='coil' and v_code is null then raise exception 'Every child coil requires a unique ID'; end if;
    if v_code is not null then
      perform pg_advisory_xact_lock(hashtextextended(lower(v_code),0));
      if exists(select 1 from public.parent_coils where lower(btrim(coil_code))=lower(v_code) and not is_deleted)
        or exists(select 1 from public.big_slitting_children where lower(btrim(child_code))=lower(v_code) and not is_deleted)
        or exists(select 1 from public.receiving_drafts where lower(btrim(coil_id))=lower(v_code) and deleted_at is null) then
        if v_type='coil' then raise exception 'Coil ID already exists: %',v_code; end if;
        raise exception 'Child ID already exists: %',v_code;
      end if;
    end if;
  end loop;
  if v_posted_weight<=0 then raise exception 'Total output weight must be positive'; end if;
  select coalesce(sum(weight_kg),0) into v_total_weight
    from public.big_slitting_children where operation_id=v_operation_id and not is_deleted;
  v_total_weight:=v_total_weight+v_posted_weight;
  if v_total_weight>v_parent.original_weight_kg then
    raise exception 'Total child and waste weight (%) exceeds original parent weight (%)',v_total_weight,v_parent.original_weight_kg;
  end if;

  if v_operation_id is null then
    insert into public.big_slitting_operations(operation_date,reference,parent_coil_id,input_weight_kg,
      child_output_weight_kg,trim_width_mm,trim_weight_kg,remarks,idempotency_key,status,created_by)
    values(p_operation_date,nullif(btrim(p_reference),''),v_parent.id,v_parent.original_weight_kg,
      v_posted_weight,0,0,nullif(btrim(p_remarks),''),p_idempotency_key,'in_progress',auth.uid())
    returning id into v_operation_id;
  else
    select * into v_operation from public.big_slitting_operations where id=v_operation_id for update;
    if v_operation.status<>'in_progress' then raise exception 'This parent coil operation is already completed'; end if;
    update public.big_slitting_operations set child_output_weight_kg=v_total_weight where id=v_operation_id;
  end if;

  for v_item in select value from jsonb_array_elements(p_children) loop
    v_type:=coalesce(v_item->>'child_type','coil');
    v_code:=case when v_type='coil' then btrim(v_item->>'child_code') else coalesce(nullif(btrim(v_item->>'child_code'),''),'WASTE-'||replace(gen_random_uuid()::text,'-','')) end;
    v_width:=(v_item->>'width_mm')::numeric;
    v_weight:=(v_item->>'weight_kg')::numeric;
    insert into public.big_slitting_children(child_code,child_type,operation_id,created_by,status,width_mm,weight_kg,idempotency_key)
    values(v_code,v_type,v_operation_id,auth.uid(),case when v_type='coil' then 'available' else 'recorded' end,v_width,v_weight,p_idempotency_key)
    returning id into v_child_id;
    if v_type='coil' then
      insert into public.coil_movements(movement_type,child_id,operation_id,quantity_kg,actor_id)
      values('slitting_output',v_child_id,v_operation_id,v_weight,auth.uid());
    end if;
  end loop;
  insert into public.coil_movements(movement_type,parent_coil_id,operation_id,quantity_kg,actor_id)
  values('slitting_consumption',v_parent.id,v_operation_id,v_posted_weight,auth.uid());

  v_remaining:=v_parent.original_weight_kg-v_total_weight;
  select tolerance_pct into v_tolerance from public.big_slitting_settings where id;
  v_tolerance:=coalesce(v_tolerance,0);
  -- Exact comparison (FR-SLT-015): weight left x 100 <= parent weight x tolerance %.
  if v_remaining=0 or v_remaining*100<=v_parent.original_weight_kg*v_tolerance then
    perform public.big_slitting_complete_with_tolerance(v_operation_id,v_parent.id,v_parent.coil_code,v_remaining,v_tolerance,p_idempotency_key);
  else
    update public.parent_coils set status='reserved' where id=v_parent.id;
  end if;
  return v_operation_id;
end;
$$;

-- 7. Complete an operation already within the tolerance (FR-SLT-027) ----------------------------------
-- Same signature and grants as before (authenticated). Calling it again after completion does nothing,
-- so a double tap completes once. More than the tolerance left is refused.
create or replace function public.complete_big_slitting_operation(p_operation_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_parent public.parent_coils%rowtype;
  v_operation public.big_slitting_operations%rowtype;
  v_total numeric(18,3);
  v_remaining numeric(18,3);
  v_tolerance numeric(6,3);
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select p.* into v_parent from public.parent_coils p
    join public.big_slitting_operations o on o.parent_coil_id=p.id
    where o.id=p_operation_id and not p.is_deleted and not o.is_deleted for update of p;
  if not found then raise exception 'Operation or parent coil not found'; end if;
  select * into v_operation from public.big_slitting_operations where id=p_operation_id for update;
  if v_operation.status='completed' then return; end if;
  select coalesce(sum(weight_kg),0) into v_total from public.big_slitting_children
    where operation_id=p_operation_id and not is_deleted;
  v_remaining:=v_parent.original_weight_kg-v_total;
  select tolerance_pct into v_tolerance from public.big_slitting_settings where id;
  v_tolerance:=coalesce(v_tolerance,0);
  if v_remaining<0 or v_remaining*100>v_parent.original_weight_kg*v_tolerance then
    raise exception 'Cannot complete: % kg left is more than the % percent tolerance',v_remaining,v_tolerance;
  end if;
  perform public.big_slitting_complete_with_tolerance(p_operation_id,v_parent.id,v_parent.coil_code,v_remaining,v_tolerance,null);
end;
$$;

-- 8. Receiving can't reuse a waste ID either (FR-SLT-028) ----------------------------------------------
create or replace function public.post_receiving_draft(p_receiving_draft_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_draft public.receiving_drafts%rowtype; v_parent_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_draft from public.receiving_drafts
  where id=p_receiving_draft_id and deleted_at is null for update;
  if not found then raise exception 'Receiving entry not found or deleted'; end if;
  select id into v_parent_id from public.parent_coils where source_receiving_draft_id=v_draft.id;
  if found then return v_parent_id; end if;
  perform pg_advisory_xact_lock(hashtextextended(lower(btrim(v_draft.coil_id)),0));
  if exists(select 1 from public.parent_coils where lower(btrim(coil_code))=lower(btrim(v_draft.coil_id)) and not is_deleted)
     or exists(select 1 from public.big_slitting_children where lower(btrim(child_code))=lower(btrim(v_draft.coil_id)) and not is_deleted) then
    raise exception 'Coil ID already exists';
  end if;
  insert into public.parent_coils(coil_code,thickness_mm,width_mm,original_weight_kg,status,
    source_receiving_draft_id,created_at,created_by)
  values(v_draft.coil_id,v_draft.thickness_mm,v_draft.width_mm,v_draft.weight_kg,'available',
    v_draft.id,v_draft.created_at,v_draft.created_by)
  returning id into v_parent_id;
  insert into public.coil_movements(movement_type,parent_coil_id,quantity_kg,actor_id)
  values('receipt',v_parent_id,v_draft.weight_kg,auth.uid());
  return v_parent_id;
end;
$$;

commit;
