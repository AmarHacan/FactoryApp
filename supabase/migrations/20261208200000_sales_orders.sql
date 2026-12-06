-- PROP-029 (SAL-002; docs/41 FR-SAL-008 to FR-SAL-025, DEC-058; User Flow Design/sales/sales-frd.md, design rev 15
-- approved by the owner 6 Dec 2026): Sales part 2, orders, CEO approval, locking by pipe quantity and Short orders.
--  * sales_orders: SO-0001… from document_counters, issued once on the first save; a copy of the customer (editing the
--    customer never changes an order); Draft → Pending → Approved, Pending → Sent back → Pending, Pending → Rejected,
--    Approved → Closed short, Draft / Pending / Sent back → Cancelled (FR-SAL-014; Partly and Closed come with SAL-003).
--  * sales_order_lines: one line per pipe size (mold) × gauge, in pipes. Submit saves the base rate, the rate per length
--    (base × (1 + %), whole rupees), the amount and the weight (pipes × average kg per pipe of that size × gauge; null
--    when no bundle of it was ever made, FR-SAL-012); the order keeps the totals, total kg and average Rs/kg.
--  * stock_reservations: locks by quantity, never by bundle (FR-SAL-019). free = pipes in inventory − active locks.
--    Approval locks min(ordered, free now) per line; the rest is a short_orders row, filled oldest first by new pipes.
--  * Production fills short orders (FR-SAL-022): an AFTER trigger on pipe_bundles calls allocate_production_pipes when
--    pipes are added (add_pipe_bundle, opening stock entry or edit, a correction up), so those functions are unchanged.
--    Every lock and fill takes one advisory lock per size × gauge, so two bundles never over-fill one short order.
--  * sales_audit: submit, save, CEO edit, send back, reject, approve, short fill, close short and cancel (FR-SAL-025).
--  * Money (FR-SAL-024) is returned only to Sales orders, Approvals and Prices keys; list_short_orders and
--    pipe_size_locks (Short orders, Pipe making) return pipes and kg only. Tables: row security on, no client grants.
--  * New tables, functions and one trigger; nothing existing changes shape, so the app works before and after apply.
begin;

-- 1. Tables --------------------------------------------------------------------------------------------------------------
create table public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  so_no integer not null unique check (so_no > 0),
  code text not null unique check (code ~ '^SO-[0-9]{4,}$'),
  customer_id uuid not null references public.customers(id) on delete restrict,
  customer_code text not null,
  customer_name text not null,
  customer_city text not null,
  customer_address text,
  customer_phone text not null,
  required_on date not null,
  reference text check (reference = btrim(reference) and char_length(reference) between 1 and 40),
  status text not null default 'draft'
    check (status in ('draft','pending','sent_back','rejected','approved','partly','closed','closed_short','cancelled')),
  price_pct integer check (price_pct between -20 and 15),
  with_tax boolean not null default false,
  tax_rate_pct numeric(5,2) check (tax_rate_pct between 0 and 100),
  subtotal numeric(14,2),
  tax_amount numeric(14,2),
  total numeric(14,2),
  total_kg numeric(18,3),
  kg_unknown_lines integer not null default 0 check (kg_unknown_lines >= 0),
  avg_rate_per_kg numeric(12,2),
  salesperson_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users(id) on delete restrict,
  submitted_at timestamptz,
  submitted_by uuid references auth.users(id) on delete restrict,
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete restrict,
  decision_reason text check (decision_reason = btrim(decision_reason) and char_length(decision_reason) between 1 and 200),
  approved_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references auth.users(id) on delete restrict,
  close_reason text check (close_reason = btrim(close_reason) and char_length(close_reason) between 1 and 200),
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete restrict,
  cancel_reason text check (cancel_reason = btrim(cancel_reason) and char_length(cancel_reason) between 1 and 200),
  -- Submitted orders carry their % and money; a draft (or a draft cancelled) may not.
  constraint sales_orders_priced check (status in ('draft','cancelled')
    or (price_pct is not null and subtotal is not null and tax_amount is not null and total is not null and submitted_at is not null)),
  constraint sales_orders_tax check (tax_rate_pct is null or with_tax),
  constraint sales_orders_reason check (status not in ('sent_back','rejected') or decision_reason is not null),
  constraint sales_orders_approved check (status not in ('approved','partly','closed','closed_short') or approved_at is not null),
  constraint sales_orders_closed_short check (status <> 'closed_short' or (closed_at is not null and close_reason is not null)),
  constraint sales_orders_cancelled check ((status = 'cancelled') = (cancelled_at is not null))
);
create index sales_orders_status_idx on public.sales_orders(status, created_at desc);

create table public.sales_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  line_no integer not null check (line_no > 0),
  mold_id uuid not null references public.pipe_molds(id) on delete restrict,
  gauge_id uuid not null references public.pipe_gauges(id) on delete restrict,
  qty_pipes integer not null check (qty_pipes between 1 and 99999),
  weight_kg numeric(18,3) check (weight_kg > 0),
  base_rate_per_length numeric(12,2) check (base_rate_per_length > 0),
  rate_per_length numeric(12,2) check (rate_per_length >= 0),
  amount numeric(14,2) check (amount >= 0),
  sent_pipes integer not null default 0 check (sent_pipes >= 0 and sent_pipes <= qty_pipes),
  unique (order_id, line_no),
  unique (order_id, mold_id, gauge_id)
);
create index sales_order_lines_size_idx on public.sales_order_lines(mold_id, gauge_id);

