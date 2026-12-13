begin;

-- SAL-009 (PROP-059, DEC-081; sales-frd 2b FR-DSP-015–019, 028): Ready counts, sent before and balance frozen on each
-- dispatch line at post (first, middle and last truck; a cancelled dispatch not counted; an old challan never changes),
-- left after SAL-010's release, the back-fill, and the driver phone. Sample names and numbers only (P-41).
select plan(22);

-- Users: 1 Admin; 2 salesperson; 3 approver; 4 dispatcher.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('dc100000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'cnt-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 4) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('dc100000-0000-4000-8000-00000000000' || n)::uuid, 'Worker ' || n, 'Test', 'worker.cnt' || n
from generate_series(1, 4) n;
insert into public.app_user_roles(user_id, role_id) select 'dc100000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('dc100000-0000-4000-8000-000000000002','sales_orders.list'), ('dc100000-0000-4000-8000-000000000002','sales_orders.edit'),
  ('dc100000-0000-4000-8000-000000000002','sales_orders.submit'),
  ('dc100000-0000-4000-8000-000000000003','approvals.pending'), ('dc100000-0000-4000-8000-000000000003','approvals.approved'),
  ('dc100000-0000-4000-8000-000000000003','approvals.decide'),
  ('dc100000-0000-4000-8000-000000000004','dispatch.ready'), ('dc100000-0000-4000-8000-000000000004','dispatch.dispatched'),
  ('dc100000-0000-4000-8000-000000000004','dispatch.create'), ('dc100000-0000-4000-8000-000000000004','dispatch.post');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'dc100000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold() returns uuid language sql security definer
as $$ select id from public.pipe_molds where code = 'DC-A' $$;
create function pg_temp.gauge(p_name text) returns uuid language sql security definer
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.so(p_code text) returns uuid language sql security definer
as $$ select id from public.sales_orders where code = p_code $$;
create function pg_temp.customer() returns uuid language sql
as $$ select (c->>'id')::uuid from jsonb_array_elements(public.sales_order_options()->'customers') c where c->>'name' = 'Customer B' $$;
-- The dispatch's lines: p_a of DC 14 G and p_b of DC 16 G (0 leaves it off the truck).
create function pg_temp.dl(p_order text, p_a integer, p_b integer) returns jsonb language sql security definer
as $$ select coalesce(jsonb_agg(jsonb_build_object('line_id', l.id, 'pipes', case g.name when 'DC 14 G' then p_a else p_b end, 'weight_kg', '500')
  order by l.line_no), '[]') from public.sales_order_lines l join public.pipe_gauges g on g.id = l.gauge_id
  where l.order_id = pg_temp.so(p_order) and case g.name when 'DC 14 G' then p_a else p_b end > 0 $$;
create function pg_temp.d(p_n integer) returns uuid language sql
as $$ select ('dc100000-0000-4000-8000-0000000000d' || p_n)::uuid $$;
create function pg_temp.photo(p_n integer, p_side text) returns text language sql
as $$ select pg_temp.d(p_n)::text || '/' || p_side || '-2222222' || p_n || '-2222-4222-8222-222222222222.jpg' $$;
create function pg_temp.post(p_n integer, p_a integer, p_b integer, p_more boolean, p_phone text) returns jsonb language sql
as $$ select public.post_dispatch(pg_temp.d(p_n), pg_temp.so('SO-0001'), public.pipe_factory_date(), 'TRK-201', 'Driver B', null,
  pg_temp.photo(p_n, 'front'), pg_temp.photo(p_n, 'back'), pg_temp.dl('SO-0001', p_a, p_b), '{}', p_more, p_phone) $$;
create function pg_temp.save(p_n integer, p_phone text) returns jsonb language sql
as $$ select public.save_dispatch(pg_temp.d(p_n), pg_temp.so('SO-0001'), public.pipe_factory_date(), 'TRK-201', 'Driver B', null,
  null, null, pg_temp.dl('SO-0001', 10, 0), p_phone) $$;
