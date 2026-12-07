begin;

-- Delete from Inventory, part 2 (PROP-039, DEL-003; docs/44 FR-DEL-007–010, 013): Molds, Gauges and Machines delete on
-- their own Delete key; an approved order with nothing dispatched is cancelled (locks freed, short orders closed); a
-- customer with no orders is soft deleted; Cancel dispatch on dispatch.delete. Each needs its key and a reason, is refused
-- when in use, and writes delete_log.
select plan(39);

-- Users: 1 Admin; 2 Molds Add / edit only; 3 Molds, Gauges, Machines Delete; 4 Orders and Customers Delete (no edit);
-- 5 dispatcher with Delete; 6 salesperson (Orders and Customers edit, no Delete).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9200000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'del2-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 6) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9200000-0000-4000-8000-00000000000' || n)::uuid, (array['Admin','Edit','Setup','Sales','Dispatch','Seller'])[n], 'Test',
  'del2_user_' || n
from generate_series(1, 6) n;
insert into public.app_user_roles(user_id, role_id) select 'd9200000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9200000-0000-4000-8000-000000000002','molds.list'), ('d9200000-0000-4000-8000-000000000002','molds.edit'),
  ('d9200000-0000-4000-8000-000000000003','molds.list'), ('d9200000-0000-4000-8000-000000000003','molds.delete'),
  ('d9200000-0000-4000-8000-000000000003','gauges.list'), ('d9200000-0000-4000-8000-000000000003','gauges.delete'),
  ('d9200000-0000-4000-8000-000000000003','machines.list'), ('d9200000-0000-4000-8000-000000000003','machines.delete'),
  ('d9200000-0000-4000-8000-000000000004','sales_orders.list'), ('d9200000-0000-4000-8000-000000000004','sales_orders.delete'),
  ('d9200000-0000-4000-8000-000000000004','customers.list'), ('d9200000-0000-4000-8000-000000000004','customers.delete'),
  ('d9200000-0000-4000-8000-000000000005','dispatch.ready'), ('d9200000-0000-4000-8000-000000000005','dispatch.dispatched'),
  ('d9200000-0000-4000-8000-000000000005','dispatch.delete'),
  ('d9200000-0000-4000-8000-000000000006','sales_orders.list'), ('d9200000-0000-4000-8000-000000000006','sales_orders.edit'),
  ('d9200000-0000-4000-8000-000000000006','customers.list'), ('d9200000-0000-4000-8000-000000000006','customers.edit');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9200000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold(p_code text) returns uuid language sql security definer
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_name text) returns uuid language sql security definer
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.machine(p_name text) returns uuid language sql security definer
as $$ select id from public.pipe_machines where name = p_name $$;
create function pg_temp.cust(p_name text) returns uuid language sql security definer
as $$ select id from public.customers where name = p_name $$;
create function pg_temp.so(p_code text) returns uuid language sql security definer
as $$ select id from public.sales_orders where code = p_code $$;
create function pg_temp.order_line(p_pipes integer) returns jsonb language sql
as $$ select jsonb_build_array(jsonb_build_object('mold_id', pg_temp.mold('DP-A'), 'gauge_id', pg_temp.gauge('DP 16 G'), 'pipes', p_pipes)) $$;
create function pg_temp.d(p_n integer) returns uuid language sql
as $$ select ('d9200000-0000-4000-8000-0000000000d' || p_n)::uuid $$;
-- The dispatch's lines (the line table is closed to clients, so read as the owner).
create function pg_temp.dl(p_order text, p_pipes integer) returns jsonb language sql security definer
as $$ select jsonb_build_array(jsonb_build_object('line_id', l.id, 'pipes', p_pipes, 'weight_kg', '190')) from public.sales_order_lines l
  where l.order_id = pg_temp.so(p_order) $$;
create function pg_temp.post(p_n integer, p_order text, p_pipes integer) returns jsonb language sql
as $$
  select public.post_dispatch(pg_temp.d(p_n), pg_temp.so(p_order), public.pipe_factory_date(), 'LES-4471', 'Imran', null,
    pg_temp.d(p_n)::text || '/front-1111111' || p_n || '-1111-4111-8111-111111111111.jpg',
    pg_temp.d(p_n)::text || '/back-1111111' || p_n || '-1111-4111-8111-111111111111.jpg',
    pg_temp.dl(p_order, p_pipes), '{}'::uuid[])