create table public.short_orders (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null unique references public.sales_order_lines(id) on delete restrict,
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  mold_id uuid not null references public.pipe_molds(id) on delete restrict,
  gauge_id uuid not null references public.pipe_gauges(id) on delete restrict,
  needed_pipes integer not null check (needed_pipes > 0),
  -- Oldest first by this time (approval; SAL-003 moves an order to the front).
  queued_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open','filled','closed')),
  closed_at timestamptz,
  constraint short_orders_closed check ((status = 'closed') = (closed_at is not null))
);
create index short_orders_open_idx on public.short_orders(mold_id, gauge_id, queued_at) where status = 'open';

create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references public.sales_order_lines(id) on delete restrict,
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  mold_id uuid not null references public.pipe_molds(id) on delete restrict,
  gauge_id uuid not null references public.pipe_gauges(id) on delete restrict,
  pipes integer not null check (pipes > 0),
  source text not null check (source in ('approval','production')),
  short_order_id uuid references public.short_orders(id) on delete restrict,
  state text not null default 'active' check (state in ('active','released','consumed')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete restrict,
  released_at timestamptz,
  constraint stock_reservations_source check ((source = 'production') = (short_order_id is not null)),
  constraint stock_reservations_released check ((state = 'released') = (released_at is not null))
);
create index stock_reservations_active_idx on public.stock_reservations(mold_id, gauge_id) where state = 'active';
create index stock_reservations_line_idx on public.stock_reservations(line_id);
create index stock_reservations_short_idx on public.stock_reservations(short_order_id) where short_order_id is not null;

create table public.sales_audit (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  action text not null check (action in ('created','saved','submitted','ceo_edit','sent_back','rejected','approved','short_fill',
    'closed_short','cancelled')),
  before jsonb,
  after jsonb,
  note text,
  by uuid references auth.users(id) on delete restrict,
  at timestamptz not null default now()
);
create index sales_audit_order_idx on public.sales_audit(order_id, at);

-- Lines are replaced while an order is a draft, sent back or pending (CEO edit); only their functions may delete them.
create function private.sales_guard_lines()
returns trigger language plpgsql set search_path=''
as $$
begin
  if coalesce(current_setting('factoryapp.sales_write', true), 'off') <> 'on' then
    raise exception 'Sales records change only through their functions';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

do $$
declare v_table text;
begin
  foreach v_table in array array['sales_orders','sales_order_lines','short_orders','stock_reservations','sales_audit'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.%I()',
      v_table || '_guard', v_table, case when v_table = 'sales_order_lines' then 'sales_guard_lines' else 'sales_guard' end);
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public, anon, authenticated', v_table);
  end loop;
end;
$$;

-- 2. Stock, locks and prices per size × gauge (FR-SAL-012, 019) ----------------------------------------------------------
-- A bundle's size is its process's copy, or for an opening bundle its own copy (PROP-016 part 4). In stock = every saved
-- bundle (SAL-003 changes this to the pipes left after dispatch); avg kg per pipe = over every saved bundle of the size.
create function private.size_stock()
returns table(mold_id uuid, gauge_id uuid, in_stock_pipes integer, avg_kg_per_pipe numeric)
language sql stable security definer set search_path=''
as $$
  select coalesce(b.mold_id, r.mold_id), coalesce(b.gauge_id, r.gauge_id), sum(b.pipes_qty)::integer, round(avg(b.per_pipe_kg), 3)
  from public.pipe_bundles b left join public.pipe_runs r on r.id = b.run_id
  where not b.is_deleted and coalesce(b.gauge_id, r.gauge_id) is not null
  group by 1, 2
$$;

create function private.size_locked()
returns table(mold_id uuid, gauge_id uuid, locked_pipes integer)
language sql stable security definer set search_path=''
as $$
  select s.mold_id, s.gauge_id, sum(s.pipes)::integer from public.stock_reservations s where s.state = 'active' group by 1, 2
$$;

create function private.size_free(p_mold uuid, p_gauge uuid)
returns integer language sql stable security definer set search_path=''
as $$
  select greatest(0,
    coalesce((select s.in_stock_pipes from private.size_stock() s where s.mold_id = p_mold and s.gauge_id = p_gauge), 0)
    - coalesce((select l.locked_pipes from private.size_locked() l where l.mold_id = p_mold and l.gauge_id = p_gauge), 0))
$$;

create function private.size_avg_kg(p_mold uuid, p_gauge uuid)
returns numeric language sql stable security definer set search_path=''
as $$ select s.avg_kg_per_pipe from private.size_stock() s where s.mold_id = p_mold and s.gauge_id = p_gauge $$;

-- One lock per size × gauge for every lock, fill and release, so free pipes are counted by one caller at a time.
create function private.lock_size(p_mold uuid, p_gauge uuid)
returns void language sql set search_path=''
as $$ select pg_advisory_xact_lock(hashtextextended('sales_size:' || p_mold::text || ':' || p_gauge::text, 0)) $$;

-- The base price per length that applies today: started, and still active or replaced only after today.
create function private.price_today(p_mold uuid, p_gauge uuid)
returns numeric language sql stable security definer set search_path=''
as $$
  select p.rate_per_length from public.pipe_prices p
  where p.mold_id = p_mold and p.gauge_id = p_gauge and p.effective_from <= current_date
    and (p.is_active or p.replaced_from > current_date)
  order by p.effective_from desc limit 1
