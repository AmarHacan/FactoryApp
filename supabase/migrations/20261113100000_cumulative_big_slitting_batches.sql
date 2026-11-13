begin;

alter table public.inventory_coils add column remaining_weight_kg numeric(18,3);
update public.inventory_coils set remaining_weight_kg = case when status = 'available' then weight_kg else 0 end;
alter table public.inventory_coils alter column remaining_weight_kg set not null;
alter table public.inventory_coils add constraint inventory_coils_remaining_weight_check
  check (remaining_weight_kg >= 0 and remaining_weight_kg <= weight_kg);

alter table public.big_slitting_operations
  add column status text not null default 'completed' check (status in ('in_progress','completed')),
  add column completed_at timestamptz,
  add column total_consumed_weight_kg numeric(18,3) not null default 0,
  add column total_child_output_weight_kg numeric(18,3) not null default 0,
  add column total_trim_weight_kg numeric(18,3) not null default 0,
  add column total_variance_kg numeric(18,3) not null default 0;

create unique index big_slitting_operations_parent_uidx on public.big_slitting_operations(parent_coil_id);

create table public.big_slitting_batches (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null references public.big_slitting_operations(id) on delete restrict,
  batch_number integer not null check (batch_number > 0),
  parent_weight_before_kg numeric(18,3) not null check (parent_weight_before_kg > 0),
  parent_weight_after_kg numeric(18,3) not null check (parent_weight_after_kg >= 0),
  consumed_weight_kg numeric(18,3) generated always as (parent_weight_before_kg-parent_weight_after_kg) stored,
  child_output_weight_kg numeric(18,3) not null check (child_output_weight_kg > 0),
  trim_width_mm numeric(12,3) not null default 0 check (trim_width_mm >= 0),
  trim_weight_kg numeric(18,3) not null default 0 check (trim_weight_kg >= 0),
  variance_kg numeric(18,3) generated always as (parent_weight_before_kg-parent_weight_after_kg-child_output_weight_kg-trim_weight_kg) stored,
  remarks text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  idempotency_key uuid not null unique,
  unique(operation_id,batch_number),
  check (parent_weight_after_kg < parent_weight_before_kg)
);

alter table public.big_slitting_outputs add column batch_id uuid references public.big_slitting_batches(id) on delete restrict;
alter table public.inventory_coils add column source_batch_id uuid references public.big_slitting_batches(id) on delete restrict;
alter table public.inventory_movements add column batch_id uuid references public.big_slitting_batches(id) on delete restrict;
insert into public.big_slitting_batches(operation_id,batch_number,parent_weight_before_kg,parent_weight_after_kg,child_output_weight_kg,trim_width_mm,trim_weight_kg,remarks,created_by,created_at,idempotency_key)
select id,1,input_weight_kg,0,child_output_weight_kg,trim_width_mm,trim_weight_kg,remarks,created_by,created_at,gen_random_uuid()
from public.big_slitting_operations;
update public.big_slitting_outputs o set batch_id=b.id from public.big_slitting_batches b where b.operation_id=o.operation_id;
alter table public.big_slitting_outputs alter column batch_id set not null;
update public.inventory_coils c set source_batch_id=o.batch_id
from public.big_slitting_outputs o where o.inventory_coil_id=c.id;
update public.inventory_movements m set batch_id=b.id
from public.big_slitting_batches b where m.operation_id=b.operation_id;
create index inventory_coils_source_batch_idx on public.inventory_coils(source_batch_id) where source_batch_id is not null;
create index inventory_movements_batch_idx on public.inventory_movements(batch_id) where batch_id is not null;
update public.big_slitting_operations set
  total_consumed_weight_kg=input_weight_kg,
  total_child_output_weight_kg=child_output_weight_kg,
  total_trim_weight_kg=trim_weight_kg,
  total_variance_kg=variance_kg,
  status='completed', completed_at=created_at;
update public.inventory_coils set remaining_weight_kg=0 where status='consumed';

alter table public.big_slitting_batches enable row level security;
create policy "Authenticated users can view Big Slitting batches" on public.big_slitting_batches for select to authenticated using (true);
revoke all on public.big_slitting_batches from anon,authenticated;
grant select on public.big_slitting_batches to authenticated;

