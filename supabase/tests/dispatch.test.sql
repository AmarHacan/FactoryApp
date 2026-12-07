begin;

-- Sales part 3: Dispatch (PROP-030, SAL-003; docs/41 FR-DSP-006 to FR-DSP-014).
select plan(56);

-- Users: 1 Admin; 2 salesperson; 3 CEO; 4 dispatcher (Ready, Dispatched, Create, Post); 5 production (Inventory, Short
-- orders, Correct bundle); 6 no Sales or Dispatch key.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d8300000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'dsp-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 6) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d8300000-0000-4000-8000-00000000000' || n)::uuid, (array['Admin','Kamran','Tariq','Asif','Prod','None'])[n], 'Test', 'dsp_user_' || n
from generate_series(1, 6) n;
insert into public.app_user_roles(user_id, role_id) select 'd8300000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d8300000-0000-4000-8000-000000000002','sales_orders.list'), ('d8300000-0000-4000-8000-000000000002','sales_orders.edit'),
  ('d8300000-0000-4000-8000-000000000002','sales_orders.submit'),
  ('d8300000-0000-4000-8000-000000000003','approvals.pending'), ('d8300000-0000-4000-8000-000000000003','approvals.approved'),
  ('d8300000-0000-4000-8000-000000000003','approvals.decide'),
  ('d8300000-0000-4000-8000-000000000004','dispatch.ready'), ('d8300000-0000-4000-8000-000000000004','dispatch.dispatched'),
  ('d8300000-0000-4000-8000-000000000004','dispatch.create'), ('d8300000-0000-4000-8000-000000000004','dispatch.post'),
  ('d8300000-0000-4000-8000-000000000005','pipe_making.inventory'), ('d8300000-0000-4000-8000-000000000005','short_orders.list'),
  ('d8300000-0000-4000-8000-000000000005','pipe_making.correct_bundle'),
  ('d8300000-0000-4000-8000-000000000006','molds.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd8300000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold(p_code text) returns uuid language sql security definer
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_name text) returns uuid language sql security definer
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.so(p_code text) returns uuid language sql security definer
as $$ select id from public.sales_orders where code = p_code $$;
create function pg_temp.order_line(p_pipes integer) returns jsonb language sql
as $$ select jsonb_build_array(jsonb_build_object('mold_id', pg_temp.mold('DS-A'), 'gauge_id', pg_temp.gauge('DS 16 G'), 'pipes', p_pipes)) $$;
-- The dispatch's lines: p_pipes of the order's one line, with the typed weight (PROP-037; none on a draft).
create function pg_temp.dl(p_order text, p_pipes integer, p_kg text default null) returns jsonb language sql security definer
as $$ select jsonb_build_array(jsonb_build_object('line_id', l.id, 'pipes', p_pipes, 'weight_kg', p_kg)) from public.sales_order_lines l
  where l.order_id = pg_temp.so(p_order) $$;
create function pg_temp.d(p_n integer) returns uuid language sql
as $$ select ('d8300000-0000-4000-8000-0000000000d' || p_n)::uuid $$;
create function pg_temp.photo(p_n integer, p_side text) returns text language sql
as $$ select pg_temp.d(p_n)::text || '/' || p_side || '-1111111' || p_n || '-1111-4111-8111-111111111111.jpg' $$;
create function pg_temp.post(p_n integer, p_order text, p_pipes integer, p_take text[], p_kg text default '1050.5') returns jsonb
language sql as $$
  select public.post_dispatch(pg_temp.d(p_n), pg_temp.so(p_order), public.pipe_factory_date(), ' LES-4471 ', ' Imran ', null,
    pg_temp.photo(p_n, 'front'), pg_temp.photo(p_n, 'back'), pg_temp.dl(p_order, p_pipes, p_kg),
    (select coalesce(array_agg(pg_temp.so(t)), '{}') from unnest(p_take) t))
$$;
create function pg_temp.bundles() returns text language sql security definer
as $$ select string_agg((pipes_qty, pipes_left)::text, ' ' order by created_at) from public.pipe_bundles where not is_deleted $$;
create function pg_temp.locks(p_order text) returns text language sql security definer
as $$ select string_agg(state || ' ' || n, ', ' order by state) from (select state, sum(pipes) n from public.stock_reservations
  where order_id = pg_temp.so(p_order) group by state) x $$;
