begin;

-- Order price % per pipe size (PROP-042, SAL-008; docs/41 FR-SAL-032, DEC-068): Same for all prices as before; Per size prices
-- each line at its own % (−20 … +15), leaves the order % empty and gives the overall % when read; a CEO change to a line % is
-- in the history.
select plan(20);

-- Users: 1 Admin; 2 salesperson (Orders, Create / edit, Submit); 3 CEO (Pending, Approved, Approve / reject).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9400000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'ps-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9400000-0000-4000-8000-00000000000' || n)::uuid, (array['Admin','Kamran','Tariq'])[n], 'Test', 'ps_user_' || n
from generate_series(1, 3) n;
insert into public.app_user_roles(user_id, role_id) select 'd9400000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9400000-0000-4000-8000-000000000002','sales_orders.list'), ('d9400000-0000-4000-8000-000000000002','sales_orders.edit'),
  ('d9400000-0000-4000-8000-000000000002','sales_orders.submit'),
  ('d9400000-0000-4000-8000-000000000003','approvals.pending'), ('d9400000-0000-4000-8000-000000000003','approvals.approved'),
  ('d9400000-0000-4000-8000-000000000003','approvals.decide');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9400000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold(p_code text) returns uuid language sql security definer
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_name text) returns uuid language sql security definer
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.cust() returns uuid language sql security definer
as $$ select id from public.customers where name = 'PS Traders' $$;
create function pg_temp.so(p_code text) returns uuid language sql security definer
as $$ select id from public.sales_orders where code = p_code $$;
-- The order's lines: 3" (PS-3 · PS 3 G) × 24 and 1" (PS-1 · PS 1 G) × 48.
create function pg_temp.lines() returns jsonb language sql
as $$ select jsonb_build_array(
  jsonb_build_object('mold_id', pg_temp.mold('PS-3'), 'gauge_id', pg_temp.gauge('PS 3 G'), 'pipes', 24),
  jsonb_build_object('mold_id', pg_temp.mold('PS-1'), 'gauge_id', pg_temp.gauge('PS 1 G'), 'pipes', 48)) $$;
-- A % per size: [{mold_id, gauge_id, pct}]; p_one null leaves the 1" line out.
create function pg_temp.pcts(p_three integer, p_one integer) returns jsonb language sql
as $$ select jsonb_build_array(jsonb_build_object('mold_id', pg_temp.mold('PS-3'), 'gauge_id', pg_temp.gauge('PS 3 G'), 'pct', p_three))
  || case when p_one is null then '[]'::jsonb
    else jsonb_build_array(jsonb_build_object('mold_id', pg_temp.mold('PS-1'), 'gauge_id', pg_temp.gauge('PS 1 G'), 'pct', p_one)) end $$;
create function pg_temp.priced(p_code text) returns text language sql security definer
as $$ select string_agg((price_pct, rate_per_length, amount)::text, ' ' order by line_no) from public.sales_order_lines
  where order_id = pg_temp.so(p_code) $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(text), pg_temp.gauge(text), pg_temp.cust(), pg_temp.so(text),
  pg_temp.lines(), pg_temp.pcts(integer, integer), pg_temp.priced(text) to authenticated;

-- 1–2: the new signatures, for signed-in users only; the older calls still work through the defaults.
select ok(has_function_privilege('authenticated', 'public.submit_order(uuid,integer,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.submit_order(uuid,integer,jsonb)', 'execute')
    and has_function_privilege('authenticated', 'public.ceo_edit_order(uuid,jsonb,integer,boolean,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.ceo_edit_order(uuid,jsonb,integer,boolean,jsonb)', 'execute'),
  'submit and CEO edit take a % per size, for signed-in users only');
select ok(not exists(select 1 from pg_proc where (proname in ('submit_order', 'price_order') and pronargs = 2)
    or (proname = 'ceo_edit_order' and pronargs = 4)),
  'the old signatures are gone (no ambiguous call)');

set local role authenticated;

-- Setup (Admin): customer; 3" base Rs 5,000 a length with 24 pipes at 20 kg; 1" base Rs 3,480 with 48 pipes, 832 kg.
select pg_temp.as_user(1);
do $$
declare v_three uuid; v_one uuid;
begin
  perform public.save_customer(null, 'PS Traders', 'Lahore', null, '0305-555 0123', true);
  v_three := public.save_pipe_mold(null, 'PS-3', 76, 6096, 240, true);
  v_one := public.save_pipe_mold(null, 'PS-1', 25, 6096, 80, true);
  perform public.save_pipe_gauge(null, v_three, 'PS 3 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_gauge(null, v_one, 'PS 1 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_price(null, v_three, pg_temp.gauge('PS 3 G'), 5000, current_date - 10, true);
  perform public.save_pipe_price(null, v_one, pg_temp.gauge('PS 1 G'), 3480, current_date - 10, true);
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '24', 'weight_kg', '480',
    'mold_id', v_three, 'gauge_id', pg_temp.gauge('PS 3 G'))), gen_random_uuid());
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '48', 'weight_kg', '832',
    'mold_id', v_one, 'gauge_id', pg_temp.gauge('PS 1 G'))), gen_random_uuid());
