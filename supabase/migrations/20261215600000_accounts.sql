-- ACT-001 (PROP-061, DEC-083; accounts-frd FR-ACT-001–009, B1–B9): the Accounts module, invoices only (DR-20: no payments,
-- receipts, balances, ageing or credit; no paid / unpaid anywhere). Approved by the owner 13 Dec.
--  * invoices / invoice_lines: one live (issued) invoice per posted dispatch, for what was loaded: per size, loaded pipes ×
--    the order line's rate_per_length, plus the order's tax (with_tax, tax_rate_pct). Lines, amounts, tax, total and a
--    customer snapshot are stored at Issue and never change (B4, B5). No weight anywhere (B9).
--  * INV-0001… from document_counters at Issue, in order, never reused; Void keeps the number (reason 1–200), then Issue again.
--  * issue_invoice is idempotent: a second call for the same dispatch returns the live invoice.
--  * Changes (DR-19): order_dispatched also goes to accounts.to_invoice holders, "invoice to make" (FR-ACT-002, a second
--    trigger, so SAL-010's trigger is unchanged); private.del_dispatch refuses while a live invoice exists (ACT01, B6);
--    get_dispatch (the challan) also opens for accounts.to_invoice / accounts.invoices, read only (FR-DSP-013, B3);
--    list_order_dispatches adds the invoice number and total per dispatch (B7). Kind invoice_issued for the salesperson.
--  * Existing data (L-56): posted dispatches before the update appear in To invoice; no notification, no back-fill.
-- Version 20261215600000 (placeholder; final number from the lead at merge, L-55).
begin;

-- 1. Number sequence -----------------------------------------------------------------------------------------------------
alter table public.document_counters drop constraint document_counters_code_check;
alter table public.document_counters add constraint document_counters_code_check check (code in ('CUST', 'SO', 'DSP', 'CHL', 'INV'));
-- document_counters has sales_guard (P-44).
select private.sales_write(true);
insert into public.document_counters(code) values ('INV');
select private.sales_write(false);

-- 2. Tables --------------------------------------------------------------------------------------------------------------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  inv_no integer not null unique check (inv_no > 0),
  code text not null unique check (code ~ '^INV-[0-9]{4,}$'),
  dispatch_id uuid not null references public.dispatches(id) on delete restrict,
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  -- Snapshot at Issue (FR-ACT-005).
  order_code text not null,
  reference text,
  dispatch_code text not null,
  challan_code text,
  dispatch_date date,
  vehicle_no text,
  driver text,
  customer_id uuid not null references public.customers(id) on delete restrict,
  customer_code text,
  customer_name text not null,
  customer_city text,
  customer_address text,
  customer_phone text,
  pipes integer not null check (pipes > 0),
  with_tax boolean not null,
  tax_rate_pct numeric(5,2) check (tax_rate_pct between 0 and 100),
  subtotal numeric(14,2) not null check (subtotal >= 0),
  tax_amount numeric(14,2) not null check (tax_amount >= 0),
  total numeric(14,2) not null check (total >= 0),
  status text not null default 'issued' check (status in ('issued', 'void')),
  issued_at timestamptz not null default now(),
  issued_by uuid references auth.users(id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  void_reason text check (void_reason = btrim(void_reason) and char_length(void_reason) between 1 and 200),
  constraint invoices_void check ((status = 'void') = (voided_at is not null and void_reason is not null)),
  constraint invoices_total check (total = subtotal + tax_amount)
);
-- B5 / FR-ACT-005: one live invoice per dispatch.
create unique index invoices_one_live on public.invoices(dispatch_id) where status = 'issued';
create index invoices_order_idx on public.invoices(order_id);
create index invoices_issued_idx on public.invoices(issued_at desc);

create table public.invoice_lines (
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  line_id uuid not null references public.sales_order_lines(id) on delete restrict,
  line_no integer not null,
  mold_code text not null,
  mold_width_mm numeric,
  mold_length_mm numeric,
  gauge_name text not null,
  pipes integer not null check (pipes > 0),
  rate_per_length numeric(12,2) not null check (rate_per_length >= 0),
  amount numeric(14,2) not null check (amount >= 0),
  primary key (invoice_id, line_id)
);

-- Written only by the functions below (sales_write); never deleted (P-42: view_as_read_only on every public table).
do $$
declare v_table text;
begin
  foreach v_table in array array['invoices', 'invoice_lines'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.sales_guard()',
      v_table || '_guard', v_table);
    execute format('create trigger view_as_read_only before insert or update or delete or truncate on public.%I '
      'for each statement execute function private.view_as_guard()', v_table);
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public, anon, authenticated', v_table);
  end loop;
end;
$$;

-- 3. The draft: what an invoice for this dispatch is now (FR-ACT-004). Sizes loaded only; nothing typed. ------------------
create function private.invoice_draft(p_dispatch_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  with x as (
    select l.id as line_id, l.line_no, m.code as mold_code, m.width_mm as mold_width_mm, m.length_mm as mold_length_mm,
      g.name as gauge_name, dl.pipes, l.rate_per_length, round(dl.pipes * l.rate_per_length, 2) as amount
    from public.dispatch_lines dl join public.sales_order_lines l on l.id = dl.line_id
    join public.pipe_molds m on m.id = dl.mold_id join public.pipe_gauges g on g.id = dl.gauge_id
    where dl.dispatch_id = p_dispatch_id and dl.pipes > 0
  ), s as (
    select coalesce(sum(x.pipes), 0)::integer as pipes, coalesce(sum(x.amount), 0) as subtotal,
      bool_or(x.rate_per_length is null) as unpriced from x
  ), o as (
    select o.with_tax, case when o.with_tax then coalesce(o.tax_rate_pct, 0) end as tax_rate_pct
    from public.dispatches d join public.sales_orders o on o.id = d.order_id where d.id = p_dispatch_id
  )
  select jsonb_build_object('pipes', s.pipes, 'subtotal', s.subtotal, 'with_tax', o.with_tax, 'tax_rate_pct', o.tax_rate_pct,
    'tax_amount', coalesce(round(s.subtotal * o.tax_rate_pct / 100, 2), 0),
    'total', s.subtotal + coalesce(round(s.subtotal * o.tax_rate_pct / 100, 2), 0),
    'unpriced', coalesce(s.unpriced, false),
    'lines', coalesce((select jsonb_agg(to_jsonb(x) order by x.line_no) from x), '[]'::jsonb))
  from s, o
$$;

-- The invoice document (FR-ACT-006): stored values only; a void one names the invoice issued after it for the dispatch.
create function private.invoice_json(p_invoice_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select to_jsonb(i) - 'issued_by' - 'voided_by' || jsonb_build_object(
    'issued_by_name', (select u.first_name from public.app_users u where u.user_id = i.issued_by),
    'voided_by_name', (select u.first_name from public.app_users u where u.user_id = i.voided_by),
    'replaced_by', case when i.status = 'void' then (select n.code from public.invoices n
      where n.dispatch_id = i.dispatch_id and n.inv_no > i.inv_no order by n.inv_no limit 1) end,
    'lines', coalesce((select jsonb_agg(to_jsonb(l) - 'invoice_id' order by l.line_no) from public.invoice_lines l where l.invoice_id = i.id), '[]'::jsonb))
  from public.invoices i where i.id = p_invoice_id
$$;

-- 4. Issue and Void (FR-ACT-005, 006) -------------------------------------------------------------------------------------
create function public.issue_invoice(p_dispatch_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_d public.dispatches%rowtype;
  v_o public.sales_orders%rowtype;
  v_draft jsonb;
  v_no integer;
  v_id uuid;
  v_live uuid;
begin
  if not private.require_access('accounts.issue') then perform private.raise_no_access(); end if;
  -- Same lock as cancel (private.del_dispatch), so Issue and Cancel never cross.
  perform pg_advisory_xact_lock(hashtextextended('dispatch:' || p_dispatch_id::text, 0));
  select * into v_d from public.dispatches where id = p_dispatch_id for update;
  if not found then raise exception 'Dispatch not found'; end if;
  -- Idempotent: the live invoice is the answer to a repeated Issue.
  select id into v_live from public.invoices where dispatch_id = v_d.id and status = 'issued';
  if found then return private.invoice_json(v_live) || jsonb_build_object('already', true); end if;
  if v_d.status <> 'posted' then raise exception 'Only a posted dispatch can be invoiced' using errcode = 'ACT02'; end if;
  select * into v_o from public.sales_orders where id = v_d.order_id;
  v_draft := private.invoice_draft(v_d.id);
  if (v_draft->>'pipes')::integer = 0 then raise exception 'This dispatch has no pipes to invoice'; end if;
  if (v_draft->>'unpriced')::boolean then raise exception 'A size of this order has no price'; end if;
  perform private.sales_write(true);
  update public.document_counters set last_no = last_no + 1 where code = 'INV' returning last_no into v_no;
  insert into public.invoices(inv_no, code, dispatch_id, order_id, order_code, reference, dispatch_code, challan_code, dispatch_date,
    vehicle_no, driver, customer_id, customer_code, customer_name, customer_city, customer_address, customer_phone, pipes, with_tax,
    tax_rate_pct, subtotal, tax_amount, total, issued_by)
  values (v_no, private.doc_code('INV', v_no), v_d.id, v_o.id, v_o.code, v_o.reference, v_d.code, v_d.challan_code, v_d.dispatch_date,
    v_d.vehicle_no, v_d.driver, v_o.customer_id, v_o.customer_code, v_d.customer_name, v_d.customer_city, v_d.customer_address,
    v_d.customer_phone, (v_draft->>'pipes')::integer, v_o.with_tax, (v_draft->>'tax_rate_pct')::numeric,
    (v_draft->>'subtotal')::numeric, (v_draft->>'tax_amount')::numeric, (v_draft->>'total')::numeric, auth.uid())
  returning id into v_id;
  insert into public.invoice_lines(invoice_id, line_id, line_no, mold_code, mold_width_mm, mold_length_mm, gauge_name, pipes,
    rate_per_length, amount)
  select v_id, (x->>'line_id')::uuid, (x->>'line_no')::integer, x->>'mold_code', (x->>'mold_width_mm')::numeric,
    (x->>'mold_length_mm')::numeric, x->>'gauge_name', (x->>'pipes')::integer, (x->>'rate_per_length')::numeric, (x->>'amount')::numeric
  from jsonb_array_elements(v_draft->'lines') x;
  perform private.sales_write(false);
  -- The order's salesperson: "{INV} issued by {name}" (no money on the lock screen, FR-NTF-003).
  begin
    perform private.notify(array[v_o.salesperson_id], null, 'invoice_issued', v_o.id, v_d.id,
      jsonb_build_object('code', private.doc_code('INV', v_no), 'order', v_o.code, 'customer', v_d.customer_name,
        'dispatch', v_d.code) || jsonb_strip_nulls(jsonb_build_object('by',
        (select nullif(btrim(u.first_name), '') from public.app_users u where u.user_id = auth.uid()))));
  exception when others then
    raise warning 'Notification for invoice % was not saved: %', v_no, sqlerrm;
  end;
  return private.invoice_json(v_id);
end;
$$;

create function public.void_invoice(p_invoice_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_i public.invoices%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.require_access('accounts.void') then perform private.raise_no_access(); end if;
  if char_length(v_reason) not between 1 and 200 then raise exception 'Give a reason of 1 to 200 characters'; end if;
  select * into v_i from public.invoices where id = p_invoice_id;
  if not found then raise exception 'Invoice not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('dispatch:' || v_i.dispatch_id::text, 0));
  select * into v_i from public.invoices where id = p_invoice_id for update;
  if v_i.status <> 'issued' then raise exception 'This invoice is already void'; end if;
  perform private.sales_write(true);
  update public.invoices set status = 'void', voided_at = now(), voided_by = auth.uid(), void_reason = v_reason where id = v_i.id;
  perform private.sales_write(false);
  return private.invoice_json(v_i.id);
end;
$$;

-- 5. Reads (stable, never write) -----------------------------------------------------------------------------------------
-- To invoice (FR-ACT-003): posted, not cancelled, no live invoice; oldest first. last_void: the number voided before, if any.
create function public.list_to_invoice()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('accounts.to_invoice') then perform private.raise_no_access(); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('dispatch_id', d.id, 'code', d.code, 'challan_code', d.challan_code,
      'order_id', o.id, 'order_code', o.code, 'customer_name', d.customer_name, 'dispatch_date', d.dispatch_date, 'posted_at', d.posted_at,
      'sizes', (select count(*) from public.dispatch_lines dl where dl.dispatch_id = d.id and dl.pipes > 0),
      'pipes', (v.draft->>'pipes')::integer, 'total', (v.draft->>'total')::numeric,
      'last_void', (select i.code from public.invoices i where i.dispatch_id = d.id order by i.inv_no desc limit 1))
      order by d.posted_at, d.code)
    from public.dispatches d join public.sales_orders o on o.id = d.order_id
    cross join lateral (select private.invoice_draft(d.id) as draft) v
    where d.status = 'posted' and not exists (select 1 from public.invoices i where i.dispatch_id = d.id and i.status = 'issued')), '[]'::jsonb);
end;
$$;

-- Home card (FR-ACT-001): "{n} to invoice"; null without the key.
create function public.accounts_counts()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  return jsonb_build_object('to_invoice', case when private.require_access('accounts.to_invoice') then
    (select count(*) from public.dispatches d where d.status = 'posted'
      and not exists (select 1 from public.invoices i where i.dispatch_id = d.id and i.status = 'issued')) end);
end;
$$;

-- The draft of one dispatch (FR-ACT-004), with its live invoice id when there is one (then the app opens that instead).
create function public.get_invoice_draft(p_dispatch_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_d public.dispatches%rowtype; v_o public.sales_orders%rowtype;
begin
  if not private.can_any(array['accounts.to_invoice', 'accounts.invoices']) then perform private.raise_no_access(); end if;
  select * into v_d from public.dispatches where id = p_dispatch_id;
  if not found then return null; end if;
  select * into v_o from public.sales_orders where id = v_d.order_id;
  return private.invoice_draft(v_d.id) || jsonb_build_object('dispatch_id', v_d.id, 'code', v_d.code, 'status', v_d.status,
    'challan_code', v_d.challan_code, 'dispatch_date', v_d.dispatch_date, 'vehicle_no', v_d.vehicle_no, 'driver', v_d.driver,
    'order_id', v_o.id, 'order_code', v_o.code, 'reference', v_o.reference, 'customer_name', v_d.customer_name,
    'customer_city', v_d.customer_city, 'customer_address', v_d.customer_address, 'customer_phone', v_d.customer_phone,
    'live_invoice_id', (select i.id from public.invoices i where i.dispatch_id = v_d.id and i.status = 'issued'),
    'next_invoice', private.doc_code('INV', (select last_no + 1 from public.document_counters where code = 'INV')));
end;
$$;

create function public.get_invoice(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.can_any(array['accounts.to_invoice', 'accounts.invoices']) then perform private.raise_no_access(); end if;
  return private.invoice_json(p_invoice_id);
end;
$$;

-- Invoices tab (FR-ACT-007): newest first; the app filters This month / Customer / Voided and sums the shown rows.
create function public.list_invoices()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('accounts.invoices') then perform private.raise_no_access(); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'code', i.code, 'status', i.status, 'issued_at', i.issued_at,
      'dispatch_id', i.dispatch_id, 'dispatch_code', i.dispatch_code, 'challan_code', i.challan_code, 'order_code', i.order_code,
      'customer_id', i.customer_id, 'customer_name', i.customer_name, 'pipes', i.pipes, 'total', i.total,
      'void_reason', i.void_reason, 'voided_at', i.voided_at,
      'replaced_by', case when i.status = 'void' then (select n.code from public.invoices n
        where n.dispatch_id = i.dispatch_id and n.inv_no > i.inv_no order by n.inv_no limit 1) end)
      order by i.issued_at desc, i.inv_no desc)
    from public.invoices i), '[]'::jsonb);