create function pg_temp.draft_pipes(p_n integer) returns text language sql security definer
as $$ select string_agg(pipes::text, ' ') from public.dispatch_lines where dispatch_id = pg_temp.d(p_n) $$;
create function pg_temp.opt(p_order text) returns jsonb language sql
as $$ select public.dispatch_options(pg_temp.so(p_order))->'lines'->0 $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(text), pg_temp.gauge(text), pg_temp.so(text),
  pg_temp.order_line(integer), pg_temp.dl(text, integer, text), pg_temp.d(integer), pg_temp.photo(integer, text),
  pg_temp.post(integer, text, integer, text[], text), pg_temp.bundles(), pg_temp.locks(text), pg_temp.opt(text), pg_temp.draft_pipes(integer) to authenticated;

set local role authenticated;

-- Setup (Admin): customer, mold DS-A with gauge DS 16 G priced; opening bundles of 50 and 30 pipes at 19 kg a pipe.
select pg_temp.as_user(1);
do $$
declare v_a uuid;
begin
  perform public.save_customer(null, 'DS Traders', 'Multan', 'Plot 4, Industrial Estate', '0300-555 0199', true);
  v_a := public.save_pipe_mold(null, 'DS-A', 25, 6096, 200, true);
  perform public.save_pipe_gauge(null, v_a, 'DS 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_price(null, v_a, pg_temp.gauge('DS 16 G'), 4600, current_date - 10, true);
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '50', 'weight_kg', '950',
    'mold_id', v_a, 'gauge_id', pg_temp.gauge('DS 16 G'))), gen_random_uuid());
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '30', 'weight_kg', '570',
    'mold_id', v_a, 'gauge_id', pg_temp.gauge('DS 16 G'))), gen_random_uuid());
end;
$$;
-- The 50-pipe bundle is the older one (one transaction gives both the same time).
reset role;
alter table public.pipe_bundles disable trigger pipe_bundles_immutable;
select set_config('factoryapp.pipe_write', 'on', true);
update public.pipe_bundles set created_at = now() - case when pipes_qty = 50 then interval '2 days' else interval '1 day' end;
select set_config('factoryapp.pipe_write', 'off', true);
alter table public.pipe_bundles enable trigger pipe_bundles_immutable;
set local role authenticated;

-- 1–2: keys, pipes left (FR-DSP-011).
select is((select count(*)::int from public.app_access_catalog where is_active and key in ('dispatch.ready','dispatch.dispatched',
  'dispatch.create','dispatch.post')), 4, 'the four Dispatch keys are active');
select is(pg_temp.bundles(), '(50,50) (30,30)', 'a new bundle starts with all its pipes left');

-- Orders: SO-0001 for 60 pipes locks 60; SO-0002 for 40 locks the 20 left and 20 go to Short orders.
select pg_temp.as_user(2);
select public.save_order(null, (select (c->>'id')::uuid from jsonb_array_elements(public.sales_order_options()->'customers') c
  where c->>'name' = 'DS Traders'), current_date + 5, null, false, pg_temp.order_line(60));
select public.submit_order(pg_temp.so('SO-0001'), 0);
select public.save_order(null, (select (c->>'id')::uuid from jsonb_array_elements(public.sales_order_options()->'customers') c
  where c->>'name' = 'DS Traders'), current_date + 5, null, false, pg_temp.order_line(40));
select public.submit_order(pg_temp.so('SO-0002'), 0);
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0001'));
-- 3
select is(public.approve_order(pg_temp.so('SO-0002')) - 'id' - 'code', '{"locked": 20, "short": 20}'::jsonb,
  'SO-0002 locks 20 and 20 go to Short orders');

-- 4–8: who may read and write (FR-DSP-006).
select pg_temp.as_user(6);
select throws_ok($$ select public.list_dispatch_ready() $$, '42501', null, 'no Dispatch key: Ready is refused');
select throws_ok($$ select pg_temp.post(1, 'SO-0001', 1, '{}') $$, '42501', null, 'no Dispatch key: nothing is posted');
select pg_temp.as_user(5);
select throws_ok($$ select public.dispatch_options(pg_temp.so('SO-0001')) $$, '42501', null, 'Short orders / Pipe making can''t open a dispatch');
select throws_ok($$ select * from public.list_dispatches() $$, '42501', null, '… nor the Dispatched list');
select throws_ok($$ select * from public.dispatches $$, '42501', null, 'the dispatch tables are closed to clients');