end;
$$;

-- 3–5: Same for all prices as before: every line at the order's %, mode 'order'.
select pg_temp.as_user(2);
select is((public.sales_order_options()->>'per_size'), 'true', 'the order form is told Per size is there');
select public.save_order(null, pg_temp.cust(), current_date + 5, null, false, pg_temp.lines());
select public.save_order(null, pg_temp.cust(), current_date + 5, null, false, pg_temp.lines());
select lives_ok($$ select public.submit_order(pg_temp.so('SO-0002'), 10) $$, 'Same for all: SO-0002 is submitted at +10% (older call)');
select is(pg_temp.priced('SO-0002') || ' / ' || (select (price_mode, price_pct, overall_pct)::text from public.list_sales_orders()
  where code = 'SO-0002'), '(10,5500.00,132000.00) (10,3828.00,183744.00) / (order,10,10.0)',
  'every line at +10% (whole rupees); the overall % is the order''s');

-- 6–8: a % per size is checked line by line.
select throws_ok($$ select public.submit_order(pg_temp.so('SO-0001'), null, pg_temp.pcts(-3, 16)) $$, 'P0001',
  'Use −20% to +15%. (PS-1 · PS 1 G)', 'a line % above +15 is refused, naming the size');
select throws_ok($$ select public.submit_order(pg_temp.so('SO-0001'), null, pg_temp.pcts(-3, null)) $$, 'P0001',
  'Enter the % for PS-1 · PS 1 G', 'every line needs its %');
select is((select status from public.list_sales_orders() where code = 'SO-0001'), 'draft', '… and the order stays a draft');

-- 9–13: the handoff's example: 3" at −3% and 1" at −8%.
select lives_ok($$ select public.submit_order(pg_temp.so('SO-0001'), null, pg_temp.pcts(-3, -8)) $$, 'Per size: SO-0001 is submitted');
select is(pg_temp.priced('SO-0001'), '(-3,4850.00,116400.00) (-8,3202.00,153696.00)',
  'each line at its own %: Rs 4,850 and Rs 3,202 a length');
reset role;
select is((select (price_mode, price_pct, subtotal, total, total_kg, avg_rate_per_kg)::text from public.sales_orders where code = 'SO-0001'),
  '(line,,270096.00,270096.00,1311.984,205.87)', 'mode line, no order %, total Rs 270,096, Rs 205.87 a kg');
set local role authenticated;
select is((select (price_mode, price_pct, overall_pct)::text from public.list_sales_orders() where code = 'SO-0001'), '(line,,-5.9)',
  'the list gives the overall %: 270,096 ÷ 287,040 − 1 = −5.9%');
select is((select (o->>'price_mode', o->>'overall_pct', (select string_agg(l->>'price_pct', ' ') from jsonb_array_elements(o->'lines') l))::text
  from public.get_sales_order(pg_temp.so('SO-0001')) o), '(line,-5.9,"-3 -8")', 'the detail gives the mode, the overall % and each line''s %');
select is((select h->'after'->'lines'->1->>'price_pct' from jsonb_array_elements(public.get_sales_order(pg_temp.so('SO-0001'))->'history') h
  where h->>'action' = 'submitted'), '-8', 'the submit history keeps each line''s %');

-- 15–17: the CEO changes one line's %; the salesperson sees it in the history (acceptance 4).
select pg_temp.as_user(3);
select lives_ok($$ select public.ceo_edit_order(pg_temp.so('SO-0001'), pg_temp.lines(), null, false, pg_temp.pcts(-3, -5)) $$,
  'the CEO sets the 1" line to −5%');
select pg_temp.as_user(2);
select is((select (h->'before'->'lines'->1->>'price_pct', h->'after'->'lines'->1->>'price_pct', h->>'by_name')::text
  from jsonb_array_elements(public.get_sales_order(pg_temp.so('SO-0001'))->'history') h where h->>'action' = 'ceo_edit'),
  '(-8,-5,Tariq)', 'the salesperson sees −8% → −5% by the CEO');
select is(pg_temp.priced('SO-0001'), '(-3,4850.00,116400.00) (-5,3306.00,158688.00)', 'the 1" line is priced at −5%');

-- 18–20: back to Same for all: one % again, every line at it.
select pg_temp.as_user(3);
select lives_ok($$ select public.ceo_edit_order(pg_temp.so('SO-0001'), pg_temp.lines(), 0, false) $$, 'the CEO uses 0% for every size');
select is(pg_temp.priced('SO-0001') || ' / ' || (select (price_mode, price_pct, overall_pct)::text from public.list_sales_orders()
  where code = 'SO-0001'), '(0,5000.00,120000.00) (0,3480.00,167040.00) / (order,0,0.0)', 'mode order, 0% on every line');
select throws_ok($$ select public.ceo_edit_order(pg_temp.so('SO-0001'), pg_temp.lines(), 16, false) $$, 'P0001', 'Use −20% to +15%.',
  'one % is still −20 … +15');

select * from finish();
rollback;
