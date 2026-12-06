-- PROP-030 (SAL-003; docs/41 FR-DSP-006 to FR-DSP-014, decisions 10–13; User Flow Design/sales/sales-frd.md, design rev 15
-- approved by the owner 6 Dec 2026): Dispatch, the third Sales part.
--  * pipe_bundles.pipes_left: pipes still in the yard. Existing rows are filled with pipes_qty here (lead, DR-12); a new
--    bundle starts full; a correction or opening edit moves it by the same number of pipes, never below what was
--    dispatched; a bundle with dispatched pipes can't be deleted. private.size_stock now counts pipes left, so free pipes,
--    Short orders and Pipe making read stock after dispatch.
--  * dispatches (DSP-0001…, a copy of the order's customer, challan CHL-0001… issued at post and never reused),
--    dispatch_lines (pipes and expected kg per order line; no money), dispatch_stock_moves (bundle, pipes, kg; oldest
--    bundles first, opening stock before made pipes). The app makes the dispatch ID so photos can be stored under it.
--  * post_dispatch: one transaction, idempotent on the dispatch ID. Consumes this order's locks; pipes beyond them come
--    from other orders' locks only when the caller confirmed those orders (FR-DSP-009): their locks drop, their short
--    orders go to the front of the queue, and both histories record it. Stock is checked against pipes left, so a lock
--    larger than stock (a bundle deleted or corrected down; lead's #101 note, FR-SAL-023) never sends missing pipes.
--  * cancel_dispatch (Admin only): pipes go back to their bundles and lock again to the order (released instead when the
--    order was closed short); the challan stays void.
--  * Truck photos: private bucket dispatch-photos, {dispatch id}/{front|back}-{uuid}.jpg, insert with Create dispatch,
--    read with a Dispatch view or an order view; posting checks both files exist.
--  * Reads return pipes and kg only, never money (FR-SAL-024). Catalog: four Dispatch keys, generated from main.
begin;

-- 1. Pipes left per bundle (FR-DSP-011) ----------------------------------------------------------------------------------
alter table public.pipe_bundles add column pipes_left integer;
-- Saved bundles pass two guards: pipe_bundles_immutable (off for this fill) and Pipe making's pipe_bundles_guard, which
-- lets a bundle change only with pipe_write on. supabase/tests/dispatch_backfill.test.sql runs this fill on a saved bundle.
alter table public.pipe_bundles disable trigger pipe_bundles_immutable;
select private.pipe_write(true);
update public.pipe_bundles set pipes_left = pipes_qty;
select private.pipe_write(false);
alter table public.pipe_bundles enable trigger pipe_bundles_immutable;
alter table public.pipe_bundles alter column pipes_left set not null;
alter table public.pipe_bundles add constraint pipe_bundles_pipes_left check (pipes_left between 0 and pipes_qty);

-- Unchanged from 20261205200000 except pipes_left, which private.pipe_bundle_pipes_left guards.
create or replace function private.pipe_guard_bundle()
returns trigger language plpgsql set search_path=''
as $$
declare v_free text[] := array['pipes_qty','weight_kg','per_pipe_kg','tolerance_state','corrected','pipes_left'];
begin
  if old.is_opening and coalesce(current_setting('factoryapp.opening_write', true), 'off') = 'on' then
    v_free := v_free || array['bundle_code','bundle_day','bundle_no','is_deleted'];
  end if;
  if (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free) then
    raise exception 'A saved bundle cannot be changed; correct its pipes or weight instead';
  end if;
  return new;
end;
$$;

create function private.pipe_bundle_pipes_left()
returns trigger language plpgsql set search_path=''
as $$
declare v_sent integer;
begin
  if tg_op = 'INSERT' then
    new.pipes_left := new.pipes_qty;
    return new;
  end if;
  v_sent := old.pipes_qty - old.pipes_left;
  if new.pipes_qty <> old.pipes_qty then
    if new.pipes_left <> old.pipes_left then raise exception 'Pipes made and pipes left change separately'; end if;
    if new.pipes_qty < v_sent then
      raise exception '% pipes of bundle % are dispatched. It needs at least % pipes.', v_sent, old.bundle_code, v_sent;
    end if;
    new.pipes_left := new.pipes_qty - v_sent;
  elsif new.pipes_left <> old.pipes_left and coalesce(current_setting('factoryapp.sales_write', true), 'off') <> 'on' then
    raise exception 'Pipes left change only through a dispatch';
  end if;
  if new.is_deleted and not old.is_deleted and v_sent > 0 then
    raise exception 'Pipes of bundle % are dispatched, so it can''t be deleted.', old.bundle_code;
  end if;
  return new;
end;
$$;
create trigger pipe_bundles_pipes_left before insert or update on public.pipe_bundles
for each row execute function private.pipe_bundle_pipes_left();

-- In stock = pipes left (was pipes made, 20261208200000); avg kg per pipe stays over every saved bundle (FR-SAL-012).
create or replace function private.size_stock()
returns table(mold_id uuid, gauge_id uuid, in_stock_pipes integer, avg_kg_per_pipe numeric)
language sql stable security definer set search_path=''
as $$
  select coalesce(b.mold_id, r.mold_id), coalesce(b.gauge_id, r.gauge_id), sum(b.pipes_left)::integer, round(avg(b.per_pipe_kg), 3)
  from public.pipe_bundles b left join public.pipe_runs r on r.id = b.run_id
  where not b.is_deleted and coalesce(b.gauge_id, r.gauge_id) is not null
  group by 1, 2
$$;

-- 2. Tables ----------------------------------------------------------------------------------------------------------------
create table public.dispatches (
  -- Made by the app, so the truck photos can be stored under it before the first save.
  id uuid primary key,
  dsp_no integer not null unique check (dsp_no > 0),
  code text not null unique check (code ~ '^DSP-[0-9]{4,}$'),
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  customer_name text not null,
  customer_city text not null,
  customer_address text,
  customer_phone text not null,
  status text not null default 'draft' check (status in ('draft','posted','cancelled')),
  dispatch_date date,
  vehicle_no text check (vehicle_no = btrim(vehicle_no) and char_length(vehicle_no) between 1 and 20),
  driver text check (driver = btrim(driver) and char_length(driver) between 1 and 40),
  expected_kg numeric(18,3) check (expected_kg >= 0),
  actual_kg numeric(18,3) check (actual_kg > 0),
  -- The weight tolerance the difference was judged by at post (Big Slitting tolerance %, the app's one weight tolerance).
  tolerance_pct numeric(6,3),
  front_photo text,
  back_photo text,
  challan_no integer unique check (challan_no > 0),
  challan_code text unique check (challan_code ~ '^CHL-[0-9]{4,}$'),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users(id) on delete restrict,
  posted_at timestamptz,
  posted_by uuid references auth.users(id) on delete restrict,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete restrict,
  cancel_reason text check (cancel_reason = btrim(cancel_reason) and char_length(cancel_reason) between 1 and 200),
  constraint dispatches_posted check (status = 'draft' or (posted_at is not null and challan_no is not null and challan_code is not null
    and dispatch_date is not null and vehicle_no is not null and driver is not null and actual_kg is not null and expected_kg is not null
    and front_photo is not null and back_photo is not null)),
  constraint dispatches_cancelled check ((status = 'cancelled') = (cancelled_at is not null and cancel_reason is not null))
);
create unique index dispatches_one_draft_idx on public.dispatches(order_id) where status = 'draft';
create index dispatches_order_idx on public.dispatches(order_id, created_at);
create index dispatches_posted_idx on public.dispatches(posted_at desc) where status <> 'draft';

create table public.dispatch_lines (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.dispatches(id) on delete restrict,
  line_id uuid not null references public.sales_order_lines(id) on delete restrict,
  mold_id uuid not null references public.pipe_molds(id) on delete restrict,
  gauge_id uuid not null references public.pipe_gauges(id) on delete restrict,
  pipes integer not null check (pipes between 1 and 99999),
  expected_kg numeric(18,3) check (expected_kg >= 0),
  unique (dispatch_id, line_id)
);

create table public.dispatch_stock_moves (
  id bigint generated always as identity primary key,
  dispatch_id uuid not null references public.dispatches(id) on delete restrict,
  dispatch_line_id uuid not null references public.dispatch_lines(id) on delete restrict,
  bundle_id uuid not null references public.pipe_bundles(id) on delete restrict,
  pipes integer not null check (pipes > 0),
  kg numeric(18,3) not null check (kg >= 0),
  unique (dispatch_line_id, bundle_id)
);
create index dispatch_stock_moves_bundle_idx on public.dispatch_stock_moves(bundle_id);

do $$
declare v_table text;
begin
  foreach v_table in array array['dispatches','dispatch_lines','dispatch_stock_moves'] loop
    -- A draft's lines are replaced on each save, so dispatch_lines may be deleted inside the functions, as sales_order_lines.
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.%I()',
      v_table || '_guard', v_table, case when v_table = 'dispatch_lines' then 'sales_guard_lines' else 'sales_guard' end);
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public, anon, authenticated', v_table);
  end loop;
end;
$$;

-- Locks: a dispatch consumes them ('consumed', with the dispatch); pipes moved from another order's lock are a 'transfer'
-- fill of this order's short order (FR-DSP-009).
alter table public.stock_reservations add column dispatch_id uuid references public.dispatches(id) on delete restrict;
alter table public.stock_reservations drop constraint stock_reservations_source_check;
alter table public.stock_reservations add constraint stock_reservations_source_check check (source in ('approval','production','transfer'));
alter table public.stock_reservations drop constraint stock_reservations_source;
alter table public.stock_reservations add constraint stock_reservations_source check ((source = 'approval') = (short_order_id is null));
alter table public.stock_reservations add constraint stock_reservations_consumed check (state <> 'consumed' or dispatch_id is not null);
create index stock_reservations_dispatch_idx on public.stock_reservations(dispatch_id) where dispatch_id is not null;

alter table public.sales_audit drop constraint sales_audit_action_check;
alter table public.sales_audit add constraint sales_audit_action_check check (action in ('created','saved','submitted','ceo_edit',
  'sent_back','rejected','approved','short_fill','closed_short','cancelled','dispatched','dispatch_cancelled','lock_given','lock_taken'));

-- 3. Helpers ---------------------------------------------------------------------------------------------------------------
create function private.dispatch_photo_ok(p_dispatch_id uuid, p_side text, p_path text)
returns boolean language sql immutable set search_path=''
as $$ select p_path ~ ('^' || p_dispatch_id::text || '/' || p_side || '-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$') $$;

create function private.doc_code(p_prefix text, p_no integer)
returns text language sql immutable set search_path=''
as $$ select p_prefix || '-' || case when p_no < 10000 then lpad(p_no::text, 4, '0') else p_no::text end $$;

-- Before any short order of a size, so it is filled next (FR-DSP-009).
create function private.short_front(p_mold uuid, p_gauge uuid, p_except uuid)
returns timestamptz language sql stable security definer set search_path=''
as $$
  select least(now(), coalesce((select min(queued_at) from public.short_orders where mold_id = p_mold and gauge_id = p_gauge
    and status = 'open' and id is distinct from p_except), now())) - interval '1 second'
$$;

-- Other orders' locks of a size, in the order a dispatch takes them: the newest lock first (FR-DSP-009).
create function private.size_donors(p_mold uuid, p_gauge uuid, p_order_id uuid)
returns table(order_id uuid, code text, pipes integer, newest timestamptz)
language sql stable security definer set search_path=''
as $$
  select r.order_id, o.code, sum(r.pipes)::integer, max(r.created_at)
  from public.stock_reservations r join public.sales_orders o on o.id = r.order_id
  where r.mold_id = p_mold and r.gauge_id = p_gauge and r.state = 'active' and r.order_id <> p_order_id
  group by r.order_id, o.code
  order by max(r.created_at) desc, o.code desc
$$;

-- Splits p_pipes off a lock: the lock keeps the rest; returns the id of the row now holding p_pipes.
create function private.split_reservation(p_id uuid, p_pipes integer)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_row public.stock_reservations%rowtype; v_new uuid;
begin
  select * into v_row from public.stock_reservations where id = p_id for update;
  if v_row.pipes = p_pipes then return p_id; end if;
  update public.stock_reservations set pipes = pipes - p_pipes where id = p_id;
  insert into public.stock_reservations(line_id, order_id, mold_id, gauge_id, pipes, source, short_order_id, state, created_at, created_by)
  values (v_row.line_id, v_row.order_id, v_row.mold_id, v_row.gauge_id, p_pipes, v_row.source, v_row.short_order_id, v_row.state,
    v_row.created_at, v_row.created_by)
  returning id into v_new;
  return v_new;
end;
$$;

-- Adds or changes a draft (FR-DSP-007, 008): header, actual kg, photo paths and pipes per order line ([{line_id, pipes}];
-- 0 leaves a line off). Returns the dispatch; a posted or cancelled one is returned unchanged for the caller to handle.
create function private.write_dispatch(p_dispatch_id uuid, p_order_id uuid, p_date date, p_vehicle text, p_driver text,
  p_actual_kg text, p_front text, p_back text, p_lines jsonb)
returns public.dispatches language plpgsql security definer set search_path=''
as $$
declare
  v_d public.dispatches%rowtype;
  v_exists boolean;
  v_order public.sales_orders%rowtype;
  v_vehicle text := nullif(btrim(coalesce(p_vehicle, '')), '');
  v_driver text := nullif(btrim(coalesce(p_driver, '')), '');
  v_actual text := nullif(btrim(coalesce(p_actual_kg, '')), '');
  v_front text := nullif(btrim(coalesce(p_front, '')), '');
  v_back text := nullif(btrim(coalesce(p_back, '')), '');
  v_item jsonb;
  v_line record;
  v_pipes text;
  v_seen uuid[] := '{}';
  v_no integer;
begin
  if p_dispatch_id is null then raise exception 'Dispatch ID missing'; end if;
  perform pg_advisory_xact_lock(hashtextextended('dispatch:' || p_dispatch_id::text, 0));
  select * into v_d from public.dispatches where id = p_dispatch_id for update;
  v_exists := found;
  if v_exists and v_d.status <> 'draft' then return v_d; end if;
  if v_exists and v_d.order_id <> p_order_id then raise exception 'This dispatch belongs to another order'; end if;
  v_order := private.order_for_update(p_order_id);
  if v_order.status not in ('approved', 'partly') then raise exception 'Order % is not ready to dispatch', v_order.code; end if;
  if p_date is not null and p_date > public.pipe_factory_date() then raise exception 'The dispatch date can''t be after today'; end if;
  if char_length(v_vehicle) > 20 then raise exception 'Vehicle no needs at most 20 characters'; end if;
  if char_length(v_driver) > 40 then raise exception 'Driver needs at most 40 characters'; end if;
  if v_actual is not null and (v_actual !~ '^[0-9]{1,13}(\.[0-9]{1,3})?$' or v_actual::numeric <= 0) then
    raise exception 'Enter the actual loaded weight in kg, more than 0, up to 3 decimals';
  end if;
  if v_front is not null and not private.dispatch_photo_ok(p_dispatch_id, 'front', v_front) then raise exception 'Take the front photo again'; end if;
  if v_back is not null and not private.dispatch_photo_ok(p_dispatch_id, 'back', v_back) then raise exception 'Take the back photo again'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'Enter the pipes to send'; end if;
  perform private.sales_write(true);
  if not v_exists then
    if exists(select 1 from public.dispatches where order_id = v_order.id and status = 'draft') then
      raise exception 'Order % already has a draft dispatch. Open it from Ready.', v_order.code;
    end if;
    v_no := private.next_document_no('DSP');
    insert into public.dispatches(id, dsp_no, code, order_id, customer_name, customer_city, customer_address, customer_phone,
      dispatch_date, vehicle_no, driver, actual_kg, front_photo, back_photo, created_by, updated_by)
    values (p_dispatch_id, v_no, private.doc_code('DSP', v_no), v_order.id, v_order.customer_name, v_order.customer_city,
      v_order.customer_address, v_order.customer_phone, p_date, v_vehicle, v_driver, v_actual::numeric, v_front, v_back, auth.uid(), auth.uid())
    returning * into v_d;
  else
    update public.dispatches set dispatch_date = p_date, vehicle_no = v_vehicle, driver = v_driver, actual_kg = v_actual::numeric,
      front_photo = v_front, back_photo = v_back, updated_at = now(), updated_by = auth.uid()
    where id = v_d.id returning * into v_d;
  end if;
  delete from public.dispatch_lines where dispatch_id = v_d.id;
  for v_item in select value from jsonb_array_elements(p_lines) loop
    select l.*, m.code as mold_code, g.name as gauge_name into v_line from public.sales_order_lines l
      join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
    where l.id = nullif(v_item->>'line_id', '')::uuid and l.order_id = v_order.id;
    if not found then raise exception 'A size is not on order %', v_order.code; end if;
    if v_line.id = any(v_seen) then raise exception '% · % is on two lines', v_line.mold_code, v_line.gauge_name; end if;
    v_seen := v_seen || v_line.id;
    v_pipes := v_item->>'pipes';
    if v_pipes is null or v_pipes !~ '^[0-9]{1,5}$' then
      raise exception 'Pipes must be a whole number (% · %)', v_line.mold_code, v_line.gauge_name;
    end if;
    continue when v_pipes::integer = 0;
    if v_pipes::integer > v_line.qty_pipes - v_line.sent_pipes then
      raise exception 'Only % pipes of % · % are left to send', v_line.qty_pipes - v_line.sent_pipes, v_line.mold_code, v_line.gauge_name;
    end if;
    insert into public.dispatch_lines(dispatch_id, line_id, mold_id, gauge_id, pipes, expected_kg)
    values (v_d.id, v_line.id, v_line.mold_id, v_line.gauge_id, v_pipes::integer,
      round(v_pipes::integer * private.size_avg_kg(v_line.mold_id, v_line.gauge_id), 3));
  end loop;
  perform private.sales_write(false);
  return v_d;
end;
$$;

create function private.dispatch_result(p_dispatch_id uuid, p_taken jsonb)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object('id', d.id, 'code', d.code, 'status', d.status, 'challan_code', d.challan_code, 'order_code', o.code,
    'order_status', o.status, 'taken', coalesce(p_taken, '[]'::jsonb))
  from public.dispatches d join public.sales_orders o on o.id = d.order_id where d.id = p_dispatch_id
$$;

-- 4. Save, post, cancel (FR-DSP-007 to 011, 014) --------------------------------------------------------------------------
create function public.save_dispatch(p_dispatch_id uuid, p_order_id uuid, p_date date, p_vehicle text, p_driver text,
  p_actual_kg text, p_front text, p_back text, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_d public.dispatches%rowtype;
begin
  if not private.require_access('dispatch.create') then perform private.raise_no_access(); end if;
  v_d := private.write_dispatch(p_dispatch_id, p_order_id, p_date, p_vehicle, p_driver, p_actual_kg, p_front, p_back, p_lines);
  if v_d.status <> 'draft' then raise exception 'Dispatch % is already posted', v_d.code; end if;
  return private.dispatch_result(v_d.id, null);
end;
$$;

-- Post (FR-DSP-011): saves the draft as given, then per size in one transaction: checks pipes left, consumes this order's
-- locks, takes the rest from the confirmed orders' locks (p_take_from; newest lock first), takes pipes off the oldest
-- bundles, issues the challan and sets Partly or Closed. Posting the same dispatch again returns it unchanged.
create function public.post_dispatch(p_dispatch_id uuid, p_order_id uuid, p_date date, p_vehicle text, p_driver text,
  p_actual_kg text, p_front text, p_back text, p_lines jsonb, p_take_from uuid[])
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_d public.dispatches%rowtype;
  v_order public.sales_orders%rowtype;
  v_dl record;
  v_res record;
  v_donor record;
  v_bundle record;
  v_stock integer;
  v_own integer;
  v_need integer;
  v_take integer;
  v_left integer;
  v_part uuid;
  v_short public.short_orders%rowtype;
  v_mine public.short_orders%rowtype;
  v_taken jsonb := '[]'::jsonb;
  v_no integer;
  v_pipes integer := 0;
begin
  if not private.require_access('dispatch.post') then perform private.raise_no_access(); end if;
  v_d := private.write_dispatch(p_dispatch_id, p_order_id, p_date, p_vehicle, p_driver, p_actual_kg, p_front, p_back, p_lines);
  if v_d.status <> 'draft' then return private.dispatch_result(v_d.id, null) || jsonb_build_object('already', true); end if;
  v_order := private.order_for_update(v_d.order_id);
  if v_d.dispatch_date is null then raise exception 'Choose the dispatch date'; end if;
  if v_d.vehicle_no is null then raise exception 'Enter the vehicle no'; end if;
  if v_d.driver is null then raise exception 'Enter the driver'; end if;
  if v_d.actual_kg is null then raise exception 'Enter the actual loaded weight'; end if;
  if v_d.front_photo is null or not exists(select 1 from storage.objects where bucket_id = 'dispatch-photos' and name = v_d.front_photo) then
    raise exception 'Take the photo of the front of the truck';
  end if;
  if v_d.back_photo is null or not exists(select 1 from storage.objects where bucket_id = 'dispatch-photos' and name = v_d.back_photo) then
    raise exception 'Take the photo of the back of the loaded truck';
  end if;
  if not exists(select 1 from public.dispatch_lines where dispatch_id = v_d.id) then raise exception 'Enter the pipes to send'; end if;

  for v_dl in select dl.*, m.code as mold_code, g.name as gauge_name from public.dispatch_lines dl
    join public.pipe_molds m on m.id = dl.mold_id join public.pipe_gauges g on g.id = dl.gauge_id
    where dl.dispatch_id = v_d.id order by dl.mold_id, dl.gauge_id
  loop
    perform private.lock_size(v_dl.mold_id, v_dl.gauge_id);
    v_stock := coalesce((select s.in_stock_pipes from private.size_stock() s where s.mold_id = v_dl.mold_id and s.gauge_id = v_dl.gauge_id), 0);
    if v_dl.pipes > v_stock then
      raise exception 'Only % pipes of % · % are in stock', v_stock, v_dl.mold_code, v_dl.gauge_name;
    end if;
    perform private.sales_write(true);
    -- This order's locks, oldest first.
    select coalesce(sum(pipes), 0) into v_own from public.stock_reservations where line_id = v_dl.line_id and state = 'active';
    v_left := least(v_dl.pipes, v_own);
    for v_res in select id, pipes from public.stock_reservations where line_id = v_dl.line_id and state = 'active'
      order by created_at, id for update
    loop
      exit when v_left <= 0;
      v_take := least(v_left, v_res.pipes);
      v_part := private.split_reservation(v_res.id, v_take);
      update public.stock_reservations set state = 'consumed', dispatch_id = v_d.id where id = v_part;
      v_left := v_left - v_take;
    end loop;
    -- More than this order's lock: from other orders' locks, only those the dispatcher confirmed (FR-DSP-009).
    v_need := v_dl.pipes - least(v_dl.pipes, v_own);
    if v_need > 0 then
      select * into v_mine from public.short_orders where line_id = v_dl.line_id and status <> 'closed' for update;
      if not found then raise exception 'Only % pipes of % · % are locked to this order', v_own, v_dl.mold_code, v_dl.gauge_name; end if;
      for v_donor in select * from private.size_donors(v_dl.mold_id, v_dl.gauge_id, v_order.id) loop
        exit when v_need <= 0;
        if not (v_donor.order_id = any(coalesce(p_take_from, '{}'))) then
          raise exception 'Pipes locked to % are needed. Open the dispatch again to confirm.', v_donor.code using errcode = 'DSP01';
        end if;
        v_take := least(v_need, v_donor.pipes);
        v_left := v_take;
        for v_res in select * from public.stock_reservations where order_id = v_donor.order_id and mold_id = v_dl.mold_id
          and gauge_id = v_dl.gauge_id and state = 'active' order by created_at desc, id for update
        loop
          exit when v_left <= 0;
          v_part := private.split_reservation(v_res.id, least(v_left, v_res.pipes));
          update public.stock_reservations set state = 'released', released_at = now() where id = v_part;
          -- The giving order waits again, at the front of Short orders.
          if v_res.short_order_id is not null then
            update public.short_orders set status = 'open', queued_at = private.short_front(v_dl.mold_id, v_dl.gauge_id, id)
            where id = v_res.short_order_id;
          else
            select * into v_short from public.short_orders where line_id = v_res.line_id;
            if found then
              update public.short_orders set needed_pipes = needed_pipes + least(v_left, v_res.pipes), status = 'open',
                closed_at = null, queued_at = private.short_front(v_dl.mold_id, v_dl.gauge_id, id)
              where id = v_short.id;
            else
              insert into public.short_orders(line_id, order_id, mold_id, gauge_id, needed_pipes, queued_at)
              values (v_res.line_id, v_res.order_id, v_dl.mold_id, v_dl.gauge_id, least(v_left, v_res.pipes),
                private.short_front(v_dl.mold_id, v_dl.gauge_id, null));
            end if;
          end if;
          v_left := v_left - least(v_left, v_res.pipes);
        end loop;
        insert into public.stock_reservations(line_id, order_id, mold_id, gauge_id, pipes, source, short_order_id, state, dispatch_id, created_by)
        values (v_dl.line_id, v_order.id, v_dl.mold_id, v_dl.gauge_id, v_take, 'transfer', v_mine.id, 'consumed', v_d.id, auth.uid());
        insert into public.sales_audit(order_id, action, after, by) values
          (v_donor.order_id, 'lock_given', jsonb_build_object('pipes', v_take, 'mold_code', v_dl.mold_code, 'gauge_name', v_dl.gauge_name,
            'to_order', v_order.code, 'dispatch', v_d.code), auth.uid()),
          (v_order.id, 'lock_taken', jsonb_build_object('pipes', v_take, 'mold_code', v_dl.mold_code, 'gauge_name', v_dl.gauge_name,
            'from_order', v_donor.code, 'dispatch', v_d.code), auth.uid());
        v_taken := v_taken || jsonb_build_object('order_code', v_donor.code, 'pipes', v_take, 'mold_code', v_dl.mold_code,
          'gauge_name', v_dl.gauge_name);
        v_need := v_need - v_take;
      end loop;
      if v_need > 0 then
        raise exception 'Only % pipes of % · % are locked to orders', v_dl.pipes - v_need, v_dl.mold_code, v_dl.gauge_name;
      end if;
      if v_mine.needed_pipes <= coalesce((select sum(pipes) from public.stock_reservations where short_order_id = v_mine.id
        and state <> 'released'), 0) then
        update public.short_orders set status = 'filled' where id = v_mine.id;
      end if;
    end if;
    -- Off the bundles: opening stock first, then the oldest made (FR-DSP-011); a bundle may be taken in part. Pipe making's
    -- guard lets bundles change only with pipe_write on; private.pipe_bundle_pipes_left allows pipes_left with sales_write.
    v_left := v_dl.pipes;
    perform private.pipe_write(true);
    for v_bundle in select b.id, b.pipes_left, b.per_pipe_kg from public.pipe_bundles b left join public.pipe_runs r on r.id = b.run_id
      where not b.is_deleted and b.pipes_left > 0 and coalesce(b.mold_id, r.mold_id) = v_dl.mold_id
        and coalesce(b.gauge_id, r.gauge_id) = v_dl.gauge_id
      order by b.is_opening desc, b.created_at, b.id for update of b
    loop
      exit when v_left <= 0;
      v_take := least(v_left, v_bundle.pipes_left);
      update public.pipe_bundles set pipes_left = pipes_left - v_take where id = v_bundle.id;
      insert into public.dispatch_stock_moves(dispatch_id, dispatch_line_id, bundle_id, pipes, kg)
      values (v_d.id, v_dl.id, v_bundle.id, v_take, round(v_take * v_bundle.per_pipe_kg, 3));
      v_left := v_left - v_take;
    end loop;
    perform private.pipe_write(false);
    update public.sales_order_lines set sent_pipes = sent_pipes + v_dl.pipes where id = v_dl.line_id;
    v_pipes := v_pipes + v_dl.pipes;
  end loop;

  perform private.sales_write(true);
  v_no := private.next_document_no('CHL');
  update public.dispatches set status = 'posted', challan_no = v_no, challan_code = private.doc_code('CHL', v_no),
    expected_kg = (select coalesce(sum(expected_kg), 0) from public.dispatch_lines where dispatch_id = v_d.id),
    tolerance_pct = (select tolerance_pct from public.big_slitting_settings where id), posted_at = now(), posted_by = auth.uid(),
    updated_at = now(), updated_by = auth.uid()
  where id = v_d.id returning * into v_d;
  if not exists(select 1 from public.sales_order_lines where order_id = v_order.id and sent_pipes < qty_pipes) then
    -- Fully sent: nothing is left to lock or make for it.
    update public.stock_reservations set state = 'released', released_at = now() where order_id = v_order.id and state = 'active';
    update public.short_orders set status = 'closed', closed_at = now() where order_id = v_order.id and status = 'open';
    update public.sales_orders set status = 'closed', closed_at = now(), closed_by = auth.uid(), updated_at = now(), updated_by = auth.uid() where id = v_order.id;
  else
    update public.sales_orders set status = 'partly', updated_at = now(), updated_by = auth.uid() where id = v_order.id;
  end if;
  insert into public.sales_audit(order_id, action, after, by)
  values (v_order.id, 'dispatched', jsonb_build_object('dispatch', v_d.code, 'challan', v_d.challan_code, 'pipes', v_pipes,
    'actual_kg', v_d.actual_kg), auth.uid());
  perform private.sales_write(false);
  for v_dl in select distinct mold_id, gauge_id from public.dispatch_lines where dispatch_id = v_d.id order by mold_id, gauge_id loop
    perform private.allocate_production_pipes(v_dl.mold_id, v_dl.gauge_id);
  end loop;
  return private.dispatch_result(v_d.id, v_taken);
end;
$$;

-- Cancel (FR-DSP-014; Admin only, reason): pipes back to their bundles and locked again to the order (released when the
-- order was closed short); the order returns to Approved or Partly; the challan stays void; the record stays.
create function public.cancel_dispatch(p_dispatch_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_d public.dispatches%rowtype;
  v_order public.sales_orders%rowtype;
  v_reason text;
  v_size record;
  v_move record;
  v_line record;
  v_relock boolean;
begin
  perform private.require_admin();
  v_reason := private.check_reason(p_reason, true);
  perform pg_advisory_xact_lock(hashtextextended('dispatch:' || p_dispatch_id::text, 0));
  select * into v_d from public.dispatches where id = p_dispatch_id for update;
  if not found then raise exception 'Dispatch not found'; end if;
  if v_d.status <> 'posted' then raise exception 'Only a posted dispatch can be cancelled'; end if;
  v_order := private.order_for_update(v_d.order_id);
  for v_size in select distinct mold_id, gauge_id from public.dispatch_lines where dispatch_id = v_d.id order by mold_id, gauge_id loop
    perform private.lock_size(v_size.mold_id, v_size.gauge_id);
  end loop;
  v_relock := v_order.status in ('approved', 'partly', 'closed');
  perform private.sales_write(true);
  perform private.pipe_write(true);
  for v_move in select bundle_id, pipes from public.dispatch_stock_moves where dispatch_id = v_d.id order by bundle_id loop
    update public.pipe_bundles set pipes_left = pipes_left + v_move.pipes where id = v_move.bundle_id;
  end loop;
  perform private.pipe_write(false);
  if v_relock then
    update public.stock_reservations set state = 'active', dispatch_id = null where dispatch_id = v_d.id and state = 'consumed';
  else
    update public.stock_reservations set state = 'released', released_at = now() where dispatch_id = v_d.id and state = 'consumed';
  end if;
  for v_line in select line_id, pipes from public.dispatch_lines where dispatch_id = v_d.id loop
    update public.sales_order_lines set sent_pipes = sent_pipes - v_line.pipes where id = v_line.line_id;
  end loop;
  if v_relock then
    update public.sales_orders set status = case when exists(select 1 from public.sales_order_lines where order_id = v_order.id
      and sent_pipes > 0) then 'partly' else 'approved' end, closed_at = null, closed_by = null, updated_at = now(), updated_by = auth.uid()
    where id = v_order.id;
  end if;
  update public.dispatches set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason,
    updated_at = now(), updated_by = auth.uid()
  where id = v_d.id;
  insert into public.sales_audit(order_id, action, after, note, by)
  values (v_order.id, 'dispatch_cancelled', jsonb_build_object('dispatch', v_d.code, 'challan', v_d.challan_code,
    'pipes', (select sum(pipes) from public.dispatch_lines where dispatch_id = v_d.id), 'relocked', v_relock), v_reason, auth.uid());
  perform private.sales_write(false);
  if not v_relock then
    for v_size in select distinct mold_id, gauge_id from public.dispatch_lines where dispatch_id = v_d.id order by mold_id, gauge_id loop
      perform private.allocate_production_pipes(v_size.mold_id, v_size.gauge_id);
    end loop;
  end if;
  return private.dispatch_result(v_d.id, null);
end;
$$;

-- 5. Reads: pipes and kg only, never money (FR-SAL-024) -----------------------------------------------------------------
-- Ready (FR-DSP-006): approved or partly dispatched orders with locked pipes or a draft, oldest approval first.
create function public.list_dispatch_ready()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('dispatch.ready') then perform private.raise_no_access(); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_code', o.code, 'status', o.status,
    'customer_name', o.customer_name, 'customer_city', o.customer_city, 'required_on', o.required_on,
    'draft_id', d.id, 'draft_code', d.code,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('line_id', l.id, 'mold_code', m.code, 'mold_width_mm', m.width_mm,
        'mold_length_mm', m.length_mm, 'gauge_name', g.name, 'qty_pipes', l.qty_pipes, 'sent_pipes', l.sent_pipes, 'locked_pipes', k.pipes,
        'locked_kg', round(k.pipes * private.size_avg_kg(l.mold_id, l.gauge_id), 3)) order by l.line_no)
      from public.sales_order_lines l join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
      cross join lateral (select coalesce(sum(r.pipes), 0)::integer as pipes from public.stock_reservations r
        where r.line_id = l.id and r.state = 'active') k
      where l.order_id = o.id and k.pipes > 0), '[]'::jsonb)) order by o.approved_at, o.code)
    from public.sales_orders o left join public.dispatches d on d.order_id = o.id and d.status = 'draft'
    where o.status in ('approved', 'partly')
      and (d.id is not null or exists(select 1 from public.stock_reservations r where r.order_id = o.id and r.state = 'active'))),
    '[]'::jsonb);