-- 9–12: Ready and New dispatch: pipes and kg only, never money (FR-DSP-006 to 008, FR-SAL-024).
select pg_temp.as_user(4);
select is((select string_agg(o->>'order_code' || ':' || (o->'lines'->0->>'locked_pipes'), ' ') from jsonb_array_elements(public.list_dispatch_ready()) o),
  'SO-0001:60 SO-0002:20', 'Ready lists both approved orders with their locked pipes');
select ok(public.list_dispatch_ready()::text !~* '(rate|amount|total|price|tax)', 'Ready carries no money');
select is((select (l->>'locked_pipes', l->>'in_stock', l->>'avg_kg_per_pipe', l->'donors'->0->>'order_code', l->'donors'->0->>'pipes')
  from pg_temp.opt('SO-0001') l)::text, '(60,80,19.000,SO-0002,20)', 'New dispatch: locked 60, 80 in stock, 19 kg a pipe, SO-0002''s lock');
select is(public.dispatch_options(pg_temp.so('SO-0001'))->>'next_challan', 'CHL-0001', 'the next challan number is shown');

-- 13–22: draft and the checks before post (FR-DSP-007, 008, 010).
select is(public.save_dispatch(pg_temp.d(1), pg_temp.so('SO-0001'), null, ' LES-4471 ', null, null, null, null, pg_temp.dl('SO-0001', 25))
  ->>'code', 'DSP-0001', 'a draft gets DSP-0001');
select throws_ok($$ select public.save_dispatch(pg_temp.d(9), pg_temp.so('SO-0001'), null, null, null, null, null, null, '[]') $$,
  'P0001', 'Order SO-0001 already has a draft dispatch. Open it from Ready.', 'one draft per order');
select is((public.save_dispatch(pg_temp.d(1), pg_temp.so('SO-0001'), null, 'LES-4471', null, null, null, null, pg_temp.dl('SO-0001', 30))->>'code',
  pg_temp.draft_pipes(1))::text, '(DSP-0001,30)', 'saving the draft again replaces its pipes (25 → 30); post below sends 55');
select throws_ok($$ select pg_temp.post(1, 'SO-0001', 55, '{}') $$, 'P0001', 'Take the photo of the front of the truck',
  'post needs the front photo in storage');
reset role;
insert into storage.objects(bucket_id, name) values ('dispatch-photos', pg_temp.photo(1, 'front')), ('dispatch-photos', pg_temp.photo(1, 'back')),
  ('dispatch-photos', pg_temp.photo(2, 'front')), ('dispatch-photos', pg_temp.photo(2, 'back')),
  ('dispatch-photos', pg_temp.photo(3, 'front')), ('dispatch-photos', pg_temp.photo(3, 'back'));
set local role authenticated;
select pg_temp.as_user(4);
select throws_ok($$ select pg_temp.post(1, 'SO-0001', 61, '{}') $$, 'P0001', 'Only 60 pipes of DS-A · DS 16 G are left to send',
  'pipes are at most what is left to send');
select throws_ok($$ select public.post_dispatch(pg_temp.d(1), pg_temp.so('SO-0001'), public.pipe_factory_date() + 1, 'LES-4471', 'Imran',
  '1050', pg_temp.photo(1, 'front'), pg_temp.photo(1, 'back'), pg_temp.dl('SO-0001', 55), '{}') $$,
  'P0001', 'The dispatch date can''t be after today', 'the date is today or earlier');
select throws_ok($$ select pg_temp.post(1, 'SO-0001', 55, '{}', '0') $$, 'P0001',
  'The weight for DS-A · DS 16 G must be more than 0 kg, up to 3 decimals', 'a line weight is above 0');
select throws_ok($$ select pg_temp.post(1, 'SO-0001', 55, '{}', null) $$, 'P0001', 'Enter the weight for DS-A · DS 16 G',
  'post needs the typed weight of every size (PROP-037)');
reset role;
select is((select (count(*), count(dl.weight_kg), max(d.actual_kg))::text from public.dispatch_lines dl join public.dispatches d on d.id = dl.dispatch_id
  where d.id = pg_temp.d(1)), '(1,0,)', 'a draft saves without line weights and without a total');
set local role authenticated;
select throws_ok($$ select public.post_dispatch(pg_temp.d(1), pg_temp.so('SO-0001'), public.pipe_factory_date(), 'LES-4471', 'Imran',
  '1050', pg_temp.d(1)::text || '/front-x.jpg', pg_temp.photo(1, 'back'), pg_temp.dl('SO-0001', 55), '{}') $$,
  'P0001', 'Take the front photo again', 'a photo path must be the dispatch''s own');

