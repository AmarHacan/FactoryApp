begin;

-- SAL-010 (PROP-060, DEC-082; User Flow Design/dispatch-complete/dispatch-complete-frd.md FR-DSP-020–027): release on post,
-- the More trucks tick, closing short, who is told, cancel, the Dispatches tab; owner 13 Dec ("1"): a size
-- loaded less than ready has its short cancelled, one with all ready loaded keeps it, and cancel brings it back. Sample names only (P-41).
select plan(51);

-- Users: 1 Admin; 2 salesperson without the Dispatches key; 3 approver; 4 dispatcher who also holds the key (the actor);
-- 5 salesperson with the key; 6 Orders only, no key and no orders.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('dd100000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'rel-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 6) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('dd100000-0000-4000-8000-00000000000' || n)::uuid, 'Worker ' || n, 'Test', 'worker.rel' || n
from generate_series(1, 6) n;
insert into public.app_user_roles(user_id, role_id) select 'dd100000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('dd100000-0000-4000-8000-000000000002','sales_orders.list'), ('dd100000-0000-4000-8000-000000000002','sales_orders.edit'),
  ('dd100000-0000-4000-8000-000000000002','sales_orders.submit'),
  ('dd100000-0000-4000-8000-000000000003','approvals.pending'), ('dd100000-0000-4000-8000-000000000003','approvals.approved'),
  ('dd100000-0000-4000-8000-000000000003','approvals.decide'),
  ('dd100000-0000-4000-8000-000000000004','dispatch.ready'), ('dd100000-0000-4000-8000-000000000004','dispatch.dispatched'),
  ('dd100000-0000-4000-8000-000000000004','dispatch.create'), ('dd100000-0000-4000-8000-000000000004','dispatch.post'),
  ('dd100000-0000-4000-8000-000000000004','sales_orders.list'), ('dd100000-0000-4000-8000-000000000004','sales_orders.dispatch_alerts'),
  ('dd100000-0000-4000-8000-000000000005','sales_orders.list'), ('dd100000-0000-4000-8000-000000000005','sales_orders.edit'),
  ('dd100000-0000-4000-8000-000000000005','sales_orders.submit'), ('dd100000-0000-4000-8000-000000000005','sales_orders.dispatch_alerts'),
  ('dd100000-0000-4000-8000-000000000006','sales_orders.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'dd100000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold() returns uuid language sql security definer
as $$ select id from public.pipe_molds where code = 'DR-A' $$;
create function pg_temp.gauge(p_name text) returns uuid language sql security definer
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.so(p_code text) returns uuid language sql security definer
as $$ select id from public.sales_orders where code = p_code $$;
create function pg_temp.customer() returns uuid language sql
as $$ select (c->>'id')::uuid from jsonb_array_elements(public.sales_order_options()->'customers') c where c->>'name' = 'Customer A' $$;
-- An order of p_a pipes of DR 14 G and p_b of DR 16 G (0 leaves the size out).
create function pg_temp.order_lines(p_a integer, p_b integer) returns jsonb language sql
as $$ select coalesce(jsonb_agg(x), '[]') from (
  select jsonb_build_object('mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge('DR 14 G'), 'pipes', p_a) x where p_a > 0
  union all select jsonb_build_object('mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge('DR 16 G'), 'pipes', p_b) where p_b > 0) y $$;
-- The dispatch's lines: p_a of the order's DR 14 G line and p_b of its DR 16 G line (0 leaves it off the truck).
create function pg_temp.dl(p_order text, p_a integer, p_b integer) returns jsonb language sql security definer
as $$ select coalesce(jsonb_agg(jsonb_build_object('line_id', l.id, 'pipes', case g.name when 'DR 14 G' then p_a else p_b end, 'weight_kg', '500')
  order by l.line_no), '[]') from public.sales_order_lines l join public.pipe_gauges g on g.id = l.gauge_id
  where l.order_id = pg_temp.so(p_order) and case g.name when 'DR 14 G' then p_a else p_b end > 0 $$;
create function pg_temp.d(p_n integer) returns uuid language sql
as $$ select ('dd100000-0000-4000-8000-0000000000d' || p_n)::uuid $$;
create function pg_temp.photo(p_n integer, p_side text) returns text language sql
as $$ select pg_temp.d(p_n)::text || '/' || p_side || '-1111111' || p_n || '-1111-4111-8111-111111111111.jpg' $$;
create function pg_temp.post(p_n integer, p_order text, p_a integer, p_b integer, p_more boolean) returns jsonb language sql
as $$ select public.post_dispatch(pg_temp.d(p_n), pg_temp.so(p_order), public.pipe_factory_date(), 'TRK-101', 'Driver A', null,
  pg_temp.photo(p_n, 'front'), pg_temp.photo(p_n, 'back'), pg_temp.dl(p_order, p_a, p_b), '{}', p_more) $$;
-- Per size of a dispatch: gauge ordered/ready/loaded/released/kept/short/short cancelled.
create function pg_temp.sizes(p_n integer) returns text language sql security definer
as $$ select string_agg(right(g.name, 4) || ' ' || z.ordered_pipes || '/' || z.ready_pipes || '/' || z.loaded_pipes || '/' || z.released_pipes
  || '/' || z.kept_pipes || '/' || z.short_pipes || '/' || z.short_cancelled_pipes, ', ' order by l.line_no) from public.dispatch_sizes z
  join public.sales_order_lines l on l.id = z.line_id join public.pipe_gauges g on g.id = l.gauge_id where z.dispatch_id = pg_temp.d(p_n) $$;
create function pg_temp.locks(p_order text) returns text language sql security definer
as $$ select string_agg(state || ' ' || n, ', ' order by state) from (select state, sum(pipes) n from public.stock_reservations
  where order_id = pg_temp.so(p_order) group by state) x $$;
create function pg_temp.order_state(p_order text) returns text language sql security definer
as $$ select o.status || ' ' || coalesce(o.close_reason, '-') || ' ' || (select string_agg(l.sent_pipes || '+' || l.released_pipes || '+' || l.short_cancelled_pipes, ' ' order by l.line_no)
  from public.sales_order_lines l where l.order_id = o.id) from public.sales_orders o where o.code = p_order $$;
create function pg_temp.figures(p_n integer) returns text language sql security definer
as $$ select (more_trucks, released_pipes, short_pipes, short_cancelled_pipes, closed_order)::text from public.dispatches where id = pg_temp.d(p_n) $$;
-- Who got order_dispatched for a dispatch: user numbers, and how many each.
create function pg_temp.told(p_n integer) returns text language sql security definer
as $$ select string_agg(right(user_id::text, 1) || ':' || n, ' ' order by right(user_id::text, 1)) from (select user_id, count(*) n
  from public.notifications where kind = 'order_dispatched' and dispatch_id = pg_temp.d(p_n) group by user_id) x $$;
create function pg_temp.params(p_n integer, p_user integer) returns jsonb language sql security definer
as $$ select params - 'by' from public.notifications where kind = 'order_dispatched' and dispatch_id = pg_temp.d(p_n)
  and user_id = ('dd100000-0000-4000-8000-00000000000' || p_user)::uuid $$;
create function pg_temp.short_order(p_order text) returns text language sql security definer
as $$ select string_agg(status || ' ' || needed_pipes, ', ' order by needed_pipes) from public.short_orders where order_id = pg_temp.so(p_order) $$;
create function pg_temp.tab() returns text language sql
as $$ select coalesce(string_agg(r->>'code', ' ' order by ord), '') from jsonb_array_elements(public.list_sales_dispatches()) with ordinality t(r, ord) $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(), pg_temp.gauge(text), pg_temp.so(text), pg_temp.customer(),
  pg_temp.order_lines(integer, integer), pg_temp.dl(text, integer, integer), pg_temp.d(integer), pg_temp.photo(integer, text),
  pg_temp.post(integer, text, integer, integer, boolean), pg_temp.sizes(integer), pg_temp.locks(text), pg_temp.order_state(text),
  pg_temp.figures(integer), pg_temp.told(integer), pg_temp.params(integer, integer), pg_temp.short_order(text), pg_temp.tab() to authenticated;

reset role;
insert into storage.objects(bucket_id, name) select 'dispatch-photos', pg_temp.photo(n, s) from generate_series(1, 5) n, unnest(array['front', 'back']) s;
set local role authenticated;

-- Setup (Admin): Customer A; mold DR-A with gauges DR 14 G and DR 16 G, priced; opening stock 50 of DR 14 G, 30 of DR 16 G.
select pg_temp.as_user(1);
do $$
declare v_m uuid;
begin
  perform public.save_customer(null, 'Customer A', 'City A', 'Plot 1, Area A', '0000-000 0000', true);
  v_m := public.save_pipe_mold(null, 'DR-A', 27, 6096, 200, true);
  perform public.save_pipe_gauge(null, v_m, 'DR 14 G', 1.9, 2.1, null, null, null, true);
  perform public.save_pipe_gauge(null, v_m, 'DR 16 G', 1.4, 1.6, null, null, null, true);
  perform public.save_pipe_price(null, v_m, pg_temp.gauge('DR 14 G'), 4800, current_date - 10, true);
  perform public.save_pipe_price(null, v_m, pg_temp.gauge('DR 16 G'), 4600, current_date - 10, true);
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '50', 'weight_kg', '950',
    'mold_id', v_m, 'gauge_id', pg_temp.gauge('DR 14 G'))), gen_random_uuid());
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '30', 'weight_kg', '480',
    'mold_id', v_m, 'gauge_id', pg_temp.gauge('DR 16 G'))), gen_random_uuid());