$$;

-- 3. Production fills short orders (FR-SAL-022) -------------------------------------------------------------------------
-- Locks free pipes of one size × gauge to its open short orders, oldest first, up to what each still needs. Returns the
-- pipes locked. Called after pipes are added and before an approval counts free pipes.
create function private.allocate_production_pipes(p_mold uuid, p_gauge uuid)
returns integer language plpgsql security definer set search_path=''
as $$
declare
  v_free integer;
  v_short public.short_orders%rowtype;
  v_left integer;
  v_take integer;
  v_total integer := 0;
begin
  perform private.lock_size(p_mold, p_gauge);
  v_free := private.size_free(p_mold, p_gauge);
  if v_free <= 0 then return 0; end if;
  perform private.sales_write(true);
  for v_short in
    select * from public.short_orders where mold_id = p_mold and gauge_id = p_gauge and status = 'open'
    order by queued_at, id for update
  loop
    exit when v_free <= 0;
    v_left := v_short.needed_pipes - coalesce((select sum(pipes) from public.stock_reservations
      where short_order_id = v_short.id and state <> 'released'), 0);
    continue when v_left <= 0;
    v_take := least(v_left, v_free);
    insert into public.stock_reservations(line_id, order_id, mold_id, gauge_id, pipes, source, short_order_id, created_by)
    values (v_short.line_id, v_short.order_id, p_mold, p_gauge, v_take, 'production', v_short.id, auth.uid());
    if v_take = v_left then update public.short_orders set status = 'filled' where id = v_short.id; end if;
    insert into public.sales_audit(order_id, action, after, by)
    values (v_short.order_id, 'short_fill', jsonb_build_object('line_id', v_short.line_id, 'pipes', v_take, 'left', v_left - v_take), auth.uid());
    v_free := v_free - v_take;
    v_total := v_total + v_take;
  end loop;
  perform private.sales_write(false);
  return v_total;
end;
$$;

create function private.fill_short_orders_from_bundle()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_mold uuid; v_gauge uuid;
begin
  if new.is_deleted or (tg_op = 'UPDATE' and new.pipes_qty <= old.pipes_qty) then return null; end if;
  if new.run_id is null then
    v_mold := new.mold_id; v_gauge := new.gauge_id;
  else
    select mold_id, gauge_id into v_mold, v_gauge from public.pipe_runs where id = new.run_id;
  end if;
  if v_mold is not null and v_gauge is not null then perform private.allocate_production_pipes(v_mold, v_gauge); end if;
  return null;
end;
$$;

create trigger pipe_bundles_fill_short_orders after insert or update of pipes_qty on public.pipe_bundles
for each row execute function private.fill_short_orders_from_bundle();

-- 4. Order helpers --------------------------------------------------------------------------------------------------------
create function private.order_for_update(p_order_id uuid)
returns public.sales_orders language plpgsql security definer set search_path=''
as $$
declare v_order public.sales_orders%rowtype;
begin
  select * into v_order from public.sales_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  return v_order;
end;
$$;

-- What a CEO edit changes, for the history (FR-SAL-017).
create function private.order_snapshot(p_order_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object('price_pct', o.price_pct, 'with_tax', o.with_tax, 'total', o.total,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('mold_code', m.code, 'gauge_name', g.name, 'pipes', l.qty_pipes) order by l.line_no)
      from public.sales_order_lines l join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
      where l.order_id = o.id), '[]'::jsonb))
  from public.sales_orders o where o.id = p_order_id
$$;

-- Replaces an order's lines with p_lines ([{mold_id, gauge_id, pipes}], at least one, one line per size × gauge).
create function private.write_order_lines(p_order_id uuid, p_lines jsonb)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_line jsonb;
  v_n integer := 0;
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
  v_pipes text;
  v_seen text[] := '{}';
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one size';
  end if;
  perform private.sales_write(true);
  delete from public.sales_order_lines where order_id = p_order_id;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_n := v_n + 1;
    select * into v_mold from public.pipe_molds where id = nullif(v_line->>'mold_id', '')::uuid;
    if not found then raise exception 'Choose the pipe size (line %)', v_n; end if;
    select * into v_gauge from public.pipe_gauges where id = nullif(v_line->>'gauge_id', '')::uuid and mold_id = v_mold.id;
    if not found then raise exception 'Choose a gauge of % (line %)', v_mold.code, v_n; end if;
    if not v_mold.is_active then raise exception 'Mold % is inactive', v_mold.code; end if;
    if not v_gauge.is_active then raise exception 'Gauge % is inactive', v_gauge.name; end if;
    if (v_mold.id::text || v_gauge.id::text) = any(v_seen) then
      raise exception '% · % is on two lines. Put its pipes on one line.', v_mold.code, v_gauge.name;
    end if;
    v_seen := v_seen || (v_mold.id::text || v_gauge.id::text);
    v_pipes := v_line->>'pipes';
    if v_pipes is null or v_pipes !~ '^[0-9]{1,5}$' or v_pipes::integer = 0 then
      raise exception 'Pipes must be a whole number from 1 to 99999 (line %)', v_n;
    end if;
    insert into public.sales_order_lines(order_id, line_no, mold_id, gauge_id, qty_pipes)
    values (p_order_id, v_n, v_mold.id, v_gauge.id, v_pipes::integer);
  end loop;
  perform private.sales_write(false);
