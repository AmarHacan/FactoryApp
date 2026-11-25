begin;

-- Big Slitting is bookkeeping only (DEC-036, FR-SLT-030; product owner 2026-11-25:
-- "dont allow save if weight left is greater than tolerance", "there is no state of inprogress",
-- "like a book keeping only").
-- Every save records the whole parent coil and finishes it: the weight left after the save must be 0 kg or
-- within the tolerance (FR-SLT-015), otherwise the save is refused and nothing is written.
-- Operations left in progress before this rule (legacy) can still be finished: a save that finishes them is
-- accepted, and complete_big_slitting_operation() still completes one that is already within the tolerance.
-- Everything else is unchanged from 20261124170000. CREATE OR REPLACE keeps the existing grants.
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
  -- Bookkeeping only (DEC-036, FR-SLT-030): every save must finish the coil. The weight left after this save
  -- must be 0 kg or within the tolerance; a save that would leave the coil unfinished is refused.
  v_remaining:=v_parent.original_weight_kg-v_total_weight;
  select tolerance_pct into v_tolerance from public.big_slitting_settings where id;
  v_tolerance:=coalesce(v_tolerance,0);
  if v_remaining>0 and v_remaining*100>v_parent.original_weight_kg*v_tolerance then
    raise exception 'Weight left after this save (% kg) is more than the % percent tolerance. Record the rest to finish this coil',v_remaining,v_tolerance;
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

  -- Always completes here: the check above refused anything that would leave the coil unfinished.
  perform public.big_slitting_complete_with_tolerance(v_operation_id,v_parent.id,v_parent.coil_code,v_remaining,v_tolerance,p_idempotency_key);
  return v_operation_id;
end;
$$;

commit;