end;
$$;

-- 1–4: the key, the table, the signal for the app.
select is((select (label, needs_key, is_active)::text from public.app_access_catalog where key = 'sales_orders.dispatch_alerts'),
  '("Dispatches: notify & history",sales_orders.list,t)', 'the Dispatches: notify & history key needs Orders (FR-DSP-020)');
select ok(not exists(select 1 from public.app_role_access where access_key = 'sales_orders.dispatch_alerts'), 'no role gets it by back-fill');
select throws_ok($$ select * from public.dispatch_sizes $$, '42501', null, 'dispatch_sizes is closed to clients');
select ok(exists(select 1 from pg_trigger where tgrelid = 'public.dispatch_sizes'::regclass and tgname = 'view_as_read_only'),
  'dispatch_sizes has the View as read-only trigger (P-42)');

-- SO-0001 (salesperson 2): 30 of DR 14 G and 20 of DR 16 G, all locked.
select pg_temp.as_user(2);
select public.save_order(null, pg_temp.customer(), current_date + 5, null, false, pg_temp.order_lines(30, 20));
select public.submit_order(pg_temp.so('SO-0001'), 0);
select pg_temp.as_user(3);
-- 5
select is(public.approve_order(pg_temp.so('SO-0001')) - 'id' - 'code', '{"locked": 50, "short": 0}'::jsonb, 'SO-0001 locks all 50');
select pg_temp.as_user(4);
-- 6
select is(public.dispatch_options(pg_temp.so('SO-0001'))->>'release_on_post', 'true', 'dispatch_options tells the app to show the tick (L-45)');

