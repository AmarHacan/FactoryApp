begin;

-- Pipe making V2 (PROP-014, DEC-044; User Flow Design/23-11-2026-V2/pipe-making-frd.md). Each machine runs one
-- day-long process: Load strip starts it and adds Small slitting strips; every bundle (pipes, weight) is saved to
-- pipe inventory at once with ID DDMMYY-n (factory date, Asia/Karachi), taking its weight from the loaded strips in
-- load order; End & complete records waste and rejects, and weight left on a strip stays loaded on the machine
-- (carry-over) for its next process. The DGM sets one mold and one gauge per machine and assigns operators; the
-- admin keeps machines, molds and gauges. Every write goes through a function below; tables are read-only to
-- clients and guarded against direct changes.

-- 0. Factory time, roles, write guard --------------------------------------------------------------------------
-- Factory time zone (owner, 2026-11-28: "Asia/Karachi (PKT)"): the one constant for bundle-ID dates and "today".
create or replace function public.pipe_factory_date(p_at timestamptz default now())
returns date language sql immutable set search_path=''
as $$ select (p_at at time zone 'Asia/Karachi')::date $$;
grant execute on function public.pipe_factory_date(timestamptz) to authenticated;

-- Role lists until a roles migration exists (FRD §5). Seeded empty; the owner provides the users before PIP-014.
create table private.pipe_admins (user_id uuid primary key references auth.users(id) on delete cascade, added_at timestamptz not null default now());
create table private.pipe_dgms (user_id uuid primary key references auth.users(id) on delete cascade, added_at timestamptz not null default now());
revoke all on private.pipe_admins, private.pipe_dgms from public, anon, authenticated;

-- Every pipe function sets this transaction-local flag while it writes and clears it before returning; the guard
-- triggers refuse any other change (clients have no write grants; this also stops dashboard or service edits).
create or replace function private.pipe_write(p_on boolean)
returns void language sql set search_path=''
as $$ select set_config('factoryapp.pipe_write', case when p_on then 'on' else 'off' end, true) $$;

