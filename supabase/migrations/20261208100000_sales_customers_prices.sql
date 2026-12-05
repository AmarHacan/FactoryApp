-- PROP-028 (SAL-001; docs/41 FR-SAL-003 to FR-SAL-008, DEC-058; User Flow Design/sales/sales-frd.md, design rev 15
-- approved by the owner 6 Dec 2026): Sales part 1, Customers and Prices.
--  * customers: code CUST-0001… issued once from document_counters and never changed; Name (1–60), City and Phone
--    required, Address optional; Active switch. There is no delete: a customer is made inactive (FR-SAL-004).
--  * pipe_prices: one active base price per pipe size (mold) × gauge, kept per length (20 ft); per ft = ÷ 20 (FR-SAL-006).
--    Saving an active price closes the active price of the same size × gauge from the new start date (is_active off,
--    replaced_from = that date). A replaced price never comes back on. A saved price's size and gauge never change.
--  * sales_settings: the tax rate (18% today, FR-SAL-007), one row.
--  * document_counters: CUST, SO, DSP, CHL. A number is issued once and never reused (SO, DSP and CHL from SAL-002/003).
--  * sales_settings_log: every customer, price and tax-rate save (who, when, data).
--  * Access (FR-SAL-008): the Customers and Prices keys, generated from src/features/access/catalog.ts by
--    `npm run access:sql`; off in every role except Admin.
--  * Prices never reach a user without the Prices key (FR-SAL-024): the tables have row security on and no client
--    grants. Reads go through list_customers, list_pipe_prices and sales_tax_rate; writes through save_customer,
--    save_pipe_price and save_tax_rate. Each checks its key, and a guard trigger refuses any other change.
--  * New tables and functions only; nothing existing changes, so the app works before and after apply (its Sales
--    entries show only with the new keys).
begin;

-- 1. Write guard ---------------------------------------------------------------------------------------------------------
-- Every Sales function sets this transaction-local flag while it writes; the guard refuses any other change and every
-- delete (clients have no write grants; this also stops dashboard or service edits).
create function private.sales_write(p_on boolean)
returns void language sql set search_path=''
as $$ select set_config('factoryapp.sales_write', case when p_on then 'on' else 'off' end, true) $$;

create function private.sales_guard()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'Sales records cannot be deleted'; end if;
  if coalesce(current_setting('factoryapp.sales_write', true), 'off') <> 'on' then
    raise exception 'Sales records change only through their functions';
  end if;
  return new;
end;
$$;