end;
$$;

-- Dispatched (FR-DSP-006): posted and cancelled dispatches, newest first.
create function public.list_dispatches()
returns table(id uuid, code text, status text, challan_code text, order_id uuid, order_code text, customer_name text,
  customer_city text, dispatch_date date, vehicle_no text, pipes integer, expected_kg numeric, actual_kg numeric, posted_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('dispatch.dispatched') then perform private.raise_no_access(); end if;
  return query
  select d.id, d.code, d.status, d.challan_code, d.order_id, o.code, d.customer_name, d.customer_city, d.dispatch_date, d.vehicle_no,
    (select coalesce(sum(dl.pipes), 0)::integer from public.dispatch_lines dl where dl.dispatch_id = d.id), d.expected_kg, d.actual_kg, d.posted_at
  from public.dispatches d join public.sales_orders o on o.id = d.order_id
  where d.status <> 'draft'
  order by d.posted_at desc, d.code desc;
end;
$$;

-- New dispatch (FR-DSP-007 to 009): the order's customer copy and, per line, ordered, sent, locked, pipes in stock, kg per
-- pipe and the other orders whose locks it would take (in the order post_dispatch takes them); the next challan number,
-- today, the weight tolerance and the open draft.
create function public.dispatch_options(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_draft public.dispatches%rowtype;
begin
  if not private.require_access('dispatch.create') then perform private.raise_no_access(); end if;
  select * into v_order from public.sales_orders where id = p_order_id;
  if not found then return null; end if;
  select * into v_draft from public.dispatches where order_id = v_order.id and status = 'draft';
  return jsonb_build_object('order_id', v_order.id, 'order_code', v_order.code, 'status', v_order.status,
    'customer_name', v_order.customer_name, 'customer_city', v_order.customer_city, 'customer_address', v_order.customer_address,
    'customer_phone', v_order.customer_phone, 'today', public.pipe_factory_date(),
    'next_challan', private.doc_code('CHL', (select last_no + 1 from public.document_counters where code = 'CHL')),
    'tolerance_pct', (select tolerance_pct from public.big_slitting_settings where id),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('line_id', l.id, 'mold_id', l.mold_id, 'mold_code', m.code,
        'mold_width_mm', m.width_mm, 'mold_length_mm', m.length_mm, 'gauge_id', l.gauge_id, 'gauge_name', g.name, 'qty_pipes', l.qty_pipes,
        'sent_pipes', l.sent_pipes,
        'locked_pipes', (select coalesce(sum(r.pipes), 0) from public.stock_reservations r where r.line_id = l.id and r.state = 'active'),
        'in_stock', coalesce((select s.in_stock_pipes from private.size_stock() s where s.mold_id = l.mold_id and s.gauge_id = l.gauge_id), 0),
        'avg_kg_per_pipe', private.size_avg_kg(l.mold_id, l.gauge_id),
        'donors', coalesce((select jsonb_agg(jsonb_build_object('order_id', x.order_id, 'order_code', x.code, 'pipes', x.pipes)
          order by x.newest desc, x.code desc) from private.size_donors(l.mold_id, l.gauge_id, v_order.id) x), '[]'::jsonb))
      order by l.line_no)
      from public.sales_order_lines l join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
      where l.order_id = v_order.id), '[]'::jsonb),
    'draft', case when v_draft.id is null then null else jsonb_build_object('id', v_draft.id, 'code', v_draft.code,
      'dispatch_date', v_draft.dispatch_date, 'vehicle_no', v_draft.vehicle_no, 'driver', v_draft.driver, 'actual_kg', v_draft.actual_kg,
      'front_photo', v_draft.front_photo, 'back_photo', v_draft.back_photo,
      'lines', coalesce((select jsonb_agg(jsonb_build_object('line_id', dl.line_id, 'pipes', dl.pipes))
        from public.dispatch_lines dl where dl.dispatch_id = v_draft.id), '[]'::jsonb)) end);
