begin;

-- ACT-001 (PROP-061, DEC-083; User Flow Design/accounts/accounts-frd.md FR-ACT-001–009, B1–B9): the Accounts module,
-- invoices only (DR-20). Keys; amounts = loaded × line rate, plus tax; one live invoice per dispatch; numbers never reused
-- after Void; cancel refused with a live invoice; who is told. Sample names only (P-41).
select plan(37);

-- Users: 1 Admin; 2 salesperson; 3 approver; 4 dispatcher (the actor; no Accounts keys); 5 Accounts (all four keys);
-- 6 Accounts view only (To invoice, no Issue / Void); 7 holds the Dispatches key and To invoice (told once).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('dd200000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'act-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 7) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('dd200000-0000-4000-8000-00000000000' || n)::uuid, 'Worker ' || n, 'Test', 'worker.act' || n
from generate_series(1, 7) n;
insert into public.app_user_roles(user_id, role_id) select 'dd200000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('dd200000-0000-4000-8000-000000000002','sales_orders.list'), ('dd200000-0000-4000-8000-000000000002','sales_orders.edit'),
  ('dd200000-0000-4000-8000-000000000002','sales_orders.submit'),
  ('dd200000-0000-4000-8000-000000000003','approvals.pending'), ('dd200000-0000-4000-8000-000000000003','approvals.approved'),
  ('dd200000-0000-4000-8000-000000000003','approvals.decide'),
  ('dd200000-0000-4000-8000-000000000004','dispatch.ready'), ('dd200000-0000-4000-8000-000000000004','dispatch.dispatched'),
  ('dd200000-0000-4000-8000-000000000004','dispatch.create'), ('dd200000-0000-4000-8000-000000000004','dispatch.post'),
  ('dd200000-0000-4000-8000-000000000005','accounts.to_invoice'), ('dd200000-0000-4000-8000-000000000005','accounts.invoices'),
  ('dd200000-0000-4000-8000-000000000005','accounts.issue'), ('dd200000-0000-4000-8000-000000000005','accounts.void'),
  ('dd200000-0000-4000-8000-000000000006','accounts.to_invoice'),
  ('dd200000-0000-4000-8000-000000000007','sales_orders.list'), ('dd200000-0000-4000-8000-000000000007','sales_orders.dispatch_alerts'),
  ('dd200000-0000-4000-8000-000000000007','accounts.to_invoice');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'dd200000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold() returns uuid language sql security definer
as $$ select id from public.pipe_molds where code = 'AC-A' $$;
create function pg_temp.gauge(p_name text) returns uuid language sql security definer
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.so(p_code text) returns uuid language sql security definer
as $$ select id from public.sales_orders where code = p_code $$;
create function pg_temp.customer() returns uuid language sql
as $$ select (c->>'id')::uuid from jsonb_array_elements(public.sales_order_options()->'customers') c where c->>'name' = 'Customer A' $$;
create function pg_temp.d(p_n integer) returns uuid language sql
as $$ select ('dd200000-0000-4000-8000-0000000000d' || p_n)::uuid $$;
create function pg_temp.photo(p_n integer, p_side text) returns text language sql
as $$ select pg_temp.d(p_n)::text || '/' || p_side || '-2222222' || p_n || '-2222-4222-8222-222222222222.jpg' $$;
-- The truck's lines: p_a of the order's AC 14 G line and p_b of its AC 16 G line.
create function pg_temp.dl(p_order text, p_a integer, p_b integer) returns jsonb language sql security definer
as $$ select coalesce(jsonb_agg(jsonb_build_object('line_id', l.id, 'pipes', case g.name when 'AC 14 G' then p_a else p_b end, 'weight_kg', '500')
  order by l.line_no), '[]') from public.sales_order_lines l join public.pipe_gauges g on g.id = l.gauge_id
  where l.order_id = pg_temp.so(p_order) and case g.name when 'AC 14 G' then p_a else p_b end > 0 $$;