-- 7–13: tick off, 20 of DR 14 G loaded, DR 16 G not loaded: 10 + 20 released, nothing short, the order closes (A1, A3).
reset role; delete from public.notifications; set local role authenticated;
select pg_temp.as_user(4);
select lives_ok($$ select pg_temp.post(1, 'SO-0001', 20, 0, false) $$, 'DSP-0001 posts with the tick off');
select is(pg_temp.sizes(1), '14 G 30/30/20/10/0/0/0, 16 G 20/20/0/20/0/0/0', 'released per size, also the size not loaded');
select is(pg_temp.figures(1), '(f,30,0,0,t)', 'the dispatch keeps the tick, 30 released, 0 short, closed the order');
select is(pg_temp.order_state('SO-0001'), 'closed_short released on dispatch 20+10+0 0+20+0', 'nothing short: Closed short, released on dispatch');
select is(pg_temp.locks('SO-0001'), 'consumed 20, released 30', 'the 30 ready pipes not loaded are free');
-- 12–13: the salesperson without the key, the key holder and Admin get one each; the actor (holds the key) none.
select is(pg_temp.told(1), '1:1 2:1 5:1', 'salesperson (no key), key holder, Admin once each; never the actor (FR-DSP-024)');
select is(pg_temp.params(1, 2), '{"to": "owner", "kg": 500, "code": "SO-0001", "left": 0, "more": false, "kept": 0, "pipes": 20,
  "short": 0, "ordered": 50, "customer": "Customer A", "dispatch": "DSP-0001", "released": 30, "short_cancelled": 0}'::jsonb, 'the message has loaded of ordered, released, short');

-- SO-0002 (salesperson 5, holds the key): 25 of DR 14 G locked; 40 of DR 16 G: 30 locked, 10 short.
select pg_temp.as_user(5);
select public.save_order(null, pg_temp.customer(), current_date + 5, null, false, pg_temp.order_lines(25, 40));
select public.submit_order(pg_temp.so('SO-0002'), 0);
select pg_temp.as_user(3);
-- 14
select is(public.approve_order(pg_temp.so('SO-0002')) - 'id' - 'code', '{"locked": 55, "short": 10}'::jsonb, 'SO-0002 locks 55, 10 short');