end;
$$;

-- One dispatch (FR-DSP-012, 013): Dispatch users and those who see its order (FR-SAL-020).
create function public.get_dispatch(p_dispatch_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_d public.dispatches%rowtype;
  v_order public.sales_orders%rowtype;
begin
  if not private.can_any(array['dispatch.ready', 'dispatch.dispatched', 'sales_orders.list', 'approvals.approved']) then
    perform private.raise_no_access();
  end if;
  select * into v_d from public.dispatches where id = p_dispatch_id;
  if not found then return null; end if;
  select * into v_order from public.sales_orders where id = v_d.order_id;
  if not (private.can_any(array['dispatch.ready', 'dispatch.dispatched']) or private.order_visible(v_order.status)) then return null; end if;
  return jsonb_build_object('id', v_d.id, 'code', v_d.code, 'status', v_d.status, 'order_id', v_d.order_id, 'order_code', v_order.code,
    'order_status', v_order.status, 'customer_name', v_d.customer_name, 'customer_city', v_d.customer_city,
    'customer_address', v_d.customer_address, 'customer_phone', v_d.customer_phone, 'dispatch_date', v_d.dispatch_date,
    'vehicle_no', v_d.vehicle_no, 'driver', v_d.driver, 'expected_kg', v_d.expected_kg, 'actual_kg', v_d.actual_kg,
    'tolerance_pct', v_d.tolerance_pct, 'front_photo', v_d.front_photo, 'back_photo', v_d.back_photo, 'challan_code', v_d.challan_code,
    'posted_at', v_d.posted_at, 'posted_by_name', (select first_name from public.app_users where user_id = v_d.posted_by),
    'cancelled_at', v_d.cancelled_at, 'cancelled_by_name', (select first_name from public.app_users where user_id = v_d.cancelled_by),
    'cancel_reason', v_d.cancel_reason,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('line_id', dl.line_id, 'mold_code', m.code, 'mold_width_mm', m.width_mm,
        'mold_length_mm', m.length_mm, 'gauge_name', g.name, 'pipes', dl.pipes, 'expected_kg', dl.expected_kg) order by l.line_no)
      from public.dispatch_lines dl join public.sales_order_lines l on l.id = dl.line_id join public.pipe_molds m on m.id = dl.mold_id
      join public.pipe_gauges g on g.id = dl.gauge_id where dl.dispatch_id = v_d.id), '[]'::jsonb));