create function pg_temp.post(p_n integer, p_order text, p_a integer, p_b integer) returns jsonb language sql
as $$ select public.post_dispatch(pg_temp.d(p_n), pg_temp.so(p_order), public.pipe_factory_date(), 'TRK-201', 'Driver A', null,
  pg_temp.photo(p_n, 'front'), pg_temp.photo(p_n, 'back'), pg_temp.dl(p_order, p_a, p_b), '{}', true) $$;
create function pg_temp.told(p_n integer) returns text language sql security definer
as $$ select string_agg(right(user_id::text, 1) || ':' || n || ':' || to_, ' ' order by right(user_id::text, 1)) from (select user_id,
  count(*) n, min(params->>'to') to_ from public.notifications where kind = 'order_dispatched' and dispatch_id = pg_temp.d(p_n) group by user_id) x $$;
create function pg_temp.todo() returns text language sql
as $$ select coalesce(string_agg(((r->>'dispatch_id')::uuid = pg_temp.d(1))::text || ' ' || coalesce(r->>'last_void', '-'), ', '), '')
  from jsonb_array_elements(public.list_to_invoice()) r $$;
create function pg_temp.inv(p_code text) returns uuid language sql security definer
as $$ select id from public.invoices where code = p_code $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(), pg_temp.gauge(text), pg_temp.so(text), pg_temp.customer(),
  pg_temp.d(integer), pg_temp.photo(integer, text), pg_temp.dl(text, integer, integer), pg_temp.post(integer, text, integer, integer),
  pg_temp.told(integer), pg_temp.todo(), pg_temp.inv(text) to authenticated;

reset role;
insert into storage.objects(bucket_id, name) select 'dispatch-photos', pg_temp.photo(n, s) from generate_series(1, 2) n, unnest(array['front', 'back']) s;
set local role authenticated;

-- Setup (Admin): Customer A; mold AC-A, gauges AC 14 G (Rs 4,800 a length) and AC 16 G (Rs 4,600); stock 50 and 30.
select pg_temp.as_user(1);
do $$
declare v_m uuid;
begin
  perform public.save_customer(null, 'Customer A', 'City A', 'Plot 1, Area A', '0000-000 0000', true);
  v_m := public.save_pipe_mold(null, 'AC-A', 27, 6096, 200, true);
  perform public.save_pipe_gauge(null, v_m, 'AC 14 G', 1.9, 2.1, null, null, null, true);
  perform public.save_pipe_gauge(null, v_m, 'AC 16 G', 1.4, 1.6, null, null, null, true);
  perform public.save_pipe_price(null, v_m, pg_temp.gauge('AC 14 G'), 4800, current_date - 10, true);
  perform public.save_pipe_price(null, v_m, pg_temp.gauge('AC 16 G'), 4600, current_date - 10, true);
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '50', 'weight_kg', '950',
    'mold_id', v_m, 'gauge_id', pg_temp.gauge('AC 14 G'))), gen_random_uuid());
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '30', 'weight_kg', '480',
    'mold_id', v_m, 'gauge_id', pg_temp.gauge('AC 16 G'))), gen_random_uuid());
end;
$$;

-- 1–6: keys (B1), tables closed and guarded (P-42), the INV counter.
select is((select string_agg(key || ':' || kind || ':' || coalesce(needs_key, '-'), ' ' order by sort) from public.app_access_catalog
  where process = 'accounts' and is_active),
  'accounts.to_invoice:section:- accounts.invoices:section:- accounts.issue:operation:accounts.to_invoice accounts.void:operation:accounts.invoices',
  'the Accounts card: two views, Issue needs To invoice, Void needs Invoices (FR-ACT-001)');
select ok(not exists(select 1 from public.app_role_access where access_key like 'accounts.%'), 'no role gets an Accounts key by back-fill');
select throws_ok($$ select * from public.invoices $$, '42501', null, 'invoices is closed to clients');
select throws_ok($$ select * from public.invoice_lines $$, '42501', null, 'invoice_lines is closed to clients');
select is((select count(*)::integer from pg_trigger where tgname = 'view_as_read_only'
  and tgrelid in ('public.invoices'::regclass, 'public.invoice_lines'::regclass)), 2, 'both tables have the View as read-only trigger (P-42)');