end;
$$;

-- 6. Notifications (FR-ACT-002, 005) -------------------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('order_submitted','order_resubmitted',
  'order_approved','order_sent_back','order_rejected','dispatch_ready','short_order_new','short_order_filled','order_dispatched',
  'pipes_taken','order_closed_short','invoice_issued'));
alter table public.notification_settings drop constraint notification_settings_kind_check;
alter table public.notification_settings add constraint notification_settings_kind_check check (kind in ('order_submitted',
  'order_resubmitted','order_approved','order_sent_back','order_rejected','dispatch_ready','short_order_new','short_order_filled',
  'order_dispatched','pipes_taken','order_closed_short','invoice_issued'));

-- order_dispatched also to accounts.to_invoice holders, "invoice to make" ('to': 'accounts'); anyone already told by
-- private.dispatch_alert_recipients gets only that one (no duplicates). Same figures as SAL-010's message.
create function private.notify_accounts_dispatch()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_o public.sales_orders%rowtype; v_dispatch uuid;
begin
  begin
    select * into v_o from public.sales_orders where id = new.order_id;
    if not found then return null; end if;
    select d.id into v_dispatch from public.dispatches d where d.code = new.after->>'dispatch';
    perform private.notify(private.key_holders('accounts.to_invoice'), private.dispatch_alert_recipients(v_o.id), 'order_dispatched',
      v_o.id, v_dispatch, jsonb_build_object('code', v_o.code, 'customer', v_o.customer_name,
      'dispatch', new.after->>'dispatch', 'pipes', (new.after->>'pipes')::integer, 'kg', new.after->'actual_kg',
      'left', (select coalesce(sum(l.qty_pipes - l.sent_pipes - l.released_pipes - l.short_cancelled_pipes), 0) from public.sales_order_lines l where l.order_id = v_o.id),
      'to', 'accounts') || jsonb_strip_nulls(jsonb_build_object('ordered', new.after->'ordered', 'released', new.after->'released',
      'short', new.after->'short', 'kept', new.after->'kept', 'more', new.after->'more', 'short_cancelled', new.after->'short_cancelled')));
  exception when others then
    raise warning 'Accounts notification for order % was not saved: %', new.order_id, sqlerrm;
  end;
  return null;