end;
$$;

-- An order's dispatches for its detail (FR-SAL-020): posted and cancelled, with pipes, actual kg and challan.
create function public.list_order_dispatches(p_order_id uuid)
returns table(id uuid, code text, status text, challan_code text, dispatch_date date, pipes integer, actual_kg numeric)
language plpgsql stable security definer set search_path=''
as $$
declare v_status text;
begin
  if not private.can_any(array['sales_orders.list', 'approvals.pending', 'approvals.approved', 'dispatch.dispatched']) then
    perform private.raise_no_access();
  end if;
  select o.status into v_status from public.sales_orders o where o.id = p_order_id;
  if v_status is null or not (private.order_visible(v_status) or private.require_access('dispatch.dispatched')) then return; end if;
  return query
  select d.id, d.code, d.status, d.challan_code, d.dispatch_date,
    (select coalesce(sum(dl.pipes), 0)::integer from public.dispatch_lines dl where dl.dispatch_id = d.id), d.actual_kg
  from public.dispatches d where d.order_id = p_order_id and d.status <> 'draft'
  order by d.posted_at, d.code;
end;
$$;

-- Home (FR-SAL-009): adds the Dispatch card's ready count (orders with locked pipes) to 20261208200000's counts.
create or replace function public.sales_home_counts()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return jsonb_build_object(
    'pending', case when private.require_access('approvals.pending') then (select count(*) from public.sales_orders where status = 'pending') end,
    'sent_back', case when private.require_access('sales_orders.list')
      then (select count(*) from public.sales_orders where status = 'sent_back') end,
    'short_sizes', case when private.require_access('short_orders.list')
      then (select count(distinct (mold_id, gauge_id)) from public.short_orders where status = 'open') end,
    'dispatch_ready', case when private.require_access('dispatch.ready')
      then (select count(distinct r.order_id) from public.stock_reservations r join public.sales_orders o on o.id = r.order_id
        where r.state = 'active' and o.status in ('approved', 'partly')) end);