-- 23–31: post: the order's locks, oldest bundles first, part bundles, the challan, Partly (FR-DSP-011, 012).
select is(pg_temp.post(1, 'SO-0001', 55, '{}') - 'id', '{"code": "DSP-0001", "taken": [], "status": "posted", "order_code": "SO-0001",
  "challan_code": "CHL-0001", "order_status": "partly"}'::jsonb, 'post: challan CHL-0001, the order is Partly dispatched');
select is(pg_temp.bundles(), '(50,0) (30,25)', 'the oldest bundle is emptied first, then 5 of the next');
reset role;
select is((select string_agg((m.pipes, m.kg)::text, ' ' order by b.created_at) from public.dispatch_stock_moves m
  join public.pipe_bundles b on b.id = m.bundle_id), '(50,950.000) (5,95.000)', 'the stock moves record pipes and kg per bundle');
select is((select (vehicle_no, driver, expected_kg, actual_kg, tolerance_pct)::text from public.dispatches where id = pg_temp.d(1)),
  '(LES-4471,Imran,1045.000,1050.500,1.000)', 'trimmed truck details, expected 55 × 19 kg, the tolerance it was judged by');
select is((select (d.actual_kg = sum(dl.weight_kg))::text from public.dispatches d join public.dispatch_lines dl on dl.dispatch_id = d.id
  where d.id = pg_temp.d(1) group by d.actual_kg), 'true', 'the loaded weight is the sum of the typed line weights');
set local role authenticated;
select is(pg_temp.locks('SO-0001'), 'active 5, consumed 55', '55 of the lock are consumed, 5 stay locked');
select is(pg_temp.post(1, 'SO-0001', 55, '{}')->>'already', 'true', 'posting again returns the same dispatch');
select is((pg_temp.bundles(), public.dispatch_options(pg_temp.so('SO-0002'))->>'next_challan')::text, '("(50,0) (30,25)",CHL-0002)',
  '… nothing is taken twice and no challan is used');
select is((pg_temp.opt('SO-0002')->>'in_stock')::int, 25, 'in stock counts pipes left');

-- 32–35: a bundle with dispatched pipes (FR-DSP-011): corrected down, never below what left; never deleted.
select pg_temp.as_user(5);
select throws_like($$ select public.correct_pipe_bundle((select id from public.pipe_bundles where pipes_qty = 50 limit 1), 40, 760,
  'Recount', gen_random_uuid()) $$, '50 pipes of bundle % are dispatched. It needs at least 50 pipes.', 'a correction can''t go below the dispatched pipes');
select lives_ok($$ select public.correct_pipe_bundle((select id from public.pipe_bundles where pipes_qty = 30 limit 1), 28, 532,
  'Recount', gen_random_uuid()) $$, 'a correction of the part-sent bundle to 28');
select is(pg_temp.bundles(), '(50,0) (28,23)', '… moves pipes left by the same 2');
select pg_temp.as_user(1);
select throws_like($$ select public.open_stock_delete((select (i->>'id')::uuid from jsonb_array_elements(public.open_stock_items('bundles')) i
  where (i->>'pipes_qty')::int = 50), 'Entered twice') $$, 'In use: Pipes of bundle % are on dispatch DSP-%. Cancel that dispatch first.',
  'a bundle with dispatched pipes is not deleted');

-- 36–42: more than the order's lock takes another order's lock only when confirmed (FR-DSP-009).
select pg_temp.as_user(4);
select is((select (l->>'locked_pipes', l->>'in_stock', l->'donors')::text from pg_temp.opt('SO-0002') l),
  '(20,23,"[{""pipes"": 5, ""order_id"": ""' || pg_temp.so('SO-0001') || '"", ""order_code"": ""SO-0001""}]")',
  'SO-0002: 20 locked, 23 in stock, SO-0001''s 5 can be taken');
select throws_ok($$ select pg_temp.post(2, 'SO-0002', 23, '{}') $$, 'DSP01', 'Pipes locked to SO-0001 are needed. Open the dispatch again to confirm.',
  'taking another order''s lock needs the dispatcher''s confirm');
select throws_ok($$ select pg_temp.post(2, 'SO-0002', 24, '{SO-0001}') $$, 'P0001', 'Only 23 pipes of DS-A · DS 16 G are in stock',
  'never more than pipes left');
