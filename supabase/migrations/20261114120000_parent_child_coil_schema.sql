begin;

-- Replace the legacy inventory_coils / batch / output model with the approved
-- parent_coils -> big_slitting_operations -> big_slitting_children ledger.
-- This migration preserves receiving drafts, audit history, existing parent IDs,
-- operation IDs, child output IDs, and movement history.

create table public.parent_coils (
  id uuid primary key default gen_random_uuid(),
  coil_code varchar(300) not null,
  thickness_mm numeric(12,3) not null check (thickness_mm > 0),
  width_mm numeric(12,3) not null check (width_mm > 0),
  original_weight_kg numeric(18,3) not null check (original_weight_kg > 0),
  status text not null default 'available' check (status in ('available','reserved','consumed')),
  source_receiving_draft_id uuid unique references public.receiving_drafts(id) on delete restrict,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  is_deleted boolean not null default false,
  constraint parent_coils_code_nonblank check (length(btrim(coil_code)) > 0)
);
create unique index parent_coils_coil_code_ci_uidx on public.parent_coils(lower(btrim(coil_code)));
create index parent_coils_available_idx on public.parent_coils(created_at desc) where status='available' and not is_deleted;

-- Keep operation IDs and metadata stable while moving the parent FK.
alter table public.big_slitting_operations add column if not exists is_deleted boolean not null default false;
create unique index big_slitting_operations_parent_coil_uidx
  on public.big_slitting_operations(parent_coil_id);

create table public.big_slitting_children (
  id uuid primary key default gen_random_uuid(),
  child_code varchar(300) not null,
  child_type text not null check (child_type in ('coil','waste')),
  operation_id uuid not null references public.big_slitting_operations(id) on delete restrict,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  is_deleted boolean not null default false,
  status text not null default 'available' check (status in ('available','recorded','consumed')),
  width_mm numeric(12,3) not null check (width_mm > 0),
  weight_kg numeric(18,3) not null check (weight_kg > 0),
  idempotency_key uuid,
  constraint big_slitting_children_code_nonblank check (length(btrim(child_code)) > 0),
  constraint big_slitting_children_status_type_check check (
    (child_type='coil' and status in ('available','consumed')) or
    (child_type='waste' and status='recorded')
  )
);
create unique index big_slitting_children_coil_code_ci_uidx
  on public.big_slitting_children(lower(btrim(child_code))) where child_type='coil' and not is_deleted;
create index big_slitting_children_operation_idx on public.big_slitting_children(operation_id,created_at);
create unique index big_slitting_children_request_idempotency_uidx
  on public.big_slitting_children(operation_id,idempotency_key,lower(btrim(child_code)))
  where idempotency_key is not null;

-- Migrate received parent coils only. Existing child inventory rows become child-ledger rows below.
insert into public.parent_coils(id,coil_code,thickness_mm,width_mm,original_weight_kg,status,
  source_receiving_draft_id,created_at,created_by,is_deleted)
select c.id,c.coil_id,c.thickness_mm,c.width_mm,c.weight_kg,
  case when c.status='consumed' then 'consumed' else 'available' end,
  c.source_receiving_draft_id,c.created_at,coalesce(d.created_by,auth.uid()),false
from public.inventory_coils c
left join public.receiving_drafts d on d.id=c.source_receiving_draft_id
where c.source_receiving_draft_id is not null
on conflict (id) do nothing;

-- Repoint the existing operation records without changing their stable IDs.
alter table public.big_slitting_operations drop constraint if exists big_slitting_operations_parent_coil_id_fkey;
alter table public.big_slitting_operations
  add constraint big_slitting_operations_parent_coil_id_fkey
  foreign key(parent_coil_id) references public.parent_coils(id) on delete restrict;

-- Existing slitting outputs are migrated as usable child coils.
insert into public.big_slitting_children(id,child_code,child_type,operation_id,created_at,created_by,
  is_deleted,status,width_mm,weight_kg)
select o.id,o.coil_id,'coil',o.operation_id,o.created_at,op.created_by,false,
  case when c.status='consumed' then 'consumed' else 'available' end,o.width_mm,o.weight_kg
