begin;

-- Cold rolling V2 (PROP-012, DEC-040, docs/28). One rolling = one washed child coil, rolled once, ever.
-- Start records only the time (no target thickness); Finish records the actual thickness (thinner than the
-- thickness in) and the width after rolling. The coil is not weighed: the weight after washing carries forward.
-- The coil keeps its ID and its `available` status; Small slitting will consume it later.

create table public.rolling_runs (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.big_slitting_children(id) on delete restrict,
  thickness_in_mm numeric(12,3) not null check (thickness_in_mm > 0),
  width_in_mm numeric(12,3) not null check (width_in_mm > 0),
  actual_thickness_mm numeric(12,3) check (actual_thickness_mm > 0),
  width_out_mm numeric(12,3) check (width_out_mm > 0),
  status text not null default 'rolling' check (status in ('rolling','finished')),
  started_at timestamptz not null,
  finished_at timestamptz,
  started_by uuid not null references auth.users(id) on delete restrict,
  finished_by uuid references auth.users(id) on delete restrict,
  reference text,
  remarks text,
  idempotency_key uuid not null unique,
  finish_idempotency_key uuid unique,
  created_at timestamptz not null default now(),
  constraint rolling_runs_reference_nonblank check (reference is null or length(btrim(reference)) > 0),
  constraint rolling_runs_finished_together check (
    (status = 'rolling' and finished_at is null and finished_by is null and actual_thickness_mm is null
      and width_out_mm is null and finish_idempotency_key is null)
    or (status = 'finished' and finished_at is not null and finished_by is not null and actual_thickness_mm is not null
      and width_out_mm is not null and finish_idempotency_key is not null)
  ),
  constraint rolling_runs_thinner check (actual_thickness_mm is null or actual_thickness_mm < thickness_in_mm),
  constraint rolling_runs_end_after_start check (finished_at is null or finished_at >= started_at)
);
-- A coil is rolled once, ever (FR-ROL-016).
create unique index rolling_runs_child_uidx on public.rolling_runs(child_id);
create index rolling_runs_started_idx on public.rolling_runs(started_at desc);

-- Movement ledger: one 'rolling' movement per coil when it is finished; quantity = the carried weight.
alter table public.coil_movements add column rolling_run_id uuid references public.rolling_runs(id) on delete restrict;
alter table public.coil_movements drop constraint coil_movements_movement_type_check;
alter table public.coil_movements add constraint coil_movements_movement_type_check
  check (movement_type in ('receipt','slitting_consumption','slitting_output','washing','rolling'));
alter table public.coil_movements drop constraint coil_movements_target_check;
alter table public.coil_movements add constraint coil_movements_target_check check (
  (movement_type in ('receipt','slitting_consumption') and parent_coil_id is not null and child_id is null) or
  (movement_type = 'slitting_output' and child_id is not null and parent_coil_id is null) or
  (movement_type = 'washing' and child_id is not null and parent_coil_id is null and washing_run_id is not null) or
  (movement_type = 'rolling' and child_id is not null and parent_coil_id is null and rolling_run_id is not null)
);
create index coil_movements_rolling_run_idx on public.coil_movements(rolling_run_id) where rolling_run_id is not null;