reset role;
select is((select last_no from public.document_counters where code = 'INV'), 0, 'INV numbers start at INV-0001');
set local role authenticated;

-- SO-0001 (salesperson 2, with tax 18%): 30 of AC 14 G and 20 of AC 16 G, all locked.
select pg_temp.as_user(2);
select public.save_order(null, pg_temp.customer(), current_date + 5, 'PO-1', true,
  jsonb_build_array(jsonb_build_object('mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge('AC 14 G'), 'pipes', 30),
    jsonb_build_object('mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge('AC 16 G'), 'pipes', 20)));
select public.submit_order(pg_temp.so('SO-0001'), 0);
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0001'));

-- 7–8: the truck: 20 of AC 14 G and 10 of AC 16 G. Accounts holders are told "invoice to make"; anyone already told as Sales
-- gets only that one (FR-ACT-002).
reset role; delete from public.notifications; set local role authenticated;
select pg_temp.as_user(4);
select lives_ok($$ select pg_temp.post(1, 'SO-0001', 20, 10) $$, 'the dispatch posts');
select is(pg_temp.told(1), '1:1:owner 2:1:owner 5:1:accounts 6:1:accounts 7:1:owner',
  'Accounts holders get order_dispatched to accounts; Admin and the Dispatches key holder once, as before; never the actor');

-- 9–12: To invoice (FR-ACT-003) and the draft (FR-ACT-004): 20 × 4,800 + 10 × 4,600 = 142,000; tax 18% 25,560; total 167,560.
select pg_temp.as_user(4);
select throws_ok($$ select public.list_to_invoice() $$, '42501', null, 'To invoice needs its key');
select pg_temp.as_user(6);
select is(pg_temp.todo(), 'true -', 'the posted dispatch is in To invoice');
select is((select (r->>'pipes') || ' ' || (r->>'total') from jsonb_array_elements(public.list_to_invoice()) r), '30 167560.00',
  'To invoice shows pipes and the amount with tax');
select is((select string_agg((x->>'pipes') || 'x' || (x->>'rate_per_length') || '=' || (x->>'amount'), ' ' order by (x->>'line_no')::integer)
  from jsonb_array_elements(public.get_invoice_draft(pg_temp.d(1))->'lines') x), '20x4800.00=96000.00 10x4600.00=46000.00',
  'draft: per loaded size, pipes × the order line''s rate');

-- 13–19: Issue (FR-ACT-005).
select throws_ok($$ select public.issue_invoice(pg_temp.d(1)) $$, '42501', null, 'Issue needs accounts.issue');
select pg_temp.as_user(5);
select is((select (j->>'code') || ' ' || (j->>'subtotal') || ' ' || (j->>'tax_amount') || ' ' || (j->>'total') || ' ' || (j->>'status')
  from public.issue_invoice(pg_temp.d(1)) j), 'INV-0001 142000.00 25560.00 167560.00 issued', 'INV-0001: subtotal, tax 18%, total');
select is((select (j->>'code') || ' ' || (j->>'already')) from public.issue_invoice(pg_temp.d(1)) j), 'INV-0001 true',
  'a repeated Issue returns the same invoice (idempotent)');
reset role;
select is((select last_no from public.document_counters where code = 'INV'), 1, 'the repeat used no number');
select is((select string_agg(customer_name || ' ' || order_code || ' ' || coalesce(reference, '-') || ' ' || pipes, ' ') from public.invoices),
  'Customer A SO-0001 PO-1 30', 'the customer, order and PO are stored at Issue');
select is((select (params - 'by')::text || ' ' || (params->>'by') from public.notifications where kind = 'invoice_issued'
  and user_id = 'dd200000-0000-4000-8000-000000000002'),
  '{"code": "INV-0001", "order": "SO-0001", "customer": "Customer A", "dispatch": "' || (select code from public.dispatches where id = pg_temp.d(1))
  || '"} Worker 5', 'the salesperson is told "{INV} issued by {name}", with no money');
set local role authenticated;
select is(public.accounts_counts()->>'to_invoice', '0', 'nothing left to invoice');

-- 20–22: Sales order detail (FR-ACT-008) and the challan (FR-DSP-013).
select pg_temp.as_user(2);
select is((select invoice_code || ' ' || invoice_total from public.list_order_dispatches(pg_temp.so('SO-0001'))), 'INV-0001 167560.00',
  'the order''s dispatch row shows its invoice and Rs');
select pg_temp.as_user(6);
select ok(public.get_dispatch(pg_temp.d(1)) is not null, 'Accounts opens the challan');
select pg_temp.as_user(1);
select throws_ok($$ select public.cancel_dispatch(pg_temp.d(1), 'Wrong truck') $$, 'ACT01', 'Void INV-0001 in Accounts first.',
  'cancel is refused while the invoice is live (B6)');

-- 23–28: Void (FR-ACT-006) and issue again: the number is never reused (B5).
select pg_temp.as_user(6);
select throws_ok($$ select public.void_invoice(pg_temp.inv('INV-0001'), 'Wrong rate') $$, '42501', null, 'Void needs accounts.void');
select pg_temp.as_user(5);
select throws_ok($$ select public.void_invoice(pg_temp.inv('INV-0001'), '  ') $$, 'P0001', 'Give a reason of 1 to 200 characters', 'Void needs a reason');
select throws_ok($$ select public.void_invoice(pg_temp.inv('INV-0001'), repeat('x', 201)) $$, 'P0001', 'Give a reason of 1 to 200 characters',
  'the reason is at most 200 characters');
select is(public.void_invoice(pg_temp.inv('INV-0001'), 'Wrong rate')->>'status', 'void', 'INV-0001 is void');
select throws_ok($$ select public.void_invoice(pg_temp.inv('INV-0001'), 'Again') $$, 'P0001', 'This invoice is already void', 'Void only once');
select is(pg_temp.todo(), 'true INV-0001', 'the dispatch is back in To invoice, with the voided number');
select is(public.issue_invoice(pg_temp.d(1))->>'code', 'INV-0002', 'issued again: INV-0002, INV-0001 is never reused');

-- 29–31: Invoices tab (FR-ACT-007) and the document.
select is((select string_agg((r->>'code') || ':' || (r->>'status') || ':' || coalesce(r->>'replaced_by', '-'), ' ' order by ord)
  from jsonb_array_elements(public.list_invoices()) with ordinality t(r, ord)), 'INV-0002:issued:- INV-0001:void:INV-0002',
  'newest first; the voided one names the number that replaced it');
select is((select (j->>'void_reason') || ' ' || (j->>'voided_by_name')) from public.get_invoice(pg_temp.inv('INV-0001')) j), 'Wrong rate Worker 5',
  'the void reason and who voided it are kept');
select ok(not (public.get_invoice(pg_temp.inv('INV-0002')) ?| array['weight_kg', 'actual_kg', 'expected_kg']), 'no weight on the invoice (B9)');

-- 32–33: the database refuses client writes; issued invoices can't be edited.
select throws_ok($$ insert into public.invoices(inv_no, code) values (99, 'INV-0099') $$, '42501', null, 'clients can''t write invoices');
reset role;
select throws_ok($$ update public.invoices set total = 1 where code = 'INV-0002' $$, 'P0001', 'Sales records change only through their functions',
  'an invoice changes only through Void');
set local role authenticated;

-- 34–36: void, then the dispatch can be cancelled; a cancelled dispatch is neither listed nor invoiced.
select pg_temp.as_user(5);
select public.void_invoice(pg_temp.inv('INV-0002'), 'Truck cancelled');
select pg_temp.as_user(1);
select lives_ok($$ select public.cancel_dispatch(pg_temp.d(1), 'Wrong truck') $$, 'with no live invoice the dispatch cancels');
select pg_temp.as_user(5);
select is(pg_temp.todo(), '', 'a cancelled dispatch is not in To invoice');
select throws_ok($$ select public.issue_invoice(pg_temp.d(1)) $$, 'ACT02', 'Only a posted dispatch can be invoiced', 'a cancelled dispatch can''t be invoiced');

select * from finish();
rollback;