end;
$$;

-- Prices an order at p_pct (FR-SAL-013): base rate today, rate per length = base × (1 + %) in whole rupees, amount,
-- weight (null when no bundle of the size × gauge was ever made), tax at today's rate when the order uses Tax, totals,
-- total kg and average Rs/kg over the lines with a weight (FR-SAL-012).
create function private.price_order(p_order_id uuid, p_pct integer)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_line record;
  v_base numeric;
  v_with_tax boolean;
  v_tax numeric;
  v_sub numeric;
  v_kg numeric;
  v_kg_amount numeric;
begin
  if p_pct is null then raise exception 'Enter the %%'; end if;
  if p_pct < -20 or p_pct > 15 then raise exception 'Use −20%% to +15%%.'; end if;
  perform private.sales_write(true);
  for v_line in select l.id, l.mold_id, l.gauge_id, l.qty_pipes, m.code, g.name from public.sales_order_lines l
    join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id where l.order_id = p_order_id
  loop
    v_base := private.price_today(v_line.mold_id, v_line.gauge_id);
    if v_base is null then raise exception '% · % has no price. Ask Admin to add one.', v_line.code, v_line.name; end if;
    update public.sales_order_lines set base_rate_per_length = v_base,
      rate_per_length = round(v_base * (100 + p_pct) / 100, 0),
      amount = round(v_base * (100 + p_pct) / 100, 0) * qty_pipes,
      weight_kg = round(qty_pipes * private.size_avg_kg(mold_id, gauge_id), 3)
    where id = v_line.id;
  end loop;
  select with_tax into v_with_tax from public.sales_orders where id = p_order_id;
  v_tax := case when v_with_tax then (select tax_rate_pct from public.sales_settings where id) end;
  select sum(amount), sum(weight_kg), sum(amount) filter (where weight_kg is not null)
  into v_sub, v_kg, v_kg_amount from public.sales_order_lines where order_id = p_order_id;
  update public.sales_orders set price_pct = p_pct, tax_rate_pct = v_tax, subtotal = v_sub,
    tax_amount = coalesce(round(v_sub * v_tax / 100, 2), 0), total = v_sub + coalesce(round(v_sub * v_tax / 100, 2), 0),
    total_kg = v_kg, avg_rate_per_kg = round(v_kg_amount / nullif(v_kg, 0), 2),
    kg_unknown_lines = (select count(*) from public.sales_order_lines where order_id = p_order_id and weight_kg is null)
  where id = p_order_id;
  perform private.sales_write(false);
end;
$$;

create function private.check_reason(p_reason text, p_required boolean)
returns text language plpgsql immutable set search_path=''
as $$
declare v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_reason is null and p_required then raise exception 'Enter the reason'; end if;
  if char_length(v_reason) > 200 then raise exception 'Reason needs at most 200 characters'; end if;
  return v_reason;
end;
$$;

create function private.can_any(p_keys text[])
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from unnest(p_keys) k where private.require_access(k)) $$;