-- Per line of a dispatch: gauge sent before/this truck/balance.
create function pg_temp.counts(p_n integer) returns text language sql security definer
as $$ select string_agg(right(g.name, 4) || ' ' || coalesce(dl.sent_before::text, '-') || '/' || dl.pipes || '/' || coalesce(dl.balance_after::text, '-'),
  ', ' order by l.line_no) from public.dispatch_lines dl join public.sales_order_lines l on l.id = dl.line_id
  join public.pipe_gauges g on g.id = l.gauge_id where dl.dispatch_id = pg_temp.d(p_n) $$;
create function pg_temp.all_counts() returns text language sql security definer
as $$ select string_agg(pg_temp.counts(n), ' | ' order by n) from generate_series(1, 4) n $$;
-- Ready (FR-DSP-015): ordered, sent, waiting for SO-0001.
create function pg_temp.ready() returns text language sql
as $$ select (o->>'ordered_pipes', o->>'sent_pipes', o->>'waiting_pipes')::text from jsonb_array_elements(public.list_dispatch_ready()) o
  where o->>'order_code' = 'SO-0001' $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(), pg_temp.gauge(text), pg_temp.so(text), pg_temp.customer(),
  pg_temp.dl(text, integer, integer), pg_temp.d(integer), pg_temp.photo(integer, text), pg_temp.post(integer, integer, integer, boolean, text),
  pg_temp.save(integer, text), pg_temp.counts(integer), pg_temp.all_counts(), pg_temp.ready() to authenticated;

reset role;
insert into storage.objects(bucket_id, name) select 'dispatch-photos', pg_temp.photo(n, s) from generate_series(1, 4) n, unnest(array['front', 'back']) s;
set local role authenticated;

-- Setup (Admin): Customer B; mold DC-A with DC 14 G (40 in stock) and DC 16 G (20 in stock), priced.
select pg_temp.as_user(1);
do $$
declare v_m uuid;
begin
  perform public.save_customer(null, 'Customer B', 'City B', 'Plot 2, Area B', '0000-000 0000', true);
  v_m := public.save_pipe_mold(null, 'DC-A', 27, 6096, 200, true);
  perform public.save_pipe_gauge(null, v_m, 'DC 14 G', 1.9, 2.1, null, null, null, true);
  perform public.save_pipe_gauge(null, v_m, 'DC 16 G', 1.4, 1.6, null, null, null, true);
  perform public.save_pipe_price(null, v_m, pg_temp.gauge('DC 14 G'), 4800, current_date - 10, true);
  perform public.save_pipe_price(null, v_m, pg_temp.gauge('DC 16 G'), 4600, current_date - 10, true);
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '40', 'weight_kg', '760',
    'mold_id', v_m, 'gauge_id', pg_temp.gauge('DC 14 G'))), gen_random_uuid());
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '20', 'weight_kg', '320',
    'mold_id', v_m, 'gauge_id', pg_temp.gauge('DC 16 G'))), gen_random_uuid());
end;
$$;

