begin;

-- Notifications part 1: saved messages N1–N11 (PROP-033, NTF-002; docs/43 FR-NTF-001 to FR-NTF-003).
-- NTF-004 (PROP-035): Admin gets every kind, so also N3, N4, N5 and N9.
select plan(26);

-- Users: 1 Admin; 2 salesperson Bilal; 3 CEO (Order Approve / Reject); 4 dispatcher; 5 production (Short orders);
-- 6 no Sales or Dispatch key.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d8500000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'ntf-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 6) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d8500000-0000-4000-8000-00000000000' || n)::uuid, (array['Admin','Bilal','Ceo','Asif','Prod','None'])[n], 'Test', 'ntf_user_' || n
from generate_series(1, 6) n;
insert into public.app_user_roles(user_id, role_id) select 'd8500000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d8500000-0000-4000-8000-000000000002','sales_orders.list'), ('d8500000-0000-4000-8000-000000000002','sales_orders.edit'),
  ('d8500000-0000-4000-8000-000000000002','sales_orders.submit'),
  ('d8500000-0000-4000-8000-000000000003','approvals.pending'), ('d8500000-0000-4000-8000-000000000003','approvals.approved'),
  ('d8500000-0000-4000-8000-000000000003','approvals.decide'),
  ('d8500000-0000-4000-8000-000000000004','dispatch.ready'), ('d8500000-0000-4000-8000-000000000004','dispatch.dispatched'),
  ('d8500000-0000-4000-8000-000000000004','dispatch.create'), ('d8500000-0000-4000-8000-000000000004','dispatch.post'),
  ('d8500000-0000-4000-8000-000000000005','pipe_making.inventory'), ('d8500000-0000-4000-8000-000000000005','short_orders.list'),
  ('d8500000-0000-4000-8000-000000000006','molds.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd8500000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold(p_code text) returns uuid language sql security definer
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_name text) returns uuid language sql security definer
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.so(p_code text) returns uuid language sql security definer
as $$ select id from public.sales_orders where code = p_code $$;
create function pg_temp.new_order(p_pipes integer) returns uuid language sql
as $$ select (public.save_order(null, (select (c->>'id')::uuid from jsonb_array_elements(public.sales_order_options()->'customers') c
  where c->>'name' = 'NT Traders'), current_date + 5, null, false,
  jsonb_build_array(jsonb_build_object('mold_id', pg_temp.mold('NT-A'), 'gauge_id', pg_temp.gauge('NT 16 G'), 'pipes', p_pipes)))->>'id')::uuid $$;
create function pg_temp.d(p_n integer) returns uuid language sql
as $$ select ('d8500000-0000-4000-8000-0000000000d' || p_n)::uuid $$;
create function pg_temp.photo(p_n integer, p_side text) returns text language sql
as $$ select pg_temp.d(p_n)::text || '/' || p_side || '-1111111' || p_n || '-1111-4111-8111-111111111111.jpg' $$;
create function pg_temp.dl(p_order text, p_pipes integer) returns jsonb language sql security definer
as $$ select jsonb_build_array(jsonb_build_object('line_id', l.id, 'pipes', p_pipes, 'weight_kg', '1050.5')) from public.sales_order_lines l
  where l.order_id = pg_temp.so(p_order) $$;
create function pg_temp.post(p_n integer, p_order text, p_pipes integer, p_take text[]) returns jsonb language sql
as $$ select public.post_dispatch(pg_temp.d(p_n), pg_temp.so(p_order), public.pipe_factory_date(), 'LES-4471', 'Imran', '1050.5',
  pg_temp.photo(p_n, 'front'), pg_temp.photo(p_n, 'back'), pg_temp.dl(p_order, p_pipes),
  (select coalesce(array_agg(pg_temp.so(t)), '{}') from unnest(p_take) t)) $$;
-- The messages written since the last call, as "user:kind" (users by number), then cleared.
create function pg_temp.drain() returns text language plpgsql security definer
as $$
declare v text;
begin
  select string_agg(right(user_id::text, 1) || ':' || kind, ' ' order by right(user_id::text, 1), kind) into v from public.notifications;
  delete from public.notifications;
  return coalesce(v, '');
end;
$$;
create function pg_temp.params(p_user integer, p_kind text) returns jsonb language sql security definer
as $$ select params from public.notifications where user_id = ('d8500000-0000-4000-8000-00000000000' || p_user)::uuid and kind = p_kind limit 1 $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(text), pg_temp.gauge(text), pg_temp.so(text), pg_temp.new_order(integer),
  pg_temp.d(integer), pg_temp.photo(integer, text), pg_temp.dl(text, integer), pg_temp.post(integer, text, integer, text[]), pg_temp.drain(),
  pg_temp.params(integer, text) to authenticated;