end;
$$;
create trigger sales_audit_notify_accounts after insert on public.sales_audit
for each row when (new.action = 'dispatched') execute function private.notify_accounts_dispatch();

-- 7. Exact patches of live functions (counted, dropped afterwards; L-38, P-26) ------------------------------------------
create function private.tmp_patch(p_fn regprocedure, p_old text, p_new text, p_count integer)
returns void language plpgsql set search_path=''
as $$
declare v_def text := pg_get_functiondef(p_fn); v_count integer;
begin
  select count(*) into v_count from regexp_matches(v_def, p_old, 'g');
  if v_count <> p_count then raise exception 'Patch of %: expected % of "%", found %', p_fn, p_count, p_old, v_count; end if;
  execute regexp_replace(v_def, p_old, p_new, 'g');
end;
$$;
-- Cancel dispatch (FR-DSP-014, B6): refused while a live invoice exists. Runs under the dispatch lock Issue also takes.
select private.tmp_patch('private.del_dispatch(uuid,text)',
  $o$'Only a posted dispatch can be cancelled'; end if;$o$,
  $n$'Only a posted dispatch can be cancelled'; end if;
  if exists (select 1 from public.invoices i where i.dispatch_id = v_d.id and i.status = 'issued') then
    raise exception 'Void % in Accounts first.', (select i.code from public.invoices i where i.dispatch_id = v_d.id and i.status = 'issued')
      using errcode = 'ACT01';
  end if;$n$, 1);
