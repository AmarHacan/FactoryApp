begin;

-- Opening stock, part 1: Coils not slit (PROP-016 part 1; docs/39 FR-OPN-001, 004, 008, 012).
select plan(14);

-- Users: 1 has the Admin role; 2 has every receiving and Big Slitting key but is not an admin.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d3000000-0000-4000-8000-000000000001','authenticated','authenticated','open-admin@example.test','',now(),'{}'),
  ('d3000000-0000-4000-8000-000000000002','authenticated','authenticated','open-worker@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d3000000-0000-4000-8000-000000000001','Open','Admin','open_admin'),
  ('d3000000-0000-4000-8000-000000000002','Open','Worker','open_worker');
insert into public.app_user_roles(user_id, role_id)
select 'd3000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key)
select 'd3000000-0000-4000-8000-000000000002', key from public.app_access_catalog where process in ('receiving','big_slitting');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd3000000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.lines(p_n integer) returns jsonb language sql
as $$ select jsonb_agg(jsonb_build_object('code', 'OPN-BULK-' || g, 'thickness_mm', '2.5', 'width_mm', '1250', 'weight_kg', '100'))
  from generate_series(1, p_n) g $$;
grant execute on function pg_temp.as_user(integer), pg_temp.lines(integer) to authenticated;

set local role authenticated;

-- 1: Admin or Enter opening stock (FR-OPN-001; ACC-001 FR-ACC-011 made it a key check).
select pg_temp.as_user(2);
select throws_ok($$ select public.open_stock_save('coils', '[{"code":"OPN-X","thickness_mm":"2.5","width_mm":"1250","weight_kg":"7980"}]', gen_random_uuid()) $$,
  '42501', 'You don''t have access to do this.', 'a user without Enter opening stock can''t enter opening stock');

-- 2-6: two coils in one save; parent coils, ledger rows and the items register.
select pg_temp.as_user(1);
select is(public.open_stock_save('coils',
  '[{"code":" OPN-A ","thickness_mm":"2.5","width_mm":"1250","weight_kg":"7980"},
    {"code":"OPN-B","thickness_mm":2.25,"width_mm":1000,"weight_kg":"6400.5"}]',
  'd3100000-0000-4000-8000-000000000001')->'count', '2'::jsonb, 'two lines save together');
select is((select array_agg((coil_code, thickness_mm, width_mm, original_weight_kg, status, is_opening, source_receiving_draft_id is null)::text order by coil_code)
  from public.parent_coils where coil_code in ('OPN-A','OPN-B')),
  array['(OPN-A,2.500,1250.000,7980.000,available,t,t)','(OPN-B,2.250,1000.000,6400.500,available,t,t)'],
  'each line is an available opening parent coil with no receiving entry (ID trimmed)');
select is((select count(*)::integer from public.coil_movements m join public.parent_coils p on p.id = m.parent_coil_id
  where p.coil_code in ('OPN-A','OPN-B') and m.movement_type = 'opening'), 2, 'one opening ledger row per coil');
select is((select count(*)::integer from public.opening_stock_items where stage = 'coils' and code in ('OPN-A','OPN-B')), 2,
  'both are in the opening stock register');
select is(public.open_stock_save('coils', '[{"code":"OPN-C","thickness_mm":"2","width_mm":"1000","weight_kg":"10"}]',
  'd3100000-0000-4000-8000-000000000001')->'count', '2'::jsonb, 'the same key returns the first save');
select is((select count(*)::integer from public.parent_coils where coil_code = 'OPN-C'), 0, '… and writes nothing again');

-- 8-11: problems come back per line and nothing is written (FR-OPN-008).
select is(public.open_stock_save('coils',
  '[{"code":"opn-a","thickness_mm":"2.5","width_mm":"1250","weight_kg":"10"},
    {"code":"OPN-D","thickness_mm":"2.5","width_mm":"1250","weight_kg":"10"},
    {"code":"opn-d ","thickness_mm":"2.5","width_mm":"1250","weight_kg":"10"}]', gen_random_uuid())->'errors',
  '[{"line":1,"field":"code","message":"Already used. Check the tag."},{"line":3,"field":"code","message":"Already used. Check the tag."}]'::jsonb,
  'an ID already used, or twice in the lines, is refused (case and spaces ignored)');
select is(public.open_stock_save('coils',
  '[{"code":"OPN-E","thickness_mm":"0","width_mm":"12.3456","weight_kg":""}]', gen_random_uuid())->'errors',
  '[{"line":1,"field":"thickness_mm","message":"Enter the thickness in mm (above 0, at most 3 decimals)."},
    {"line":1,"field":"width_mm","message":"Enter the width in mm (above 0, at most 3 decimals)."},
    {"line":1,"field":"weight_kg","message":"Enter the weight in kg (above 0, at most 3 decimals)."}]'::jsonb,
  'sizes and weight must be above 0 with at most 3 decimals');
select is((select count(*)::integer from public.parent_coils where coil_code in ('OPN-D','OPN-E')), 0, 'a save with problems writes nothing');
select throws_ok($$ select public.open_stock_save('coils', pg_temp.lines(51), gen_random_uuid()) $$,
  'P0001', 'At most 50 lines per save', 'more than 50 lines are refused');

-- 12: a stage the app doesn't have is refused (every stage has shipped since part 4).
select throws_ok($$ select public.open_stock_save('nope', '[{"code":"OPN-S","thickness_mm":"1.5","width_mm":"200","weight_kg":"10"}]', gen_random_uuid()) $$,
  'P0001', 'This stage isn''t in the app yet', 'an unknown stage is refused');

-- 13-14: an opening coil goes through Big Slitting like a received one (docs/39 Data).
select lives_ok($$ select public.add_big_slitting_children(current_date, 'OPN-SLIT', (select id from public.parent_coils where coil_code = 'OPN-A'),
  '[{"child_type":"coil","child_code":"OPN-A-A","width_mm":625,"weight_kg":3990},{"child_type":"coil","child_code":"OPN-A-B","width_mm":625,"weight_kg":3990}]'::jsonb,
  null, 'd3200000-0000-4000-8000-000000000001') $$, 'Big Slitting slits an opening coil');
select is((select status from public.parent_coils where coil_code = 'OPN-A'), 'consumed', 'the opening coil is used up like any other');

select * from finish();
rollback;
