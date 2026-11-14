begin;

-- Preserve historical before/after readings, but make them optional for new batches.
alter table public.big_slitting_batches
  alter column parent_weight_before_kg drop not null,
  alter column parent_weight_after_kg drop not null;
alter table public.big_slitting_batches
  drop constraint if exists big_slitting_batches_parent_weight_before_kg_check,
  drop constraint if exists big_slitting_batches_parent_weight_after_kg_check,
  drop constraint if exists big_slitting_batches_check;
-- Generated legacy measurement columns naturally remain NULL for batches posted under the new model.

-- A parent is reserved to its one Big Slitting operation until all its original weight
-- has been allocated to child coils. This prevents unrelated operations consuming it.
alter table public.inventory_coils drop constraint if exists inventory_coils_status_check;
alter table public.inventory_coils add constraint inventory_coils_status_check
  check (status in ('available','reserved','consumed'));

-- Remaining weight is always derived from immutable original weight and all child outputs.
update public.inventory_coils c
set remaining_weight_kg = greatest(0, c.weight_kg - coalesce((
  select sum(o.weight_kg) from public.big_slitting_outputs o
  join public.big_slitting_operations op on op.id=o.operation_id
  where op.parent_coil_id=c.id
),0))
where exists(select 1 from public.big_slitting_operations op where op.parent_coil_id=c.id);

update public.inventory_coils c
set status=case when c.remaining_weight_kg=0 then 'consumed' else 'reserved' end,
    consumed_at=case when c.remaining_weight_kg=0 then coalesce(c.consumed_at,now()) else null end
where exists(select 1 from public.big_slitting_operations op where op.parent_coil_id=c.id);

-- Historical operations follow the same derived balance: reopen any formerly completed
-- operation whose child-output total leaves a positive parent balance; keep zero-balance
-- operations completed. Legacy batch readings remain untouched and readable.
update public.big_slitting_operations op
set status=case when c.remaining_weight_kg=0 then 'completed' else 'in_progress' end,
    completed_at=case when c.remaining_weight_kg=0 then coalesce(op.completed_at,now()) else null end
from public.inventory_coils c
where c.id=op.parent_coil_id;

