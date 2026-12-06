begin;

-- Sales part 1: Customers, Prices and the tax rate (PROP-028, SAL-001; docs/41 FR-SAL-003 to FR-SAL-008, FR-SAL-024).
select plan(34);

-- Users: 1 has the Admin role; 2 has the Customers and Prices lists only; 3 has no Sales key.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d8100000-0000-4000-8000-000000000001','authenticated','authenticated','sal-admin@example.test','',now(),'{}'),
  ('d8100000-0000-4000-8000-000000000002','authenticated','authenticated','sal-viewer@example.test','',now(),'{}'),
  ('d8100000-0000-4000-8000-000000000003','authenticated','authenticated','sal-none@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d8100000-0000-4000-8000-000000000001','Sal','Admin','sal_admin'),
  ('d8100000-0000-4000-8000-000000000002','Sal','Viewer','sal_viewer'),
  ('d8100000-0000-4000-8000-000000000003','Sal','None','sal_none');
insert into public.app_user_roles(user_id, role_id)
select 'd8100000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d8100000-0000-4000-8000-000000000002','customers.list'), ('d8100000-0000-4000-8000-000000000002','prices.list'),
  ('d8100000-0000-4000-8000-000000000003','molds.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd8100000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold(p_code text) returns uuid language sql
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_mold text, p_name text) returns uuid language sql
as $$ select g.id from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id where m.code = p_mold and g.name = p_name $$;
create function pg_temp.price(p_mold text, p_name text, p_from date) returns uuid language sql
as $$ select id from public.list_pipe_prices() where gauge_id = pg_temp.gauge(p_mold, p_name) and effective_from = p_from limit 1 $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(text), pg_temp.gauge(text, text), pg_temp.price(text, text, date) to authenticated;

set local role authenticated;

-- 1-4: the keys are in the catalog; nobody without them reads or saves (FR-SAL-008, FR-SAL-024).
select is((select count(*)::int from public.app_access_catalog
  where key in ('customers.list','customers.edit','prices.list','prices.edit') and is_active), 4, 'the four Sales keys are active');
select pg_temp.as_user(3);
select throws_ok($$ select * from public.list_customers() $$, '42501', null, 'no Customers key: the list is refused');
select throws_ok($$ select * from public.list_pipe_prices() $$, '42501', null, 'no Prices key: prices are refused');
select throws_ok($$ select public.sales_tax_rate() $$, '42501', null, 'no Prices key: the tax rate is refused');

-- 5-10: the tables are closed to clients; list keys read but never save.
select throws_ok($$ select * from public.customers $$, '42501', null, 'customers can''t be read directly');
select throws_ok($$ select * from public.pipe_prices $$, '42501', null, 'prices can''t be read directly');
select pg_temp.as_user(2);
select lives_ok($$ select * from public.list_customers() $$, 'Customers list key: the list opens');
select throws_ok($$ select public.save_customer(null, 'Al-Madina Traders', 'Lahore', null, '0305-555 0123', true) $$, '42501', null,
  'without Add / edit customers a customer is not saved');
select throws_ok($$ select public.save_pipe_price(null, pg_temp.mold('SP-A'), pg_temp.gauge('SP-A','G1'), 4280, date '2026-12-01', true) $$,
  '42501', null, 'without Add / edit prices a price is not saved');
select throws_ok($$ select public.save_tax_rate(17) $$, '42501', null, 'without Add / edit prices the tax rate is not saved');

-- 11-18: customers (FR-SAL-004): codes issued once in order; rules; edit keeps the code; inactive, never deleted.
select pg_temp.as_user(1);
select is(public.save_customer(null, ' Al-Madina Traders ', 'Lahore', 'Sector 12, Ring Road', '0305-555 0123', true)->>'code', 'CUST-0001',
  'the first customer gets CUST-0001');
select is(public.save_customer(null, 'New Punjab Steel', 'Faisalabad', '', '0301-222 8899', true)->>'code', 'CUST-0002',
  'the next one gets CUST-0002');
select is((select (name, address)::text from public.list_customers() where code = 'CUST-0002'), '("New Punjab Steel",)',
  'names are trimmed and an empty address is saved as none');
select throws_ok($$ select public.save_customer(null, '  ', 'Lahore', null, '0300', true) $$, 'P0001', 'Enter the name', 'the name is required');
select throws_ok($$ select public.save_customer(null, 'X', 'Lahore', null, 'call me', true) $$, 'P0001',
  'Phone number: up to 20 digits, spaces and + - ( )', 'a phone number is digits, spaces and + - ( )');
select is(public.save_customer((select id from public.list_customers() where code = 'CUST-0001'), 'Al-Madina Traders', 'Lahore', null,
  '0305-555 0123', false)->>'code', 'CUST-0001', 'an edit keeps the code');