end;
$$;

-- Orders list: unchanged from 20261208200000 except free pipes are counted once per size instead of once per line
-- (lead's #101 note).
create or replace function public.list_sales_orders()
returns table(id uuid, code text, status text, customer_name text, customer_city text, salesperson_name text, mine boolean,
  required_on date, reference text, price_pct integer, with_tax boolean, total numeric, total_kg numeric, kg_unknown_lines integer,
  avg_rate_per_kg numeric, sizes integer, pipes integer, short_sizes integer, locked_pipes integer, sent_pipes integer,
  lock_since timestamptz, decision_reason text, submitted_at timestamptz, approved_at timestamptz, created_at timestamptz,
  updated_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.can_any(array['sales_orders.list', 'approvals.pending', 'approvals.approved']) then perform private.raise_no_access(); end if;
  return query
  with stock as (select * from private.size_stock()),
  held as (select * from private.size_locked()),
  lines as (
    select l.order_id, count(*)::integer as sizes, sum(l.qty_pipes)::integer as pipes, sum(l.sent_pipes)::integer as sent,
      sum(l.qty_pipes * a.avg_kg_per_pipe) as live_kg, count(*) filter (where a.avg_kg_per_pipe is null)::integer as live_unknown,
      count(*) filter (where l.qty_pipes > greatest(0, coalesce(a.in_stock_pipes, 0) - coalesce(h.locked_pipes, 0)))::integer as not_free,
      count(*) filter (where exists(select 1 from public.short_orders so where so.line_id = l.id and so.status = 'open'))::integer as short_open
    from public.sales_order_lines l left join stock a on a.mold_id = l.mold_id and a.gauge_id = l.gauge_id
    left join held h on h.mold_id = l.mold_id and h.gauge_id = l.gauge_id
    group by l.order_id),
  locks as (
    select r.order_id, sum(r.pipes)::integer as locked, min(r.created_at) as since from public.stock_reservations r
    where r.state = 'active' group by r.order_id)
  select o.id, o.code, o.status, o.customer_name, o.customer_city, u.first_name, o.salesperson_id = auth.uid(), o.required_on, o.reference,
    o.price_pct, o.with_tax, o.total, case when o.submitted_at is null then round(li.live_kg, 3) else o.total_kg end,
    case when o.submitted_at is null then coalesce(li.live_unknown, 0) else o.kg_unknown_lines end, o.avg_rate_per_kg,
    coalesce(li.sizes, 0), coalesce(li.pipes, 0),
    case when o.status in ('approved', 'partly') then coalesce(li.short_open, 0)
      when o.status in ('draft', 'pending', 'sent_back') then coalesce(li.not_free, 0) else 0 end,
    coalesce(k.locked, 0), coalesce(li.sent, 0), k.since, o.decision_reason, o.submitted_at, o.approved_at, o.created_at, o.updated_at
  from public.sales_orders o left join lines li on li.order_id = o.id left join locks k on k.order_id = o.id
  left join public.app_users u on u.user_id = o.salesperson_id
  where private.order_visible(o.status)
  order by o.created_at desc;
end;
$$;

-- 6. Truck photos: private storage (FR-DSP-010) --------------------------------------------------------------------------
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('dispatch-photos', 'dispatch-photos', false, 10485760, array['image/jpeg'])
on conflict (id) do nothing;

create policy "Dispatch photos: Create dispatch uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'dispatch-photos' and private.can_read(array['dispatch.create'])
    and name ~ '^[0-9a-f-]{36}/(front|back)-[0-9a-f-]{36}\.jpg$');
create policy "Dispatch photos: Dispatch and order viewers read" on storage.objects for select to authenticated
  using (bucket_id = 'dispatch-photos'
    and private.can_read(array['dispatch.ready', 'dispatch.dispatched', 'dispatch.create', 'sales_orders.list', 'approvals.approved']));

-- 7. Grants ---------------------------------------------------------------------------------------------------------------
revoke all on function private.pipe_bundle_pipes_left(), private.dispatch_photo_ok(uuid, text, text), private.doc_code(text, integer),
  private.short_front(uuid, uuid, uuid), private.size_donors(uuid, uuid, uuid), private.split_reservation(uuid, integer),
  private.write_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb), private.dispatch_result(uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.save_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb),
  public.post_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb, uuid[]), public.cancel_dispatch(uuid, text),
  public.list_dispatch_ready(), public.list_dispatches(), public.dispatch_options(uuid), public.get_dispatch(uuid),
  public.list_order_dispatches(uuid) from public, anon;