-- 5. Salesperson: save, submit, cancel (FR-SAL-011, 013, 014, 018) ------------------------------------------------------
-- Add (p_order_id null) or change a draft or sent-back order; returns {id, code}. Nothing is priced or locked.
create function public.save_order(p_order_id uuid, p_customer_id uuid, p_required_on date, p_reference text, p_with_tax boolean,
  p_lines jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_customer public.customers%rowtype;
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v_order public.sales_orders%rowtype;
  v_no integer;
begin
  if not private.require_access('sales_orders.edit') then perform private.raise_no_access(); end if;
  select * into v_customer from public.customers where id = p_customer_id;
  if not found then raise exception 'Choose the customer'; end if;
  if p_required_on is null then raise exception 'Choose the required date'; end if;
  if char_length(v_reference) > 40 then raise exception 'Reference needs at most 40 characters'; end if;
  perform private.sales_write(true);
  if p_order_id is null then
    if not v_customer.is_active then raise exception 'Customer % is inactive', v_customer.name; end if;
    v_no := private.next_document_no('SO');
    insert into public.sales_orders(so_no, code, customer_id, customer_code, customer_name, customer_city, customer_address, customer_phone,
      required_on, reference, with_tax, salesperson_id, updated_by)
    values (v_no, 'SO-' || case when v_no < 10000 then lpad(v_no::text, 4, '0') else v_no::text end, v_customer.id, v_customer.code,
      v_customer.name, v_customer.city, v_customer.address, v_customer.phone, p_required_on, v_reference, coalesce(p_with_tax, false),
      auth.uid(), auth.uid())
    returning * into v_order;
  else
    v_order := private.order_for_update(p_order_id);
    if v_order.status not in ('draft', 'sent_back') then raise exception 'Only a draft or sent-back order can be changed'; end if;
    if v_customer.id <> v_order.customer_id and not v_customer.is_active then
      raise exception 'Customer % is inactive', v_customer.name;
    end if;
    update public.sales_orders set customer_id = v_customer.id, customer_code = v_customer.code, customer_name = v_customer.name,
      customer_city = v_customer.city, customer_address = v_customer.address, customer_phone = v_customer.phone,
      required_on = p_required_on, reference = v_reference, with_tax = coalesce(p_with_tax, false), updated_at = now(), updated_by = auth.uid()
    where id = v_order.id;
  end if;
  perform private.write_order_lines(v_order.id, p_lines);
  perform private.sales_write(true);
  insert into public.sales_audit(order_id, action, after, by)
  values (v_order.id, case when p_order_id is null then 'created' else 'saved' end, private.order_snapshot(v_order.id), auth.uid());
  perform private.sales_write(false);
  return jsonb_build_object('id', v_order.id, 'code', v_order.code);
end;
$$;

-- Submit to CEO with one % for the whole order (FR-SAL-013): prices it and sets Pending. Nothing is locked yet.
create function public.submit_order(p_order_id uuid, p_pct integer)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_order public.sales_orders%rowtype;
begin
  if not private.require_access('sales_orders.submit') then perform private.raise_no_access(); end if;
  v_order := private.order_for_update(p_order_id);
  if v_order.status not in ('draft', 'sent_back') then raise exception 'Only a draft or sent-back order can be submitted'; end if;
  perform private.price_order(v_order.id, p_pct);
  perform private.sales_write(true);
  update public.sales_orders set status = 'pending', submitted_at = now(), submitted_by = auth.uid(), decision_reason = null,
    updated_at = now(), updated_by = auth.uid()
  where id = v_order.id;
  insert into public.sales_audit(order_id, action, after, by) values (v_order.id, 'submitted', private.order_snapshot(v_order.id), auth.uid());
  perform private.sales_write(false);
  return jsonb_build_object('id', v_order.id, 'code', v_order.code);
end;
$$;

-- Cancel (FR-SAL-014): a draft or sent-back order by Create / edit order; a pending one by Admin only.
create function public.cancel_order(p_order_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_reason text := private.check_reason(p_reason, false);
begin
  if not private.require_access('sales_orders.edit') and not private.is_admin(auth.uid()) then perform private.raise_no_access(); end if;
  v_order := private.order_for_update(p_order_id);
  if v_order.status not in ('draft', 'sent_back', 'pending') then raise exception 'Only a draft, pending or sent-back order can be cancelled'; end if;
  if v_order.status = 'pending' and not private.is_admin(auth.uid()) then raise exception 'Only Admin can cancel a pending order'; end if;
  perform private.sales_write(true);
  update public.sales_orders set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason,
    updated_at = now(), updated_by = auth.uid()
  where id = v_order.id;
  insert into public.sales_audit(order_id, action, before, note, by)
  values (v_order.id, 'cancelled', jsonb_build_object('status', v_order.status), v_reason, auth.uid());
  perform private.sales_write(false);
  return jsonb_build_object('id', v_order.id, 'code', v_order.code);
end;
$$;

-- 6. CEO: edit, send back, reject, approve, close short (FR-SAL-016, 017, 019, 020) ------------------------------------
create function public.ceo_edit_order(p_order_id uuid, p_lines jsonb, p_pct integer, p_with_tax boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_before jsonb;
begin
  if not private.require_access('approvals.decide') then perform private.raise_no_access(); end if;
  v_order := private.order_for_update(p_order_id);
  if v_order.status <> 'pending' then raise exception 'Only a pending order can be edited here'; end if;
  v_before := private.order_snapshot(v_order.id);
  perform private.write_order_lines(v_order.id, p_lines);
  perform private.sales_write(true);
  update public.sales_orders set with_tax = coalesce(p_with_tax, false), updated_at = now(), updated_by = auth.uid() where id = v_order.id;
  perform private.price_order(v_order.id, p_pct);
  perform private.sales_write(true);
  insert into public.sales_audit(order_id, action, before, after, by)
  values (v_order.id, 'ceo_edit', v_before, private.order_snapshot(v_order.id), auth.uid());
  perform private.sales_write(false);
  return jsonb_build_object('id', v_order.id, 'code', v_order.code);
end;
$$;

create function private.decide_order(p_order_id uuid, p_status text, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_reason text;
begin
  if not private.require_access('approvals.decide') then perform private.raise_no_access(); end if;
  v_reason := private.check_reason(p_reason, true);
  v_order := private.order_for_update(p_order_id);
  if v_order.status <> 'pending' then raise exception 'This order is no longer pending'; end if;
  perform private.sales_write(true);
  update public.sales_orders set status = p_status, decided_at = now(), decided_by = auth.uid(), decision_reason = v_reason,
    updated_at = now(), updated_by = auth.uid()
  where id = v_order.id;
  insert into public.sales_audit(order_id, action, note, by) values (v_order.id, p_status, v_reason, auth.uid());
  perform private.sales_write(false);
  return jsonb_build_object('id', v_order.id, 'code', v_order.code);
end;
$$;

create function public.send_back_order(p_order_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
begin
  if not private.require_access('approvals.decide') then perform private.raise_no_access(); end if;
  return private.decide_order(p_order_id, 'sent_back', p_reason);
end;
$$;

create function public.reject_order(p_order_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
begin
  if not private.require_access('approvals.decide') then perform private.raise_no_access(); end if;
  return private.decide_order(p_order_id, 'rejected', p_reason);
end;
$$;

-- Approve (FR-SAL-019): per line, older short orders of the size are filled first, then min(ordered, free now) locks to
-- this order and the rest becomes a short order. Returns {id, code, locked, short} in pipes.
create function public.approve_order(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_line public.sales_order_lines%rowtype;
  v_free integer;
  v_take integer;
  v_locked integer := 0;
  v_short integer := 0;
  v_lines jsonb := '[]'::jsonb;
begin
  if not private.require_access('approvals.decide') then perform private.raise_no_access(); end if;
  v_order := private.order_for_update(p_order_id);
  if v_order.status <> 'pending' then raise exception 'This order is no longer pending'; end if;
  -- Sizes in one order (mold, gauge), so two approvals never wait on each other's sizes.
  for v_line in select * from public.sales_order_lines where order_id = v_order.id order by mold_id, gauge_id loop
    perform private.allocate_production_pipes(v_line.mold_id, v_line.gauge_id);
    v_free := private.size_free(v_line.mold_id, v_line.gauge_id);
    v_take := least(v_line.qty_pipes, v_free);
    perform private.sales_write(true);
    if v_take > 0 then
      insert into public.stock_reservations(line_id, order_id, mold_id, gauge_id, pipes, source, created_by)
      values (v_line.id, v_order.id, v_line.mold_id, v_line.gauge_id, v_take, 'approval', auth.uid());
    end if;
    if v_line.qty_pipes > v_take then
      insert into public.short_orders(line_id, order_id, mold_id, gauge_id, needed_pipes)
      values (v_line.id, v_order.id, v_line.mold_id, v_line.gauge_id, v_line.qty_pipes - v_take);
    end if;
    v_locked := v_locked + v_take;
    v_short := v_short + v_line.qty_pipes - v_take;
    v_lines := v_lines || jsonb_build_object('line_id', v_line.id, 'locked', v_take, 'short', v_line.qty_pipes - v_take);
  end loop;
  perform private.sales_write(true);
  update public.sales_orders set status = 'approved', approved_at = now(), decided_at = now(), decided_by = auth.uid(),
    decision_reason = null, updated_at = now(), updated_by = auth.uid()
  where id = v_order.id;
  insert into public.sales_audit(order_id, action, after, by) values (v_order.id, 'approved', jsonb_build_object('lines', v_lines), auth.uid());
  perform private.sales_write(false);
  return jsonb_build_object('id', v_order.id, 'code', v_order.code, 'locked', v_locked, 'short', v_short);
end;
$$;

-- Close short (FR-SAL-020; CEO or Admin): releases the order's locks and closes its short orders; the released pipes go
-- to the next short orders of their sizes.
create function public.close_order_short(p_order_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_reason text;
  v_size record;
  v_released integer;
begin
  if not private.require_access('approvals.decide') and not private.is_admin(auth.uid()) then perform private.raise_no_access(); end if;
  v_reason := private.check_reason(p_reason, true);
  v_order := private.order_for_update(p_order_id);
  if v_order.status not in ('approved', 'partly') then raise exception 'Only an approved order can be closed short'; end if;
  for v_size in select distinct mold_id, gauge_id from public.sales_order_lines where order_id = v_order.id order by mold_id, gauge_id loop
    perform private.lock_size(v_size.mold_id, v_size.gauge_id);
  end loop;
  perform private.sales_write(true);
  select coalesce(sum(pipes), 0) into v_released from public.stock_reservations where order_id = v_order.id and state = 'active';
  update public.stock_reservations set state = 'released', released_at = now() where order_id = v_order.id and state = 'active';
  update public.short_orders set status = 'closed', closed_at = now() where order_id = v_order.id and status <> 'closed';
  update public.sales_orders set status = 'closed_short', closed_at = now(), closed_by = auth.uid(), close_reason = v_reason,
    updated_at = now(), updated_by = auth.uid()
  where id = v_order.id;
  insert into public.sales_audit(order_id, action, after, note, by)
  values (v_order.id, 'closed_short', jsonb_build_object('released', v_released), v_reason, auth.uid());
  perform private.sales_write(false);
  for v_size in select distinct mold_id, gauge_id from public.sales_order_lines where order_id = v_order.id order by mold_id, gauge_id loop
    perform private.allocate_production_pipes(v_size.mold_id, v_size.gauge_id);
  end loop;
  return jsonb_build_object('id', v_order.id, 'code', v_order.code, 'released', v_released);
end;
$$;

-- 7. Reads ----------------------------------------------------------------------------------------------------------------
-- Orders a user may see: every order with Orders; pending ones with Approvals › Pending; approved ones with › Approved.
create function private.order_visible(p_status text)
returns boolean language sql stable security definer set search_path=''
as $$
  select private.require_access('sales_orders.list')
    or (p_status = 'pending' and private.require_access('approvals.pending'))
    or (p_status in ('approved', 'partly', 'closed', 'closed_short') and private.require_access('approvals.approved'))
$$;

-- Every size × gauge to order from (FR-SAL-012): in inventory, or an active mold × gauge with a price today; with in
-- stock, locked and free pipes, average kg per pipe and today's base rate. Plus the tax rate and the active customers.
create function public.sales_order_options()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.can_any(array['sales_orders.edit', 'approvals.decide']) then perform private.raise_no_access(); end if;
  return jsonb_build_object(
    'tax_rate_pct', (select tax_rate_pct from public.sales_settings where id),
    'customers', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'city', c.city, 'phone', c.phone)
      order by c.name) from public.customers c where c.is_active), '[]'::jsonb),
    'sizes', coalesce((select jsonb_agg(jsonb_build_object('mold_id', m.id, 'mold_code', m.code, 'mold_width_mm', m.width_mm,
      'mold_length_mm', m.length_mm, 'gauge_id', g.id, 'gauge_name', g.name, 'in_stock', coalesce(s.in_stock_pipes, 0),
      'locked', coalesce(l.locked_pipes, 0), 'free', greatest(0, coalesce(s.in_stock_pipes, 0) - coalesce(l.locked_pipes, 0)),
      'avg_kg_per_pipe', s.avg_kg_per_pipe, 'base_rate_per_length', private.price_today(m.id, g.id),
      'active', m.is_active and g.is_active) order by m.code, g.thickness_from_mm, g.name)
      from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id
      left join private.size_stock() s on s.mold_id = m.id and s.gauge_id = g.id
      left join private.size_locked() l on l.mold_id = m.id and l.gauge_id = g.id
      where coalesce(s.in_stock_pipes, 0) > 0
        or (m.is_active and g.is_active and private.price_today(m.id, g.id) is not null)), '[]'::jsonb));
end;
$$;

create function public.list_sales_orders()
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
  with lines as (
    select l.order_id, count(*)::integer as sizes, sum(l.qty_pipes)::integer as pipes, sum(l.sent_pipes)::integer as sent,
      sum(l.qty_pipes * a.avg_kg_per_pipe) as live_kg, count(*) filter (where a.avg_kg_per_pipe is null)::integer as live_unknown,
      count(*) filter (where l.qty_pipes > private.size_free(l.mold_id, l.gauge_id))::integer as not_free,
      count(*) filter (where exists(select 1 from public.short_orders so where so.line_id = l.id and so.status = 'open'))::integer as short_open
    from public.sales_order_lines l left join private.size_stock() a on a.mold_id = l.mold_id and a.gauge_id = l.gauge_id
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

-- One order with its lines (live stock for the CEO's "If approved"), locks, short orders and history (FR-SAL-016, 020).
create function public.get_sales_order(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_order public.sales_orders%rowtype;
begin
  if not private.can_any(array['sales_orders.list', 'approvals.pending', 'approvals.approved']) then perform private.raise_no_access(); end if;
  select * into v_order from public.sales_orders where id = p_order_id;
  if not found or not private.order_visible(v_order.status) then return null; end if;
  return to_jsonb(v_order) || jsonb_build_object(
    'salesperson_name', (select first_name from public.app_users where user_id = v_order.salesperson_id),
    'mine', v_order.salesperson_id = auth.uid(),
    'lock_since', (select min(created_at) from public.stock_reservations where order_id = v_order.id and state = 'active'),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'line_no', l.line_no, 'mold_id', l.mold_id, 'mold_code', m.code,
      'mold_width_mm', m.width_mm, 'mold_length_mm', m.length_mm, 'gauge_id', l.gauge_id, 'gauge_name', g.name,
      -- A draft shows today's weight; a submitted line keeps the weight saved at submit, none included (FR-SAL-012).
      'qty_pipes', l.qty_pipes, 'weight_kg', case when v_order.submitted_at is null
        then round(l.qty_pipes * private.size_avg_kg(l.mold_id, l.gauge_id), 3) else l.weight_kg end,
      'avg_kg_per_pipe', private.size_avg_kg(l.mold_id, l.gauge_id),
      'base_rate_per_length', l.base_rate_per_length, 'rate_per_length', l.rate_per_length, 'amount', l.amount, 'sent_pipes', l.sent_pipes,
      'locked_pipes', coalesce((select sum(r.pipes) from public.stock_reservations r where r.line_id = l.id and r.state = 'active'), 0),
      'short_left', coalesce((select so.needed_pipes - coalesce((select sum(r.pipes) from public.stock_reservations r
        where r.short_order_id = so.id and r.state <> 'released'), 0) from public.short_orders so where so.line_id = l.id and so.status = 'open'), 0),
      'free_pipes', private.size_free(l.mold_id, l.gauge_id)) order by l.line_no)
      from public.sales_order_lines l join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
      where l.order_id = v_order.id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('action', a.action, 'at', a.at, 'by_name', u.first_name, 'before', a.before,
      'after', a.after, 'note', a.note) order by a.at, a.id)
      from public.sales_audit a left join public.app_users u on u.user_id = a.by where a.order_id = v_order.id), '[]'::jsonb));
end;
$$;

-- Short orders (FR-SAL-021): pipes and kg only, no money; open ones oldest first, then filled ones of open orders.
create function public.list_short_orders()
returns table(id uuid, order_id uuid, order_code text, customer_name text, mold_code text, mold_width_mm numeric, mold_length_mm numeric,
  gauge_name text, needed_pipes integer, locked_pipes integer, left_pipes integer, avg_kg_per_pipe numeric, status text,
  queued_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('short_orders.list') then perform private.raise_no_access(); end if;
  return query
  select so.id, so.order_id, o.code, o.customer_name, m.code, m.width_mm, m.length_mm, g.name, so.needed_pipes, f.filled,
    so.needed_pipes - f.filled, private.size_avg_kg(so.mold_id, so.gauge_id), so.status, so.queued_at
  from public.short_orders so join public.sales_orders o on o.id = so.order_id
  join public.pipe_molds m on m.id = so.mold_id join public.pipe_gauges g on g.id = so.gauge_id
  cross join lateral (select coalesce(sum(r.pipes), 0)::integer as filled from public.stock_reservations r
    where r.short_order_id = so.id and r.state <> 'released') f
  where so.status = 'open' or (so.status = 'filled' and o.status in ('approved', 'partly'))
  order by so.status = 'filled', so.queued_at, so.id;
end;
$$;

-- Pipe making › Inventory (FR-SAL-023): locked pipes per size × gauge; the app shows in stock / locked / free.
create function public.pipe_size_locks()
returns table(mold_id uuid, gauge_id uuid, locked_pipes integer)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.can_any(array['pipe_making.inventory', 'short_orders.list']) then perform private.raise_no_access(); end if;
  return query select * from private.size_locked();
end;
$$;

-- Home (FR-SAL-009): pending (Approvals › Pending), sent back (Orders) and sizes to make (Short orders); null without the key.
create function public.sales_home_counts()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return jsonb_build_object(
    'pending', case when private.require_access('approvals.pending') then (select count(*) from public.sales_orders where status = 'pending') end,
    'sent_back', case when private.require_access('sales_orders.list')
      then (select count(*) from public.sales_orders where status = 'sent_back') end,
    'short_sizes', case when private.require_access('short_orders.list')
      then (select count(distinct (mold_id, gauge_id)) from public.short_orders where status = 'open') end);
end;
$$;

-- 8. Grants ---------------------------------------------------------------------------------------------------------------
revoke all on function private.sales_guard_lines(), private.size_stock(), private.size_locked(), private.size_free(uuid, uuid),
  private.size_avg_kg(uuid, uuid), private.lock_size(uuid, uuid), private.price_today(uuid, uuid),
  private.allocate_production_pipes(uuid, uuid), private.fill_short_orders_from_bundle(), private.order_for_update(uuid),
  private.order_snapshot(uuid), private.write_order_lines(uuid, jsonb), private.price_order(uuid, integer), private.check_reason(text, boolean),
  private.can_any(text[]), private.decide_order(uuid, text, text), private.order_visible(text) from public, anon, authenticated;
revoke all on function public.save_order(uuid, uuid, date, text, boolean, jsonb), public.submit_order(uuid, integer),
  public.cancel_order(uuid, text), public.ceo_edit_order(uuid, jsonb, integer, boolean), public.send_back_order(uuid, text),
  public.reject_order(uuid, text), public.approve_order(uuid), public.close_order_short(uuid, text), public.sales_order_options(),
  public.list_sales_orders(), public.get_sales_order(uuid), public.list_short_orders(), public.pipe_size_locks(),
  public.sales_home_counts() from public, anon;
grant execute on function public.save_order(uuid, uuid, date, text, boolean, jsonb), public.submit_order(uuid, integer),
  public.cancel_order(uuid, text), public.ceo_edit_order(uuid, jsonb, integer, boolean), public.send_back_order(uuid, text),
  public.reject_order(uuid, text), public.approve_order(uuid), public.close_order_short(uuid, text), public.sales_order_options(),
  public.list_sales_orders(), public.get_sales_order(uuid), public.list_short_orders(), public.pipe_size_locks(),
  public.sales_home_counts() to authenticated;

-- 9. Access catalog (FR-SAL-008): generated by `npm run access:sql` from src/features/access/catalog.ts. ----------------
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
  ('users.list', 'users', 'section', 'Users list', null::text, true, 510),
  ('roles.list', 'roles', 'section', 'Roles list', null::text, true, 520),
  ('opening_stock.list', 'opening_stock', 'section', 'Opening stock', null::text, true, 530),
  ('opening_stock.enter', 'opening_stock', 'operation', 'Enter opening stock', 'opening_stock.list', true, 540),
  ('slitting_planner.use', 'slitting_planner', 'section', 'Slitting planner', null::text, true, 550)
on conflict (key) do update set process = excluded.process, kind = excluded.kind, label = excluded.label,
  needs_key = excluded.needs_key, is_active = excluded.is_active, sort = excluded.sort;

update public.app_access_catalog set is_active = false
where key not in ('receiving.available', 'receiving.history', 'receiving.receive_coil', 'big_slitting.available', 'big_slitting.inventory', 'big_slitting.history', 'big_slitting.slit_coil', 'washing.ready', 'washing.in_washing', 'washing.inventory', 'washing.start', 'washing.weigh_out', 'cold_rolling.ready', 'cold_rolling.in_rolling', 'cold_rolling.inventory', 'cold_rolling.start', 'cold_rolling.finish', 'small_slitting.available', 'small_slitting.inventory', 'small_slitting.history', 'small_slitting.slit_coil', 'pipe_making.my_machines', 'pipe_making.on_machine', 'pipe_making.inventory', 'pipe_making.all_machines', 'pipe_making.load_strip', 'pipe_making.start_process', 'pipe_making.add_bundle', 'pipe_making.add_production', 'pipe_making.end_complete', 'pipe_making.correct_bundle', 'molds.list', 'molds.edit', 'gauges.list', 'gauges.edit', 'machines.list', 'machines.edit', 'machines.set_mold_gauge', 'operators.assign', 'sales_orders.list', 'sales_orders.edit', 'sales_orders.submit', 'approvals.pending', 'approvals.approved', 'approvals.decide', 'customers.list', 'customers.edit', 'prices.list', 'prices.edit', 'short_orders.list', 'users.list', 'roles.list', 'opening_stock.list', 'opening_stock.enter', 'slitting_planner.use');

commit;
