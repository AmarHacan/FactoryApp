begin;

-- Big slitting: no weight check (SLT-003, PROP-047, DEC-073; FR-SLT-032, 034, 036; docs/26 section "No weight check").
-- Owner, 10 Dec 2026: "Remove weight check from big slitting. Over weight or under weight can go through. Weights added
-- on the slitting finshed coils will go for next process."
-- * add_big_slitting_children: no weight limit, over or under. Every save still records the whole coil and completes the
--   operation. The checks for type, ID, width > 0, weight > 0 and unique IDs stay.
-- * No new Tolerance waste rows. Existing ones stay as they are (history).
-- * complete_big_slitting_operation: completes a Not finished operation whatever is left, adds no waste row, and does
--   nothing if already completed.
-- * New completions store completion_tolerance_pct = null: no tolerance applied. Operations completed before this keep
--   their stored % (0 or 1), which is how the app tells them apart (FR-SLT-036: they look as before).
-- * The difference (sum of slit coils and waste - received weight) is derived; no new column.
-- * big_slitting_settings.tolerance_pct stays (history). Small slitting still reads it, unchanged (W7).
-- Signatures and grants are unchanged (L-42): both functions are edited in place from their live definitions, so the
-- access guard (20261129130000) and the delete patches (20261209100000) stay. Each edit must match exactly once.

create function private.tmp_edit(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql set search_path=''
as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
  v_old text := replace(p_old, chr(13), '');
  v_count integer;
begin
  v_count := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  if v_count <> 1 then raise exception 'Edit of %: expected 1 match of "%", found %', p_fn, left(v_old, 60), v_count; end if;
  execute replace(v_def, v_old, replace(p_new, chr(13), ''));
end;
$$;

-- 1. Save: no weight ceiling, no tolerance; always completes with no waste row and no tolerance (FR-SLT-032, 034).
select private.tmp_edit('public.add_big_slitting_children(date,text,uuid,jsonb,text,uuid)',
$old$  if v_total_weight>v_parent.original_weight_kg then
    raise exception 'Total child and waste weight (%) exceeds original parent weight (%)',v_total_weight,v_parent.original_weight_kg;
  end if;
$old$, '');
select private.tmp_edit('public.add_big_slitting_children(date,text,uuid,jsonb,text,uuid)',
$old$  -- Bookkeeping only (DEC-036, FR-SLT-030): every save must finish the coil. The weight left after this save
  -- must be 0 kg or within the tolerance; a save that would leave the coil unfinished is refused.
  v_remaining:=v_parent.original_weight_kg-v_total_weight;
  select tolerance_pct into v_tolerance from public.big_slitting_settings where id;
  v_tolerance:=coalesce(v_tolerance,0);
  if v_remaining>0 and v_remaining*100>v_parent.original_weight_kg*v_tolerance then
    raise exception 'Weight left after this save (% kg) is more than the % percent tolerance. Record the rest to finish this coil',v_remaining,v_tolerance;
  end if;
$old$,
$new$  -- SLT-003 (DEC-073, FR-SLT-032): any total saves, over or under the received weight, and every save completes
  -- the operation (FR-SLT-030 without the weight limit).
$new$);
select private.tmp_edit('public.add_big_slitting_children(date,text,uuid,jsonb,text,uuid)',
$old$  -- Always completes here: the check above refused anything that would leave the coil unfinished.
  perform public.big_slitting_complete_with_tolerance(v_operation_id,v_parent.id,v_parent.coil_code,v_remaining,v_tolerance,p_idempotency_key);
$old$,
$new$  -- Always completes here. Weight left 0 and tolerance null: no Tolerance waste row; the difference stays (FR-SLT-034).
  perform public.big_slitting_complete_with_tolerance(v_operation_id,v_parent.id,v_parent.coil_code,0,null,p_idempotency_key);
$new$);

-- Declarations last: every step is compiled by CREATE OR REPLACE, so uses go before declarations (P-26).
select private.tmp_edit('public.add_big_slitting_children(date,text,uuid,jsonb,text,uuid)',
$old$  v_remaining numeric(18,3);
  v_tolerance numeric(6,3);
$old$, '');

-- 2. Complete a Not finished operation whatever is left, with no waste row (FR-SLT-036, W5).
select private.tmp_edit('public.complete_big_slitting_operation(uuid)',
$old$  select coalesce(sum(weight_kg),0) into v_total from public.big_slitting_children
    where operation_id=p_operation_id and not is_deleted;
  v_remaining:=v_parent.original_weight_kg-v_total;
  select tolerance_pct into v_tolerance from public.big_slitting_settings where id;
  v_tolerance:=coalesce(v_tolerance,0);
  if v_remaining<0 or v_remaining*100>v_parent.original_weight_kg*v_tolerance then
    raise exception 'Cannot complete: % kg left is more than the % percent tolerance',v_remaining,v_tolerance;
  end if;
  perform public.big_slitting_complete_with_tolerance(p_operation_id,v_parent.id,v_parent.coil_code,v_remaining,v_tolerance,null);
$old$,
$new$  -- SLT-003 (DEC-073, FR-SLT-036): whatever is left; the difference stays, no waste row, no tolerance.
  perform public.big_slitting_complete_with_tolerance(p_operation_id,v_parent.id,v_parent.coil_code,0,null,null);
$new$);

-- Declarations last: every step is compiled by CREATE OR REPLACE, so uses go before declarations (P-26).
select private.tmp_edit('public.complete_big_slitting_operation(uuid)',
$old$  v_total numeric(18,3);
  v_remaining numeric(18,3);
  v_tolerance numeric(6,3);
$old$, '');

drop function private.tmp_edit(regprocedure, text, text);

commit;
