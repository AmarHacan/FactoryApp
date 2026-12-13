begin;

-- NTF-006 (PROP-063, DEC-085; owner rule DR-21): every notification kind reaches every active Admin, one copy per event, and an
-- Admin is told even about their own action; a non-Admin actor never is. The guard reads the kinds from
-- notifications_kind_check, so a new kind that misses Admins fails here (P-47). Sample names only (P-41).
select plan(9);

-- Users: 1 Admin (watches; acts only in 3–6); 2 salesperson; 3 approver; 4 dispatcher; 5 Short orders; 6 Accounts;
-- 7 non-Admin with sales, approvals, dispatch and Accounts keys; 8 a second Admin (adds stock, so 1 is not the actor).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('df900000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'adm-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 8) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('df900000-0000-4000-8000-00000000000' || n)::uuid, 'Worker ' || n, 'Test', 'worker.adm' || n
from generate_series(1, 8) n;
insert into public.app_user_roles(user_id, role_id)
select ('df900000-0000-4000-8000-00000000000' || n)::uuid, r.id from public.app_roles r, unnest(array[1, 8]) n where r.is_admin;
insert into public.app_user_access(user_id, access_key)
select ('df900000-0000-4000-8000-00000000000' || u)::uuid, k from (values
  (2, 'sales_orders.list'), (2, 'sales_orders.edit'), (2, 'sales_orders.submit'),
  (3, 'approvals.pending'), (3, 'approvals.approved'), (3, 'approvals.decide'),
  (4, 'dispatch.ready'), (4, 'dispatch.dispatched'), (4, 'dispatch.create'), (4, 'dispatch.post'),
  (5, 'pipe_making.inventory'), (5, 'short_orders.list'),
  (6, 'accounts.to_invoice'), (6, 'accounts.invoices'), (6, 'accounts.issue'),
  (7, 'sales_orders.list'), (7, 'sales_orders.edit'), (7, 'sales_orders.submit'), (7, 'sales_orders.dispatch_alerts'),
  (7, 'approvals.pending'), (7, 'approvals.decide'), (7, 'dispatch.ready'), (7, 'dispatch.dispatched'), (7, 'dispatch.create'),
  (7, 'dispatch.post'), (7, 'accounts.to_invoice'), (7, 'accounts.invoices'), (7, 'accounts.issue')) a(u, k);

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'df900000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold() returns uuid language sql security definer
as $$ select id from public.pipe_molds where code = 'AD-A' $$;
create function pg_temp.gauge() returns uuid language sql security definer
as $$ select id from public.pipe_gauges where name = 'AD 16 G' $$;
create function pg_temp.so(p_code text) returns uuid language sql security definer
as $$ select id from public.sales_orders where code = p_code $$;
create function pg_temp.new_order(p_pipes integer) returns uuid language sql
as $$ select (public.save_order(null, (select (c->>'id')::uuid from jsonb_array_elements(public.sales_order_options()->'customers') c
  where c->>'name' = 'Customer A'), current_date + 5, null, false,
  jsonb_build_array(jsonb_build_object('mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge(), 'pipes', p_pipes)))->>'id')::uuid $$;
create function pg_temp.d(p_n integer) returns uuid language sql
as $$ select ('df900000-0000-4000-8000-0000000000d' || p_n)::uuid $$;
create function pg_temp.photo(p_n integer, p_side text) returns text language sql
as $$ select pg_temp.d(p_n)::text || '/' || p_side || '-3333333' || p_n || '-3333-4333-8333-333333333333.jpg' $$;
create function pg_temp.dl(p_order text, p_pipes integer) returns jsonb language sql security definer
as $$ select jsonb_build_array(jsonb_build_object('line_id', l.id, 'pipes', p_pipes, 'weight_kg', '500')) from public.sales_order_lines l
  where l.order_id = pg_temp.so(p_order) $$;
create function pg_temp.post(p_n integer, p_order text, p_pipes integer, p_take text[]) returns jsonb language sql
as $$ select public.post_dispatch(pg_temp.d(p_n), pg_temp.so(p_order), public.pipe_factory_date(), 'TRK-301', 'Driver A', '500',
  pg_temp.photo(p_n, 'front'), pg_temp.photo(p_n, 'back'), pg_temp.dl(p_order, p_pipes),
  (select coalesce(array_agg(pg_temp.so(t)), '{}') from unnest(p_take) t)) $$;
-- Rows of one kind for one user, not cleared.
create function pg_temp.got(p_user integer, p_kind text) returns integer language sql security definer
as $$ select count(*)::integer from public.notifications where user_id = ('df900000-0000-4000-8000-00000000000' || p_user)::uuid and kind = p_kind $$;
-- Keeps Admin 1's rows per kind for this step, then clears every message.
create temp table seen(step integer, kind text, n integer);
create function pg_temp.step(p_step integer) returns void language plpgsql security definer
as $$
begin
  insert into pg_temp.seen select p_step, kind, count(*) from public.notifications
  where user_id = 'df900000-0000-4000-8000-000000000001' group by kind;
  delete from public.notifications;
end;
$$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(), pg_temp.gauge(), pg_temp.so(text), pg_temp.new_order(integer),
  pg_temp.d(integer), pg_temp.photo(integer, text), pg_temp.dl(text, integer), pg_temp.post(integer, text, integer, text[]),
  pg_temp.got(integer, text), pg_temp.step(integer) to authenticated;

reset role;
insert into storage.objects(bucket_id, name) select 'dispatch-photos', pg_temp.photo(n, s) from generate_series(1, 4) n, unnest(array['front', 'back']) s;
set local role authenticated;

-- Setup (Admin 8): Customer A; mold AD-A with gauge AD 16 G priced; 50 pipes in stock.
select pg_temp.as_user(8);
do $$
declare v_m uuid;
begin
  perform public.save_customer(null, 'Customer A', 'City A', 'Plot 1, Area A', '0000-000 0000', true);
  v_m := public.save_pipe_mold(null, 'AD-A', 25, 6096, 200, true);
  perform public.save_pipe_gauge(null, v_m, 'AD 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_price(null, v_m, pg_temp.gauge(), 4600, current_date - 10, true);
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '50', 'weight_kg', '950',
    'mold_id', v_m, 'gauge_id', pg_temp.gauge())), gen_random_uuid());
end;
$$;
select pg_temp.step(0);

-- Guard: every kind, each done by someone other than Admin 1.
select pg_temp.as_user(2);
select pg_temp.new_order(60);
select public.submit_order(pg_temp.so('SO-0001'), 5);
select pg_temp.step(1);                                                    -- order_submitted
select pg_temp.as_user(3);
select public.send_back_order(pg_temp.so('SO-0001'), 'Rate too low');
select pg_temp.step(2);                                                    -- order_sent_back
select pg_temp.as_user(2);
select public.submit_order(pg_temp.so('SO-0001'), 5);
select pg_temp.step(3);                                                    -- order_resubmitted
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0001'));
select pg_temp.step(4);                                                    -- order_approved, dispatch_ready, short_order_new
select pg_temp.as_user(2);
select public.submit_order(pg_temp.new_order(5), 0);
select pg_temp.as_user(3);
select public.reject_order(pg_temp.so('SO-0002'), 'Duplicate order');
select pg_temp.step(5);                                                    -- order_rejected
select pg_temp.as_user(8);
select public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '10', 'weight_kg', '190',
  'mold_id', pg_temp.mold(), 'gauge_id', pg_temp.gauge())), gen_random_uuid());
