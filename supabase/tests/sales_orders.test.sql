begin;

-- Sales part 2: orders, CEO approval, locking by pipe quantity and Short orders (PROP-029, SAL-002; docs/41 FR-SAL-008 to
-- FR-SAL-025).
select plan(51);

-- Users: 1 Admin; 2 salesperson (Orders, Create / edit, Submit); 3 CEO (Pending, Approved, Approve / reject);
-- 4 production (Pipe making Inventory, Short orders); 5 no Sales key.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d8200000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'so-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 5) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d8200000-0000-4000-8000-00000000000' || n)::uuid, (array['Admin','Kamran','Tariq','Prod','None'])[n], 'Test', 'so_user_' || n
from generate_series(1, 5) n;
insert into public.app_user_roles(user_id, role_id) select 'd8200000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d8200000-0000-4000-8000-000000000002','sales_orders.list'), ('d8200000-0000-4000-8000-000000000002','sales_orders.edit'),
  ('d8200000-0000-4000-8000-000000000002','sales_orders.submit'),
  ('d8200000-0000-4000-8000-000000000003','approvals.pending'), ('d8200000-0000-4000-8000-000000000003','approvals.approved'),
  ('d8200000-0000-4000-8000-000000000003','approvals.decide'),
  ('d8200000-0000-4000-8000-000000000004','pipe_making.inventory'), ('d8200000-0000-4000-8000-000000000004','short_orders.list'),
  ('d8200000-0000-4000-8000-000000000005','molds.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd8200000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold(p_code text) returns uuid language sql
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_name text) returns uuid language sql
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.line(p_mold text, p_gauge text, p_pipes integer) returns jsonb language sql
as $$ select jsonb_build_array(jsonb_build_object('mold_id', pg_temp.mold(p_mold), 'gauge_id', pg_temp.gauge(p_gauge), 'pipes', p_pipes)) $$;
create function pg_temp.customer() returns uuid language sql
as $$ select (c->>'id')::uuid from jsonb_array_elements(public.sales_order_options()->'customers') c where c->>'name' = 'SO Traders' $$;
create function pg_temp.so(p_code text) returns uuid language sql
as $$ select id from public.list_sales_orders() where code = p_code $$;
create function pg_temp.size(p_gauge text) returns jsonb language sql
as $$ select s from jsonb_array_elements(public.sales_order_options()->'sizes') s where s->>'gauge_id' = pg_temp.gauge(p_gauge)::text $$;
create function pg_temp.bundle(p_pipes integer, p_kg integer) returns jsonb language sql
as $$ select jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', p_pipes::text, 'weight_kg', p_kg::text,
  'mold_id', pg_temp.mold('SO-A'), 'gauge_id', pg_temp.gauge('SO 16 G'))) $$;
create function pg_temp.short(p_order text) returns text language sql
as $$ select string_agg((needed_pipes, locked_pipes, left_pipes, status)::text, ' ') from public.list_short_orders() where order_code = p_order $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(text), pg_temp.gauge(text), pg_temp.line(text, text, integer),
  pg_temp.customer(), pg_temp.so(text), pg_temp.size(text), pg_temp.bundle(integer, integer), pg_temp.short(text) to authenticated;

set local role authenticated;