$$;
create function pg_temp.locks(p_order text) returns text language sql security definer
as $$ select string_agg(state || ' ' || n, ', ' order by state) from (select state, sum(pipes) n from public.stock_reservations
  where order_id = pg_temp.so(p_order) group by state) x $$;
create function pg_temp.logged(p_card text, p_kind text) returns text language sql security definer
as $$ select string_agg(record_code || ' · ' || reason, ', ' order by created_at, record_code) from public.delete_log
  where card = p_card and kind = p_kind $$;
create function pg_temp.state(p_card text, p_id uuid) returns text language sql
as $$ select coalesce(reason, 'free') from public.delete_states(p_card) where id = p_id $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(text), pg_temp.gauge(text), pg_temp.machine(text), pg_temp.cust(text),
  pg_temp.so(text), pg_temp.order_line(integer), pg_temp.d(integer), pg_temp.dl(text, integer), pg_temp.post(integer, text, integer), pg_temp.locks(text),
  pg_temp.logged(text, text), pg_temp.state(text, uuid) to authenticated;

-- 1: grants; the old two-argument settings_delete is gone (an older app's call finds the new one and is asked for a reason).
select ok(has_function_privilege('authenticated', 'public.settings_delete(text,uuid,text)', 'execute')
    and not has_function_privilege('anon', 'public.settings_delete(text,uuid,text)', 'execute')
    and not exists(select 1 from pg_proc where proname = 'settings_delete' and pronargs = 2),
  'settings_delete takes a reason, for signed-in users only');

-- Dispatch 1's truck photos, as the app uploads them before Post (post_dispatch checks they are in storage).
insert into storage.objects(bucket_id, name) values
  ('dispatch-photos', pg_temp.d(1)::text || '/front-11111111-1111-4111-8111-111111111111.jpg'),
  ('dispatch-photos', pg_temp.d(1)::text || '/back-11111111-1111-4111-8111-111111111111.jpg');

set local role authenticated;

-- Setup (Admin): mold DP-A with gauge DP 16 G (priced, 50 opening pipes at 19 kg); unused molds DP-B, DP-C and machine
-- DP-M1; customers DP Traders and DP Unused. SO-0001 for 30 pipes locks 30; SO-0002 for 30 locks the 20 left, 10 short.
-- Dispatch 1 sends 10 pipes of SO-0001 (Partly).
select pg_temp.as_user(1);
do $$
declare v_a uuid;
begin
  perform public.save_customer(null, 'DP Traders', 'Multan', null, '0300-555 0199', true);
  perform public.save_customer(null, 'DP Unused', 'Lahore', null, '0300-555 0200', true);
  v_a := public.save_pipe_mold(null, 'DP-A', 25, 6096, 200, true);
  perform public.save_pipe_mold(null, 'DP-B', 30, 6096, 220, true);
  perform public.save_pipe_mold(null, 'DP-C', 35, 6096, 240, true);
  perform public.save_pipe_gauge(null, v_a, 'DP 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_machine(null, 'DP-M1', null, true);
  perform public.save_pipe_price(null, v_a, pg_temp.gauge('DP 16 G'), 4600, current_date - 10, true);
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '50', 'weight_kg', '950',
    'mold_id', v_a, 'gauge_id', pg_temp.gauge('DP 16 G'))), gen_random_uuid());
  perform public.save_order(null, pg_temp.cust('DP Traders'), current_date + 5, null, false, pg_temp.order_line(30));
  perform public.submit_order(pg_temp.so('SO-0001'), 0);
  perform public.save_order(null, pg_temp.cust('DP Traders'), current_date + 5, null, false, pg_temp.order_line(30));
  perform public.submit_order(pg_temp.so('SO-0002'), 0);
  perform public.approve_order(pg_temp.so('SO-0001'));
  perform public.approve_order(pg_temp.so('SO-0002'));
  perform pg_temp.post(1, 'SO-0001', 10);