create or replace function public.add_big_slitting_batch(
 p_operation_date date,p_reference text,p_parent_coil_id uuid,
 p_parent_weight_before_kg numeric,p_parent_weight_after_kg numeric,
 p_outputs jsonb,p_trim_width_mm numeric default 0,p_trim_weight_kg numeric default 0,
 p_remarks text default null,p_idempotency_key uuid default gen_random_uuid()
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_parent public.inventory_coils%rowtype; v_operation public.big_slitting_operations%rowtype;
 v_operation_id uuid; v_batch_id uuid; v_existing uuid; v_batch_no integer;
 v_item jsonb; v_coil text; v_width numeric(12,3); v_weight numeric(18,3);
 v_total_width numeric(12,3):=0; v_total_weight numeric(18,3):=0; v_child uuid;
 v_trim_width numeric(12,3):=coalesce(p_trim_width_mm,0); v_trim_weight numeric(18,3):=coalesce(p_trim_weight_kg,0);
 v_consumed numeric(18,3); v_variance numeric(18,3);
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if p_operation_date is null or p_idempotency_key is null then raise exception 'Operation date and idempotency key are required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text,1));
 select operation_id into v_existing from public.big_slitting_batches where idempotency_key=p_idempotency_key;
 if found then return v_existing; end if;
 perform 1 from public.inventory_coils where id=p_parent_coil_id for update;
 select * into v_parent from public.inventory_coils where id=p_parent_coil_id;
 if not found then raise exception 'Parent coil not found'; end if;
 if v_parent.status <> 'available' or v_parent.remaining_weight_kg <= 0 then raise exception 'Parent coil has no remaining material'; end if;
 if p_parent_weight_before_kg is null or p_parent_weight_after_kg is null
   or p_parent_weight_before_kg <> v_parent.remaining_weight_kg then
   raise exception 'Scale before reading must match inventory remaining weight (% kg)',v_parent.remaining_weight_kg;
 end if;
 if p_parent_weight_after_kg < 0 or p_parent_weight_after_kg >= p_parent_weight_before_kg then raise exception 'After reading must be zero or less than before reading'; end if;
 v_consumed:=p_parent_weight_before_kg-p_parent_weight_after_kg;
 if jsonb_typeof(p_outputs)<>'array' or jsonb_array_length(p_outputs)<1 then raise exception 'At least one child coil is required'; end if;
 if v_trim_width<0 or v_trim_weight<0 or ((v_trim_width=0) <> (v_trim_weight=0)) then raise exception 'Trim width and weight must both be zero or both be positive'; end if;
 for v_item in select value from jsonb_array_elements(p_outputs) loop
   v_coil:=nullif(btrim(v_item->>'coil_id'),'');
   if v_coil is null then raise exception 'Every child coil requires an ID'; end if;
   v_width:=(v_item->>'width_mm')::numeric; v_weight:=(v_item->>'weight_kg')::numeric;
   if v_width<=0 or v_weight<=0 then raise exception 'Child width and weight must be positive'; end if;
   v_total_width:=v_total_width+v_width; v_total_weight:=v_total_weight+v_weight;
 end loop;
 if v_total_width+v_trim_width>v_parent.width_mm then raise exception 'Child widths plus trim exceed parent width'; end if;
 if v_total_weight<=0 then raise exception 'Child output weight must be positive'; end if;
 if exists(select 1 from (select lower(btrim(value->>'coil_id')) x from jsonb_array_elements(p_outputs) group by 1 having count(*)>1) d) then raise exception 'Child Coil IDs must be unique'; end if;
 for v_item in select value from jsonb_array_elements(p_outputs) order by lower(btrim(value->>'coil_id')) loop
   v_coil:=btrim(v_item->>'coil_id');
   perform pg_advisory_xact_lock(hashtextextended(lower(v_coil),0));
   if exists(select 1 from public.inventory_coils where lower(btrim(coil_id))=lower(v_coil))
      or exists(select 1 from public.receiving_drafts where lower(btrim(coil_id))=lower(v_coil) and deleted_at is null) then
     raise exception 'Coil ID already exists: %',v_coil;
   end if;
 end loop;
 select * into v_operation from public.big_slitting_operations where parent_coil_id=v_parent.id for update;
 if found then
   if v_operation.status<>'in_progress' then raise exception 'This parent coil operation is already completed'; end if;
   v_operation_id:=v_operation.id;
   select coalesce(max(batch_number),0)+1 into v_batch_no from public.big_slitting_batches where operation_id=v_operation_id;
 else
   insert into public.big_slitting_operations(operation_date,reference,parent_coil_id,input_weight_kg,child_output_weight_kg,trim_width_mm,trim_weight_kg,remarks,idempotency_key,status)
   values(p_operation_date,nullif(btrim(p_reference),''),v_parent.id,v_parent.weight_kg,v_total_weight,v_trim_width,v_trim_weight,nullif(btrim(p_remarks),''),p_idempotency_key,'in_progress')
   returning id into v_operation_id;
   v_batch_no:=1;
 end if;
 insert into public.big_slitting_batches(operation_id,batch_number,parent_weight_before_kg,parent_weight_after_kg,child_output_weight_kg,trim_width_mm,trim_weight_kg,remarks,idempotency_key)
 values(v_operation_id,v_batch_no,p_parent_weight_before_kg,p_parent_weight_after_kg,v_total_weight,v_trim_width,v_trim_weight,nullif(btrim(p_remarks),''),p_idempotency_key)
 returning id into v_batch_id;
 update public.inventory_coils set remaining_weight_kg=p_parent_weight_after_kg,
   status=case when p_parent_weight_after_kg=0 then 'consumed' else 'available' end,
   consumed_at=case when p_parent_weight_after_kg=0 then now() else null end
 where id=v_parent.id;
 insert into public.inventory_movements(movement_type,inventory_coil_id,operation_id,batch_id,quantity_kg)
 values('slitting_consumption',v_parent.id,v_operation_id,v_batch_id,v_consumed);
 for v_item in select value from jsonb_array_elements(p_outputs) loop
   v_coil:=btrim(v_item->>'coil_id'); v_width:=(v_item->>'width_mm')::numeric; v_weight:=(v_item->>'weight_kg')::numeric;
   insert into public.inventory_coils(coil_id,thickness_mm,width_mm,weight_kg,remaining_weight_kg,status,parent_coil_id,root_coil_id,source_operation_id,source_batch_id,received_at)
   values(v_coil,v_parent.thickness_mm,v_width,v_weight,v_weight,'available',v_parent.id,coalesce(v_parent.root_coil_id,v_parent.id),v_operation_id,v_batch_id,now())
   returning id into v_child;
   insert into public.big_slitting_outputs(operation_id,batch_id,inventory_coil_id,coil_id,width_mm,weight_kg)
   values(v_operation_id,v_batch_id,v_child,v_coil,v_width,v_weight);
   insert into public.inventory_movements(movement_type,inventory_coil_id,operation_id,batch_id,quantity_kg)
   values('slitting_output',v_child,v_operation_id,v_batch_id,v_weight);
 end loop;
 v_variance:=v_consumed-v_total_weight-v_trim_weight;
 update public.big_slitting_operations set
   total_consumed_weight_kg=total_consumed_weight_kg+v_consumed,
   total_child_output_weight_kg=total_child_output_weight_kg+v_total_weight,
   total_trim_weight_kg=total_trim_weight_kg+v_trim_weight,
   total_variance_kg=total_variance_kg+v_variance,
   status=case when p_parent_weight_after_kg=0 then 'completed' else 'in_progress' end,
   completed_at=case when p_parent_weight_after_kg=0 then now() else null end
 where id=v_operation_id;
 return v_operation_id;
end; $$;

create or replace function public.complete_big_slitting_operation(p_operation_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 update public.big_slitting_operations set status='completed',completed_at=now()
 where id=p_operation_id and status='in_progress';
 if not found then raise exception 'Operation not found or already completed'; end if;
end; $$;

revoke all on function public.create_big_slitting(date,text,uuid,jsonb,numeric,numeric,text,uuid) from public,anon,authenticated;
revoke all on function public.add_big_slitting_batch(date,text,uuid,numeric,numeric,jsonb,numeric,numeric,text,uuid) from public,anon;
revoke all on function public.complete_big_slitting_operation(uuid) from public,anon;
grant execute on function public.add_big_slitting_batch(date,text,uuid,numeric,numeric,jsonb,numeric,numeric,text,uuid) to authenticated;
grant execute on function public.complete_big_slitting_operation(uuid) to authenticated;


-- Keep receiving compatible with the remaining-weight inventory ledger.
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
  insert into public.inventory_coils(coil_id, thickness_mm, width_mm, weight_kg, remaining_weight_kg, status, source_receiving_draft_id, received_at)
  values(v_draft.coil_id, v_draft.thickness_mm, v_draft.width_mm, v_draft.weight_kg, v_draft.weight_kg, 'available', v_draft.id, v_draft.created_at)
  returning id into v_inventory_id;
  insert into public.inventory_movements(movement_type, inventory_coil_id, quantity_kg)
  values('receipt', v_inventory_id, v_draft.weight_kg);
  return v_inventory_id;
end;
$$;

commit;
