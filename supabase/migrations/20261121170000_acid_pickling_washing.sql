begin;

-- Acid pickling / washing (PROP-007 approved 2026-11-21, DEC-031, docs/27).
-- One wash = one tank load of one or more child coils with one start time. Each coil is weighed as it
-- comes out; the wash finishes automatically when the last coil is saved. Coils keep their IDs and their
-- slitting weight is never changed: weights before/after washing live on washing_run_coils.

create table public.washing_runs (
  id uuid primary key default gen_random_uuid(),
  reference text,
  remarks text,
  status text not null default 'in_washing' check (status in ('in_washing','finished')),
  started_at timestamptz not null,
  finished_at timestamptz,
  started_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  idempotency_key uuid not null unique,
  constraint washing_runs_finished_matches_status check ((status = 'finished') = (finished_at is not null)),
  constraint washing_runs_reference_nonblank check (reference is null or length(btrim(reference)) > 0)
);
create index washing_runs_started_idx on public.washing_runs(started_at desc);

create table public.washing_run_coils (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.washing_runs(id) on delete restrict,
  child_id uuid not null references public.big_slitting_children(id) on delete restrict,
  weight_before_kg numeric(18,3) not null check (weight_before_kg > 0),
  weight_after_kg numeric(18,3) check (weight_after_kg > 0),
  out_at timestamptz,
  weighed_by uuid references auth.users(id) on delete restrict,
  weighed_at timestamptz,
  save_idempotency_key uuid,
  constraint washing_run_coils_run_child_unique unique (run_id, child_id),
  constraint washing_run_coils_weighed_together check (
    (weight_after_kg is null and out_at is null and weighed_by is null and weighed_at is null and save_idempotency_key is null)
    or (weight_after_kg is not null and out_at is not null and weighed_by is not null and weighed_at is not null and save_idempotency_key is not null)
  )
);
-- A coil can be in only one unfinished wash (still in the tank).
create unique index washing_run_coils_in_tank_uidx on public.washing_run_coils(child_id) where out_at is null;
create index washing_run_coils_child_history_idx on public.washing_run_coils(child_id, out_at desc);
create index washing_run_coils_run_idx on public.washing_run_coils(run_id);

-- Movement ledger: one 'washing' movement per coil when it is weighed out of the tank.
alter table public.coil_movements add column washing_run_id uuid references public.washing_runs(id) on delete restrict;
alter table public.coil_movements drop constraint coil_movements_movement_type_check;
alter table public.coil_movements add constraint coil_movements_movement_type_check
  check (movement_type in ('receipt','slitting_consumption','slitting_output','washing'));
alter table public.coil_movements drop constraint coil_movements_target_check;
alter table public.coil_movements add constraint coil_movements_target_check check (
  (movement_type in ('receipt','slitting_consumption') and parent_coil_id is not null and child_id is null) or
  (movement_type = 'slitting_output' and child_id is not null and parent_coil_id is null) or
  (movement_type = 'washing' and child_id is not null and parent_coil_id is null and washing_run_id is not null)
);
create index coil_movements_washing_run_idx on public.coil_movements(washing_run_id) where washing_run_id is not null;

-- Start a wash: put one or more available child coils into the tank in one transaction.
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
  v_before numeric(18,3);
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
    -- Weight before washing: the slitting weight, or the weight after the coil's last wash.
    select weight_after_kg into v_before from public.washing_run_coils
      where child_id = v_child_id and out_at is not null
      order by out_at desc, weighed_at desc limit 1;
    insert into public.washing_run_coils(run_id, child_id, weight_before_kg)
    values (v_run_id, v_child_id, coalesce(v_before, v_child.weight_kg));
  end loop;

  return v_run_id;
end;
$$;