grant execute on function public.save_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb),
  public.post_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb, uuid[]), public.cancel_dispatch(uuid, text),
  public.list_dispatch_ready(), public.list_dispatches(), public.dispatch_options(uuid), public.get_dispatch(uuid),
  public.list_order_dispatches(uuid) to authenticated;

-- 8. Access catalog (FR-SAL-008): generated by `npm run access:sql` from src/features/access/catalog.ts. ----------------

insert into public.app_access_catalog(key, process, kind, label, needs_key, is_active, sort) values
  ('receiving.available', 'receiving', 'section', 'Available', null::text, true, 10),
  ('receiving.history', 'receiving', 'section', 'History', null::text, true, 20),
  ('receiving.receive_coil', 'receiving', 'operation', 'Receive coil', 'receiving.available', true, 30),
  ('big_slitting.available', 'big_slitting', 'section', 'Available coils', null::text, true, 40),
  ('big_slitting.inventory', 'big_slitting', 'section', 'Inventory', null::text, true, 50),
  ('big_slitting.history', 'big_slitting', 'section', 'History', null::text, true, 60),
  ('big_slitting.slit_coil', 'big_slitting', 'operation', 'Slit coil', 'big_slitting.available', true, 70),
  ('washing.ready', 'washing', 'section', 'Ready to wash', null::text, true, 80),
  ('washing.in_washing', 'washing', 'section', 'In washing', null::text, true, 90),
  ('washing.inventory', 'washing', 'section', 'Inventory', null::text, true, 100),
  ('washing.start', 'washing', 'operation', 'Start washing', 'washing.ready', true, 110),
  ('washing.weigh_out', 'washing', 'operation', 'Weigh out', 'washing.in_washing', true, 120),
  ('cold_rolling.ready', 'cold_rolling', 'section', 'Ready to roll', null::text, true, 130),
  ('cold_rolling.in_rolling', 'cold_rolling', 'section', 'In rolling', null::text, true, 140),
  ('cold_rolling.inventory', 'cold_rolling', 'section', 'Inventory', null::text, true, 150),
  ('cold_rolling.start', 'cold_rolling', 'operation', 'Start rolling', 'cold_rolling.ready', true, 160),
  ('cold_rolling.finish', 'cold_rolling', 'operation', 'Finish rolling', 'cold_rolling.in_rolling', true, 170),
  ('small_slitting.available', 'small_slitting', 'section', 'Available coils', null::text, true, 180),
  ('small_slitting.inventory', 'small_slitting', 'section', 'Inventory', null::text, true, 190),
  ('small_slitting.history', 'small_slitting', 'section', 'History', null::text, true, 200),
  ('small_slitting.slit_coil', 'small_slitting', 'operation', 'Slit coil', 'small_slitting.available', true, 210),
  ('pipe_making.my_machines', 'pipe_making', 'section', 'My machines', null::text, true, 220),
  ('pipe_making.on_machine', 'pipe_making', 'section', 'On machine', null::text, true, 230),
  ('pipe_making.inventory', 'pipe_making', 'section', 'Inventory', null::text, true, 240),
  ('pipe_making.all_machines', 'pipe_making', 'section', 'All machines', null::text, true, 250),
  ('pipe_making.load_strip', 'pipe_making', 'operation', 'Load strip', 'pipe_making.my_machines', true, 260),
  ('pipe_making.start_process', 'pipe_making', 'operation', 'Start process', 'pipe_making.my_machines', true, 270),
  ('pipe_making.add_bundle', 'pipe_making', 'operation', 'Add bundle', 'pipe_making.my_machines', true, 280),
  ('pipe_making.add_production', 'pipe_making', 'operation', 'Add pipe production', 'pipe_making.on_machine', true, 290),
  ('pipe_making.end_complete', 'pipe_making', 'operation', 'End & complete', 'pipe_making.my_machines', true, 300),
  ('pipe_making.correct_bundle', 'pipe_making', 'operation', 'Correct bundle', 'pipe_making.inventory', true, 310),
  ('molds.list', 'molds', 'section', 'Molds list', null::text, true, 320),
  ('molds.edit', 'molds', 'operation', 'Add / edit molds', 'molds.list', true, 330),
  ('gauges.list', 'gauges', 'section', 'Gauges list', null::text, true, 340),
  ('gauges.edit', 'gauges', 'operation', 'Add / edit gauges', 'gauges.list', true, 350),
  ('machines.list', 'machines', 'section', 'Machines list', null::text, true, 360),
  ('machines.edit', 'machines', 'operation', 'Add / edit machines', 'machines.list', true, 370),
  ('machines.set_mold_gauge', 'machines', 'operation', 'Set mold & gauge', 'machines.list', true, 380),
  ('operators.assign', 'machines', 'operation', 'Assign operators', 'machines.list', true, 390),
  ('sales_orders.list', 'sales_orders', 'section', 'Orders', null::text, true, 400),
  ('sales_orders.edit', 'sales_orders', 'operation', 'Create / edit order', 'sales_orders.list', true, 410),
  ('sales_orders.submit', 'sales_orders', 'operation', 'Submit to CEO', 'sales_orders.list', true, 420),
  ('approvals.pending', 'approvals', 'section', 'Pending', null::text, true, 430),
  ('approvals.approved', 'approvals', 'section', 'Approved', null::text, true, 440),
  ('approvals.decide', 'approvals', 'operation', 'Approve / reject', 'approvals.pending', true, 450),
  ('customers.list', 'customers', 'section', 'Customers list', null::text, true, 460),
  ('customers.edit', 'customers', 'operation', 'Add / edit customers', 'customers.list', true, 470),
  ('prices.list', 'prices', 'section', 'Prices list', null::text, true, 480),
  ('prices.edit', 'prices', 'operation', 'Add / edit prices', 'prices.list', true, 490),
  ('short_orders.list', 'short_orders', 'section', 'Short orders', null::text, true, 500),
  ('dispatch.ready', 'dispatch', 'section', 'Ready', null::text, true, 510),
  ('dispatch.dispatched', 'dispatch', 'section', 'Dispatched', null::text, true, 520),
  ('dispatch.create', 'dispatch', 'operation', 'Create dispatch', 'dispatch.ready', true, 530),
  ('dispatch.post', 'dispatch', 'operation', 'Post dispatch', 'dispatch.ready', true, 540),
  ('users.list', 'users', 'section', 'Users list', null::text, true, 550),
  ('roles.list', 'roles', 'section', 'Roles list', null::text, true, 560),
  ('opening_stock.list', 'opening_stock', 'section', 'Opening stock', null::text, true, 570),
  ('opening_stock.enter', 'opening_stock', 'operation', 'Enter opening stock', 'opening_stock.list', true, 580),
  ('slitting_planner.use', 'slitting_planner', 'section', 'Slitting planner', null::text, true, 590)