set local role authenticated;

-- Setup (Admin): customer, mold NT-A with gauge NT 16 G priced; one opening bundle of 50 pipes at 19 kg a pipe.
select pg_temp.as_user(1);
do $$
declare v_a uuid;
begin
  perform public.save_customer(null, 'NT Traders', 'Multan', 'Plot 4', '0300-555 0199', true);
  v_a := public.save_pipe_mold(null, 'NT-A', 25, 6096, 200, true);
  perform public.save_pipe_gauge(null, v_a, 'NT 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_price(null, v_a, pg_temp.gauge('NT 16 G'), 4600, current_date - 10, true);
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '50', 'weight_kg', '950',
    'mold_id', v_a, 'gauge_id', pg_temp.gauge('NT 16 G'))), gen_random_uuid());
end;
$$;
select pg_temp.drain();

-- 1–2: N1 submitted → Order Approve / Reject (the CEO, and Admin); never the salesperson who sent it.
select pg_temp.as_user(2);
select pg_temp.new_order(60);
select public.submit_order(pg_temp.so('SO-0001'), 5);
select is(pg_temp.params(3, 'order_submitted'), '{"code": "SO-0001", "from": "Bilal", "pipes": 60, "customer": "NT Traders"}'::jsonb,
  'N1 carries the order, customer, pipes and who sent it; no money');
select is(pg_temp.drain(), '1:order_submitted 3:order_submitted', 'N1 goes to the CEO and Admin, not the sender');

-- 3–4: N4 sent back → the creator and Admin, with the reason; N2 resubmitted.
select pg_temp.as_user(3);
select public.send_back_order(pg_temp.so('SO-0001'), 'Rate too low for 16G');
select is(pg_temp.params(2, 'order_sent_back')->>'reason', 'Rate too low for 16G', 'N4 carries the reason');
select is(pg_temp.drain(), '1:order_sent_back 2:order_sent_back', 'N4 goes to the creator and Admin');
select pg_temp.as_user(2);
select public.submit_order(pg_temp.so('SO-0001'), 5);
-- 5
select is(pg_temp.drain(), '1:order_resubmitted 3:order_resubmitted', 'N2: a sent-back order submitted again');

-- 6–8: approve 60 with 50 free → N3 creator and Admin, N6 Dispatch Ready (locked), N7 Short orders (10 short); not the CEO.
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0001'));
select is(pg_temp.params(2, 'order_approved') - 'customer', '{"by": "Ceo", "to": "owner", "code": "SO-0001", "short": 10, "locked": 50}'::jsonb,
  'N3: pipes locked and to short orders, and who approved (NTF-005)');
select is(pg_temp.params(5, 'short_order_new'), '{"to": "short_orders", "code": "SO-0001", "gauge": "NT 16 G", "mold": "NT-A", "pipes": 10}'::jsonb,
  'N7: the size and pipes short');
select is(pg_temp.drain(), '1:dispatch_ready 1:order_approved 1:short_order_new 2:order_approved 4:dispatch_ready 5:short_order_new',
  'N3 creator and Admin, N6 Dispatch Ready view, N7 Short orders view');

-- 9: N5 rejected.
select pg_temp.as_user(2);
select pg_temp.new_order(5);
select public.submit_order(pg_temp.so('SO-0002'), 0);
select pg_temp.drain();
select pg_temp.as_user(3);
select public.reject_order(pg_temp.so('SO-0002'), 'Customer has unpaid balance');
select is(pg_temp.drain(), '1:order_rejected 2:order_rejected', 'N5 goes to the creator and Admin');

-- 10–11: N8 production fills the short order → creator and Dispatch Ready; Admin added the pipes and is told too (NTF-006).
select pg_temp.as_user(1);
select public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '10', 'weight_kg', '190',
  'mold_id', pg_temp.mold('NT-A'), 'gauge_id', pg_temp.gauge('NT 16 G'))), gen_random_uuid());
select is(pg_temp.params(4, 'short_order_filled'), '{"to": "dispatch", "code": "SO-0001", "gauge": "NT 16 G", "mold": "NT-A", "pipes": 10}'::jsonb,
  'N8: the size and the pipes made for the order');
select is(pg_temp.drain(), '1:short_order_filled 2:short_order_filled 4:short_order_filled', 'N8 goes to the creator, Dispatch Ready and the Admin who acted');

-- 12–13: N9 dispatched → the creator and Admin, with the dispatch, pipes, kg and pipes left.
reset role;
insert into storage.objects(bucket_id, name) values ('dispatch-photos', pg_temp.photo(1, 'front')), ('dispatch-photos', pg_temp.photo(1, 'back')),
  ('dispatch-photos', pg_temp.photo(2, 'front')), ('dispatch-photos', pg_temp.photo(2, 'back'));