-- Start rolling one washed coil (FR-ROL-003, 004, 012, 016).
create or replace function public.start_rolling(
  p_child_id uuid,
  p_started_at timestamptz,
  p_reference text,
  p_remarks text,
  p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_run_id uuid;
  v_child public.big_slitting_children%rowtype;
  v_thickness numeric(12,3);
  v_started timestamptz;
  v_open_status text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;

  -- A retried request returns the rolling it already created.
  select id into v_run_id from public.rolling_runs where idempotency_key = p_idempotency_key;
  if found then return v_run_id; end if;

  v_started := coalesce(p_started_at, now());
  if v_started > now() + interval '1 minute' then raise exception 'Start time cannot be in the future'; end if;

  -- Lock the coil so two starts (or a start and a wash) cannot both take it.
  select * into v_child from public.big_slitting_children where id = p_child_id for update;
  if not found or v_child.is_deleted then raise exception 'Coil not found'; end if;
  if v_child.child_type <> 'coil' then raise exception 'Waste cannot be rolled: %', v_child.child_code; end if;
  if v_child.status <> 'available' then raise exception 'Coil % is not available', v_child.child_code; end if;

  select status into v_open_status from public.rolling_runs where child_id = p_child_id;
  if found then
    if v_open_status = 'rolling' then raise exception 'Coil % is already in rolling', v_child.child_code; end if;
    raise exception 'Coil % has already been rolled', v_child.child_code;
  end if;
  if exists (select 1 from public.washing_run_coils where child_id = p_child_id and out_at is null) then
    raise exception 'Coil % is still in washing', v_child.child_code;
  end if;
  if not exists (select 1 from public.washing_run_coils where child_id = p_child_id and out_at is not null) then
    raise exception 'Coil % has not been washed', v_child.child_code;
  end if;

  -- Thickness in is the parent's thickness; width in is the slitting width (FR-ROL-004).
  select p.thickness_mm into v_thickness
    from public.big_slitting_operations o
    join public.parent_coils p on p.id = o.parent_coil_id
    where o.id = v_child.operation_id;
  if v_thickness is null or v_child.width_mm is null then
    raise exception 'Coil % has no thickness or width to roll from', v_child.child_code;
  end if;

  insert into public.rolling_runs(child_id, thickness_in_mm, width_in_mm, status, started_at, started_by, reference, remarks, idempotency_key)
  values (p_child_id, v_thickness, v_child.width_mm, 'rolling', v_started, auth.uid(),
    nullif(btrim(p_reference), ''), nullif(btrim(p_remarks), ''), p_idempotency_key)
  returning id into v_run_id;
  return v_run_id;
end;
$$;

-- Finish a rolling with the measured values (FR-ROL-006, 008, 010, 012, 013).
create or replace function public.finish_rolling(
  p_run_id uuid,
  p_finished_at timestamptz,
  p_actual_thickness_mm numeric,
  p_width_mm numeric,
  p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_run public.rolling_runs%rowtype;
  v_code text;
  v_weight numeric(18,3);
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;

  select * into v_run from public.rolling_runs where id = p_run_id for update;
  if not found then raise exception 'Rolling not found'; end if;
  -- A retried request returns without changing anything.
  if v_run.finish_idempotency_key = p_idempotency_key then return p_run_id; end if;
  if v_run.status <> 'rolling' then raise exception 'This rolling is already finished'; end if;

  select child_code into v_code from public.big_slitting_children where id = v_run.child_id;

  if p_finished_at is null then raise exception 'End time is required'; end if;
  if p_finished_at < v_run.started_at then raise exception 'End time must be after the start time'; end if;
  if p_finished_at > now() + interval '1 minute' then raise exception 'End time cannot be in the future'; end if;

  if p_actual_thickness_mm is null or p_actual_thickness_mm <= 0 or p_actual_thickness_mm <> round(p_actual_thickness_mm, 3) then
    raise exception 'Actual thickness must be a number above 0 with at most 3 decimals';
  end if;
  if p_actual_thickness_mm >= v_run.thickness_in_mm then
    raise exception 'Actual thickness must be thinner than % mm', trim_scale(v_run.thickness_in_mm);
  end if;
  if p_width_mm is null or p_width_mm <= 0 or p_width_mm <> round(p_width_mm, 3) then
    raise exception 'Width must be a number above 0 with at most 3 decimals';
  end if;

  -- The coil is not weighed at rolling: the weight after its wash carries forward (FR-ROL-013).
  select weight_after_kg into v_weight from public.washing_run_coils
    where child_id = v_run.child_id and out_at is not null
    order by out_at desc, weighed_at desc limit 1;
  if v_weight is null then raise exception 'Coil % has no weight after washing', v_code; end if;

  update public.rolling_runs
    set status = 'finished', finished_at = p_finished_at, finished_by = auth.uid(),
        actual_thickness_mm = p_actual_thickness_mm, width_out_mm = p_width_mm,
        finish_idempotency_key = p_idempotency_key
    where id = p_run_id;
  insert into public.coil_movements(movement_type, child_id, rolling_run_id, quantity_kg, actor_id, occurred_at)
  values ('rolling', v_run.child_id, p_run_id, v_weight, auth.uid(), p_finished_at);
  return p_run_id;
end;
$$;

-- Rolling records are immutable once finished and can never be deleted (FR-ROL-012).
create or replace function public.guard_rolling_run()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'Rolling records cannot be deleted'; end if;
  if new.id is distinct from old.id
    or new.child_id is distinct from old.child_id
    or new.thickness_in_mm is distinct from old.thickness_in_mm
    or new.width_in_mm is distinct from old.width_in_mm
    or new.started_at is distinct from old.started_at
    or new.started_by is distinct from old.started_by
    or new.reference is distinct from old.reference
    or new.remarks is distinct from old.remarks
    or new.idempotency_key is distinct from old.idempotency_key
    or new.created_at is distinct from old.created_at then
    raise exception 'Rolling start details are immutable';
  end if;
  if old.status = 'finished' and (
    new.status is distinct from old.status
    or new.finished_at is distinct from old.finished_at
    or new.finished_by is distinct from old.finished_by
    or new.actual_thickness_mm is distinct from old.actual_thickness_mm
    or new.width_out_mm is distinct from old.width_out_mm
    or new.finish_idempotency_key is distinct from old.finish_idempotency_key) then
    raise exception 'A finished rolling cannot be changed';
  end if;
  return new;
end;
$$;
create trigger rolling_runs_immutable
before update or delete on public.rolling_runs
for each row execute function public.guard_rolling_run();

-- RLS: signed-in users can read; all writes go through the functions above.
alter table public.rolling_runs enable row level security;
create policy "Authenticated users can view rolling runs" on public.rolling_runs for select to authenticated using (true);
revoke all on public.rolling_runs from anon, authenticated;
grant select on public.rolling_runs to authenticated;

revoke all on function public.start_rolling(uuid, timestamptz, text, text, uuid) from public, anon;
grant execute on function public.start_rolling(uuid, timestamptz, text, text, uuid) to authenticated;
revoke all on function public.finish_rolling(uuid, timestamptz, numeric, numeric, uuid) from public, anon;
grant execute on function public.finish_rolling(uuid, timestamptz, numeric, numeric, uuid) to authenticated;

commit;