-- Challan (FR-DSP-013, B3): also opens for Accounts, read only. Nothing else narrows.
select private.tmp_patch('public.get_dispatch(uuid)',
  $o$array\['dispatch\.ready', 'dispatch\.dispatched', 'sales_orders\.list', 'approvals\.approved'\]$o$,
  $n$array['dispatch.ready', 'dispatch.dispatched', 'sales_orders.list', 'approvals.approved', 'accounts.to_invoice', 'accounts.invoices']$n$, 1);
select private.tmp_patch('public.get_dispatch(uuid)',
  $o$private\.can_any\(array\['dispatch\.ready', 'dispatch\.dispatched'\]\) or$o$,
  $n$private.can_any(array['dispatch.ready', 'dispatch.dispatched', 'accounts.to_invoice', 'accounts.invoices']) or$n$, 1);
drop function private.tmp_patch(regprocedure, text, text, integer);

-- 8. Sales order detail (FR-ACT-008, B7): each dispatch's live invoice number and total. New columns, so dropped. --------
drop function public.list_order_dispatches(uuid);
create function public.list_order_dispatches(p_order_id uuid)
returns table(id uuid, code text, status text, challan_code text, dispatch_date date, pipes integer, actual_kg numeric,
  released_pipes integer, short_pipes integer, more_trucks boolean, short_cancelled_pipes integer, invoice_code text, invoice_total numeric)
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
    (select coalesce(sum(dl.pipes), 0)::integer from public.dispatch_lines dl where dl.dispatch_id = d.id), d.actual_kg,
    d.released_pipes, d.short_pipes, d.more_trucks, d.short_cancelled_pipes, i.code, i.total
  from public.dispatches d
  left join public.invoices i on i.dispatch_id = d.id and i.status = 'issued'
  where d.order_id = p_order_id and d.status <> 'draft'
  order by d.posted_at, d.code;