end;
$$;
-- 2
select is(pg_temp.locks('SO-0002'), 'active 20', 'setup: SO-0002 has 20 pipes locked');

-- 3–6 (D8–D10): the Add / edit key no longer deletes (FR-DEL-007).
select pg_temp.as_user(2);
select throws_ok($$ select * from public.delete_states('molds') $$, '42501', null, 'Molds Add / edit alone: no delete states');
select throws_ok($$ select public.delete_record('molds', pg_temp.mold('DP-B'), 'Not needed') $$, '42501', null, '… and no delete');
select throws_ok($$ select public.settings_delete('mold', pg_temp.mold('DP-B'), 'Not needed') $$, '42501', null,
  '… not through the older function either');
select throws_ok($$ select * from public.settings_delete_state('mold') $$, '42501', null, '… whose list needs the Delete key too');

-- 7–15: with the Delete key: in use is refused, unused is removed for good with a log row.
select pg_temp.as_user(3);
select is(array[pg_temp.state('molds', pg_temp.mold('DP-A')), pg_temp.state('molds', pg_temp.mold('DP-B')),
  pg_temp.state('gauges', pg_temp.gauge('DP 16 G')), pg_temp.state('machines', pg_temp.machine('DP-M1'))],
  array['gauges', 'free', 'settings_used', 'free'], 'states: a mold with gauges, an unused mold, a used gauge, an unused machine');
select throws_ok($$ select public.delete_record('gauges', pg_temp.gauge('DP 16 G'), 'Not needed') $$, 'DEL01',
  'In use: DP-A · DP 16 G is used, so it can''t be deleted. Turn Active off to hide it.', 'a used gauge is refused');
select throws_ok($$ select public.delete_record('molds', pg_temp.mold('DP-A'), 'Not needed') $$, 'DEL01',
  'In use: DP-A has gauges. Delete its gauges first.', 'a mold with gauges is refused');
select throws_ok($$ select public.delete_record('molds', pg_temp.mold('DP-B'), ' ') $$, '22023', null, 'a reason is required');
select lives_ok($$ select public.delete_record('molds', pg_temp.mold('DP-B'), 'Not needed') $$, 'an unused mold is deleted');
select lives_ok($$ select public.delete_record('machines', pg_temp.machine('DP-M1'), 'Never bought') $$, 'an unused machine is deleted');
select throws_ok($$ select public.settings_delete('mold', pg_temp.mold('DP-C')) $$, '22023',
  'Enter a reason for the delete. Update the app if it doesn''t ask for one.', 'an older app (no reason) is told to update');
select lives_ok($$ select public.settings_delete('mold', pg_temp.mold('DP-C'), 'Old app') $$, '… and with a reason the older function deletes');
select ok(pg_temp.mold('DP-B') is null and pg_temp.mold('DP-C') is null and pg_temp.machine('DP-M1') is null,
  'both molds and the machine are gone (hard delete, Decision 8)');
-- 16
select is(pg_temp.logged('molds', 'D8') || ' / ' || pg_temp.logged('machines', 'D10'), 'DP-B · Not needed, DP-C · Old app / DP-M1 · Never bought',
  'each delete has its delete_log row with the reason');

-- 17–26 (D11): an approved order with nothing dispatched is cancelled (FR-DEL-008).
select pg_temp.as_user(6);
select throws_ok($$ select public.cancel_order(pg_temp.so('SO-0002'), 'Changed mind') $$, '42501', null,
  'Create / edit order alone can''t cancel an approved order');
select pg_temp.as_user(4);
select is(pg_temp.state('sales_orders', pg_temp.so('SO-0001')) || ' ' || pg_temp.state('sales_orders', pg_temp.so('SO-0002')),
  'order_dispatched free', 'states: SO-0001 has a dispatch, SO-0002 has nothing dispatched');
select is((select pipes from public.delete_states('sales_orders') where id = pg_temp.so('SO-0002')), 20,
  'the confirm counts the 20 locked pipes it frees');