-- 15–19: tick on, 20 of DR 16 G loaded: nothing released, the order stays Partly on Ready (A1).
reset role; delete from public.notifications; set local role authenticated;
select pg_temp.as_user(4);
select lives_ok($$ select pg_temp.post(2, 'SO-0002', 0, 20, true) $$, 'DSP-0002 posts with More trucks coming');
select is(pg_temp.sizes(2), '14 G 25/25/0/0/25/0/0, 16 G 40/30/20/0/10/10/0', 'nothing released; kept and short per size');
select is(pg_temp.figures(2), '(t,0,10,0,f)', 'the dispatch keeps the tick, 0 released, 10 short');
select is(pg_temp.order_state('SO-0002'), 'partly - 0+0+0 20+0+0', 'the order is Partly');
select is(pg_temp.told(2), '1:1 5:1', 'the salesperson who holds the key is told once; the actor is not');

-- 20–24: tick off, 5 of DR 14 G and the 10 locked DR 16 G loaded: 20 released; DR 16 G loaded all its ready pipes, so its
-- 10 short stay on order (A1, A2; owner 13 Dec).
reset role; delete from public.notifications; set local role authenticated;
select pg_temp.as_user(4);
select lives_ok($$ select pg_temp.post(3, 'SO-0002', 5, 10, false) $$, 'DSP-0003 posts with the tick off');
select is(pg_temp.sizes(3), '14 G 25/25/5/20/0/0/0, 16 G 40/10/10/0/0/10/0', '20 of DR 14 G released, 10 of DR 16 G short');
select is(pg_temp.order_state('SO-0002'), 'partly - 5+20+0 30+0+0', 'short is left: the order stays Partly');
select is(pg_temp.short_order('SO-0002'), 'open 10', 'all ready loaded: the short order stays open for 10');
select is(pg_temp.locks('SO-0002'), 'consumed 35, released 20', 'nothing of SO-0002 stays locked');

-- 25–27: an app before this update (ten arguments): nothing is released, as before (L-42).
select pg_temp.as_user(2);
select public.save_order(null, pg_temp.customer(), current_date + 5, null, false, pg_temp.order_lines(10, 0));
select public.submit_order(pg_temp.so('SO-0003'), 0);
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0003'));
select pg_temp.as_user(4);
select lives_ok($$ select public.post_dispatch(pg_temp.d(4), pg_temp.so('SO-0003'), public.pipe_factory_date(), 'TRK-102', 'Driver B', null,
  pg_temp.photo(4, 'front'), pg_temp.photo(4, 'back'), pg_temp.dl('SO-0003', 4, 0), '{}') $$, 'a ten-argument post still works');
select is(pg_temp.figures(4), '(t,0,0,0,f)', '… keeps everything (counted as More trucks)');
select is(pg_temp.locks('SO-0003'), 'active 6, consumed 4', '… and the 6 not loaded stay locked');

-- 28–33: cancel (A6, lead review): the loaded pipes come back; the released pipes are not locked back, but the order needs
-- them again: the line's need is ordered − sent, short orders take it at the front, and free stock locks to it.
select pg_temp.as_user(1);
select is(public.cancel_dispatch(pg_temp.d(1), 'Wrong truck')->>'order_status', 'approved', 'cancelling DSP-0001 opens SO-0001 again');
select is(pg_temp.order_state('SO-0001'), 'approved - 0+0+0 0+0+0', '… with no close reason; nothing counts as released any more');
-- DR 14 G: 20 loaded lock again, the 10 it needs again are free stock and lock through its short order (filled);
-- DR 16 G: none in stock, so its 20 wait in Short orders.
select is(pg_temp.short_order('SO-0001'), 'filled 10, open 20', 'the need comes back through Short orders');
select is(pg_temp.locks('SO-0001'), 'active 30, released 30', 'the 20 loaded and 10 free pipes lock; the old released rows stay released');
select is(public.cancel_dispatch(pg_temp.d(3), 'Wrong truck')->>'order_status', 'partly', 'cancelling DSP-0003 leaves SO-0002 Partly');
-- DR 14 G: 5 loaded lock again and 20 come back as short; 5 free pipes lock to it. DR 16 G: 10 loaded lock; its 10 short stay.
select is(pg_temp.short_order('SO-0002'), 'open 10, open 20', 'the released DR 14 G need is short again, beside the DR 16 G short');