end;
$$;

-- 9. Grants --------------------------------------------------------------------------------------------------------------
revoke all on function private.invoice_draft(uuid), private.invoice_json(uuid), private.notify_accounts_dispatch()
  from public, anon, authenticated;
revoke all on function public.issue_invoice(uuid), public.void_invoice(uuid, text), public.list_to_invoice(), public.accounts_counts(),
  public.get_invoice_draft(uuid), public.get_invoice(uuid), public.list_invoices(), public.list_order_dispatches(uuid) from public, anon;
grant execute on function public.issue_invoice(uuid), public.void_invoice(uuid, text), public.list_to_invoice(), public.accounts_counts(),
  public.get_invoice_draft(uuid), public.get_invoice(uuid), public.list_invoices(), public.list_order_dispatches(uuid) to authenticated;

-- 10. Access catalog (FR-ACT-001, B1): generated by `npm run access:sql` from src/features/access/catalog.ts. --------------

insert into public.app_access_catalog(key, process, kind, label, needs_key, is_active, sort) values
  ('receiving.available', 'receiving', 'section', 'Available', null::text, true, 10),
  ('receiving.history', 'receiving', 'section', 'History', null::text, true, 20),
  ('receiving.receive_coil', 'receiving', 'operation', 'Receive coil', 'receiving.available', true, 30),
  ('receiving.edit', 'receiving', 'operation', 'Edit', 'receiving.available', true, 40),
  ('receiving.delete', 'receiving', 'operation', 'Delete', 'receiving.available', true, 50),
  ('big_slitting.available', 'big_slitting', 'section', 'Available coils', null::text, true, 60),
  ('big_slitting.inventory', 'big_slitting', 'section', 'Inventory', null::text, true, 70),
  ('big_slitting.history', 'big_slitting', 'section', 'History', null::text, true, 80),
  ('big_slitting.slit_coil', 'big_slitting', 'operation', 'Slit coil', 'big_slitting.available', true, 90),
  ('big_slitting.edit', 'big_slitting', 'operation', 'Edit', 'big_slitting.inventory', true, 100),
  ('big_slitting.delete', 'big_slitting', 'operation', 'Delete', 'big_slitting.inventory', true, 110),
  ('washing.ready', 'washing', 'section', 'Ready to wash', null::text, true, 120),
  ('washing.in_washing', 'washing', 'section', 'In washing', null::text, true, 130),
  ('washing.inventory', 'washing', 'section', 'Inventory', null::text, true, 140),
  ('washing.start', 'washing', 'operation', 'Start washing', 'washing.ready', true, 150),
  ('washing.weigh_out', 'washing', 'operation', 'Weigh out', 'washing.in_washing', true, 160),
  ('washing.edit', 'washing', 'operation', 'Edit', 'washing.inventory', true, 170),
  ('washing.delete', 'washing', 'operation', 'Delete', 'washing.inventory', true, 180),
  ('cold_rolling.ready', 'cold_rolling', 'section', 'Ready to roll', null::text, true, 190),
  ('cold_rolling.in_rolling', 'cold_rolling', 'section', 'In rolling', null::text, true, 200),
  ('cold_rolling.inventory', 'cold_rolling', 'section', 'Inventory', null::text, true, 210),
  ('cold_rolling.start', 'cold_rolling', 'operation', 'Start rolling', 'cold_rolling.ready', true, 220),
  ('cold_rolling.finish', 'cold_rolling', 'operation', 'Finish rolling', 'cold_rolling.in_rolling', true, 230),
  ('cold_rolling.edit', 'cold_rolling', 'operation', 'Edit', 'cold_rolling.inventory', true, 240),
  ('cold_rolling.delete', 'cold_rolling', 'operation', 'Delete', 'cold_rolling.inventory', true, 250),
  ('small_slitting.available', 'small_slitting', 'section', 'Available coils', null::text, true, 260),
  ('small_slitting.inventory', 'small_slitting', 'section', 'Inventory', null::text, true, 270),
  ('small_slitting.history', 'small_slitting', 'section', 'History', null::text, true, 280),
  ('small_slitting.slit_coil', 'small_slitting', 'operation', 'Slit coil', 'small_slitting.available', true, 290),
  ('small_slitting.edit', 'small_slitting', 'operation', 'Edit', 'small_slitting.inventory', true, 300),
  ('small_slitting.delete', 'small_slitting', 'operation', 'Delete', 'small_slitting.inventory', true, 310),
  ('pipe_making.my_machines', 'pipe_making', 'section', 'My machines', null::text, true, 320),
  ('pipe_making.on_machine', 'pipe_making', 'section', 'On machine', null::text, true, 330),
  ('pipe_making.inventory', 'pipe_making', 'section', 'Inventory', null::text, true, 340),
  ('pipe_making.all_machines', 'pipe_making', 'section', 'All machines', null::text, true, 350),
  ('pipe_making.load_strip', 'pipe_making', 'operation', 'Load strip', 'pipe_making.my_machines', true, 360),
  ('pipe_making.start_process', 'pipe_making', 'operation', 'Start process', 'pipe_making.my_machines', true, 370),
  ('pipe_making.add_bundle', 'pipe_making', 'operation', 'Add bundle', 'pipe_making.my_machines', true, 380),
  ('pipe_making.add_production', 'pipe_making', 'operation', 'Add pipe production', 'pipe_making.on_machine', true, 390),
  ('pipe_making.end_complete', 'pipe_making', 'operation', 'End & complete', 'pipe_making.my_machines', true, 400),
  ('pipe_making.edit', 'pipe_making', 'operation', 'Edit', 'pipe_making.inventory', true, 410),
  ('pipe_making.delete', 'pipe_making', 'operation', 'Delete', 'pipe_making.inventory', true, 420),
  ('molds.list', 'molds', 'section', 'Molds list', null::text, true, 430),
  ('molds.edit', 'molds', 'operation', 'Add / edit molds', 'molds.list', true, 440),
  ('molds.delete', 'molds', 'operation', 'Delete', 'molds.list', true, 450),
  ('gauges.list', 'gauges', 'section', 'Gauges list', null::text, true, 460),
  ('gauges.edit', 'gauges', 'operation', 'Add / edit gauges', 'gauges.list', true, 470),
  ('gauges.delete', 'gauges', 'operation', 'Delete', 'gauges.list', true, 480),
  ('machines.list', 'machines', 'section', 'Machines list', null::text, true, 490),
  ('machines.edit', 'machines', 'operation', 'Add / edit machines', 'machines.list', true, 500),
  ('machines.set_mold_gauge', 'machines', 'operation', 'Set mold & gauge', 'machines.list', true, 510),
  ('operators.assign', 'machines', 'operation', 'Assign operators', 'machines.list', true, 520),
  ('machines.delete', 'machines', 'operation', 'Delete', 'machines.list', true, 530),
  ('sales_orders.list', 'sales_orders', 'section', 'Orders', null::text, true, 540),
  ('sales_orders.edit', 'sales_orders', 'operation', 'Create / edit order', 'sales_orders.list', true, 550),
  ('sales_orders.submit', 'sales_orders', 'operation', 'Submit to CEO', 'sales_orders.list', true, 560),
  ('sales_orders.dispatch_alerts', 'sales_orders', 'operation', 'Dispatches: notify & history', 'sales_orders.list', true, 570),
  ('sales_orders.delete', 'sales_orders', 'operation', 'Delete', 'sales_orders.list', true, 580),
  ('approvals.pending', 'approvals', 'section', 'Pending', null::text, true, 590),
  ('approvals.approved', 'approvals', 'section', 'Approved', null::text, true, 600),
  ('approvals.decide', 'approvals', 'operation', 'Order Approve / Reject', 'approvals.pending', true, 610),
  ('customers.list', 'customers', 'section', 'Customers list', null::text, true, 620),
  ('customers.edit', 'customers', 'operation', 'Add / edit customers', 'customers.list', true, 630),
  ('customers.delete', 'customers', 'operation', 'Delete', 'customers.list', true, 640),
  ('prices.list', 'prices', 'section', 'Prices list', null::text, true, 650),
  ('prices.edit', 'prices', 'operation', 'Add / edit prices', 'prices.list', true, 660),
  ('short_orders.list', 'short_orders', 'section', 'Short orders', null::text, true, 670),
  ('dispatch.ready', 'dispatch', 'section', 'Ready', null::text, true, 680),
  ('dispatch.dispatched', 'dispatch', 'section', 'Dispatched', null::text, true, 690),
  ('dispatch.create', 'dispatch', 'operation', 'Create dispatch', 'dispatch.ready', true, 700),
  ('dispatch.post', 'dispatch', 'operation', 'Post dispatch', 'dispatch.ready', true, 710),
  ('dispatch.delete', 'dispatch', 'operation', 'Delete', 'dispatch.dispatched', true, 720),
  ('accounts.to_invoice', 'accounts', 'section', 'To invoice', null::text, true, 730),
  ('accounts.invoices', 'accounts', 'section', 'Invoices', null::text, true, 740),
  ('accounts.issue', 'accounts', 'operation', 'Issue invoice', 'accounts.to_invoice', true, 750),
  ('accounts.void', 'accounts', 'operation', 'Void invoice', 'accounts.invoices', true, 760),
  ('analytics.view', 'analytics', 'section', 'Analytics', null::text, true, 770),
  ('analytics.export', 'analytics', 'operation', 'Export Excel', 'analytics.view', true, 780),
  ('users.list', 'users', 'section', 'Users list', null::text, true, 790),
  ('roles.list', 'roles', 'section', 'Roles list', null::text, true, 800),
  ('opening_stock.list', 'opening_stock', 'section', 'Opening stock', null::text, true, 810),
  ('opening_stock.enter', 'opening_stock', 'operation', 'Enter opening stock', 'opening_stock.list', true, 820),
  ('opening_stock.delete', 'opening_stock', 'operation', 'Delete', 'opening_stock.list', true, 830),
  ('slitting_planner.use', 'slitting_planner', 'section', 'Slitting planner', null::text, true, 840)