on conflict (key) do update set process = excluded.process, kind = excluded.kind, label = excluded.label,
  needs_key = excluded.needs_key, is_active = excluded.is_active, sort = excluded.sort;

update public.app_access_catalog set is_active = false
where key not in ('receiving.available', 'receiving.history', 'receiving.receive_coil', 'big_slitting.available', 'big_slitting.inventory', 'big_slitting.history', 'big_slitting.slit_coil', 'washing.ready', 'washing.in_washing', 'washing.inventory', 'washing.start', 'washing.weigh_out', 'cold_rolling.ready', 'cold_rolling.in_rolling', 'cold_rolling.inventory', 'cold_rolling.start', 'cold_rolling.finish', 'small_slitting.available', 'small_slitting.inventory', 'small_slitting.history', 'small_slitting.slit_coil', 'pipe_making.my_machines', 'pipe_making.on_machine', 'pipe_making.inventory', 'pipe_making.all_machines', 'pipe_making.load_strip', 'pipe_making.start_process', 'pipe_making.add_bundle', 'pipe_making.add_production', 'pipe_making.end_complete', 'pipe_making.correct_bundle', 'molds.list', 'molds.edit', 'gauges.list', 'gauges.edit', 'machines.list', 'machines.edit', 'machines.set_mold_gauge', 'operators.assign', 'sales_orders.list', 'sales_orders.edit', 'sales_orders.submit', 'approvals.pending', 'approvals.approved', 'approvals.decide', 'customers.list', 'customers.edit', 'prices.list', 'prices.edit', 'short_orders.list', 'dispatch.ready', 'dispatch.dispatched', 'dispatch.create', 'dispatch.post', 'users.list', 'roles.list', 'opening_stock.list', 'opening_stock.enter', 'slitting_planner.use');

commit;