from public.big_slitting_outputs o
join public.big_slitting_operations op on op.id=o.operation_id
join public.inventory_coils c on c.id=o.inventory_coil_id
on conflict (id) do nothing;

-- Remaining weight is derived from every child row (coil + waste), never stored as a mutable reading.
update public.parent_coils p
set status=case
  when coalesce((select sum(ch.weight_kg)
    from public.big_slitting_operations op
    join public.big_slitting_children ch on ch.operation_id=op.id and not ch.is_deleted
    where op.parent_coil_id=p.id),0)>=p.original_weight_kg then 'consumed'
  when coalesce((select sum(ch.weight_kg)
    from public.big_slitting_operations op
    join public.big_slitting_children ch on ch.operation_id=op.id and not ch.is_deleted
    where op.parent_coil_id=p.id),0)>0 then 'reserved'
  else 'available'
end;

update public.big_slitting_operations op
set status=case when p.status='consumed' then 'completed' else 'in_progress' end,
    completed_at=case when p.status='consumed' then coalesce(op.completed_at,now()) else null end
from public.parent_coils p where p.id=op.parent_coil_id;

-- Preserve the old movement history in a ledger that references the new entities.
create table public.coil_movements (
  id uuid primary key default gen_random_uuid(),
  movement_type text not null check (movement_type in ('receipt','slitting_consumption','slitting_output')),
  parent_coil_id uuid references public.parent_coils(id) on delete restrict,
  child_id uuid references public.big_slitting_children(id) on delete restrict,
  operation_id uuid references public.big_slitting_operations(id) on delete restrict,
  quantity_kg numeric(18,3) not null check (quantity_kg > 0),
  actor_id uuid not null references auth.users(id) on delete restrict,
  occurred_at timestamptz not null default now(),
  constraint coil_movements_target_check check (
    (movement_type in ('receipt','slitting_consumption') and parent_coil_id is not null and child_id is null) or
    (movement_type='slitting_output' and child_id is not null and parent_coil_id is null)
  )
);
insert into public.coil_movements(id,movement_type,parent_coil_id,child_id,operation_id,quantity_kg,actor_id,occurred_at)
select m.id,m.movement_type,
  case when m.movement_type in ('receipt','slitting_consumption') then m.inventory_coil_id end,
  case when m.movement_type='slitting_output' then o.id end,
  m.operation_id,m.quantity_kg,m.actor_id,m.occurred_at
from public.inventory_movements m
left join public.big_slitting_outputs o on o.inventory_coil_id=m.inventory_coil_id
where (m.movement_type='slitting_output' and o.id is not null)
   or (m.movement_type in ('receipt','slitting_consumption')
       and exists(select 1 from public.parent_coils p where p.id=m.inventory_coil_id));
create index coil_movements_parent_idx on public.coil_movements(parent_coil_id,occurred_at desc);
create index coil_movements_child_idx on public.coil_movements(child_id,occurred_at desc);

-- Remove legacy write APIs before removing their backing tables.
drop function if exists public.create_big_slitting(date,text,uuid,jsonb,numeric,numeric,text,uuid);
drop function if exists public.add_big_slitting_batch(date,text,uuid,numeric,numeric,jsonb,numeric,numeric,text,uuid);
drop function if exists public.add_big_slitting_batch(date,text,uuid,jsonb,numeric,numeric,text,uuid);
drop function if exists public.complete_big_slitting_operation(uuid);
drop function if exists public.post_receiving_draft(uuid);