on conflict (key) do update set process = excluded.process, kind = excluded.kind, label = excluded.label,
  needs_key = excluded.needs_key, is_active = excluded.is_active, sort = excluded.sort;

update public.app_access_catalog set is_active = false
where key not in ('receiving.available', 'receiving.history', 'receiving.receive_coil', 'receiving.edit', 'receiving.delete', 'big_slitting.available', 'big_slitting.inventory', 'big_slitting.history', 'big_slitting.slit_coil', 'big_slitting.edit', 'big_slitting.delete', 'washing.ready', 'washing.in_washing', 'washing.inventory', 'washing.start', 'washing.weigh_out', 'washing.edit', 'washing.delete', 'cold_rolling.ready', 'cold_rolling.in_rolling', 'cold_rolling.inventory', 'cold_rolling.start', 'cold_rolling.finish', 'cold_rolling.edit', 'cold_rolling.delete', 'small_slitting.available', 'small_slitting.inventory', 'small_slitting.history', 'small_slitting.slit_coil', 'small_slitting.edit', 'small_slitting.delete', 'pipe_making.my_machines', 'pipe_making.on_machine', 'pipe_making.inventory', 'pipe_making.all_machines', 'pipe_making.load_strip', 'pipe_making.start_process', 'pipe_making.add_bundle', 'pipe_making.add_production', 'pipe_making.end_complete', 'pipe_making.edit', 'pipe_making.delete', 'molds.list', 'molds.edit', 'molds.delete', 'gauges.list', 'gauges.edit', 'gauges.delete', 'machines.list', 'machines.edit', 'machines.set_mold_gauge', 'operators.assign', 'machines.delete', 'sales_orders.list', 'sales_orders.edit', 'sales_orders.submit', 'sales_orders.dispatch_alerts', 'sales_orders.delete', 'approvals.pending', 'approvals.approved', 'approvals.decide', 'customers.list', 'customers.edit', 'customers.delete', 'prices.list', 'prices.edit', 'short_orders.list', 'dispatch.ready', 'dispatch.dispatched', 'dispatch.create', 'dispatch.post', 'dispatch.delete', 'accounts.to_invoice', 'accounts.invoices', 'accounts.issue', 'accounts.void', 'analytics.view', 'analytics.export', 'users.list', 'roles.list', 'opening_stock.list', 'opening_stock.enter', 'opening_stock.delete', 'slitting_planner.use');

commit;