select is((select is_active from public.list_customers() where code = 'CUST-0001'), false, 'a customer is made inactive');
select is(public.save_customer(null, 'Hassan Pipe House', 'Multan', null, '0333-777 1100', true)->>'code', 'CUST-0003',
  'a number is never reused');

-- Setup: molds SP-A (gauges G1, G2) and SP-B (gauge G1).
select lives_ok($$
  select public.save_pipe_mold(null, 'SP-A', 25, 6096, 80, true);
  select public.save_pipe_mold(null, 'SP-B', 50, 6096, 160, true);
  select public.save_pipe_gauge(null, pg_temp.mold('SP-A'), 'G1', 1.4, 1.6, null, null, null, true);
  select public.save_pipe_gauge(null, pg_temp.mold('SP-A'), 'G2', 1.7, 1.9, null, null, null, true);
  select public.save_pipe_gauge(null, pg_temp.mold('SP-B'), 'G1', 1.4, 1.6, null, null, null, true);
$$, 'setup: molds and gauges');

-- 20-30: prices (FR-SAL-005, 006).
select lives_ok($$ select public.save_pipe_price(null, pg_temp.mold('SP-A'), pg_temp.gauge('SP-A','G1'), 4280, date '2026-12-01', true) $$,
  'a price per length is saved');
select throws_ok($$ select public.save_pipe_price(null, pg_temp.mold('SP-A'), pg_temp.gauge('SP-B','G1'), 4280, date '2026-12-01', true) $$,
  'P0001', 'Choose a gauge of SP-A', 'the gauge must be one of the pipe size''s gauges');
select throws_ok($$ select public.save_pipe_price(null, pg_temp.mold('SP-A'), pg_temp.gauge('SP-A','G2'), 4280.005, date '2026-12-01', true) $$,
  'P0001', 'Rate per length allows at most 2 decimals', 'a rate has at most 2 decimals');
select lives_ok($$ select public.save_pipe_price(null, pg_temp.mold('SP-A'), pg_temp.gauge('SP-A','G1'), 4600, date '2026-12-05', true) $$,
  'a second price for the same size and gauge is saved');
select is((select (is_active, replaced_from)::text from public.list_pipe_prices() where id = pg_temp.price('SP-A','G1', date '2026-12-01')),
  '(f,2026-12-05)', 'it closes the first price from its start date');
select is((select rate_per_length from public.list_pipe_prices() where gauge_id = pg_temp.gauge('SP-A','G1') and is_active), 4600.00::numeric,
  'one active price per size and gauge: the new one');
select throws_ok($$ select public.save_pipe_price(null, pg_temp.mold('SP-A'), pg_temp.gauge('SP-A','G1'), 4700, date '2026-12-04', true) $$,
  'P0001', 'Starts from can''t be before 5 Dec 2026, when the current price starts.', 'a new price can''t start before the current one');
select throws_ok($$ select public.save_pipe_price(pg_temp.price('SP-A','G1', date '2026-12-01'), pg_temp.mold('SP-A'), pg_temp.gauge('SP-A','G1'),
  4280, date '2026-12-01', true) $$, 'P0001', 'A replaced price can''t be turned back on. Add a new price.', 'a replaced price stays old');
select lives_ok($$ select public.save_pipe_price(pg_temp.price('SP-A','G1', date '2026-12-05'), pg_temp.mold('SP-A'), pg_temp.gauge('SP-A','G1'),
  4600, date '2026-12-05', false) $$, 'the active price is switched off');
select is((select count(*)::int from public.list_pipe_prices() where gauge_id = pg_temp.gauge('SP-A','G1')), 2,
  'switching off changes the price itself, no new row');
select throws_ok($$ select public.save_pipe_price(pg_temp.price('SP-A','G1', date '2026-12-05'), pg_temp.mold('SP-B'), pg_temp.gauge('SP-B','G1'),
  4600, date '2026-12-05', true) $$, 'P0001', 'A price''s pipe size and gauge can''t change. Add a new price instead.', 'a price keeps its size');

-- 31-32: tax rate (FR-SAL-007).
select is(public.save_tax_rate(17.5), 17.5::numeric, 'the tax rate is saved');
select throws_ok($$ select public.save_tax_rate(101) $$, 'P0001', 'Tax rate must be 0 to 100%', 'the tax rate is 0 to 100%');

-- 33-34: only the functions change Sales records; nothing is deleted.
reset role;
select throws_ok($$ update public.customers set name = 'Changed' where code = 'CUST-0002' $$, 'P0001',
  'Sales records change only through their functions', 'a direct change is refused');
select throws_ok($$ delete from public.pipe_prices $$, 'P0001', 'Sales records cannot be deleted', 'a price is never deleted');

select * from finish();
rollback;