select pg_temp.step(6);                                                    -- short_order_filled
select pg_temp.as_user(4);
select pg_temp.post(1, 'SO-0001', 20, '{}');
select pg_temp.step(7);                                                    -- order_dispatched (Sales and Accounts copies)
select pg_temp.as_user(6);
select public.issue_invoice(pg_temp.d(1));
select pg_temp.step(8);                                                    -- invoice_issued
select pg_temp.as_user(2);
select public.submit_order(pg_temp.new_order(5), 0);
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0003'));
select pg_temp.step(9);
select pg_temp.as_user(4);
select pg_temp.post(2, 'SO-0003', 5, '{SO-0001}');
select pg_temp.step(10);                                                   -- pipes_taken
select pg_temp.as_user(3);
select public.close_order_short(pg_temp.so('SO-0001'), 'Customer cancelled the rest');
select pg_temp.step(11);                                                   -- order_closed_short

-- 1–2
reset role;
select is(array(select m[1] from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
    where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass
  except select kind from pg_temp.seen order by 1), '{}'::text[],
  'every notification kind reaches an Admin who did not act (DR-21 guard)');
select is((select string_agg(step || ':' || kind || ':' || n, ' ') from pg_temp.seen where n <> 1), null,
  'an Admin gets one copy per event, never also the second audience''s copy');
set local role authenticated;

-- 3–6: an Admin who acts is told too (owner: "Yes, alert me too").
select pg_temp.as_user(1);
select public.submit_order(pg_temp.new_order(4), 0);
select is(pg_temp.got(1, 'order_submitted'), 1, 'an Admin who submits an order gets order_submitted');
select pg_temp.step(12);
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0004'));
select is(pg_temp.got(1, 'order_approved') || ':' || pg_temp.got(1, 'dispatch_ready'), '1:1',
  'an Admin''s own order: order_approved and dispatch_ready once each');
select pg_temp.step(13);
select pg_temp.as_user(1);
select pg_temp.post(3, 'SO-0004', 4, '{}');
reset role;
select is((select string_agg(params->>'to', ' ') from public.notifications where kind = 'order_dispatched'
  and user_id = 'df900000-0000-4000-8000-000000000001'), 'owner', 'an Admin who posts a dispatch gets order_dispatched once');
set local role authenticated;
select pg_temp.step(14);
select public.issue_invoice(pg_temp.d(3));
select is(pg_temp.got(1, 'invoice_issued'), 1, 'an Admin who issues an invoice gets invoice_issued');
select pg_temp.step(15);

-- 7–9: a non-Admin who acts is still never told; Admin 1 is.
select pg_temp.as_user(7);
select public.submit_order(pg_temp.new_order(3), 0);
select is(pg_temp.got(7, 'order_submitted') || ':' || pg_temp.got(1, 'order_submitted'), '0:1',
  'a non-Admin approver who submits gets no order_submitted; the Admin does');
select pg_temp.step(16);
select pg_temp.as_user(3);
select public.approve_order(pg_temp.so('SO-0005'));
select pg_temp.step(17);
select pg_temp.as_user(7);
select pg_temp.post(4, 'SO-0005', 3, '{}');
select is(pg_temp.got(7, 'order_dispatched') || ':' || pg_temp.got(1, 'order_dispatched'), '0:1',
  'a non-Admin salesperson who posts gets no order_dispatched; the Admin does');
select pg_temp.step(18);
select public.issue_invoice(pg_temp.d(4));
select is(pg_temp.got(7, 'invoice_issued') || ':' || pg_temp.got(1, 'invoice_issued'), '0:1',
  'a non-Admin salesperson who issues the invoice gets no invoice_issued; the Admin does');

select * from finish();
rollback;