-- Setup (Admin): a customer; mold SO-A with gauges SO 16 G (priced 4,600 a length) and SO 14 G (no price); mold SO-B with
-- SO 18 G (4,750); 192 pipes of SO-A · SO 16 G in opening stock at 19 kg a pipe; machine SO-M set to SO-B · SO 18 G with a
-- 420 kg strip and a running process.
select pg_temp.as_user(1);
do $$
declare v_a uuid; v_b uuid; v_m uuid;
begin
  perform public.save_customer(null, 'SO Traders', 'Lahore', null, '0305-555 0123', true);
  v_a := public.save_pipe_mold(null, 'SO-A', 25, 6096, 200, true);
  v_b := public.save_pipe_mold(null, 'SO-B', 50, 6096, 200, true);
  perform public.save_pipe_gauge(null, v_a, 'SO 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_gauge(null, v_a, 'SO 14 G', 1.7, 2.0, null, null, null, true);
  perform public.save_pipe_gauge(null, v_b, 'SO 18 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_price(null, v_a, pg_temp.gauge('SO 16 G'), 4600, current_date - 10, true);
  perform public.save_pipe_price(null, v_b, pg_temp.gauge('SO 18 G'), 4750, current_date - 10, true);
  perform public.open_stock_save('bundles', pg_temp.bundle(100, 1900), gen_random_uuid());
  perform public.open_stock_save('bundles', pg_temp.bundle(92, 1748), gen_random_uuid());
  v_m := public.save_pipe_machine(null, 'SO-M', null, true);
  perform public.set_machine_setup(v_m, v_b, pg_temp.gauge('SO 18 G'));
  perform public.open_stock_save('on_machine', jsonb_build_array(jsonb_build_object('code', 'SO-STRIP', 'thickness_mm', '1.5',
    'width_mm', '200', 'weight_kg', '420', 'machine_id', v_m)), gen_random_uuid());
  perform public.start_pipe_run(v_m, gen_random_uuid());
end;
$$;

-- keys; nobody without them reads or writes; money never reaches Short orders or Pipe making users (FR-SAL-024).
select is((select count(*)::int from public.app_access_catalog where is_active and key in ('sales_orders.list','sales_orders.edit',
  'sales_orders.submit','approvals.pending','approvals.approved','approvals.decide','short_orders.list')), 7, 'the seven new keys are active');
select is((select count(*)::int from public.app_access_catalog where is_active and key in ('pipe_making.all_machines','users.list',
  'roles.list','opening_stock.list','opening_stock.enter','slitting_planner.use')), 6, 'the six ACC-001 keys stay active after this migration');
select pg_temp.as_user(5);
select throws_ok($$ select * from public.list_sales_orders() $$, '42501', null, 'no Sales key: orders are refused');
select throws_ok($$ select public.save_order(null, gen_random_uuid(), current_date, null, false, pg_temp.line('SO-A','SO 16 G',1)) $$,
  '42501', null, 'no Sales key: an order is not saved');
select throws_ok($$ select * from public.list_short_orders() $$, '42501', null, 'no Short orders key: short orders are refused');
select pg_temp.as_user(4);
select throws_ok($$ select * from public.list_sales_orders() $$, '42501', null, 'Short orders / Pipe making: no orders or money');
select throws_ok($$ select public.sales_order_options() $$, '42501', null, '… and no prices');
select lives_ok($$ select * from public.list_short_orders(); select * from public.pipe_size_locks() $$,
  'Short orders and Pipe making read short orders and locks');
select throws_ok($$ select * from public.sales_orders $$, '42501', null, 'the tables are closed to clients');

-- the salesperson saves a draft and submits it with one % (FR-SAL-011 to 013).
select pg_temp.as_user(2);
select is(public.save_order(null, pg_temp.customer(), current_date + 6, ' PO-118 ', false,
  pg_temp.line('SO-A','SO 16 G',96) || pg_temp.line('SO-B','SO 18 G',24))->>'code', 'SO-0001', 'the first order gets SO-0001, a draft');
select is((select (status, total_kg, kg_unknown_lines, sizes, pipes, short_sizes, reference)::text from public.list_sales_orders()
  where code = 'SO-0001'), '(draft,1824.000,1,2,120,1,PO-118)',
  'the draft shows pipes × 19 kg for the size made, 1 size without weight and 1 size not free');
select is(((pg_temp.size('SO 16 G'))->>'free')::int, 192, 'the size picker shows 192 free pipes of SO-A · SO 16 G');
select is((select (s->>'in_stock', s->>'base_rate_per_length') from jsonb_array_elements(public.sales_order_options()->'sizes') s
  where s->>'gauge_id' = pg_temp.gauge('SO 18 G')::text)::text, '(0,4750.00)', 'a priced size never made is offered as not in stock');
select throws_ok($$ select public.save_order(null, pg_temp.customer(), current_date, null, false,
  pg_temp.line('SO-A','SO 16 G',1) || pg_temp.line('SO-A','SO 16 G',2)) $$, 'P0001',
  'SO-A · SO 16 G is on two lines. Put its pipes on one line.', 'a size is on one line only');
select throws_ok($$ select public.submit_order(pg_temp.so('SO-0001'), 16) $$, 'P0001', 'Use −20% to +15%.', 'the % is −20 … +15');
select is(public.submit_order(pg_temp.so('SO-0001'), 10)->>'code', 'SO-0001', 'the order is submitted at +10%');

-- what submit saved: whole-rupee rates per length, amounts, kg and average Rs/kg over the lines with a weight.
reset role;
select is((select string_agg((base_rate_per_length, rate_per_length, amount, weight_kg)::text, ' ' order by line_no)
  from public.sales_order_lines where order_id = (select id from public.sales_orders where code = 'SO-0001')),
  '(4600.00,5060.00,485760.00,1824.000) (4750.00,5225.00,125400.00,)', 'base × 1.10 in whole rupees; no weight for the size never made');
select is((select (status, price_pct, subtotal, tax_amount, total, total_kg, kg_unknown_lines, avg_rate_per_kg)::text
  from public.sales_orders where code = 'SO-0001'), '(pending,10,611160.00,0.00,611160.00,1824.000,1,266.32)',
  'Pending, No tax; average Rs/kg = 485,760 ÷ 1,824 (the lines with a weight)');
select is((select count(*)::int from public.stock_reservations), 0, 'nothing is locked on submit');
set local role authenticated;
select pg_temp.as_user(2);
select throws_ok($$ select public.save_order(pg_temp.so('SO-0001'), pg_temp.customer(), current_date, null, false,
  pg_temp.line('SO-A','SO 16 G',1)) $$, 'P0001', 'Only a draft or sent-back order can be changed', 'a pending order is not edited by sales');
select throws_ok($$ select public.approve_order(pg_temp.so('SO-0001')) $$, '42501', null, 'sales can''t approve');

-- the CEO sends it back with a reason; sales resubmits; the CEO edits and the history keeps it (FR-SAL-016 to 018).
select pg_temp.as_user(3);
select throws_ok($$ select public.send_back_order(pg_temp.so('SO-0001'), '  ') $$, 'P0001', 'Enter the reason', 'send back needs a reason');
select lives_ok($$ select public.send_back_order(pg_temp.so('SO-0001'), 'Rate too low') $$, 'the CEO sends it back');
select pg_temp.as_user(2);
select is((select (status, decision_reason)::text from public.list_sales_orders() where code = 'SO-0001'), '(sent_back,"Rate too low")',
  '… Sent back, with the reason for sales');
select lives_ok($$ select public.submit_order(pg_temp.so('SO-0001'), -5) $$, 'sales resubmits at −5%');
select is((select (status, price_pct, decision_reason)::text from public.list_sales_orders() where code = 'SO-0001'), '(pending,-5,)',
  '… Pending again, the reason cleared');
select pg_temp.as_user(3);
select lives_ok($$ select public.ceo_edit_order(pg_temp.so('SO-0001'), pg_temp.line('SO-A','SO 16 G',100) || pg_temp.line('SO-B','SO 18 G',24),
  0, true) $$, 'the CEO edits pipes, % and tax');
select is((select (h->'before'->>'price_pct', h->'after'->>'price_pct', h->>'by_name') from jsonb_array_elements(
  public.get_sales_order(pg_temp.so('SO-0001'))->'history') h where h->>'action' = 'ceo_edit')::text, '(-5,0,Tariq)',
  'the CEO edit is in the history with who made it');
select is((select (o->>'with_tax', o->>'tax_rate_pct', o->>'subtotal', o->>'tax_amount', o->>'total')::text
  from public.get_sales_order(pg_temp.so('SO-0001')) o), '(true,18.00,574000.00,103320.00,677320.00)', 'Tax at 18% on 574,000');

-- approval locks what is free and the rest becomes a short order (FR-SAL-019, 021).
select is(public.approve_order(pg_temp.so('SO-0001')) - 'id' - 'code', '{"locked": 100, "short": 24}'::jsonb,
  'approve SO-0001: 100 pipes lock, 24 go to Short orders');
select is(((pg_temp.size('SO 16 G'))->>'free')::int, 92, 'free pipes drop to 92 for the next salesperson');
select throws_ok($$ select public.approve_order(pg_temp.so('SO-0001')) $$, 'P0001', 'This order is no longer pending', 'approval happens once');
select pg_temp.as_user(2);
select is(public.save_order(null, pg_temp.customer(), current_date + 6, null, false, pg_temp.line('SO-A','SO 16 G',150))->>'code', 'SO-0002',
  'a second order for 150 pipes');
select lives_ok($$ select public.submit_order(pg_temp.so('SO-0002'), 0) $$, '… is submitted');
select pg_temp.as_user(3);
select is(public.approve_order(pg_temp.so('SO-0002')) - 'id' - 'code', '{"locked": 92, "short": 58}'::jsonb,
  'approve SO-0002: only the 92 free pipes lock, 58 go to Short orders');

-- production fills short orders oldest first, never past what they need (FR-SAL-022, 023).
select pg_temp.as_user(1);
select lives_ok($$ select public.open_stock_save('bundles', pg_temp.bundle(40, 760), gen_random_uuid()) $$, 'an opening bundle of 40 pipes');
select pg_temp.as_user(4);
select is(pg_temp.short('SO-0002'), '(58,40,18,open)', '… locks 40 to SO-0002''s short order, 18 left');
select pg_temp.as_user(1);
select lives_ok($$ select public.add_pipe_bundle((select id from public.pipe_machines where name = 'SO-M'), 30, 300, gen_random_uuid()) $$,
  'Add bundle on the machine: 30 pipes of SO-B · SO 18 G');
select pg_temp.as_user(4);
select is((pg_temp.short('SO-0001'), (select locked_pipes from public.pipe_size_locks() where gauge_id = pg_temp.gauge('SO 18 G')))::text,
  '("(24,24,0,filled)",24)', '… fills SO-0001''s 24 and leaves 6 free');
select pg_temp.as_user(1);
select lives_ok($$ select public.open_stock_save('bundles', pg_temp.bundle(10, 190), gen_random_uuid());
  select public.open_stock_save('bundles', pg_temp.bundle(20, 380), gen_random_uuid()) $$, 'two more bundles: 10 and 20 pipes');
select pg_temp.as_user(4);
select is((pg_temp.short('SO-0002'), (select locked_pipes from public.pipe_size_locks() where gauge_id = pg_temp.gauge('SO 16 G')))::text,
  '("(58,58,0,filled)",250)', 'the short order fills to exactly 58; the other 12 pipes stay free');

-- close short releases the locks; the released pipes are free again (FR-SAL-020).
select pg_temp.as_user(2);
select throws_ok($$ select public.close_order_short(pg_temp.so('SO-0001'), 'Customer stopped') $$, '42501', null, 'sales can''t close short');
select pg_temp.as_user(3);
select is(public.close_order_short(pg_temp.so('SO-0001'), 'Customer stopped')->>'released', '124', 'close short releases 100 + 24 pipes');
select is(((pg_temp.size('SO 16 G'))->>'free')::int, 112, 'SO-A · SO 16 G: 100 released + 12 free');
select is((select status from public.list_sales_orders() where code = 'SO-0001'), 'closed_short', 'the order is Closed short');
select is((select l->>'weight_kg' from jsonb_array_elements(public.get_sales_order(pg_temp.so('SO-0001'))->'lines') l
  where l->>'gauge_id' = pg_temp.gauge('SO 18 G')::text), null,
  'a submitted line keeps "kg not known" after a bundle of its size is made (FR-SAL-012)');

-- no price, cancel, the guard.
select pg_temp.as_user(2);
select public.save_order(null, pg_temp.customer(), current_date + 6, null, false, pg_temp.line('SO-A','SO 14 G',5));
select throws_ok($$ select public.submit_order(pg_temp.so('SO-0003'), 0) $$, 'P0001', 'SO-A · SO 14 G has no price. Ask Admin to add one.',
  'a size with no price can''t be submitted');
select lives_ok($$ select public.cancel_order(pg_temp.so('SO-0003'), null) $$, 'sales cancels a draft');
select is((select status from public.list_sales_orders() where code = 'SO-0003'), 'cancelled', '… it is Cancelled');
select pg_temp.as_user(3);
select is(public.sales_home_counts(), '{"pending": 0, "sent_back": null, "short_sizes": null, "dispatch_ready": null}'::jsonb,
  'Home counts only what the user''s keys allow');
reset role;
select throws_ok($$ update public.sales_orders set total = 1 $$, 'P0001', 'Sales records change only through their functions',
  'the guard refuses a direct change');

select * from finish();
rollback;
