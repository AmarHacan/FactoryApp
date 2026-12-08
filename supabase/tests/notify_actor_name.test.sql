begin;

-- Notifications say who decided (PROP-045, NTF-005; docs/43 FR-NTF-013, DEC-071): approved (N3), sent back (N4), rejected
-- (N5) and ready to dispatch (N6) carry the first name of the person who acted, saved with the message.
select plan(8);

-- Users (as notifications.test.sql): 1 Admin; 2 salesperson Bilal; 3 CEO Tariq (Order Approve / Reject); 4 dispatcher;
-- 5 production (Short orders).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9700000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'nan-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 5) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9700000-0000-4000-8000-00000000000' || n)::uuid, (array['Admin','Bilal','Tariq','Asif','Prod'])[n], 'Test', 'nan_user_' || n
from generate_series(1, 5) n;
insert into public.app_user_roles(user_id, role_id) select 'd9700000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9700000-0000-4000-8000-000000000002','sales_orders.list'), ('d9700000-0000-4000-8000-000000000002','sales_orders.edit'),
  ('d9700000-0000-4000-8000-000000000002','sales_orders.submit'),
  ('d9700000-0000-4000-8000-000000000003','approvals.pending'), ('d9700000-0000-4000-8000-000000000003','approvals.approved'),
  ('d9700000-0000-4000-8000-000000000003','approvals.decide'),
  ('d9700000-0000-4000-8000-000000000004','dispatch.ready'), ('d9700000-0000-4000-8000-000000000004','dispatch.dispatched'),
  ('d9700000-0000-4000-8000-000000000005','pipe_making.inventory'), ('d9700000-0000-4000-8000-000000000005','short_orders.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9700000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold(p_code text) returns uuid language sql security definer
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_name text) returns uuid language sql security definer
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.so(p_code text) returns uuid language sql security definer
as $$ select id from public.sales_orders where code = p_code $$;
create function pg_temp.new_order(p_pipes integer) returns uuid language sql
as $$ select (public.save_order(null, (select (c->>'id')::uuid from jsonb_array_elements(public.sales_order_options()->'customers') c
  where c->>'name' = 'NA Traders'), current_date + 5, null, false,
  jsonb_build_array(jsonb_build_object('mold_id', pg_temp.mold('NA-A'), 'gauge_id', pg_temp.gauge('NA 16 G'), 'pipes', p_pipes)))->>'id')::uuid $$;
-- Each message of a kind as "user:by" (users by number; "-" when there is no name).
create function pg_temp.by(p_kind text) returns text language sql security definer
as $$ select string_agg(right(user_id::text, 1) || ':' || coalesce(params->>'by', '-'), ' ' order by right(user_id::text, 1))
  from public.notifications where kind = p_kind $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(text), pg_temp.gauge(text), pg_temp.so(text), pg_temp.new_order(integer),
  pg_temp.by(text) to authenticated;

set local role authenticated;

-- Setup (Admin): customer, mold NA-A with gauge NA 16 G priced; one opening bundle of 50 pipes at 19 kg a pipe.
select pg_temp.as_user(1);
do $$
declare v_a uuid;
begin
  perform public.save_customer(null, 'NA Traders', 'Multan', 'Plot 4', '0300-555 0199', true);
  v_a := public.save_pipe_mold(null, 'NA-A', 25, 6096, 200, true);
  perform public.save_pipe_gauge(null, v_a, 'NA 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_price(null, v_a, pg_temp.gauge('NA 16 G'), 4600, current_date - 10, true);
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '50', 'weight_kg', '950',
    'mold_id', v_a, 'gauge_id', pg_temp.gauge('NA 16 G'))), gen_random_uuid());
end;
$$;

-- 1–2: SO-0001 sent back by Tariq; the submit (N1) names the sender as before, with no "by".
select pg_temp.as_user(2);
select pg_temp.new_order(60);
select public.submit_order(pg_temp.so('SO-0001'), 5);
select pg_temp.as_user(3);
select public.send_back_order(pg_temp.so('SO-0001'), 'Check the 16G figure');
select is(pg_temp.by('order_sent_back'), '1:Tariq 2:Tariq', 'N4 to the creator and Admin: sent back by Tariq');
select is(pg_temp.by('order_submitted'), '1:- 3:-', 'N1 carries no "by" (it has "from")');

-- 3–5: approved by Tariq (50 locked, 10 short): N3 and N6 name him; N7 Short orders does not.
select pg_temp.as_user(2);
select public.submit_order(pg_temp.so('SO-0001'), 5);
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0001'));
select is(pg_temp.by('order_approved'), '1:Tariq 2:Tariq', 'N3 to the creator and Admin: approved by Tariq');
select is(pg_temp.by('dispatch_ready'), '1:Tariq 4:Tariq', 'N6 to Dispatch Ready: approved by Tariq');
select is(pg_temp.by('short_order_new'), '1:- 5:-', 'N7 carries no "by"');

-- 6: rejected by Tariq.
select pg_temp.as_user(2);
select pg_temp.new_order(5);
select public.submit_order(pg_temp.so('SO-0002'), 0);
select pg_temp.as_user(3);
select public.reject_order(pg_temp.so('SO-0002'), 'Customer asked to wait');
select is(pg_temp.by('order_rejected'), '1:Tariq 2:Tariq', 'N5 to the creator and Admin: rejected by Tariq');

-- 7: the name is saved with the message: renaming the CEO later leaves old messages as they were.
reset role;
update public.app_users set first_name = 'Tahir' where user_id = 'd9700000-0000-4000-8000-000000000003';
select is(pg_temp.by('order_rejected'), '1:Tariq 2:Tariq', 'a later name change does not alter a saved message');

-- 8: still no money in any message.
select ok(not exists(select 1 from public.notifications where params::text ~* '(rate|amount|total|price|tax)'), 'no saved message carries money');

select * from finish();
rollback;