-- 34–38: reads. The Dispatches tab: key holders see all, others their own orders' (FR-DSP-026); detail sizes.
select pg_temp.as_user(5);
select is(pg_temp.tab(), 'DSP-0004 DSP-0003 DSP-0002 DSP-0001', 'a key holder sees every posted or cancelled dispatch');
select pg_temp.as_user(2);
select is(pg_temp.tab(), 'DSP-0004 DSP-0001', 'a salesperson without the key sees only their own orders''');
select pg_temp.as_user(6);
select is(pg_temp.tab(), '', 'Orders without the key and no orders: none');
select pg_temp.as_user(3);
select throws_ok($$ select public.list_sales_dispatches() $$, '42501', null, 'without Orders the tab is refused');
select is((select (d->>'released_pipes', jsonb_array_length(d->'sizes'), d->'sizes'->1->>'released')::text
  from public.get_dispatch(pg_temp.d(1)) d), '(30,2,20)', 'the detail has the figures and every size (approvals.approved reads it)');

-- 39–51: owner 13 Dec ("1"), mixed sizes in one order. Opening stock 35 more of DR 14 G and 40 of DR 16 G: the queued short
-- orders take theirs first (SO-0002 DR 14 G 15; SO-0001 DR 16 G 20, SO-0002 DR 16 G 10), leaving 20 and 10 free.
select pg_temp.as_user(1);
do $$
begin
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '35', 'weight_kg', '665',
    'mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge('DR 14 G'))), gen_random_uuid());
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '40', 'weight_kg', '640',
    'mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge('DR 16 G'))), gen_random_uuid());
end;
$$;
-- SO-0004 (salesperson 2): 30 of each; DR 14 G 20 locked, 10 short; DR 16 G 10 locked, 20 short.
select pg_temp.as_user(2);
select public.save_order(null, pg_temp.customer(), current_date + 5, null, false, pg_temp.order_lines(30, 30));
select public.submit_order(pg_temp.so('SO-0004'), 0);
select pg_temp.as_user(3);
select is(public.approve_order(pg_temp.so('SO-0004')) - 'id' - 'code', '{"locked": 30, "short": 30}'::jsonb, 'SO-0004 locks 30, 30 short');
-- 40–47: tick off; 15 of the 20 ready DR 14 G loaded (less than ready) and all 10 ready DR 16 G loaded.
select pg_temp.as_user(4);
select lives_ok($$ select pg_temp.post(5, 'SO-0004', 15, 10, false) $$, 'DSP-0005 posts with the tick off');
select is(pg_temp.sizes(5), '14 G 30/20/15/5/0/0/10, 16 G 30/10/10/0/0/20/0',
  'loaded less than ready: 5 released and the 10 short cancelled; all ready loaded: the 20 short stay');
select is(pg_temp.figures(5), '(f,5,20,10,f)', 'the dispatch keeps 5 released, 20 short, 10 short cancelled');
select is(pg_temp.order_state('SO-0004'), 'partly - 15+5+10 10+0+0', 'DR 16 G is still short: the order stays Partly');
select is(pg_temp.short_order('SO-0004'), 'closed 10, open 20', 'the DR 14 G short order closes; the DR 16 G one stays open');
select is(pg_temp.locks('SO-0004'), 'consumed 25, released 5', 'the 5 ready DR 14 G not loaded are free');
select is((select (p->>'released', p->>'short', p->>'short_cancelled', p->>'left')::text from pg_temp.params(5, 2) p), '(5,20,10,20)',
  'the message has released, short, short cancelled, and left without the cancelled short');
select is((select (d->>'short_cancelled_pipes', d->'sizes'->0->>'short_cancelled', d->'sizes'->1->>'short_cancelled')::text
  from public.get_dispatch(pg_temp.d(5)) d), '(10,10,0)', 'the detail has short cancelled, in total and per size');
-- 48–51: cancel brings the cancelled short back: need ordered − sent, the DR 14 G short order opens again at the front.
-- The 5 it released are still free, so they lock to that short order again.
select pg_temp.as_user(1);
select is(public.cancel_dispatch(pg_temp.d(5), 'Wrong truck')->>'order_status', 'approved', 'cancelling DSP-0005 opens SO-0004 again');
select is(pg_temp.order_state('SO-0004'), 'approved - 0+0+0 0+0+0', '… nothing counts as released or short cancelled any more');
select is(pg_temp.short_order('SO-0004'), 'open 15, open 20', 'DR 14 G needs 30: 15 locked again, 15 back in Short orders (5 of them locked)');
select is(pg_temp.locks('SO-0004'), 'active 30, released 5', 'the 25 loaded pipes and the 5 free lock again');

select * from finish();
rollback;