-- Detach all legacy foreign keys and remove the retired stock tables.
alter table public.inventory_coils drop constraint if exists inventory_coils_source_operation_fk;
alter table public.inventory_coils drop constraint if exists inventory_coils_source_batch_id_fkey;
alter table public.inventory_movements drop constraint if exists inventory_movements_inventory_coil_id_fkey;
alter table public.inventory_movements drop constraint if exists inventory_movements_operation_id_fkey;
alter table public.inventory_movements drop constraint if exists inventory_movements_batch_id_fkey;
alter table public.big_slitting_outputs drop constraint if exists big_slitting_outputs_inventory_coil_id_fkey;
alter table public.big_slitting_outputs drop constraint if exists big_slitting_outputs_operation_id_fkey;
alter table public.big_slitting_outputs drop constraint if exists big_slitting_outputs_batch_id_fkey;
alter table public.big_slitting_batches drop constraint if exists big_slitting_batches_operation_id_fkey;
drop table public.inventory_movements;
drop table public.big_slitting_outputs;
drop table public.big_slitting_batches;
drop table public.inventory_coils;

-- Receiving continues to use the same draft table and posting action, now creating a parent coil.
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
     or exists(select 1 from public.big_slitting_children where child_type='coil' and lower(btrim(child_code))=lower(btrim(v_draft.coil_id)) and not is_deleted) then
    raise exception 'Coil ID already exists';
  end if;
  insert into public.parent_coils(coil_code,thickness_mm,width_mm,original_weight_kg,status,
    source_receiving_draft_id,created_at,created_by)
  values(v_draft.coil_id,v_draft.thickness_mm,v_draft.width_mm,v_draft.weight_kg,'available',
    v_draft.id,v_draft.created_at,v_draft.created_by)
  returning id into v_parent_id;
  insert into public.coil_movements(movement_type,parent_coil_id,quantity_kg,actor_id,occurred_at)
  values('receipt',v_parent_id,v_draft.weight_kg,auth.uid(),now());
  return v_parent_id;
end;
$$;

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
  v_width_total numeric(12,3):=0;
  v_posted_weight numeric(18,3):=0;
  v_total_weight numeric(18,3):=0;
  v_remaining numeric(18,3);
  v_child_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_operation_date is null or p_idempotency_key is null then raise exception 'Operation date and idempotency key are required'; end if;
  if jsonb_typeof(p_children)<>'array' or jsonb_array_length(p_children)<1 then raise exception 'Add at least one child coil or waste record'; end if;
  select * into v_parent from public.parent_coils where id=p_parent_coil_id and not is_deleted for update;
  if not found then raise exception 'Parent coil not found'; end if;
  if v_parent.status not in ('available','reserved') then raise exception 'Parent coil is fully consumed'; end if;
  select id into v_operation_id from public.big_slitting_operations where parent_coil_id=v_parent.id;
  if found and exists(select 1 from public.big_slitting_children where operation_id=v_operation_id and idempotency_key=p_idempotency_key) then
    return v_operation_id;
  end if;

  select coalesce(sum(width_mm),0) into v_width_total
    from public.big_slitting_children where operation_id=v_operation_id and not is_deleted;

  for v_item in select value from jsonb_array_elements(p_children) loop
    v_type:=coalesce(v_item->>'child_type','coil');
    if v_type not in ('coil','waste') then raise exception 'Child type must be coil or waste'; end if;
    v_width:=(v_item->>'width_mm')::numeric;
    v_weight:=(v_item->>'weight_kg')::numeric;
    if v_width<=0 or v_weight<=0 then raise exception 'Every child width and weight must be positive'; end if;
    v_width_total:=v_width_total+v_width;
    v_posted_weight:=v_posted_weight+v_weight;
    if v_type='coil' then
      v_code:=nullif(btrim(v_item->>'child_code'),'');
      if v_code is null then raise exception 'Every child coil requires a unique ID'; end if;
      perform pg_advisory_xact_lock(hashtextextended(lower(v_code),0));
      if exists(select 1 from public.parent_coils where lower(btrim(coil_code))=lower(v_code) and not is_deleted)
        or exists(select 1 from public.big_slitting_children where child_type='coil' and lower(btrim(child_code))=lower(v_code) and not is_deleted)
        or exists(select 1 from public.receiving_drafts where lower(btrim(coil_id))=lower(v_code) and deleted_at is null) then
        raise exception 'Coil ID already exists: %',v_code;
      end if;
    end if;
  end loop;
  if v_width_total>v_parent.width_mm then raise exception 'Total child width exceeds original parent width'; end if;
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

  v_remaining:=v_parent.original_weight_kg-v_total_weight;
  update public.parent_coils set status=case when v_remaining=0 then 'consumed' else 'reserved' end where id=v_parent.id;
  update public.big_slitting_operations set
    child_output_weight_kg=v_total_weight,
    status=case when v_remaining=0 then 'completed' else 'in_progress' end,
    completed_at=case when v_remaining=0 then now() else null end
  where id=v_operation_id;
  insert into public.coil_movements(movement_type,parent_coil_id,operation_id,quantity_kg,actor_id)
  values('slitting_consumption',v_parent.id,v_operation_id,v_posted_weight,auth.uid());
  return v_operation_id;