-- Save weights for coils that came out of the tank. One or more coils per call; the wash finishes
-- when no coil is left unweighed. A heavier weight after washing is allowed (DEC-031: the app warns).
create or replace function public.save_washing_weights(
  p_run_id uuid,
  p_coils jsonb,
  p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_run public.washing_runs%rowtype;
  v_row public.washing_run_coils%rowtype;
  v_item jsonb;
  v_child_id uuid;
  v_code text;
  v_raw text;
  v_weight numeric(18,3);
  v_out timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;

  select * into v_run from public.washing_runs where id = p_run_id for update;
  if not found then raise exception 'Wash not found'; end if;

  -- A retried request whose coils were already saved returns without changing anything.
  if exists (select 1 from public.washing_run_coils where run_id = p_run_id and save_idempotency_key = p_idempotency_key) then
    return p_run_id;
  end if;

  if v_run.status <> 'in_washing' then raise exception 'This wash is already finished'; end if;
  if p_coils is null or jsonb_typeof(p_coils) <> 'array' or jsonb_array_length(p_coils) < 1 then
    raise exception 'Weigh at least one coil';
  end if;

  for v_item in select value from jsonb_array_elements(p_coils) loop
    v_child_id := (v_item->>'child_id')::uuid;
    select * into v_row from public.washing_run_coils where run_id = p_run_id and child_id = v_child_id for update;
    if not found then raise exception 'Coil is not part of this wash'; end if;
    select child_code into v_code from public.big_slitting_children where id = v_child_id;
    if v_row.out_at is not null then raise exception 'Coil % has already been weighed', v_code; end if;

    v_raw := btrim(v_item->>'weight_after_kg');
    if v_raw is null or v_raw !~ '^[0-9]+(\.[0-9]{1,3})?$' then
      raise exception 'Weight for % must be a number above 0 with at most 3 decimals', v_code;
    end if;
    v_weight := v_raw::numeric;
    if v_weight <= 0 then raise exception 'Weight for % must be above 0', v_code; end if;

    v_out := (v_item->>'out_at')::timestamptz;
    if v_out is null then raise exception 'Out time for % is required', v_code; end if;
    if v_out < v_run.started_at then raise exception 'Out time for % must be after the start time', v_code; end if;
    if v_out > now() + interval '1 minute' then raise exception 'Out time for % cannot be in the future', v_code; end if;

    update public.washing_run_coils
      set weight_after_kg = v_weight, out_at = v_out, weighed_by = auth.uid(), weighed_at = now(),
          save_idempotency_key = p_idempotency_key
      where id = v_row.id;
    insert into public.coil_movements(movement_type, child_id, washing_run_id, quantity_kg, actor_id, occurred_at)
    values ('washing', v_child_id, p_run_id, v_weight, auth.uid(), v_out);
  end loop;

  if not exists (select 1 from public.washing_run_coils where run_id = p_run_id and out_at is null) then
    update public.washing_runs
      set status = 'finished',
          finished_at = (select max(out_at) from public.washing_run_coils where run_id = p_run_id)
      where id = p_run_id;
  end if;

  return p_run_id;
end;
$$;

-- Saved washing records are immutable; nothing can be deleted.
create or replace function public.guard_washing_run()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'Washing records cannot be deleted'; end if;
  if new.id is distinct from old.id
    or new.reference is distinct from old.reference
    or new.remarks is distinct from old.remarks
    or new.started_at is distinct from old.started_at
    or new.started_by is distinct from old.started_by
    or new.created_at is distinct from old.created_at
    or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'Wash details are immutable';
  end if;
  if old.status = 'finished' and (new.status is distinct from old.status or new.finished_at is distinct from old.finished_at) then
    raise exception 'A finished wash cannot be changed';
  end if;
  return new;
end;
$$;
create trigger washing_runs_immutable
before update or delete on public.washing_runs
for each row execute function public.guard_washing_run();

create or replace function public.guard_washing_run_coil()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'Washing records cannot be deleted'; end if;
  if new.id is distinct from old.id
    or new.run_id is distinct from old.run_id
    or new.child_id is distinct from old.child_id
    or new.weight_before_kg is distinct from old.weight_before_kg then
    raise exception 'Washing coil identity and weight before washing are immutable';
  end if;
  if old.out_at is not null and (
    new.weight_after_kg is distinct from old.weight_after_kg
    or new.out_at is distinct from old.out_at
    or new.weighed_by is distinct from old.weighed_by
    or new.weighed_at is distinct from old.weighed_at
    or new.save_idempotency_key is distinct from old.save_idempotency_key) then
    raise exception 'Saved washing weights and times are immutable';
  end if;
  return new;
end;
$$;
create trigger washing_run_coils_immutable
before update or delete on public.washing_run_coils
for each row execute function public.guard_washing_run_coil();

-- RLS: signed-in users can read; all writes go through the functions above.
alter table public.washing_runs enable row level security;
alter table public.washing_run_coils enable row level security;
create policy "Authenticated users can view washing runs" on public.washing_runs for select to authenticated using (true);
create policy "Authenticated users can view washing coils" on public.washing_run_coils for select to authenticated using (true);
revoke all on public.washing_runs, public.washing_run_coils from anon, authenticated;
grant select on public.washing_runs, public.washing_run_coils to authenticated;

revoke all on function public.start_washing(uuid[], timestamptz, text, text, uuid) from public, anon;
grant execute on function public.start_washing(uuid[], timestamptz, text, text, uuid) to authenticated;
revoke all on function public.save_washing_weights(uuid, jsonb, uuid) from public, anon;
grant execute on function public.save_washing_weights(uuid, jsonb, uuid) to authenticated;

commit;