-- SO-0001: 30 of DC 14 G (all locked) and 40 of DC 16 G (20 locked, 20 short).
select pg_temp.as_user(2);
select public.save_order(null, pg_temp.customer(), current_date + 5, null, false, (select jsonb_agg(x) from (
  select jsonb_build_object('mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge('DC 14 G'), 'pipes', 30) x
  union all select jsonb_build_object('mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge('DC 16 G'), 'pipes', 40)) y));
select public.submit_order(pg_temp.so('SO-0001'), 0);
select pg_temp.as_user(3);
-- 1
select is(public.approve_order(pg_temp.so('SO-0001')) - 'id' - 'code', '{"locked": 50, "short": 20}'::jsonb, 'SO-0001 locks 50, 20 short');

-- 2–6: the driver phone (FR-DSP-028).
select pg_temp.as_user(4);
select is(pg_temp.ready(), '(70,0,20)', 'Ready: 0 of 70 sent, 20 waiting (short)');
select throws_ok($$ select pg_temp.save(1, '12345') $$, 'P0001', 'Enter the driver phone with 7 to 15 digits', 'a phone needs 7 digits');
select throws_ok($$ select pg_temp.save(1, '00-000 0000') $$, 'P0001', 'Enter the driver phone with 7 to 15 digits', 'digits, spaces and a leading + only');
select lives_ok($$ select pg_temp.save(1, ' +00 0000 000000 ') $$, 'a draft keeps the driver phone');
select is((select (o->>'driver_phone_on', o->'draft'->>'driver_phone')::text from public.dispatch_options(pg_temp.so('SO-0001')) o),
  '(true,"+00 0000 000000")', 'dispatch_options says the server takes the phone, and gives the draft''s');

-- 7–9: first truck, More trucks coming: 10 of DC 14 G.
select lives_ok($$ select pg_temp.post(1, 10, 0, true, '+00 0000 000000') $$, 'DSP-0001 posts');
select is(pg_temp.counts(1), '14 G 0/10/20', 'first truck: sent before 0, this truck 10, balance 20');
select is(pg_temp.ready(), '(70,10,20)', 'Ready: 10 of 70 sent, still 20 waiting');

-- 10–11: middle truck, More trucks coming: 10 of DC 14 G and all 20 ready DC 16 G (its short stays as balance).
select lives_ok($$ select pg_temp.post(2, 10, 20, true, null) $$, 'DSP-0002 posts without a phone');
select is(pg_temp.counts(2), '14 G 10/10/10, 16 G 0/20/20', 'middle truck: sent before 10; DC 16 G loaded all ready, its 20 short are left');

-- 12–13: cancel the first truck: the second challan keeps its counts; Ready no longer counts the cancelled truck.
select pg_temp.as_user(1);
select public.cancel_dispatch(pg_temp.d(1), 'Wrong truck');
select pg_temp.as_user(4);
select is(pg_temp.counts(2), '14 G 10/10/10, 16 G 0/20/20', 'a later cancel never changes an old challan (FR-DSP-018)');
select is(pg_temp.ready(), '(70,30,20)', 'Ready: the cancelled truck is not sent (30 of 70), 20 waiting');

-- 14–16: tick off, 5 of the 20 ready DC 14 G: 15 released (SAL-010), so the size has nothing left.
select lives_ok($$ select pg_temp.post(3, 5, 0, false, null) $$, 'DSP-0003 posts with the tick off');
select is(pg_temp.counts(3), '14 G 10/5/0', 'under-loaded with More trucks off: balance 0 (released pipes are not sent)');
select is((select (d->'lines'->0->>'qty_pipes', d->'lines'->0->>'sent_before', d->'lines'->0->>'balance_after', d->>'order_sent_pipes')::text
  from public.get_dispatch(pg_temp.d(3)) d), '(30,10,0,35)', 'the detail has ordered, sent before, balance and the order''s sent');

-- 17–19: last truck: 20 more DC 16 G in stock lock to the short; all 20 loaded.
select pg_temp.as_user(1);
select public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '20', 'weight_kg', '320',
  'mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge('DC 16 G'))), gen_random_uuid());
select pg_temp.as_user(4);
select is(pg_temp.ready(), '(70,35,0)', 'Ready: 35 of 70 sent, nothing waiting');
select lives_ok($$ select pg_temp.post(4, 0, 20, false, null) $$, 'DSP-0004 posts');
select is(pg_temp.counts(4), '16 G 20/20/0', 'last truck: sent before 20, balance 0');

-- 20: the detail shows the phone (stored on the dispatch).
select is((select d->>'driver_phone' from public.get_dispatch(pg_temp.d(1)) d), '+00 0000 000000', 'the detail has the driver phone');

-- 21–22: the back-fill gives every posted or cancelled dispatch the counts it had when posted (L-56).
reset role;
create temp table saved as select pg_temp.all_counts() as counts;
select set_config('factoryapp.sales_write', 'on', true);
-- One test transaction has one now(): give the posts and the cancel the order they happened in.
update public.dispatches set posted_at = now() - make_interval(mins => 10 - dsp_no) where id in (select pg_temp.d(n) from generate_series(1, 4) n);
update public.dispatches set cancelled_at = now() - interval '7 minutes 30 seconds' where id = pg_temp.d(1);
update public.dispatch_lines set sent_before = null, balance_after = null
where dispatch_id in (select pg_temp.d(n) from generate_series(1, 4) n);
select is(private.dispatch_counts_backfill(), 5, 'the back-fill fills the five cleared lines');
select is(pg_temp.all_counts(), (select counts from saved), 'with the same counts post froze, the cancelled truck excluded');

select * from finish();
rollback;