create or replace function private.pipe_guard()
returns trigger language plpgsql set search_path=''
as $$
begin
  -- Current-state rows (assignments, a bundle's share of a strip) may be removed by their functions; nothing else.
  if tg_op = 'DELETE' and tg_table_name not in ('pipe_machine_operators','pipe_bundle_allocations') then
    raise exception 'Pipe making records cannot be deleted';
  end if;
  if coalesce(current_setting('factoryapp.pipe_write', true), 'off') <> 'on' then
    raise exception 'Pipe making records change only through their functions';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- 1. Settings: molds, gauges, machines, operators -----------------------------------------------------------------
create table public.pipe_molds (
  id uuid primary key default gen_random_uuid(),
  code text not null check (length(btrim(code)) between 1 and 20),
  width_mm numeric(10,2) check (width_mm > 0),
  length_mm numeric(10,2) check (length_mm > 0),
  strip_width_mm numeric(10,2) not null check (strip_width_mm > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete restrict,
  constraint pipe_molds_length_needs_width check (length_mm is null or width_mm is not null)
);
create unique index pipe_molds_code_ci_uidx on public.pipe_molds(lower(btrim(code)));

create table public.pipe_gauges (
  id uuid primary key default gen_random_uuid(),
  mold_id uuid not null references public.pipe_molds(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 10),
  thickness_from_mm numeric(6,2) not null check (thickness_from_mm > 0),
  thickness_to_mm numeric(6,2) not null check (thickness_to_mm > 0),
  std_weight_per_pipe_kg numeric(18,3) check (std_weight_per_pipe_kg > 0),
  std_weight_min_kg numeric(18,3) check (std_weight_min_kg > 0),
  std_weight_max_kg numeric(18,3) check (std_weight_max_kg > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete restrict,
  constraint pipe_gauges_range check (thickness_from_mm <= thickness_to_mm),
  -- Tolerance only with a standard weight; lower ≤ standard ≤ upper (FR-PIP-034).
  constraint pipe_gauges_tolerance check (
    (std_weight_per_pipe_kg is not null or (std_weight_min_kg is null and std_weight_max_kg is null))
    and (std_weight_min_kg is null or std_weight_min_kg <= std_weight_per_pipe_kg)
    and (std_weight_max_kg is null or std_weight_max_kg >= std_weight_per_pipe_kg))
);
create unique index pipe_gauges_name_ci_uidx on public.pipe_gauges(mold_id, lower(btrim(name)));

create table public.pipe_machines (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 10),
  note text check (note is null or length(note) <= 60),
  mold_id uuid references public.pipe_molds(id) on delete restrict,
  gauge_id uuid references public.pipe_gauges(id) on delete restrict,
  setup_at timestamptz,
  setup_by uuid references auth.users(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete restrict,
  constraint pipe_machines_gauge_needs_mold check (gauge_id is null or mold_id is not null)
);
create unique index pipe_machines_name_ci_uidx on public.pipe_machines(lower(btrim(name)));

create table public.pipe_machine_mold_log (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.pipe_machines(id) on delete restrict,
  old_mold_id uuid references public.pipe_molds(id) on delete restrict,
  new_mold_id uuid references public.pipe_molds(id) on delete restrict,
  old_gauge_id uuid references public.pipe_gauges(id) on delete restrict,
  new_gauge_id uuid references public.pipe_gauges(id) on delete restrict,
  changed_at timestamptz not null default now(),
  changed_by uuid not null references auth.users(id) on delete restrict
);

-- An operator may have several machines; a machine several operators (FR-PIP-023).
create table public.pipe_machine_operators (
  user_id uuid not null references auth.users(id) on delete cascade,
  machine_id uuid not null references public.pipe_machines(id) on delete restrict,
  assigned_at timestamptz not null default now(),
  assigned_by uuid not null references auth.users(id) on delete restrict,
  primary key (user_id, machine_id)
);
create index pipe_machine_operators_machine_idx on public.pipe_machine_operators(machine_id);

-- Assignment history: from_machine_id is set on unassign, to_machine_id on assign.
create table public.pipe_machine_operator_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  from_machine_id uuid references public.pipe_machines(id) on delete restrict,
  to_machine_id uuid references public.pipe_machines(id) on delete restrict,
  at timestamptz not null default now(),
  by uuid not null references auth.users(id) on delete restrict,
  constraint pipe_machine_operator_log_one_side check ((from_machine_id is null) <> (to_machine_id is null))
);

-- Who changed machines, molds and gauges, and when (FR-PIP-040).
create table public.pipe_settings_log (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('machine','mold','gauge')),
  entity_id uuid not null,
  action text not null check (action in ('created','updated')),
  data jsonb not null,
  at timestamptz not null default now(),
  by uuid not null references auth.users(id) on delete restrict
);
create index pipe_settings_log_entity_idx on public.pipe_settings_log(entity, entity_id, at desc);

-- Seed machines M1–M5 (owner, 2026-11-28): active, no mold or gauge.
insert into public.pipe_machines(name) values ('M1'),('M2'),('M3'),('M4'),('M5');

-- 2. Strips: weight left and the in_process status (FRD §5 "Strip weight") ----------------------------------------
alter table public.small_slitting_outputs add column remaining_kg numeric(18,3);
-- Consumed strips have nothing left (none exist before Pipe making, but the constraint below requires it).
update public.small_slitting_outputs set remaining_kg = case when status = 'consumed' then 0 else weight_kg end where output_type = 'strip';
alter table public.small_slitting_outputs drop constraint small_slitting_outputs_status;
alter table public.small_slitting_outputs add constraint small_slitting_outputs_status check (
  (output_type = 'strip' and status in ('available','in_process','consumed')) or (output_type = 'waste' and status = 'recorded'));
alter table public.small_slitting_outputs add constraint small_slitting_outputs_remaining check (
  (output_type = 'waste' and remaining_kg is null) or
  (output_type = 'strip' and remaining_kg is not null and remaining_kg >= 0 and remaining_kg <= weight_kg
    and (status <> 'consumed' or remaining_kg = 0) and (status <> 'available' or remaining_kg > 0)));

-- New strips start with their full weight left (add_small_slitting_outputs does not set it).
create or replace function public.small_slitting_output_set_remaining()
returns trigger language plpgsql set search_path=''
as $$
begin
  new.remaining_kg := case when new.output_type = 'strip' then new.weight_kg end;
  return new;
end;
$$;
create trigger small_slitting_outputs_set_remaining
before insert on public.small_slitting_outputs
for each row execute function public.small_slitting_output_set_remaining();

-- Outputs stay fixed once saved. Pipe making may change only a strip's status and weight left:
-- available ↔ in_process (load, remove, cancel), in_process ↔ consumed (used up; a correction gives weight back).
create or replace function public.guard_small_slitting_output()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'Small slitting records cannot be deleted'; end if;
  if new.id is distinct from old.id or new.operation_id is distinct from old.operation_id
    or new.code is distinct from old.code or new.output_type is distinct from old.output_type
    or new.width_mm is distinct from old.width_mm or new.thickness_mm is distinct from old.thickness_mm
    or new.weight_kg is distinct from old.weight_kg or new.is_tolerance_waste is distinct from old.is_tolerance_waste
    or new.weight_source is distinct from old.weight_source or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at then
    raise exception 'Saved strip and waste records are immutable';
  end if;
  if (new.status is distinct from old.status or new.remaining_kg is distinct from old.remaining_kg)
    and coalesce(current_setting('factoryapp.pipe_write', true), 'off') <> 'on' then
    raise exception 'A strip''s status and weight left change only through Pipe making';
  end if;
  if new.status is distinct from old.status and not (old.output_type = 'strip' and (
      (old.status = 'available' and new.status = 'in_process') or (old.status = 'in_process' and new.status in ('available','consumed'))
      or (old.status = 'consumed' and new.status = 'in_process'))) then
    raise exception 'A strip cannot go from % to %', old.status, new.status;
  end if;
  return new;
end;
$$;

-- 3. Processes, loaded strips, bundles ---------------------------------------------------------------------------
create table public.pipe_runs (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.pipe_machines(id) on delete restrict,
  -- Copies at start, so later edits change only future processes (FR-PIP-032).
  mold_id uuid not null references public.pipe_molds(id) on delete restrict,
  mold_code text not null,
  mold_width_mm numeric(10,2),
  mold_length_mm numeric(10,2),
  mold_strip_width_mm numeric(10,2) not null,
  gauge_id uuid references public.pipe_gauges(id) on delete restrict,
  gauge_name text,
  gauge_from_mm numeric(6,2),
  gauge_to_mm numeric(6,2),
  std_weight_per_pipe_kg numeric(18,3),
  std_weight_min_kg numeric(18,3),
  std_weight_max_kg numeric(18,3),
  status text not null default 'in_process' check (status in ('in_process','finished','cancelled')),
  started_at timestamptz not null default now(),
  started_by uuid not null references auth.users(id) on delete restrict,
  start_idempotency_key uuid unique,
  finished_at timestamptz,
  finished_by uuid references auth.users(id) on delete restrict,
  finish_idempotency_key uuid unique,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete restrict,
  rejected_qty integer not null default 0 check (rejected_qty >= 0),
  rejection_reason text check (rejection_reason in ('dent','weld','size','other')),
  rejection_note text check (rejection_note is null or length(rejection_note) between 1 and 200),
  waste_weight_kg numeric(18,3) check (waste_weight_kg >= 0),
  reference text check (reference is null or length(btrim(reference)) > 0),
  remarks text,
  -- One reason iff pipes were rejected; Other needs a note (FR-PIP-011).
  constraint pipe_runs_rejection check (
    (rejected_qty = 0 and rejection_reason is null and rejection_note is null) or
    (rejected_qty > 0 and rejection_reason is not null and (rejection_reason <> 'other' or rejection_note is not null))),
  constraint pipe_runs_status_fields check (
    (status = 'in_process' and finished_at is null and cancelled_at is null and waste_weight_kg is null) or
    (status = 'finished' and finished_at is not null and finished_by is not null and waste_weight_kg is not null and cancelled_at is null) or
    (status = 'cancelled' and cancelled_at is not null and cancelled_by is not null and finished_at is null and waste_weight_kg is null))
);
-- One running process per machine (FR-PIP-005).
create unique index pipe_runs_one_running_uidx on public.pipe_runs(machine_id) where status = 'in_process';
create index pipe_runs_machine_idx on public.pipe_runs(machine_id, started_at desc);

create table public.pipe_run_strips (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipe_runs(id) on delete restrict,
  strip_id uuid not null references public.small_slitting_outputs(id) on delete restrict,
  seq integer not null check (seq > 0),
  strip_code text not null,
  strip_thickness_mm numeric(12,3) not null,
  strip_width_mm numeric(12,3) not null,
  strip_weight_kg numeric(18,3) not null,
  -- Weight left on the strip when it entered this process; what bundles and waste then took from it.
  start_kg numeric(18,3) not null check (start_kg > 0),
  used_kg numeric(18,3) not null default 0 check (used_kg >= 0),
  waste_kg numeric(18,3) not null default 0 check (waste_kg >= 0),
  carried_over boolean not null default false,
  -- Bundles in the process when the strip was loaded: it can be removed only while that is still the count.
  bundles_at_load integer not null default 0 check (bundles_at_load >= 0),
  loaded_at timestamptz not null default now(),
  loaded_by uuid not null references auth.users(id) on delete restrict,
  load_idempotency_key uuid unique,
  removed_at timestamptz,
  removed_by uuid references auth.users(id) on delete restrict,
  -- Set when the process finishes or is cancelled.
  closed_at timestamptz,
  constraint pipe_run_strips_balance check (used_kg + waste_kg <= start_kg),
  constraint pipe_run_strips_removed check ((removed_at is null) = (removed_by is null) and (removed_at is null or (used_kg = 0 and waste_kg = 0))),
  unique (run_id, seq)
);
-- A strip is open in at most one process at a time.
create unique index pipe_run_strips_open_uidx on public.pipe_run_strips(strip_id) where removed_at is null and closed_at is null;
create index pipe_run_strips_run_idx on public.pipe_run_strips(run_id, seq);

-- Weight left on a strip when its process completed stays loaded on that machine (FR-PIP-029).
create table public.pipe_machine_carryover (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.pipe_machines(id) on delete restrict,
  strip_id uuid not null references public.small_slitting_outputs(id) on delete restrict,
  remaining_kg numeric(18,3) not null check (remaining_kg > 0),
  from_run_id uuid not null references public.pipe_runs(id) on delete restrict,
  created_at timestamptz not null default now(),
  picked_up_run_id uuid references public.pipe_runs(id) on delete restrict,
  picked_up_at timestamptz,
  constraint pipe_machine_carryover_pickup check ((picked_up_run_id is null) = (picked_up_at is null))
);
create unique index pipe_machine_carryover_open_uidx on public.pipe_machine_carryover(strip_id) where picked_up_at is null;
create index pipe_machine_carryover_machine_idx on public.pipe_machine_carryover(machine_id) where picked_up_at is null;

create table public.pipe_bundle_day_counters (
  day date primary key,
  last_no integer not null check (last_no > 0)
);

create table public.pipe_bundles (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipe_runs(id) on delete restrict,
  bundle_code text not null unique,
  bundle_day date not null,
  bundle_no integer not null check (bundle_no > 0),
  pipes_qty integer not null check (pipes_qty > 0),
  weight_kg numeric(18,3) not null check (weight_kg > 0),
  per_pipe_kg numeric(18,3) generated always as (round(weight_kg / pipes_qty, 3)) stored,
  tolerance_state text check (tolerance_state in ('within','below','above')),
  corrected boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  idempotency_key uuid not null unique,
  unique (bundle_day, bundle_no)
);
create index pipe_bundles_run_idx on public.pipe_bundles(run_id);
create index pipe_bundles_created_idx on public.pipe_bundles(created_at desc);

-- What each bundle holds of each strip now (bundle → strip genealogy; dev Q4). Written by add_pipe_bundle and changed
-- by correct_pipe_bundle; a share corrected down to 0 is removed (its history is in the corrections and movements).
create table public.pipe_bundle_allocations (
  bundle_id uuid not null references public.pipe_bundles(id) on delete restrict,
  run_strip_id uuid not null references public.pipe_run_strips(id) on delete restrict,
  kg numeric(18,3) not null check (kg > 0),
  primary key (bundle_id, run_strip_id)
);
create index pipe_bundle_allocations_run_strip_idx on public.pipe_bundle_allocations(run_strip_id);

create table public.pipe_bundle_corrections (
  id uuid primary key default gen_random_uuid(),
  bundle_id uuid not null references public.pipe_bundles(id) on delete restrict,
  old_pipes_qty integer not null,
  new_pipes_qty integer not null check (new_pipes_qty > 0),
  old_weight_kg numeric(18,3) not null,
  new_weight_kg numeric(18,3) not null check (new_weight_kg > 0),
  -- Where the weight difference was booked: the running process's weight left, or the completed process's waste.
  booked_to text not null check (booked_to in ('left_in_process','waste')),
  reason text not null check (length(btrim(reason)) between 1 and 200),
  corrected_at timestamptz not null default now(),
  corrected_by uuid not null references auth.users(id) on delete restrict,
  idempotency_key uuid not null unique,
  constraint pipe_bundle_corrections_changed check (old_pipes_qty <> new_pipes_qty or old_weight_kg <> new_weight_kg)
);
create index pipe_bundle_corrections_bundle_idx on public.pipe_bundle_corrections(bundle_id, corrected_at desc);

-- 4. Movement ledger (dev Q6) --------------------------------------------------------------------------------------
-- quantity_kg stays > 0; the type carries the direction. For a strip:
--   pipe_making                 kg a bundle took from the strip (pipe_bundle_id set)
--   pipe_making_waste           kg booked as waste from the strip at completion
--   pipe_making_correction_in   kg a correction gave back to the strip, from a bundle (pipe_bundle_id set) or from waste
--   pipe_making_correction_out  kg a correction took from the strip, into a bundle (pipe_bundle_id set) or into waste
-- so weight − making − waste − correction_out + correction_in = weight left.
alter table public.coil_movements add column pipe_run_id uuid references public.pipe_runs(id) on delete restrict;
alter table public.coil_movements add column pipe_bundle_id uuid references public.pipe_bundles(id) on delete restrict;
alter table public.coil_movements add column pipe_bundle_correction_id uuid references public.pipe_bundle_corrections(id) on delete restrict;
alter table public.coil_movements drop constraint coil_movements_movement_type_check;
alter table public.coil_movements add constraint coil_movements_movement_type_check
  check (movement_type in ('receipt','slitting_consumption','slitting_output','washing','rolling',
    'small_slitting_consumption','small_slitting_output','pipe_making','pipe_making_waste',
    'pipe_making_correction_in','pipe_making_correction_out'));
alter table public.coil_movements drop constraint coil_movements_target_check;
alter table public.coil_movements add constraint coil_movements_target_check check (
  (movement_type in ('receipt','slitting_consumption') and parent_coil_id is not null and child_id is null) or
  (movement_type = 'slitting_output' and child_id is not null and parent_coil_id is null) or
  (movement_type = 'washing' and child_id is not null and parent_coil_id is null and washing_run_id is not null) or
  (movement_type = 'rolling' and child_id is not null and parent_coil_id is null and rolling_run_id is not null) or
  (movement_type = 'small_slitting_consumption' and child_id is not null and parent_coil_id is null and small_slitting_operation_id is not null) or
  (movement_type = 'small_slitting_output' and small_slitting_output_id is not null and child_id is null and parent_coil_id is null
    and small_slitting_operation_id is not null) or
  (movement_type = 'pipe_making' and small_slitting_output_id is not null and pipe_run_id is not null and pipe_bundle_id is not null
    and pipe_bundle_correction_id is null and child_id is null and parent_coil_id is null) or
  (movement_type = 'pipe_making_waste' and small_slitting_output_id is not null and pipe_run_id is not null
    and pipe_bundle_correction_id is null and child_id is null and parent_coil_id is null) or
  (movement_type in ('pipe_making_correction_in','pipe_making_correction_out') and small_slitting_output_id is not null
    and pipe_run_id is not null and pipe_bundle_correction_id is not null and child_id is null and parent_coil_id is null)
);
create index coil_movements_pipe_run_idx on public.coil_movements(pipe_run_id) where pipe_run_id is not null;
create index coil_movements_pipe_bundle_idx on public.coil_movements(pipe_bundle_id) where pipe_bundle_id is not null;
create index coil_movements_pipe_correction_idx on public.coil_movements(pipe_bundle_correction_id) where pipe_bundle_correction_id is not null;

-- 5. Helpers -------------------------------------------------------------------------------------------------------
-- 'admin', 'dgm', 'operator' (has a machine) or 'viewer' (neither list, no machine: read-only).
create or replace function private.pipe_role(p_user uuid)
returns text language sql stable security definer set search_path=''
as $$
  select case
    when exists(select 1 from private.pipe_admins where user_id = p_user) then 'admin'
    when exists(select 1 from private.pipe_dgms where user_id = p_user) then 'dgm'
    when exists(select 1 from public.pipe_machine_operators where user_id = p_user) then 'operator'
    else 'viewer' end
$$;

-- Caller rule (FR-PIP-018, 020): an admin or DGM, or an operator assigned to the machine.
create or replace function private.pipe_require_operate(p_machine_id uuid)
returns void language plpgsql stable security definer set search_path=''
as $$
declare v_name text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if private.pipe_role(auth.uid()) in ('admin','dgm') then return; end if;
  if exists(select 1 from public.pipe_machine_operators where user_id = auth.uid() and machine_id = p_machine_id) then return; end if;
  select name into v_name from public.pipe_machines where id = p_machine_id;
  raise exception 'You aren''t assigned to %', coalesce(v_name, 'this machine');
end;
$$;

create or replace function private.pipe_require_role(p_roles text[])
returns void language plpgsql stable security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not (private.pipe_role(auth.uid()) = any(p_roles)) then
    raise exception 'Only % can do this', array_to_string(p_roles, ' or ');
  end if;
end;
$$;

-- kg with at most 3 decimals; mm with at most 2.
create or replace function private.pipe_check_scale(p_value numeric, p_decimals integer, p_label text)
returns void language plpgsql immutable set search_path=''
as $$
begin
  if p_value is not null and p_value <> round(p_value, p_decimals) then
    raise exception '% allows at most % decimals', p_label, p_decimals;
  end if;
end;
$$;

-- Weight per pipe against the process's copied gauge tolerance (FR-PIP-007); null without a standard weight.
create or replace function private.pipe_tolerance_state(p_run public.pipe_runs, p_pipes integer, p_weight numeric)
returns text language plpgsql immutable set search_path=''
as $$
declare v_per numeric := round(p_weight / p_pipes, 3);
begin
  if p_run.std_weight_per_pipe_kg is null then return null; end if;
  if p_run.std_weight_min_kg is not null and v_per < p_run.std_weight_min_kg then return 'below'; end if;
  if p_run.std_weight_max_kg is not null and v_per > p_run.std_weight_max_kg then return 'above'; end if;
  return 'within';
end;
$$;

-- Starts a process on a locked machine, copying its mold and gauge; carried-over strips come first (seq 1…).
create or replace function private.pipe_start_run(p_machine public.pipe_machines, p_key uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
  v_run_id uuid;
  v_carry record;
  v_seq integer := 0;
  v_strip public.small_slitting_outputs%rowtype;
begin
  select * into v_mold from public.pipe_molds where id = p_machine.mold_id;
  if p_machine.gauge_id is not null then select * into v_gauge from public.pipe_gauges where id = p_machine.gauge_id; end if;
  insert into public.pipe_runs(machine_id, mold_id, mold_code, mold_width_mm, mold_length_mm, mold_strip_width_mm,
    gauge_id, gauge_name, gauge_from_mm, gauge_to_mm, std_weight_per_pipe_kg, std_weight_min_kg, std_weight_max_kg,
    started_by, start_idempotency_key)
  values (p_machine.id, v_mold.id, v_mold.code, v_mold.width_mm, v_mold.length_mm, v_mold.strip_width_mm,
    v_gauge.id, v_gauge.name, v_gauge.thickness_from_mm, v_gauge.thickness_to_mm,
    v_gauge.std_weight_per_pipe_kg, v_gauge.std_weight_min_kg, v_gauge.std_weight_max_kg, auth.uid(), p_key)
  returning id into v_run_id;
  for v_carry in
    select c.* from public.pipe_machine_carryover c where c.machine_id = p_machine.id and c.picked_up_at is null
    order by c.created_at, c.id for update
  loop
    select * into v_strip from public.small_slitting_outputs where id = v_carry.strip_id for update;
    v_seq := v_seq + 1;
    insert into public.pipe_run_strips(run_id, strip_id, seq, strip_code, strip_thickness_mm, strip_width_mm, strip_weight_kg,
      start_kg, carried_over, loaded_by)
    values (v_run_id, v_strip.id, v_seq, v_strip.code, v_strip.thickness_mm, v_strip.width_mm, v_strip.weight_kg,
      v_strip.remaining_kg, true, auth.uid());
    update public.pipe_machine_carryover set picked_up_run_id = v_run_id, picked_up_at = now() where id = v_carry.id;
  end loop;
  return v_run_id;
end;
$$;

-- Adds p_kg to a bundle's share of a strip (allocations hold the current share, kg > 0).
create or replace function private.pipe_add_share(p_bundle_id uuid, p_run_strip_id uuid, p_kg numeric)
returns void language sql security definer set search_path=''
as $$
  insert into public.pipe_bundle_allocations(bundle_id, run_strip_id, kg) values (p_bundle_id, p_run_strip_id, p_kg)
  on conflict (bundle_id, run_strip_id) do update set kg = public.pipe_bundle_allocations.kg + excluded.kg
$$;

-- Takes p_kg off a bundle's share of a strip, removing the share at 0.
create or replace function private.pipe_take_share(p_bundle_id uuid, p_run_strip_id uuid, p_kg numeric)
returns void language plpgsql security definer set search_path=''
as $$
begin
  update public.pipe_bundle_allocations set kg = kg - p_kg where bundle_id = p_bundle_id and run_strip_id = p_run_strip_id and kg > p_kg;
  if not found then
    delete from public.pipe_bundle_allocations where bundle_id = p_bundle_id and run_strip_id = p_run_strip_id and kg = p_kg;
    if not found then raise exception 'Bundle share is smaller than %', p_kg; end if;
  end if;
end;
$$;

-- Moves p_kg of a bundle onto the process's open strips in load order (FR-PIP-028); p_correction_id set when a
-- correction makes the bundle heavier. Caller has checked p_kg ≤ left.
create or replace function private.pipe_allocate(p_run_id uuid, p_bundle_id uuid, p_kg numeric, p_correction_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_rs record;
  v_take numeric(18,3);
  v_rest numeric(18,3) := p_kg;
begin
  for v_rs in
    select rs.* from public.pipe_run_strips rs
    where rs.run_id = p_run_id and rs.removed_at is null and rs.closed_at is null and rs.start_kg - rs.used_kg - rs.waste_kg > 0
    order by rs.seq for update
  loop
    exit when v_rest <= 0;
    v_take := least(v_rest, v_rs.start_kg - v_rs.used_kg - v_rs.waste_kg);
    update public.pipe_run_strips set used_kg = used_kg + v_take where id = v_rs.id;
    perform private.pipe_add_share(p_bundle_id, v_rs.id, v_take);
    insert into public.coil_movements(movement_type, small_slitting_output_id, pipe_run_id, pipe_bundle_id, pipe_bundle_correction_id,
      quantity_kg, actor_id)
    values (case when p_correction_id is null then 'pipe_making' else 'pipe_making_correction_out' end,
      v_rs.strip_id, p_run_id, p_bundle_id, p_correction_id, v_take, auth.uid());
    update public.small_slitting_outputs set remaining_kg = remaining_kg - v_take,
      status = case when remaining_kg - v_take = 0 then 'consumed' else status end
      where id = v_rs.strip_id;
    v_rest := v_rest - v_take;
  end loop;
  if v_rest > 0 then raise exception 'Only % kg left in the process. Load another strip first.', trim_scale(p_kg - v_rest); end if;
end;
$$;

create or replace function private.pipe_left(p_run_id uuid)
returns numeric language sql stable security definer set search_path=''
as $$
  select coalesce(sum(start_kg - used_kg - waste_kg), 0)::numeric(18,3) from public.pipe_run_strips
  where run_id = p_run_id and removed_at is null and closed_at is null
$$;

revoke all on function private.pipe_write(boolean), private.pipe_role(uuid), private.pipe_require_operate(uuid),
  private.pipe_require_role(text[]), private.pipe_check_scale(numeric, integer, text),
  private.pipe_tolerance_state(public.pipe_runs, integer, numeric), private.pipe_start_run(public.pipe_machines, uuid),
  private.pipe_add_share(uuid, uuid, numeric), private.pipe_take_share(uuid, uuid, numeric),
  private.pipe_allocate(uuid, uuid, numeric, uuid), private.pipe_left(uuid) from public, anon, authenticated;

-- 6. Run functions ---------------------------------------------------------------------------------------------------
-- Load strip (FR-PIP-003–005, 004a): starts the machine's process if none runs, then adds the strip.
create or replace function public.load_pipe_strip(p_strip_id uuid, p_machine_id uuid, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_machine public.pipe_machines%rowtype;
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
  v_strip public.small_slitting_outputs%rowtype;
  v_run_id uuid;
  v_started boolean := false;
  v_seq integer;
  v_bundles integer;
  v_existing public.pipe_run_strips%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  select * into v_existing from public.pipe_run_strips where load_idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('run_id', v_existing.run_id, 'run_strip_id', v_existing.id, 'seq', v_existing.seq, 'started', false);
  end if;

  select * into v_machine from public.pipe_machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  perform private.pipe_require_operate(p_machine_id);
  if not v_machine.is_active then raise exception '% is inactive', v_machine.name; end if;
  if v_machine.mold_id is null then raise exception 'No mold on %. Ask the DGM.', v_machine.name; end if;
  select * into v_mold from public.pipe_molds where id = v_machine.mold_id;

  select * into v_strip from public.small_slitting_outputs where id = p_strip_id for update;
  if not found or v_strip.output_type <> 'strip' then raise exception 'Strip not found'; end if;
  if v_strip.status <> 'available' then raise exception '% was just used by someone else.', v_strip.code; end if;
  if v_strip.width_mm <> v_mold.strip_width_mm then
    raise exception 'Mold % takes % mm strips.', v_mold.code, trim_scale(v_mold.strip_width_mm);
  end if;
  if v_machine.gauge_id is not null then
    select * into v_gauge from public.pipe_gauges where id = v_machine.gauge_id;
    if v_strip.thickness_mm < v_gauge.thickness_from_mm or v_strip.thickness_mm > v_gauge.thickness_to_mm then
      raise exception 'Gauge % takes % to % mm strips', v_gauge.name, trim_scale(v_gauge.thickness_from_mm), trim_scale(v_gauge.thickness_to_mm);
    end if;
  end if;

  perform private.pipe_write(true);
  select id into v_run_id from public.pipe_runs where machine_id = p_machine_id and status = 'in_process' for update;
  if v_run_id is null then
    v_run_id := private.pipe_start_run(v_machine, p_idempotency_key);
    v_started := true;
  end if;
  select coalesce(max(seq), 0) + 1 into v_seq from public.pipe_run_strips where run_id = v_run_id;
  select count(*) into v_bundles from public.pipe_bundles where run_id = v_run_id;
  insert into public.pipe_run_strips(run_id, strip_id, seq, strip_code, strip_thickness_mm, strip_width_mm, strip_weight_kg,
    start_kg, bundles_at_load, loaded_by, load_idempotency_key)
  values (v_run_id, v_strip.id, v_seq, v_strip.code, v_strip.thickness_mm, v_strip.width_mm, v_strip.weight_kg,
    v_strip.remaining_kg, v_bundles, auth.uid(), p_idempotency_key)
  returning * into v_existing;
  update public.small_slitting_outputs set status = 'in_process' where id = v_strip.id;
  perform private.pipe_write(false);
  return jsonb_build_object('run_id', v_run_id, 'run_strip_id', v_existing.id, 'seq', v_seq, 'started', v_started);
end;
$$;

-- Remove a strip loaded by mistake (Undo), only until the next bundle is saved (FR-PIP-008, 004a).
create or replace function public.remove_pipe_strip(p_run_strip_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_rs public.pipe_run_strips%rowtype;
  v_run public.pipe_runs%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_rs from public.pipe_run_strips where id = p_run_strip_id;
  if not found then raise exception 'Strip not found in a process'; end if;
  select * into v_run from public.pipe_runs where id = v_rs.run_id for update;
  select * into v_rs from public.pipe_run_strips where id = p_run_strip_id for update;
  perform private.pipe_require_operate(v_run.machine_id);
  if v_rs.removed_at is not null then return; end if;
  if v_run.status <> 'in_process' or v_rs.closed_at is not null then raise exception 'This process is no longer running'; end if;
  if v_rs.carried_over then raise exception '% stays loaded on this machine', v_rs.strip_code; end if;
  if v_rs.used_kg > 0 or (select count(*) from public.pipe_bundles where run_id = v_run.id) <> v_rs.bundles_at_load then
    raise exception '% can no longer be removed: a bundle was saved after it was loaded', v_rs.strip_code;
  end if;
  perform private.pipe_write(true);
  update public.pipe_run_strips set removed_at = now(), removed_by = auth.uid() where id = v_rs.id;
  update public.small_slitting_outputs set status = 'available' where id = v_rs.strip_id;
  perform private.pipe_write(false);
end;
$$;

-- Add bundle (FR-PIP-007, 014, 028): saved to pipe inventory at once with the next DDMMYY-n of the factory day.
-- By machine: a machine with carry-over and no running process starts one (FR-PIP-029).
create or replace function public.add_pipe_bundle(p_machine_id uuid, p_pipes_qty integer, p_weight_kg numeric, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_machine public.pipe_machines%rowtype;
  v_run public.pipe_runs%rowtype;
  v_run_id uuid;
  v_bundle public.pipe_bundles%rowtype;
  v_left numeric(18,3);
  v_day date := public.pipe_factory_date(now());
  v_no integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  select * into v_bundle from public.pipe_bundles where idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('bundle_id', v_bundle.id, 'bundle_code', v_bundle.bundle_code, 'run_id', v_bundle.run_id); end if;
  if p_pipes_qty is null or p_pipes_qty <= 0 then raise exception 'Pipes must be a whole number above 0'; end if;
  if p_weight_kg is null or p_weight_kg <= 0 then raise exception 'Weight must be above 0'; end if;
  perform private.pipe_check_scale(p_weight_kg, 3, 'Weight');

  select * into v_machine from public.pipe_machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  perform private.pipe_require_operate(p_machine_id);
  perform private.pipe_write(true);
  select * into v_run from public.pipe_runs where machine_id = p_machine_id and status = 'in_process' for update;
  if not found then
    if not exists(select 1 from public.pipe_machine_carryover where machine_id = p_machine_id and picked_up_at is null) then
      raise exception 'Load a strip first';
    end if;
    v_run_id := private.pipe_start_run(v_machine, p_idempotency_key);
    select * into v_run from public.pipe_runs where id = v_run_id;
  end if;

  v_left := private.pipe_left(v_run.id);
  if p_weight_kg > v_left then raise exception 'Only % kg left in the process. Load another strip first.', trim_scale(v_left); end if;

  insert into public.pipe_bundle_day_counters(day, last_no) values (v_day, 1)
  on conflict (day) do update set last_no = public.pipe_bundle_day_counters.last_no + 1
  returning last_no into v_no;
  insert into public.pipe_bundles(run_id, bundle_code, bundle_day, bundle_no, pipes_qty, weight_kg, tolerance_state, created_by, idempotency_key)
  values (v_run.id, to_char(v_day, 'DDMMYY') || '-' || v_no, v_day, v_no, p_pipes_qty, p_weight_kg,
    private.pipe_tolerance_state(v_run, p_pipes_qty, p_weight_kg), auth.uid(), p_idempotency_key)
  returning * into v_bundle;
  perform private.pipe_allocate(v_run.id, v_bundle.id, p_weight_kg, null);
  perform private.pipe_write(false);
  return jsonb_build_object('bundle_id', v_bundle.id, 'bundle_code', v_bundle.bundle_code, 'run_id', v_run.id);
end;
$$;

-- End & complete (FR-PIP-009, 011–015, 029): waste from the latest open strips; weight left stays on the machine.
create or replace function public.finish_pipe_run(
  p_run_id uuid, p_rejected_qty integer, p_rejection_reason text, p_rejection_note text,
  p_waste_weight_kg numeric, p_reference text, p_remarks text, p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_run public.pipe_runs%rowtype;
  v_rejected integer := coalesce(p_rejected_qty, 0);
  v_reason text := nullif(lower(btrim(p_rejection_reason)), '');
  v_note text := nullif(btrim(p_rejection_note), '');
  v_left numeric(18,3);
  v_rest numeric(18,3);
  v_take numeric(18,3);
  v_rs record;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  select * into v_run from public.pipe_runs where finish_idempotency_key = p_idempotency_key;
  if found then return v_run.id; end if;
  select * into v_run from public.pipe_runs where id = p_run_id for update;
  if not found then raise exception 'Process not found'; end if;
  perform private.pipe_require_operate(v_run.machine_id);
  if v_run.status <> 'in_process' then raise exception 'This process is no longer running'; end if;
  if not exists(select 1 from public.pipe_bundles where run_id = v_run.id) then
    raise exception 'Add at least one bundle to complete, or cancel the process';
  end if;
  if v_rejected < 0 then raise exception 'Rejected pipes must be 0 or more'; end if;
  if v_rejected = 0 then v_reason := null; v_note := null;
  else
    if v_reason is null or v_reason not in ('dent','weld','size','other') then raise exception 'Choose a reason for the rejected pipes'; end if;
    if v_reason = 'other' and v_note is null then raise exception 'Describe the reason'; end if;
    if v_note is not null and length(v_note) > 200 then raise exception 'The note allows at most 200 characters'; end if;
  end if;
  if p_waste_weight_kg is null or p_waste_weight_kg < 0 then raise exception 'Enter the waste weight (0 if none)'; end if;
  perform private.pipe_check_scale(p_waste_weight_kg, 3, 'Waste weight');
  v_left := private.pipe_left(v_run.id);
  if p_waste_weight_kg > v_left then raise exception 'Only % kg left in the process', trim_scale(v_left); end if;

  perform private.pipe_write(true);
  v_rest := p_waste_weight_kg;
  for v_rs in
    select rs.* from public.pipe_run_strips rs
    where rs.run_id = v_run.id and rs.removed_at is null and rs.closed_at is null and rs.start_kg - rs.used_kg - rs.waste_kg > 0
    order by rs.seq desc for update
  loop
    exit when v_rest <= 0;
    v_take := least(v_rest, v_rs.start_kg - v_rs.used_kg - v_rs.waste_kg);
    update public.pipe_run_strips set waste_kg = waste_kg + v_take where id = v_rs.id;
    insert into public.coil_movements(movement_type, small_slitting_output_id, pipe_run_id, quantity_kg, actor_id)
    values ('pipe_making_waste', v_rs.strip_id, v_run.id, v_take, auth.uid());
    update public.small_slitting_outputs set remaining_kg = remaining_kg - v_take,
      status = case when remaining_kg - v_take = 0 then 'consumed' else status end
      where id = v_rs.strip_id;
    v_rest := v_rest - v_take;
  end loop;
  -- Strips with weight left stay in_process, loaded on this machine for its next process.
  insert into public.pipe_machine_carryover(machine_id, strip_id, remaining_kg, from_run_id)
  select v_run.machine_id, rs.strip_id, rs.start_kg - rs.used_kg - rs.waste_kg, v_run.id
  from public.pipe_run_strips rs
  where rs.run_id = v_run.id and rs.removed_at is null and rs.closed_at is null and rs.start_kg - rs.used_kg - rs.waste_kg > 0;
  update public.pipe_run_strips set closed_at = now() where run_id = v_run.id and removed_at is null and closed_at is null;
  update public.pipe_runs set status = 'finished', finished_at = now(), finished_by = auth.uid(), finish_idempotency_key = p_idempotency_key,
    rejected_qty = v_rejected, rejection_reason = v_reason, rejection_note = v_note, waste_weight_kg = p_waste_weight_kg,
    reference = nullif(btrim(p_reference), ''), remarks = nullif(btrim(p_remarks), '')
  where id = v_run.id;
  perform private.pipe_write(false);
  return v_run.id;
end;
$$;

-- Cancel process, only while no bundle was saved (FR-PIP-008): loaded strips go back to Ready strips; strips carried
-- over from an earlier process stay loaded on the machine.
create or replace function public.cancel_pipe_run(p_run_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_run public.pipe_runs%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_run from public.pipe_runs where id = p_run_id for update;
  if not found then raise exception 'Process not found'; end if;
  perform private.pipe_require_operate(v_run.machine_id);
  if v_run.status = 'cancelled' then return; end if;
  if v_run.status <> 'in_process' then raise exception 'This process is no longer running'; end if;
  if exists(select 1 from public.pipe_bundles where run_id = v_run.id) then
    raise exception 'A process with bundles can''t be cancelled. Use End & complete.';
  end if;
  perform private.pipe_write(true);
  perform 1 from public.pipe_run_strips where run_id = v_run.id and removed_at is null and closed_at is null for update;
  update public.small_slitting_outputs o set status = 'available'
  from public.pipe_run_strips rs
  where rs.run_id = v_run.id and rs.removed_at is null and rs.closed_at is null and not rs.carried_over and o.id = rs.strip_id;
  insert into public.pipe_machine_carryover(machine_id, strip_id, remaining_kg, from_run_id)
  select v_run.machine_id, rs.strip_id, rs.start_kg, v_run.id
  from public.pipe_run_strips rs
  where rs.run_id = v_run.id and rs.removed_at is null and rs.closed_at is null and rs.carried_over;
  update public.pipe_run_strips set closed_at = now() where run_id = v_run.id and removed_at is null and closed_at is null;
  update public.pipe_runs set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid() where id = v_run.id;
  perform private.pipe_write(false);
end;
$$;

-- Correct bundle (FR-PIP-016a, 016b; DGM, admin). Running process: a heavier bundle takes the difference from the
-- open strips in load order, a lighter one gives it back to the strips the bundle used, latest first. Completed
-- process: the difference is booked against its waste (refused below 0). The bundle ID never changes.
create or replace function public.correct_pipe_bundle(
  p_bundle_id uuid, p_pipes_qty integer, p_weight_kg numeric, p_reason text, p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_bundle public.pipe_bundles%rowtype;
  v_run public.pipe_runs%rowtype;
  v_correction_id uuid;
  v_delta numeric(18,3);
  v_rest numeric(18,3);
  v_take numeric(18,3);
  v_reason text := nullif(btrim(p_reason), '');
  v_rs record;
begin
  perform private.pipe_require_role(array['admin','dgm']);
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  select id into v_correction_id from public.pipe_bundle_corrections where idempotency_key = p_idempotency_key;
  if found then return v_correction_id; end if;
  if v_reason is null then raise exception 'Enter a reason for the correction'; end if;
  if length(v_reason) > 200 then raise exception 'The reason allows at most 200 characters'; end if;
  if p_pipes_qty is null or p_pipes_qty <= 0 then raise exception 'Pipes must be a whole number above 0'; end if;
  if p_weight_kg is null or p_weight_kg <= 0 then raise exception 'Weight must be above 0'; end if;
  perform private.pipe_check_scale(p_weight_kg, 3, 'Weight');

  select * into v_bundle from public.pipe_bundles where id = p_bundle_id;
  if not found then raise exception 'Bundle not found'; end if;
  select * into v_run from public.pipe_runs where id = v_bundle.run_id for update;
  select * into v_bundle from public.pipe_bundles where id = p_bundle_id for update;
  if v_bundle.pipes_qty = p_pipes_qty and v_bundle.weight_kg = p_weight_kg then raise exception 'Nothing to correct'; end if;
  v_delta := p_weight_kg - v_bundle.weight_kg;

  perform private.pipe_write(true);
  insert into public.pipe_bundle_corrections(bundle_id, old_pipes_qty, new_pipes_qty, old_weight_kg, new_weight_kg, booked_to,
    reason, corrected_by, idempotency_key)
  values (v_bundle.id, v_bundle.pipes_qty, p_pipes_qty, v_bundle.weight_kg, p_weight_kg,
    case when v_run.status = 'in_process' then 'left_in_process' else 'waste' end, v_reason, auth.uid(), p_idempotency_key)
  returning id into v_correction_id;

  if v_delta > 0 and v_run.status = 'in_process' then
    if v_delta > private.pipe_left(v_run.id) then
      raise exception 'Only % kg left in the process', trim_scale(private.pipe_left(v_run.id));
    end if;
    perform private.pipe_allocate(v_run.id, v_bundle.id, v_delta, v_correction_id);
  elsif v_delta > 0 then
    if v_delta > v_run.waste_weight_kg then
      raise exception 'Waste would go below 0: only % kg waste on this process', trim_scale(v_run.waste_weight_kg);
    end if;
    -- Waste turns into bundle weight, from the strips whose waste was booked latest first: the waste gives the kg back
    -- to the strip (in) and the bundle takes it (out), so the strip's weight left does not change.
    v_rest := v_delta;
    for v_rs in select rs.* from public.pipe_run_strips rs where rs.run_id = v_run.id and rs.waste_kg > 0 order by rs.seq desc for update loop
      exit when v_rest <= 0;
      v_take := least(v_rest, v_rs.waste_kg);
      update public.pipe_run_strips set waste_kg = waste_kg - v_take, used_kg = used_kg + v_take where id = v_rs.id;
      perform private.pipe_add_share(v_bundle.id, v_rs.id, v_take);
      insert into public.coil_movements(movement_type, small_slitting_output_id, pipe_run_id, pipe_bundle_id, pipe_bundle_correction_id, quantity_kg, actor_id)
      values ('pipe_making_correction_in', v_rs.strip_id, v_run.id, null, v_correction_id, v_take, auth.uid()),
             ('pipe_making_correction_out', v_rs.strip_id, v_run.id, v_bundle.id, v_correction_id, v_take, auth.uid());
      v_rest := v_rest - v_take;
    end loop;
    update public.pipe_runs set waste_weight_kg = waste_weight_kg - v_delta where id = v_run.id;
  elsif v_delta < 0 then
    -- Give the weight back from this bundle's shares, latest strip first.
    v_rest := -v_delta;
    for v_rs in
      select rs.id, rs.strip_id, a.kg from public.pipe_bundle_allocations a
      join public.pipe_run_strips rs on rs.id = a.run_strip_id
      where a.bundle_id = v_bundle.id order by rs.seq desc
    loop
      exit when v_rest <= 0;
      v_take := least(v_rest, v_rs.kg);
      perform private.pipe_take_share(v_bundle.id, v_rs.id, v_take);
      insert into public.coil_movements(movement_type, small_slitting_output_id, pipe_run_id, pipe_bundle_id, pipe_bundle_correction_id, quantity_kg, actor_id)
      values ('pipe_making_correction_in', v_rs.strip_id, v_run.id, v_bundle.id, v_correction_id, v_take, auth.uid());
      if v_run.status = 'in_process' then
        update public.pipe_run_strips set used_kg = used_kg - v_take where id = v_rs.id;
        update public.small_slitting_outputs set remaining_kg = remaining_kg + v_take, status = 'in_process' where id = v_rs.strip_id;
      else
        -- After completion the returned kg becomes waste.
        update public.pipe_run_strips set used_kg = used_kg - v_take, waste_kg = waste_kg + v_take where id = v_rs.id;
        insert into public.coil_movements(movement_type, small_slitting_output_id, pipe_run_id, pipe_bundle_correction_id, quantity_kg, actor_id)
        values ('pipe_making_correction_out', v_rs.strip_id, v_run.id, v_correction_id, v_take, auth.uid());
      end if;
      v_rest := v_rest - v_take;
    end loop;
    if v_run.status <> 'in_process' then
      update public.pipe_runs set waste_weight_kg = waste_weight_kg - v_delta where id = v_run.id;
    end if;
  end if;

  update public.pipe_bundles set pipes_qty = p_pipes_qty, weight_kg = p_weight_kg, corrected = true,
    tolerance_state = private.pipe_tolerance_state(v_run, p_pipes_qty, p_weight_kg)
  where id = v_bundle.id;
  perform private.pipe_write(false);
  return v_correction_id;
end;
$$;

-- 7. Setup and access functions ----------------------------------------------------------------------------------------
-- Machine form (admin; FR-PIP-022). p_machine_id null adds a machine.
create or replace function public.save_pipe_machine(p_machine_id uuid, p_name text, p_note text, p_is_active boolean)
returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_name text := btrim(p_name);
  v_note text := nullif(btrim(p_note), '');
  v_id uuid := p_machine_id;
  v_old public.pipe_machines%rowtype;
begin
  perform private.pipe_require_role(array['admin']);
  if v_name is null or length(v_name) not between 1 and 10 then raise exception 'Name needs 1 to 10 characters'; end if;
  if v_note is not null and length(v_note) > 60 then raise exception 'The note allows at most 60 characters'; end if;
  perform pg_advisory_xact_lock(hashtextextended('pipe_machine:' || lower(v_name), 0));
  if exists(select 1 from public.pipe_machines where lower(btrim(name)) = lower(v_name) and id is distinct from v_id) then
    raise exception 'This name already exists.';
  end if;
  perform private.pipe_write(true);
  if v_id is null then
    insert into public.pipe_machines(name, note, is_active, created_by, updated_by)
    values (v_name, v_note, coalesce(p_is_active, true), auth.uid(), auth.uid()) returning id into v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by)
    values ('machine', v_id, 'created', jsonb_build_object('name', v_name, 'note', v_note, 'is_active', coalesce(p_is_active, true)), auth.uid());
  else
    select * into v_old from public.pipe_machines where id = v_id for update;
    if not found then raise exception 'Machine not found'; end if;
    if not coalesce(p_is_active, true) and v_old.is_active
      and exists(select 1 from public.pipe_runs where machine_id = v_id and status = 'in_process') then
      raise exception '% has a process running. Finish or cancel it first.', v_old.name;
    end if;
    update public.pipe_machines set name = v_name, note = v_note, is_active = coalesce(p_is_active, true),
      updated_at = now(), updated_by = auth.uid() where id = v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by)
    values ('machine', v_id, 'updated', jsonb_build_object('name', v_name, 'note', v_note, 'is_active', coalesce(p_is_active, true)), auth.uid());
  end if;
  perform private.pipe_write(false);
  return v_id;
end;
$$;

-- Mold form (admin; FR-PIP-031).
create or replace function public.save_pipe_mold(
  p_mold_id uuid, p_code text, p_width_mm numeric, p_length_mm numeric, p_strip_width_mm numeric, p_is_active boolean
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_code text := btrim(p_code);
  v_id uuid := p_mold_id;
  v_data jsonb;
begin
  perform private.pipe_require_role(array['admin']);
  if v_code is null or length(v_code) not between 1 and 20 then raise exception 'Code needs 1 to 20 characters'; end if;
  if p_strip_width_mm is null or p_strip_width_mm <= 0 then raise exception 'Strip width must be above 0'; end if;
  if p_width_mm is not null and p_width_mm <= 0 then raise exception 'Width must be above 0'; end if;
  if p_length_mm is not null and p_length_mm <= 0 then raise exception 'Length must be above 0'; end if;
  if p_length_mm is not null and p_width_mm is null then raise exception 'Length needs a width'; end if;
  perform private.pipe_check_scale(p_strip_width_mm, 2, 'Strip width');
  perform private.pipe_check_scale(p_width_mm, 2, 'Width');
  perform private.pipe_check_scale(p_length_mm, 2, 'Length');
  perform pg_advisory_xact_lock(hashtextextended('pipe_mold:' || lower(v_code), 0));
  if exists(select 1 from public.pipe_molds where lower(btrim(code)) = lower(v_code) and id is distinct from v_id) then
    raise exception 'This code already exists.';
  end if;
  v_data := jsonb_build_object('code', v_code, 'width_mm', p_width_mm, 'length_mm', p_length_mm,
    'strip_width_mm', p_strip_width_mm, 'is_active', coalesce(p_is_active, true));
  perform private.pipe_write(true);
  if v_id is null then
    insert into public.pipe_molds(code, width_mm, length_mm, strip_width_mm, is_active, created_by, updated_by)
    values (v_code, p_width_mm, p_length_mm, p_strip_width_mm, coalesce(p_is_active, true), auth.uid(), auth.uid()) returning id into v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by) values ('mold', v_id, 'created', v_data, auth.uid());
  else
    perform 1 from public.pipe_molds where id = v_id for update;
    if not found then raise exception 'Mold not found'; end if;
    update public.pipe_molds set code = v_code, width_mm = p_width_mm, length_mm = p_length_mm, strip_width_mm = p_strip_width_mm,
      is_active = coalesce(p_is_active, true), updated_at = now(), updated_by = auth.uid() where id = v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by) values ('mold', v_id, 'updated', v_data, auth.uid());
  end if;
  perform private.pipe_write(false);
  return v_id;
end;
$$;

-- Gauge form (admin; FR-PIP-034). A gauge keeps its mold; active gauges of one mold may not overlap.
create or replace function public.save_pipe_gauge(
  p_gauge_id uuid, p_mold_id uuid, p_name text, p_thickness_from_mm numeric, p_thickness_to_mm numeric,
  p_std_weight_per_pipe_kg numeric, p_std_weight_min_kg numeric, p_std_weight_max_kg numeric, p_is_active boolean
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_name text := btrim(p_name);
  v_id uuid := p_gauge_id;
  v_mold public.pipe_molds%rowtype;
  v_clash record;
  v_data jsonb;
begin
  perform private.pipe_require_role(array['admin']);
  select * into v_mold from public.pipe_molds where id = p_mold_id for update;
  if not found then raise exception 'Choose a mold'; end if;
  if v_id is not null and exists(select 1 from public.pipe_gauges where id = v_id and mold_id <> p_mold_id) then
    raise exception 'A gauge keeps its mold. Add a new gauge for another mold.';
  end if;
  if v_id is null and not v_mold.is_active then raise exception 'Mold % is inactive', v_mold.code; end if;
  if v_name is null or length(v_name) not between 1 and 10 then raise exception 'Name needs 1 to 10 characters'; end if;
  if p_thickness_from_mm is null or p_thickness_to_mm is null or p_thickness_from_mm <= 0 or p_thickness_to_mm <= 0 then
    raise exception 'Lower and upper limits must be above 0';
  end if;
  if p_thickness_from_mm > p_thickness_to_mm then raise exception 'The lower limit must not be above the upper limit'; end if;
  perform private.pipe_check_scale(p_thickness_from_mm, 2, 'Lower limit');
  perform private.pipe_check_scale(p_thickness_to_mm, 2, 'Upper limit');
  if p_std_weight_per_pipe_kg is null and (p_std_weight_min_kg is not null or p_std_weight_max_kg is not null) then
    raise exception 'A tolerance needs a standard weight';
  end if;
  if p_std_weight_per_pipe_kg is not null and p_std_weight_per_pipe_kg <= 0 then raise exception 'Standard weight must be above 0'; end if;
  if p_std_weight_min_kg is not null and p_std_weight_min_kg > p_std_weight_per_pipe_kg then
    raise exception 'Tolerance lower must not be above the standard weight';
  end if;
  if p_std_weight_max_kg is not null and p_std_weight_max_kg < p_std_weight_per_pipe_kg then
    raise exception 'Tolerance upper must not be below the standard weight';
  end if;
  perform private.pipe_check_scale(p_std_weight_per_pipe_kg, 3, 'Standard weight');
  perform private.pipe_check_scale(p_std_weight_min_kg, 3, 'Tolerance lower');
  perform private.pipe_check_scale(p_std_weight_max_kg, 3, 'Tolerance upper');
  if exists(select 1 from public.pipe_gauges where mold_id = p_mold_id and lower(btrim(name)) = lower(v_name) and id is distinct from v_id) then
    raise exception 'This name already exists.';
  end if;
  -- The mold row lock above serialises gauge saves for one mold, so this check cannot race.
  if coalesce(p_is_active, true) then
    select g.name, g.thickness_from_mm, g.thickness_to_mm into v_clash from public.pipe_gauges g
    where g.mold_id = p_mold_id and g.is_active and g.id is distinct from v_id
      and g.thickness_from_mm <= p_thickness_to_mm and p_thickness_from_mm <= g.thickness_to_mm
    order by g.thickness_from_mm limit 1;
    if found then
      raise exception 'Overlaps % · % (%–% mm).', v_mold.code, v_clash.name, trim_scale(v_clash.thickness_from_mm), trim_scale(v_clash.thickness_to_mm);
    end if;
  end if;
  v_data := jsonb_build_object('mold_id', p_mold_id, 'name', v_name, 'thickness_from_mm', p_thickness_from_mm,
    'thickness_to_mm', p_thickness_to_mm, 'std_weight_per_pipe_kg', p_std_weight_per_pipe_kg,
    'std_weight_min_kg', p_std_weight_min_kg, 'std_weight_max_kg', p_std_weight_max_kg, 'is_active', coalesce(p_is_active, true));
  perform private.pipe_write(true);
  if v_id is null then
    insert into public.pipe_gauges(mold_id, name, thickness_from_mm, thickness_to_mm, std_weight_per_pipe_kg, std_weight_min_kg,
      std_weight_max_kg, is_active, created_by, updated_by)
    values (p_mold_id, v_name, p_thickness_from_mm, p_thickness_to_mm, p_std_weight_per_pipe_kg, p_std_weight_min_kg,
      p_std_weight_max_kg, coalesce(p_is_active, true), auth.uid(), auth.uid()) returning id into v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by) values ('gauge', v_id, 'created', v_data, auth.uid());
  else
    perform 1 from public.pipe_gauges where id = v_id for update;
    if not found then raise exception 'Gauge not found'; end if;
    update public.pipe_gauges set name = v_name, thickness_from_mm = p_thickness_from_mm, thickness_to_mm = p_thickness_to_mm,
      std_weight_per_pipe_kg = p_std_weight_per_pipe_kg, std_weight_min_kg = p_std_weight_min_kg, std_weight_max_kg = p_std_weight_max_kg,
      is_active = coalesce(p_is_active, true), updated_at = now(), updated_by = auth.uid() where id = v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by) values ('gauge', v_id, 'updated', v_data, auth.uid());
  end if;
  perform private.pipe_write(false);
  return v_id;
end;
$$;

-- Mold and gauge on a machine (DGM, admin; FR-PIP-025, 026, 029): refused while a process runs or a strip is still
-- loaded on it. A null mold clears both.
create or replace function public.set_machine_setup(p_machine_id uuid, p_mold_id uuid, p_gauge_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_machine public.pipe_machines%rowtype;
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
begin
  perform private.pipe_require_role(array['admin','dgm']);
  select * into v_machine from public.pipe_machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  if v_machine.mold_id is not distinct from p_mold_id and v_machine.gauge_id is not distinct from p_gauge_id then return; end if;
  if exists(select 1 from public.pipe_runs where machine_id = p_machine_id and status = 'in_process') then
    raise exception 'Finish the process on % before changing the mold.', v_machine.name;
  end if;
  if exists(select 1 from public.pipe_machine_carryover where machine_id = p_machine_id and picked_up_at is null) then
    raise exception 'A strip is still loaded on %. Process it before changing the mold.', v_machine.name;
  end if;
  if p_mold_id is null and p_gauge_id is not null then raise exception 'A gauge needs a mold'; end if;
  if p_mold_id is not null then
    select * into v_mold from public.pipe_molds where id = p_mold_id;
    if not found or not v_mold.is_active then raise exception 'Choose an active mold'; end if;
  end if;
  if p_gauge_id is not null then
    select * into v_gauge from public.pipe_gauges where id = p_gauge_id;
    if not found or not v_gauge.is_active then raise exception 'Choose an active gauge'; end if;
    if v_gauge.mold_id <> p_mold_id then raise exception 'Gauge % belongs to another mold', v_gauge.name; end if;
  end if;
  perform private.pipe_write(true);
  update public.pipe_machines set mold_id = p_mold_id, gauge_id = p_gauge_id, setup_at = now(), setup_by = auth.uid(),
    updated_at = now(), updated_by = auth.uid() where id = p_machine_id;
  insert into public.pipe_machine_mold_log(machine_id, old_mold_id, new_mold_id, old_gauge_id, new_gauge_id, changed_by)
  values (p_machine_id, v_machine.mold_id, p_mold_id, v_machine.gauge_id, p_gauge_id, auth.uid());
  perform private.pipe_write(false);
end;
$$;

-- Assign an operator to a machine (DGM, admin; FR-PIP-023): adds it to his machines; his others stay.
create or replace function public.assign_pipe_operator(p_user_id uuid, p_machine_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
  perform private.pipe_require_role(array['admin','dgm']);
  if not exists(select 1 from auth.users where id = p_user_id) then raise exception 'User not found'; end if;
  perform 1 from public.pipe_machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  if exists(select 1 from public.pipe_machine_operators where user_id = p_user_id and machine_id = p_machine_id) then return; end if;
  perform private.pipe_write(true);
  insert into public.pipe_machine_operators(user_id, machine_id, assigned_by) values (p_user_id, p_machine_id, auth.uid());
  insert into public.pipe_machine_operator_log(user_id, to_machine_id, by) values (p_user_id, p_machine_id, auth.uid());
  perform private.pipe_write(false);
end;
$$;

-- Remove one machine from an operator (DGM, admin); a running process is not affected.
create or replace function public.unassign_pipe_operator(p_user_id uuid, p_machine_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
  perform private.pipe_require_role(array['admin','dgm']);
  perform 1 from public.pipe_machines where id = p_machine_id for update;
  if not exists(select 1 from public.pipe_machine_operators where user_id = p_user_id and machine_id = p_machine_id) then return; end if;
  perform private.pipe_write(true);
  delete from public.pipe_machine_operators where user_id = p_user_id and machine_id = p_machine_id;
  insert into public.pipe_machine_operator_log(user_id, from_machine_id, by) values (p_user_id, p_machine_id, auth.uid());
  perform private.pipe_write(false);
end;
$$;

-- Picker for Assign operator (DGM, admin): display only, never used for authorization.
create or replace function public.list_pipe_operator_candidates()
returns table(user_id uuid, display_name text, machine_ids uuid[], machine_names text[])
language plpgsql stable security definer set search_path=''
as $$
begin
  perform private.pipe_require_role(array['admin','dgm']);
  return query
  select u.id, coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), u.email::text),
    coalesce(array_agg(m.id order by m.name) filter (where m.id is not null), '{}'),
    coalesce(array_agg(m.name order by m.name) filter (where m.id is not null), '{}')
  from auth.users u
  left join public.pipe_machine_operators o on o.user_id = u.id
  left join public.pipe_machines m on m.id = o.machine_id
  where not exists(select 1 from private.pipe_admins a where a.user_id = u.id)
    and not exists(select 1 from private.pipe_dgms d where d.user_id = u.id)
  group by u.id, u.raw_user_meta_data, u.email
  order by count(m.id) > 0, 2;
end;
$$;

-- The caller's role and machines; the app chooses the view from it (FR-PIP-016c, 024).
create or replace function public.my_pipe_access()
returns table(role text, machine_ids uuid[])
language sql stable security definer set search_path=''
as $$
  select private.pipe_role(auth.uid()),
    coalesce((select array_agg(o.machine_id order by m.name) from public.pipe_machine_operators o
      join public.pipe_machines m on m.id = o.machine_id where o.user_id = auth.uid()), '{}')
  where auth.uid() is not null
$$;

-- 8. Guards: no direct writes; completed processes and bundles change only through corrections ---------------------
create or replace function private.pipe_guard_run()
returns trigger language plpgsql set search_path=''
as $$
begin
  if old.status <> 'in_process' and (to_jsonb(new) - 'waste_weight_kg') is distinct from (to_jsonb(old) - 'waste_weight_kg') then
    raise exception 'A completed or cancelled process cannot be changed';
  end if;
  return new;
end;
$$;

create or replace function private.pipe_guard_bundle()
returns trigger language plpgsql set search_path=''
as $$
begin
  if (to_jsonb(new) - array['pipes_qty','weight_kg','per_pipe_kg','tolerance_state','corrected'])
    is distinct from (to_jsonb(old) - array['pipes_qty','weight_kg','per_pipe_kg','tolerance_state','corrected']) then
    raise exception 'A saved bundle cannot be changed; correct its pipes or weight instead';
  end if;
  return new;
end;
$$;

do $$
declare v_table text;
begin
  foreach v_table in array array['pipe_molds','pipe_gauges','pipe_machines','pipe_machine_mold_log','pipe_machine_operators',
    'pipe_machine_operator_log','pipe_settings_log','pipe_runs','pipe_run_strips','pipe_machine_carryover',
    'pipe_bundle_day_counters','pipe_bundles','pipe_bundle_allocations','pipe_bundle_corrections'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.pipe_guard()',
      v_table || '_guard', v_table);
  end loop;
end;
$$;
create trigger pipe_runs_completed_immutable before update on public.pipe_runs for each row execute function private.pipe_guard_run();
create trigger pipe_bundles_immutable before update on public.pipe_bundles for each row execute function private.pipe_guard_bundle();

-- 9. RLS and grants: authenticated users read; nobody writes directly -------------------------------------------------
do $$
declare v_table text;
begin
  foreach v_table in array array['pipe_molds','pipe_gauges','pipe_machines','pipe_machine_mold_log','pipe_machine_operators',
    'pipe_machine_operator_log','pipe_settings_log','pipe_runs','pipe_run_strips','pipe_machine_carryover',
    'pipe_bundle_day_counters','pipe_bundles','pipe_bundle_allocations','pipe_bundle_corrections'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('create policy %I on public.%I for select to authenticated using (true)', 'Authenticated users can view ' || v_table, v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
    execute format('grant select on public.%I to authenticated', v_table);
  end loop;
end;
$$;

revoke all on function public.load_pipe_strip(uuid, uuid, uuid), public.remove_pipe_strip(uuid),
  public.add_pipe_bundle(uuid, integer, numeric, uuid),
  public.finish_pipe_run(uuid, integer, text, text, numeric, text, text, uuid), public.cancel_pipe_run(uuid),
  public.correct_pipe_bundle(uuid, integer, numeric, text, uuid), public.save_pipe_machine(uuid, text, text, boolean),
  public.save_pipe_mold(uuid, text, numeric, numeric, numeric, boolean),
  public.save_pipe_gauge(uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, boolean),
  public.set_machine_setup(uuid, uuid, uuid), public.assign_pipe_operator(uuid, uuid), public.unassign_pipe_operator(uuid, uuid),
  public.list_pipe_operator_candidates(), public.my_pipe_access(), public.small_slitting_output_set_remaining()
  from public, anon;
grant execute on function public.load_pipe_strip(uuid, uuid, uuid), public.remove_pipe_strip(uuid),
  public.add_pipe_bundle(uuid, integer, numeric, uuid),
  public.finish_pipe_run(uuid, integer, text, text, numeric, text, text, uuid), public.cancel_pipe_run(uuid),
  public.correct_pipe_bundle(uuid, integer, numeric, text, uuid), public.save_pipe_machine(uuid, text, text, boolean),
  public.save_pipe_mold(uuid, text, numeric, numeric, numeric, boolean),
  public.save_pipe_gauge(uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, boolean),
  public.set_machine_setup(uuid, uuid, uuid), public.assign_pipe_operator(uuid, uuid), public.unassign_pipe_operator(uuid, uuid),
  public.list_pipe_operator_candidates(), public.my_pipe_access()
  to authenticated;

commit;