select is(pg_temp.post(2, 'SO-0002', 23, '{SO-0001}')->'taken', '[{"pipes": 3, "gauge_name": "DS 16 G", "mold_code": "DS-A", "order_code": "SO-0001"}]'::jsonb,
  'confirmed: 3 pipes are taken from SO-0001');
select is((pg_temp.locks('SO-0001'), pg_temp.locks('SO-0002'))::text, '("active 2, consumed 55, released 3","consumed 23")',
  'SO-0001 keeps 2 locked; SO-0002 consumed its 20 and the 3 taken');
reset role;
select is((select string_agg(o.code || ':' || so.needed_pipes, ' ' order by so.queued_at) from public.short_orders so
  join public.sales_orders o on o.id = so.order_id where so.status = 'open'), 'SO-0001:3 SO-0002:20',
  'SO-0001 waits for its 3 pipes at the front of Short orders');
select is((select string_agg(o.code || ':' || a.action || ':' || (a.after->>'pipes'), ' ' order by o.code) from public.sales_audit a
  join public.sales_orders o on o.id = a.order_id where a.action in ('lock_given', 'lock_taken')), 'SO-0001:lock_given:3 SO-0002:lock_taken:3',
  'both histories record it');
set local role authenticated;

-- 43–48: cancel (FR-DSP-014): Admin only; pipes back; locks again; the challan is void.
select pg_temp.as_user(4);
select throws_ok($$ select public.cancel_dispatch(pg_temp.d(2), 'Wrong truck') $$, '42501', null, 'only Admin cancels');
select pg_temp.as_user(1);
select throws_ok($$ select public.cancel_dispatch(pg_temp.d(2), ' ') $$, 'P0001', 'Enter the reason', 'cancel needs a reason');
select is(public.cancel_dispatch(pg_temp.d(2), 'Wrong truck')->>'order_status', 'approved', 'cancelled: SO-0002 is Approved again');
select is((pg_temp.bundles(), pg_temp.locks('SO-0002'))::text, '("(50,0) (28,23)","active 23")', 'the 23 pipes are back and locked to SO-0002');
select throws_ok($$ select public.cancel_dispatch(pg_temp.d(2), 'Again') $$, 'P0001', 'Only a posted dispatch can be cancelled', 'cancel happens once');
select is(public.dispatch_options(pg_temp.so('SO-0002'))->>'next_challan', 'CHL-0003', 'the void challan CHL-0002 is never used again');

-- 49–52: the last pipes close the order; a weight far from expected still posts (FR-DSP-010, 011).
select pg_temp.as_user(4);
select is((pg_temp.post(3, 'SO-0001', 5, '{SO-0002}', '200')->>'order_status'), 'closed', 'all 60 sent: SO-0001 is Closed');
select is((select (o->>'status', o->>'challan_code', o->>'actual_kg', o->>'expected_kg') from public.get_dispatch(pg_temp.d(3)) o)::text,
  '(posted,CHL-0003,200.000,95.000)', 'the typed weight is saved; expected stays for stock; the challan is CHL-0003');
select ok(public.get_dispatch(pg_temp.d(3))::text !~* '(rate|amount|total|price|tax)', 'a dispatch carries no money');
select is(public.sales_home_counts()->>'dispatch_ready', '1', 'Home: one order is ready to dispatch');

-- 53–54: the lists (FR-DSP-006, FR-SAL-020).
select is((select string_agg(code || ':' || status || ':' || pipes, ' ' order by code) from public.list_dispatches()),
  'DSP-0001:posted:55 DSP-0002:cancelled:23 DSP-0003:posted:5', 'Dispatched lists posted and cancelled dispatches');
select pg_temp.as_user(2);
select is((select string_agg(code || ':' || status, ' ') from public.list_order_dispatches(pg_temp.so('SO-0002'))), 'DSP-0002:cancelled',
  'the order detail lists its dispatches');

-- 55–56: photos and the guards.
select pg_temp.as_user(6);
select is((select count(*)::int from storage.objects where bucket_id = 'dispatch-photos'), 0, 'no Dispatch or order key: photos are not read');
reset role;
-- With Pipe making's own guard open, only the pipes-left guard stands in the way.
select set_config('factoryapp.pipe_write', 'on', true);
select throws_ok($$ update public.pipe_bundles set pipes_left = 0 $$, 'P0001', 'Pipes left change only through a dispatch',
  'pipes left change only through a dispatch');
select set_config('factoryapp.pipe_write', 'off', true);

select * from finish();
rollback;
