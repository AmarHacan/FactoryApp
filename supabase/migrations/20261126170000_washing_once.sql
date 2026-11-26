begin;

-- Acid pickling V2 (FR-WSH-016, DEC-038; approved by the product owner 2026-11-23): a coil is washed only once.
-- Replaces start_washing so that a coil with any washing record (in the tank or already washed) is refused,
-- and the weight before washing is always the slitting weight (FR-WSH-004). Everything else is unchanged.
-- One coil per wash (FR-WSH-018) stays an app-side rule: the function still accepts several coils.
-- No unique index on washing_run_coils(child_id): coils washed twice before this rule stay as recorded.

create or replace function public.start_washing(
  p_child_ids uuid[],
  p_started_at timestamptz,
  p_reference text,
  p_remarks text,
  p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_run_id uuid;
  v_child_id uuid;
  v_child public.big_slitting_children%rowtype;
  v_started timestamptz;
  v_distinct integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;

  -- A retried request returns the wash it already created.
  select id into v_run_id from public.washing_runs where idempotency_key = p_idempotency_key;
  if found then return v_run_id; end if;

  if p_child_ids is null or cardinality(p_child_ids) = 0 then raise exception 'Choose at least one coil'; end if;
  select count(distinct child_id) into v_distinct from unnest(p_child_ids) as chosen(child_id);
  if v_distinct <> cardinality(p_child_ids) then raise exception 'Each coil can be added to a wash only once'; end if;

  v_started := coalesce(p_started_at, now());
  if v_started > now() + interval '1 minute' then raise exception 'Start time cannot be in the future'; end if;

  -- Lock the chosen coils in a stable order so concurrent starts cannot both take the same coil.
  -- The checks below run after the lock, so they see a start committed by a concurrent transaction.
  perform 1 from public.big_slitting_children where id = any(p_child_ids) order by id for update;

  insert into public.washing_runs(reference, remarks, status, started_at, started_by, idempotency_key)
  values (nullif(btrim(p_reference), ''), nullif(btrim(p_remarks), ''), 'in_washing', v_started, auth.uid(), p_idempotency_key)
  returning id into v_run_id;

  foreach v_child_id in array p_child_ids loop
    select * into v_child from public.big_slitting_children where id = v_child_id;
    if not found or v_child.is_deleted then raise exception 'Coil not found'; end if;
    if v_child.child_type <> 'coil' then raise exception 'Waste cannot be washed: %', v_child.child_code; end if;
    if v_child.status <> 'available' then raise exception 'Coil % is not available', v_child.child_code; end if;
    if exists (select 1 from public.washing_run_coils where child_id = v_child_id and out_at is null) then
      raise exception 'Coil % is already in washing', v_child.child_code;
    end if;
    if exists (select 1 from public.washing_run_coils where child_id = v_child_id) then
      raise exception 'Coil % has already been washed', v_child.child_code;
    end if;
    -- Weight before washing is the slitting weight (FR-WSH-004).
    insert into public.washing_run_coils(run_id, child_id, weight_before_kg)
    values (v_run_id, v_child_id, v_child.weight_kg);
  end loop;

  return v_run_id;
end;
$$;

revoke all on function public.start_washing(uuid[], timestamptz, text, text, uuid) from public, anon;
grant execute on function public.start_washing(uuid[], timestamptz, text, text, uuid) to authenticated;

commit;