create or replace function public.add_big_slitting_batch(
 p_operation_date date,
 p_reference text,
 p_parent_coil_id uuid,
 p_outputs jsonb,
 p_trim_width_mm numeric default 0,
 p_trim_weight_kg numeric default 0,
 p_remarks text default null,
 p_idempotency_key uuid default gen_random_uuid()
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 v_parent public.inventory_coils%rowtype;
 v_operation public.big_slitting_operations%rowtype;
 v_operation_id uuid; v_batch_id uuid; v_existing uuid; v_batch_no integer;
 v_item jsonb; v_coil text; v_width numeric(12,3); v_weight numeric(18,3);
 v_total_width numeric(12,3):=0; v_batch_weight numeric(18,3):=0;
 v_cumulative_child_weight numeric(18,3):=0; v_remaining numeric(18,3);
 v_child uuid; v_trim_width numeric(12,3):=coalesce(p_trim_width_mm,0);
 v_trim_weight numeric(18,3):=coalesce(p_trim_weight_kg,0);
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if p_operation_date is null or p_idempotency_key is null then raise exception 'Operation date and idempotency key are required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text,1));
 select operation_id into v_existing from public.big_slitting_batches where idempotency_key=p_idempotency_key;
 if found then return v_existing; end if;

 select * into v_parent from public.inventory_coils where id=p_parent_coil_id for update;
 if not found then raise exception 'Parent coil not found'; end if;
 if v_parent.status not in ('available','reserved') then raise exception 'Parent coil is already consumed'; end if;
 if jsonb_typeof(p_outputs)<>'array' or jsonb_array_length(p_outputs)<1 then raise exception 'At least one child coil is required'; end if;
 if v_trim_width<0 or v_trim_weight<0 or ((v_trim_width=0) <> (v_trim_weight=0)) then
   raise exception 'Trim width and weight must both be zero or both be positive';
 end if;

 for v_item in select value from jsonb_array_elements(p_outputs) loop
   v_coil:=nullif(btrim(v_item->>'coil_id'),'');
   if v_coil is null then raise exception 'Every child coil requires an ID'; end if;
   v_width:=(v_item->>'width_mm')::numeric; v_weight:=(v_item->>'weight_kg')::numeric;
   if v_width<=0 or v_weight<=0 then raise exception 'Child width and weight must be positive'; end if;
   v_total_width:=v_total_width+v_width; v_batch_weight:=v_batch_weight+v_weight;
 end loop;
 if v_total_width+v_trim_width>v_parent.width_mm then raise exception 'Child widths plus trim exceed original parent width for this batch'; end if;
 if exists(select 1 from (select lower(btrim(value->>'coil_id')) x from jsonb_array_elements(p_outputs) group by 1 having count(*)>1) d) then
   raise exception 'Child Coil IDs must be unique';
 end if;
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
   values(p_operation_date,nullif(btrim(p_reference),''),v_parent.id,v_parent.weight_kg,v_batch_weight,v_trim_width,v_trim_weight,nullif(btrim(p_remarks),''),p_idempotency_key,'in_progress')
   returning id into v_operation_id;
   v_batch_no:=1;
 end if;

 select coalesce(sum(weight_kg),0)+v_batch_weight into v_cumulative_child_weight
 from public.big_slitting_outputs where operation_id=v_operation_id;
 if v_cumulative_child_weight>v_parent.weight_kg then
   raise exception 'Total child coil weight (%) exceeds original parent weight (%)',v_cumulative_child_weight,v_parent.weight_kg;
 end if;
 v_remaining:=v_parent.weight_kg-v_cumulative_child_weight;

 insert into public.big_slitting_batches(operation_id,batch_number,parent_weight_before_kg,parent_weight_after_kg,child_output_weight_kg,trim_width_mm,trim_weight_kg,remarks,idempotency_key)
 values(v_operation_id,v_batch_no,null,null,v_batch_weight,v_trim_width,v_trim_weight,nullif(btrim(p_remarks),''),p_idempotency_key)
 returning id into v_batch_id;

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

 insert into public.inventory_movements(movement_type,inventory_coil_id,operation_id,batch_id,quantity_kg)
 values('slitting_consumption',v_parent.id,v_operation_id,v_batch_id,v_batch_weight);

 update public.inventory_coils
 set remaining_weight_kg=v_remaining,
     status=case when v_remaining=0 then 'consumed' else 'reserved' end,
     consumed_at=case when v_remaining=0 then now() else null end
 where id=v_parent.id;

 update public.big_slitting_operations set
   child_output_weight_kg=v_cumulative_child_weight,
   total_child_output_weight_kg=v_cumulative_child_weight,
   total_trim_weight_kg=total_trim_weight_kg+v_trim_weight,
   status=case when v_remaining=0 then 'completed' else 'in_progress' end,
   completed_at=case when v_remaining=0 then now() else null end
 where id=v_operation_id;
 return v_operation_id;
end; $$;

-- Remove the old RPC contract; new callers cannot submit parent before/after readings.
drop function if exists public.add_big_slitting_batch(date,text,uuid,numeric,numeric,jsonb,numeric,numeric,text,uuid);
revoke all on function public.add_big_slitting_batch(date,text,uuid,jsonb,numeric,numeric,text,uuid) from public,anon;
grant execute on function public.add_big_slitting_batch(date,text,uuid,jsonb,numeric,numeric,text,uuid) to authenticated;

create or replace function public.complete_big_slitting_operation(p_operation_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_remaining numeric(18,3);
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select remaining_weight_kg into v_remaining
 from public.inventory_coils c
 join public.big_slitting_operations op on op.parent_coil_id=c.id
 where op.id=p_operation_id for update of c;
 if not found then raise exception 'Operation not found'; end if;
 if v_remaining<>0 then raise exception 'Operation cannot be completed while calculated parent weight remains: % kg',v_remaining; end if;
 update public.big_slitting_operations set status='completed',completed_at=coalesce(completed_at,now())
 where id=p_operation_id and status='in_progress';
 if not found and not exists(select 1 from public.big_slitting_operations where id=p_operation_id and status='completed') then
   raise exception 'Operation not found';
 end if;
end; $$;
revoke all on function public.complete_big_slitting_operation(uuid) from public,anon;
grant execute on function public.complete_big_slitting_operation(uuid) to authenticated;

commit;