select throws_ok($$ select public.delete_record('sales_orders', pg_temp.so('SO-0001'), 'Changed mind') $$, 'DEL01',
  'In use: Pipes of SO-0001 have been dispatched, so it can''t be cancelled. Close it short instead.', 'a partly dispatched order is refused');
select throws_ok($$ select public.cancel_order(pg_temp.so('SO-0002'), null) $$, '22023', null, 'the reason is required');
select lives_ok($$ select public.cancel_order(pg_temp.so('SO-0002'), 'Customer cancelled') $$, 'SO-0002 is cancelled');
select is(pg_temp.locks('SO-0002'), 'released 20', 'its 20 locked pipes are released');
reset role;
select is((select status from public.sales_orders where id = pg_temp.so('SO-0002')), 'cancelled', '… and it is kept as Cancelled');
select is((select count(*)::integer from public.short_orders where order_id = pg_temp.so('SO-0002') and status <> 'closed'), 0,
  'its short order is closed');
select is((select (a.note, a.after->>'released')::text from public.sales_audit a where a.order_id = pg_temp.so('SO-0002')
  and a.action = 'cancelled'), '("Customer cancelled",20)', 'the order history records it');
-- 27
select is(pg_temp.logged('sales_orders', 'D11'), 'SO-0002 · Customer cancelled', 'and delete_log has it');
set local role authenticated;

-- 28–34 (D12): a customer with no orders is soft deleted (FR-DEL-009, Decisions 6–7).
select pg_temp.as_user(6);
select throws_ok($$ select public.delete_record('customers', pg_temp.cust('DP Unused'), 'Duplicate') $$, '42501', null,
  'Add / edit customers alone can''t delete');
select pg_temp.as_user(4);
select is(pg_temp.state('customers', pg_temp.cust('DP Traders')) || ' ' || pg_temp.state('customers', pg_temp.cust('DP Unused')),
  'has_orders free', 'states: a customer with orders, one without');
select throws_ok($$ select public.delete_record('customers', pg_temp.cust('DP Traders'), 'Duplicate') $$, 'DEL01',
  'In use: Has orders, so it can''t be deleted. Turn Active off to hide it.', 'a customer with orders is refused');
select lives_ok($$ select public.delete_record('customers', pg_temp.cust('DP Unused'), 'Duplicate') $$, 'a customer with no orders is deleted');
select is((select count(*)::integer from public.list_customers() where name = 'DP Unused'), 0, 'it leaves the Customers list');
select throws_ok($$ select public.delete_record('customers', pg_temp.cust('DP Unused'), 'Again') $$, 'DEL02', null,
  'a second phone is told it is gone');
select pg_temp.as_user(6);
select throws_ok($$ select public.save_customer(pg_temp.cust('DP Unused'), 'DP Unused', 'Lahore', null, '0300', true) $$, 'P0001',
  'Customer not found', 'a deleted customer can''t be edited');
reset role;
-- 35
select is((select (code, name, is_active, delete_reason, delete_log_id is not null)::text from public.customers where name = 'DP Unused'),
  '(CUST-0002,"DP Unused",f,Duplicate,t)', 'the row stays, marked deleted with its code and name (soft delete)');
set local role authenticated;

-- 36–39 (D13): Cancel dispatch with dispatch.delete (FR-DEL-010).
select pg_temp.as_user(4);
select throws_ok($$ select public.cancel_dispatch(pg_temp.d(1), 'Wrong truck') $$, '42501', null, 'no dispatch.delete: no cancel');
select pg_temp.as_user(5);
select is(public.cancel_dispatch(pg_temp.d(1), 'Wrong truck')->>'order_status', 'approved', 'a Dispatcher with Delete cancels; SO-0001 is Approved again');
select is((select (kind, action, code, reason)::text from public.process_activity('dispatch') limit 1),
  '(deleted,deleted,DSP-0001,"Wrong truck")', 'Activity shows the cancel with its reason');
select pg_temp.as_user(4);
select is(pg_temp.state('sales_orders', pg_temp.so('SO-0001')), 'free', 'with its dispatch cancelled, SO-0001 can now be cancelled');

select * from finish();
rollback;