end;
$$;

create or replace function public.complete_big_slitting_operation(p_operation_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_parent public.parent_coils%rowtype; v_total numeric(18,3);
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select p.* into v_parent from public.parent_coils p
  join public.big_slitting_operations o on o.parent_coil_id=p.id
  where o.id=p_operation_id and not p.is_deleted for update of p;
  if not found then raise exception 'Operation or parent coil not found'; end if;
  select coalesce(sum(weight_kg),0) into v_total from public.big_slitting_children
    where operation_id=p_operation_id and not is_deleted;
  if v_parent.original_weight_kg-v_total<>0 then raise exception 'Cannot complete: calculated remaining weight is % kg',v_parent.original_weight_kg-v_total; end if;
  update public.parent_coils set status='consumed' where id=v_parent.id;
  update public.big_slitting_operations set status='completed',completed_at=coalesce(completed_at,now()) where id=p_operation_id;
end;
$$;

-- RLS and grants for the replacement schema.
alter table public.parent_coils enable row level security;
alter table public.big_slitting_children enable row level security;
alter table public.coil_movements enable row level security;
create policy "Authenticated users can view parent coils" on public.parent_coils for select to authenticated using (true);
create policy "Authenticated users can view Big Slitting children" on public.big_slitting_children for select to authenticated using (true);
create policy "Authenticated users can view coil movements" on public.coil_movements for select to authenticated using (true);
revoke all on public.parent_coils,public.big_slitting_children,public.coil_movements from anon,authenticated;
grant select on public.parent_coils,public.big_slitting_children,public.coil_movements to authenticated;
revoke all on function public.post_receiving_draft(uuid) from public,anon;
grant execute on function public.post_receiving_draft(uuid) to authenticated;
revoke all on function public.add_big_slitting_children(date,text,uuid,jsonb,text,uuid) from public,anon;
grant execute on function public.add_big_slitting_children(date,text,uuid,jsonb,text,uuid) to authenticated;
revoke all on function public.complete_big_slitting_operation(uuid) from public,anon;
grant execute on function public.complete_big_slitting_operation(uuid) to authenticated;

-- Protect immutable parent identity and original measurements.
create or replace function public.guard_parent_coil_immutability()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op='DELETE' then raise exception 'Parent coils cannot be physically deleted'; end if;
  if new.id is distinct from old.id
    or new.coil_code is distinct from old.coil_code
    or new.thickness_mm is distinct from old.thickness_mm
    or new.width_mm is distinct from old.width_mm
    or new.original_weight_kg is distinct from old.original_weight_kg
    or new.source_receiving_draft_id is distinct from old.source_receiving_draft_id
    or new.created_at is distinct from old.created_at
    or new.created_by is distinct from old.created_by then
    raise exception 'Parent coil identity and original measurements are immutable';
  end if;
  return new;
end;
$$;
create trigger parent_coils_immutable_fields
before update or delete on public.parent_coils
for each row execute function public.guard_parent_coil_immutability();

-- Child identity, type and measured dimensions/weight are immutable after posting.
-- Status may change as a usable child coil moves through later production stages.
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
    or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'Posted child identity and measurements are immutable';
  end if;
  return new;
end;
$$;
create trigger big_slitting_children_immutable_fields
before update or delete on public.big_slitting_children
for each row execute function public.guard_big_slitting_child_immutability();

commit;