set local role authenticated;
select pg_temp.as_user(4);
select pg_temp.post(1, 'SO-0001', 20, '{}');
-- SAL-010: a ten-argument post keeps every lock (more: true, kept 40) and adds customer, ordered, released, short, kept.
select is(pg_temp.params(2, 'order_dispatched'), '{"to": "owner", "kg": 1050.5, "code": "SO-0001", "left": 40, "pipes": 20, "dispatch": "DSP-0001",
  "customer": "NT Traders", "ordered": 60, "released": 0, "short": 0, "kept": 40, "more": true, "short_cancelled": 0}'::jsonb,
  'N9: dispatch, pipes, actual kg and pipes left, plus the SAL-010 figures');
reset role;
select is((select string_agg(right(user_id::text, 1) || ':' || kind || ':' || (dispatch_id = pg_temp.d(1))::text, ' ' order by right(user_id::text, 1))
  from public.notifications), '1:order_dispatched:true 2:order_dispatched:true', 'N9 goes to the creator and Admin and opens that dispatch');
select pg_temp.drain();
set local role authenticated;

-- 14–15: N10 another order's dispatch takes SO-0001's locked pipes → its creator and the Short orders view.
select pg_temp.as_user(2);
select pg_temp.new_order(5);
select public.submit_order(pg_temp.so('SO-0003'), 0);
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0003'));
select pg_temp.drain();
select pg_temp.as_user(4);
select pg_temp.post(2, 'SO-0003', 5, '{SO-0001}');
select is(pg_temp.params(5, 'pipes_taken'),
  '{"to": "short_orders", "code": "SO-0001", "gauge": "NT 16 G", "mold": "NT-A", "pipes": 5, "for_order": "SO-0003"}'::jsonb,
  'N10: the pipes taken and the order they went to');
select is(pg_temp.drain(), '1:order_dispatched 1:pipes_taken 2:order_dispatched 2:pipes_taken 5:pipes_taken',
  'N10 goes to the giving order''s creator (once) and Short orders; N9 for SO-0003');

-- 16–17: N11 closed short → the creator and Dispatch Ready.
select pg_temp.as_user(3);
select public.close_order_short(pg_temp.so('SO-0001'), 'Customer cancelled the rest');
select is((select string_agg(right(user_id::text, 1) || ':' || kind || ':' || (params->>'reason'), ' ' order by right(user_id::text, 1))
  from public.notifications), null, 'the CEO reads no one else''s messages');
reset role;
select is((select string_agg(right(user_id::text, 1) || ':' || (params->>'to'), ' ' order by right(user_id::text, 1)) from public.notifications
  where kind = 'order_closed_short'), '1:dispatch 2:owner 4:dispatch', 'N11 goes to the creator and Dispatch Ready');
set local role authenticated;

-- 18–21: each person reads and marks only their own rows; no client writes (FR-NTF-002).
select pg_temp.as_user(2);
select is((select count(*)::int from public.notifications), 1, 'the creator sees their own message');
select throws_ok($$ insert into public.notifications(user_id, kind) values (auth.uid(), 'order_approved') $$, '42501', null,
  'clients can''t write messages');
select pg_temp.as_user(4);
select is(public.mark_notifications_read(null), 1, 'Mark all read marks the caller''s unread message');
select pg_temp.as_user(2);
select is((select count(*)::int from public.notifications where read_at is null), 1, '… and not anyone else''s');

-- 22: Admin gets every kind, also for their own action (NTF-006, owner: "Yes, alert me too").
select pg_temp.as_user(2);
select public.submit_order(pg_temp.new_order(4), 0);
select pg_temp.drain();
select pg_temp.as_user(1);
select public.reject_order(pg_temp.so('SO-0004'), 'Duplicate order');
select is(pg_temp.drain(), '1:order_rejected 2:order_rejected', 'the Admin who rejected is told too, once');

-- 23–26: no money (FR-NTF-003); a failed message never stops the action.
reset role;
select throws_ok($$ insert into public.notifications(user_id, kind, params) values ('d8500000-0000-4000-8000-000000000002', 'order_approved',
  '{"code": "SO-0001", "total": 1}') $$, '23514', null, 'a message with an amount is refused');
select ok(not exists(select 1 from public.notifications where params::text ~* '(rate|amount|total|price|tax)'), 'no saved message carries money');
select pg_temp.drain();
alter table public.notifications add constraint notifications_test_block check (false) not valid;
set local role authenticated;
select pg_temp.as_user(2);
select lives_ok($$ select public.submit_order(pg_temp.new_order(3), 0) $$, 'the order still submits when its message can''t be saved');
reset role;
select is((select count(*)::int from public.notifications), 0, '… and no message is saved');

select * from finish();
rollback;