-- 2. Tables --------------------------------------------------------------------------------------------------------------
create table public.document_counters (
  code text primary key check (code in ('CUST', 'SO', 'DSP', 'CHL')),
  last_no integer not null default 0 check (last_no >= 0)
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^CUST-[0-9]{4,}$'),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  city text not null check (city = btrim(city) and char_length(city) between 1 and 40),
  address text check (address = btrim(address) and char_length(address) between 1 and 200),
  phone text not null check (phone = btrim(phone) and phone ~ '^[0-9+() -]{1,20}$' and phone ~ '[0-9]'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users(id) on delete restrict
);

create table public.pipe_prices (
  id uuid primary key default gen_random_uuid(),
  mold_id uuid not null references public.pipe_molds(id) on delete restrict,
  gauge_id uuid not null references public.pipe_gauges(id) on delete restrict,
  rate_per_length numeric(12,2) not null check (rate_per_length > 0),
  effective_from date not null,
  replaced_from date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users(id) on delete restrict,
  constraint pipe_prices_replaced check (replaced_from is null or (not is_active and replaced_from >= effective_from))
);
-- One active base price per size × gauge (FR-SAL-005).
create unique index pipe_prices_one_active_uidx on public.pipe_prices(mold_id, gauge_id) where is_active;
create index pipe_prices_gauge_idx on public.pipe_prices(gauge_id);

create table public.sales_settings (
  id boolean primary key default true check (id),
  tax_rate_pct numeric(5,2) not null default 18 check (tax_rate_pct >= 0 and tax_rate_pct <= 100),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete restrict
);

create table public.sales_settings_log (
  id bigint generated always as identity primary key,
  entity text not null check (entity in ('customer', 'price', 'tax_rate')),
  entity_id uuid,
  action text not null check (action in ('created', 'updated', 'replaced')),
  data jsonb not null,
  by uuid not null references auth.users(id) on delete restrict,
  at timestamptz not null default now()
);

do $$
declare v_table text;
begin
  foreach v_table in array array['document_counters','customers','pipe_prices','sales_settings','sales_settings_log'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.sales_guard()',
      v_table || '_guard', v_table);
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public, anon, authenticated', v_table);
  end loop;
end;
$$;

select private.sales_write(true);
insert into public.document_counters(code) values ('CUST'), ('SO'), ('DSP'), ('CHL');
insert into public.sales_settings(id, tax_rate_pct) values (true, 18);
select private.sales_write(false);

-- 3. Document numbers ---------------------------------------------------------------------------------------------------
-- The next number of a counter; the row lock makes concurrent callers wait, so a number is never issued twice.
create function private.next_document_no(p_code text)
returns integer language plpgsql set search_path=''
as $$
declare v_no integer;
begin
  update public.document_counters set last_no = last_no + 1 where code = p_code returning last_no into v_no;
  if v_no is null then raise exception 'Unknown document counter %', p_code; end if;
  return v_no;
end;
$$;

-- 4. Customers (FR-SAL-003, 004) ----------------------------------------------------------------------------------------
create function public.list_customers()
returns table(id uuid, code text, name text, city text, address text, phone text, is_active boolean)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('customers.list') then perform private.raise_no_access(); end if;
  return query select c.id, c.code, c.name, c.city, c.address, c.phone, c.is_active from public.customers c order by c.code;
end;
$$;

-- Add (p_customer_id null) or edit a customer; returns {id, code}. The code is issued on add and never changes.
create function public.save_customer(p_customer_id uuid, p_name text, p_city text, p_address text, p_phone text, p_is_active boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_active boolean := coalesce(p_is_active, true);
  v_id uuid := p_customer_id;
  v_code text;
  v_no integer;
  v_data jsonb;
begin
  if not private.require_access('customers.edit') then perform private.raise_no_access(); end if;
  if v_name is null then raise exception 'Enter the name'; end if;
  if char_length(v_name) > 60 then raise exception 'Name needs at most 60 characters'; end if;
  if v_city is null then raise exception 'Enter the city'; end if;
  if char_length(v_city) > 40 then raise exception 'City needs at most 40 characters'; end if;
  if v_address is not null and char_length(v_address) > 200 then raise exception 'Address needs at most 200 characters'; end if;
  if v_phone is null then raise exception 'Enter the phone number'; end if;
  if v_phone !~ '^[0-9+() -]{1,20}$' or v_phone !~ '[0-9]' then
    raise exception 'Phone number: up to 20 digits, spaces and + - ( )';
  end if;
  v_data := jsonb_build_object('name', v_name, 'city', v_city, 'address', v_address, 'phone', v_phone, 'is_active', v_active);
  perform private.sales_write(true);
  if v_id is null then
    v_no := private.next_document_no('CUST');
    v_code := 'CUST-' || case when v_no < 10000 then lpad(v_no::text, 4, '0') else v_no::text end;
    insert into public.customers(code, name, city, address, phone, is_active, created_by, updated_by)
    values (v_code, v_name, v_city, v_address, v_phone, v_active, auth.uid(), auth.uid()) returning id into v_id;
    insert into public.sales_settings_log(entity, entity_id, action, data, by)
    values ('customer', v_id, 'created', v_data || jsonb_build_object('code', v_code), auth.uid());
  else
    select code into v_code from public.customers where id = v_id for update;
    if not found then raise exception 'Customer not found'; end if;
    update public.customers set name = v_name, city = v_city, address = v_address, phone = v_phone, is_active = v_active,
      updated_at = now(), updated_by = auth.uid() where id = v_id;
    insert into public.sales_settings_log(entity, entity_id, action, data, by) values ('customer', v_id, 'updated', v_data, auth.uid());
  end if;
  perform private.sales_write(false);
  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$$;

-- 5. Prices (FR-SAL-005, 006) -------------------------------------------------------------------------------------------
create function public.list_pipe_prices()
returns table(id uuid, mold_id uuid, mold_code text, mold_width_mm numeric, mold_length_mm numeric, gauge_id uuid, gauge_name text,
  rate_per_length numeric, effective_from date, replaced_from date, is_active boolean)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('prices.list') then perform private.raise_no_access(); end if;
  return query
  select p.id, p.mold_id, m.code, m.width_mm, m.length_mm, p.gauge_id, g.name, p.rate_per_length, p.effective_from, p.replaced_from,
    p.is_active
  from public.pipe_prices p join public.pipe_molds m on m.id = p.mold_id join public.pipe_gauges g on g.id = p.gauge_id
  order by p.is_active desc, m.code, g.thickness_from_mm, p.effective_from desc;
end;
$$;

-- Add a price (p_price_id null) or change one. Changing only the Active switch of a price updates it; any other change
-- saves a new price. A new active price closes the active price of its size × gauge from its start date. Returns the id.
create function public.save_pipe_price(p_price_id uuid, p_mold_id uuid, p_gauge_id uuid, p_rate_per_length numeric,
  p_effective_from date, p_is_active boolean)
returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_active boolean := coalesce(p_is_active, true);
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
  v_old public.pipe_prices%rowtype;
  v_current public.pipe_prices%rowtype;
  v_label text;
  v_id uuid;
begin
  if not private.require_access('prices.edit') then perform private.raise_no_access(); end if;
  select * into v_mold from public.pipe_molds where id = p_mold_id;
  if not found then raise exception 'Choose the pipe size'; end if;
  select * into v_gauge from public.pipe_gauges where id = p_gauge_id;
  if not found or v_gauge.mold_id <> v_mold.id then raise exception 'Choose a gauge of %', v_mold.code; end if;
  v_label := v_mold.code || ' · ' || v_gauge.name;
  if p_rate_per_length is null then raise exception 'Enter the rate'; end if;
  if p_rate_per_length <= 0 then raise exception 'Rate must be above 0'; end if;
  perform private.pipe_check_scale(p_rate_per_length, 2, 'Rate per length');
  if p_rate_per_length >= 10000000000 then raise exception 'Rate is too large'; end if;
  if p_effective_from is null then raise exception 'Enter the start date'; end if;
  -- One save at a time per size × gauge, so "the active price" can't change under this save.
  perform pg_advisory_xact_lock(hashtextextended('pipe_prices:' || p_gauge_id::text, 0));

  if p_price_id is not null then
    select * into v_old from public.pipe_prices where id = p_price_id for update;
    if not found then raise exception 'Price not found'; end if;
    if v_old.mold_id <> p_mold_id or v_old.gauge_id <> p_gauge_id then
      raise exception 'A price''s pipe size and gauge can''t change. Add a new price instead.';
    end if;
    if v_old.rate_per_length = p_rate_per_length and v_old.effective_from = p_effective_from then
      if v_old.is_active = v_active then return v_old.id; end if;
      if v_active then
        if v_old.replaced_from is not null then raise exception 'A replaced price can''t be turned back on. Add a new price.'; end if;
        if exists(select 1 from public.pipe_prices where gauge_id = p_gauge_id and is_active) then
          raise exception '% already has an active price.', v_label;
        end if;
      end if;
      perform private.sales_write(true);
      update public.pipe_prices set is_active = v_active, updated_at = now(), updated_by = auth.uid() where id = v_old.id;
      insert into public.sales_settings_log(entity, entity_id, action, data, by)
      values ('price', v_old.id, 'updated', jsonb_build_object('is_active', v_active), auth.uid());
      perform private.sales_write(false);
      return v_old.id;
    end if;
  end if;

  -- A new price.
  if not v_mold.is_active then raise exception 'Mold % is inactive', v_mold.code; end if;
  if not v_gauge.is_active then raise exception 'Gauge % is inactive', v_label; end if;
  perform private.sales_write(true);
  if v_active then
    select * into v_current from public.pipe_prices where gauge_id = p_gauge_id and is_active for update;
    if found then
      if p_effective_from < v_current.effective_from then
        raise exception 'Starts from can''t be before %, when the current price starts.', to_char(v_current.effective_from, 'FMDD Mon YYYY');
      end if;
      update public.pipe_prices set is_active = false, replaced_from = p_effective_from, updated_at = now(), updated_by = auth.uid()
      where id = v_current.id;
      insert into public.sales_settings_log(entity, entity_id, action, data, by)
      values ('price', v_current.id, 'replaced', jsonb_build_object('replaced_from', p_effective_from), auth.uid());
    end if;
  end if;
  insert into public.pipe_prices(mold_id, gauge_id, rate_per_length, effective_from, is_active, created_by, updated_by)
  values (p_mold_id, p_gauge_id, p_rate_per_length, p_effective_from, v_active, auth.uid(), auth.uid()) returning id into v_id;
  insert into public.sales_settings_log(entity, entity_id, action, data, by)
  values ('price', v_id, 'created', jsonb_build_object('mold_id', p_mold_id, 'gauge_id', p_gauge_id, 'rate_per_length', p_rate_per_length,
    'effective_from', p_effective_from, 'is_active', v_active), auth.uid());
  perform private.sales_write(false);
  return v_id;
end;
$$;

-- 6. Tax rate (FR-SAL-007) ----------------------------------------------------------------------------------------------
create function public.sales_tax_rate()
returns numeric language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('prices.list') then perform private.raise_no_access(); end if;
  return (select tax_rate_pct from public.sales_settings where id);
end;
$$;

create function public.save_tax_rate(p_pct numeric)
returns numeric language plpgsql security definer set search_path=''
as $$
begin
  if not private.require_access('prices.edit') then perform private.raise_no_access(); end if;
  if p_pct is null then raise exception 'Enter the tax rate'; end if;
  if p_pct < 0 or p_pct > 100 then raise exception 'Tax rate must be 0 to 100%%'; end if;
  perform private.pipe_check_scale(p_pct, 2, 'Tax rate');
  perform private.sales_write(true);
  update public.sales_settings set tax_rate_pct = p_pct, updated_at = now(), updated_by = auth.uid() where id;
  insert into public.sales_settings_log(entity, action, data, by) values ('tax_rate', 'updated', jsonb_build_object('tax_rate_pct', p_pct), auth.uid());
  perform private.sales_write(false);
  return p_pct;
end;
$$;

revoke all on function private.sales_write(boolean), private.sales_guard(), private.next_document_no(text) from public, anon, authenticated;
revoke all on function public.list_customers(), public.save_customer(uuid, text, text, text, text, boolean), public.list_pipe_prices(),
  public.save_pipe_price(uuid, uuid, uuid, numeric, date, boolean), public.sales_tax_rate(), public.save_tax_rate(numeric) from public, anon;
grant execute on function public.list_customers(), public.save_customer(uuid, text, text, text, text, boolean), public.list_pipe_prices(),
  public.save_pipe_price(uuid, uuid, uuid, numeric, date, boolean), public.sales_tax_rate(), public.save_tax_rate(numeric) to authenticated;

-- 7. Access catalog (FR-SAL-008): generated by `npm run access:sql` from src/features/access/catalog.ts. ----------------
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
  ('pipe_making.load_strip', 'pipe_making', 'operation', 'Load strip', 'pipe_making.my_machines', true, 250),
  ('pipe_making.start_process', 'pipe_making', 'operation', 'Start process', 'pipe_making.my_machines', true, 260),
  ('pipe_making.add_bundle', 'pipe_making', 'operation', 'Add bundle', 'pipe_making.my_machines', true, 270),
  ('pipe_making.add_production', 'pipe_making', 'operation', 'Add pipe production', 'pipe_making.on_machine', true, 280),
  ('pipe_making.end_complete', 'pipe_making', 'operation', 'End & complete', 'pipe_making.my_machines', true, 290),
  ('pipe_making.correct_bundle', 'pipe_making', 'operation', 'Correct bundle', 'pipe_making.inventory', true, 300),
  ('molds.list', 'molds', 'section', 'Molds list', null::text, true, 310),
  ('molds.edit', 'molds', 'operation', 'Add / edit molds', 'molds.list', true, 320),
  ('gauges.list', 'gauges', 'section', 'Gauges list', null::text, true, 330),
  ('gauges.edit', 'gauges', 'operation', 'Add / edit gauges', 'gauges.list', true, 340),
  ('machines.list', 'machines', 'section', 'Machines list', null::text, true, 350),
  ('machines.edit', 'machines', 'operation', 'Add / edit machines', 'machines.list', true, 360),
  ('machines.set_mold_gauge', 'machines', 'operation', 'Set mold & gauge', 'machines.list', true, 370),
  ('operators.assign', 'machines', 'operation', 'Assign operators', 'machines.list', true, 380),
  ('customers.list', 'customers', 'section', 'Customers list', null::text, true, 390),
  ('customers.edit', 'customers', 'operation', 'Add / edit customers', 'customers.list', true, 400),
  ('prices.list', 'prices', 'section', 'Prices list', null::text, true, 410),
  ('prices.edit', 'prices', 'operation', 'Add / edit prices', 'prices.list', true, 420)
on conflict (key) do update set process = excluded.process, kind = excluded.kind, label = excluded.label,
  needs_key = excluded.needs_key, is_active = excluded.is_active, sort = excluded.sort;

update public.app_access_catalog set is_active = false
where key not in ('receiving.available', 'receiving.history', 'receiving.receive_coil', 'big_slitting.available', 'big_slitting.inventory', 'big_slitting.history', 'big_slitting.slit_coil', 'washing.ready', 'washing.in_washing', 'washing.inventory', 'washing.start', 'washing.weigh_out', 'cold_rolling.ready', 'cold_rolling.in_rolling', 'cold_rolling.inventory', 'cold_rolling.start', 'cold_rolling.finish', 'small_slitting.available', 'small_slitting.inventory', 'small_slitting.history', 'small_slitting.slit_coil', 'pipe_making.my_machines', 'pipe_making.on_machine', 'pipe_making.inventory', 'pipe_making.load_strip', 'pipe_making.start_process', 'pipe_making.add_bundle', 'pipe_making.add_production', 'pipe_making.end_complete', 'pipe_making.correct_bundle', 'molds.list', 'molds.edit', 'gauges.list', 'gauges.edit', 'machines.list', 'machines.edit', 'machines.set_mold_gauge', 'operators.assign', 'customers.list', 'customers.edit', 'prices.list', 'prices.edit');

commit;
