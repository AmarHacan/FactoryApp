begin;

-- Opening stock, part 2: slit coils at five stages (PROP-016 part 2; docs/39 FR-OPN-003–005, 011, Data).
-- Each stage's item goes through its next normal step: Start washing, Weigh out, Start rolling, Finish rolling,
-- Small slitting.
select plan(19);

-- User 1 has the Admin role.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d4000000-0000-4000-8000-000000000001','authenticated','authenticated','open2-admin@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d4000000-0000-4000-8000-000000000001','Open','Admin','open2_admin');
insert into public.app_user_roles(user_id, role_id)
select 'd4000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;

create function pg_temp.line(p_code text) returns jsonb language sql
as $$ select jsonb_build_array(jsonb_build_object('code', p_code, 'thickness_mm', '2.5', 'width_mm', '600', 'weight_kg', '3000')) $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
grant execute on function pg_temp.line(text), pg_temp.child(text) to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd4000000-0000-4000-8000-000000000001', true);

-- 1-4: Slit, not washed: a slit coil with no operation, its own thickness, and an opening ledger row.
select is(public.open_stock_save('slit', pg_temp.line('OP2-SLIT'), gen_random_uuid())->>'count', '1', 'slit coils are saved');
select is((select (is_opening, operation_id is null, thickness_mm, width_mm, weight_kg, status)::text from public.big_slitting_children
  where child_code = 'OP2-SLIT'), '(t,t,2.500,600.000,3000.000,available)', '… as an opening slit coil with its own thickness');
select is((select count(*)::integer from public.coil_movements where movement_type = 'opening' and child_id = pg_temp.child('OP2-SLIT')), 1,
  '… with one opening ledger row');
select lives_ok($$ select public.start_washing(array[pg_temp.child('OP2-SLIT')], now(), null, null, gen_random_uuid()) $$,
  'an opening slit coil starts washing normally');

-- 5-7: In the tank now: an opening wash in progress; Weigh out finishes it (FR-OPN-005).
select is(public.open_stock_save('in_tank', pg_temp.line('OP2-TANK'), gen_random_uuid())->>'count', '1', 'coils in the tank are saved');
select is((select (r.is_opening, r.status, c.weight_before_kg, c.out_at is null)::text from public.washing_run_coils c
  join public.washing_runs r on r.id = c.run_id where c.child_id = pg_temp.child('OP2-TANK')), '(t,in_washing,3000.000,t)',
  '… in an opening wash, weight before = the entered weight');
select lives_ok($$ select public.save_washing_weights((select run_id from public.washing_run_coils where child_id = pg_temp.child('OP2-TANK')),
  jsonb_build_array(jsonb_build_object('child_id', pg_temp.child('OP2-TANK'), 'out_at', now(), 'weight_after_kg', '2990')), gen_random_uuid()) $$,
  'Weigh out finishes it normally');

-- 8-10: Washed, not rolled: a finished wash; Start rolling takes the coil's own thickness.
select is(public.open_stock_save('washed', pg_temp.line('OP2-WASH'), gen_random_uuid())->>'count', '1', 'washed coils are saved');
select lives_ok($$ select public.start_rolling(pg_temp.child('OP2-WASH'), now(), null, null, gen_random_uuid()) $$,
  'an opening washed coil starts rolling');
select is((select (thickness_in_mm, width_in_mm)::text from public.rolling_runs where child_id = pg_temp.child('OP2-WASH')), '(2.500,600.000)',
  '… with its own thickness and width as the thickness and width in');

-- 11-13: On the mill now: an opening rolling in progress; Finish rolling finishes it (FR-OPN-005).
select is(public.open_stock_save('on_mill', pg_temp.line('OP2-MILL'), gen_random_uuid())->>'count', '1', 'coils on the mill are saved');
select is((select (r.is_opening, r.status, r.thickness_in_mm, w.weight_after_kg)::text from public.rolling_runs r
  join public.washing_run_coils w on w.child_id = r.child_id where r.child_id = pg_temp.child('OP2-MILL')), '(t,rolling,2.500,3000.000)',
  '… in an opening rolling; weight after wash = the entered "Before rolling"');
select lives_ok($$ select public.finish_rolling((select id from public.rolling_runs where child_id = pg_temp.child('OP2-MILL')), now(), 2.0, 600, 3000,
  gen_random_uuid()) $$, 'Finish rolling finishes it normally');

-- 14-16: Rolled, not small slit: a finished rolling with actual thickness = thickness in; Small slitting uses it.
select is(public.open_stock_save('rolled', pg_temp.line('OP2-ROLL'), gen_random_uuid())->>'count', '1', 'rolled coils are saved');
select is((select (is_opening, status, thickness_in_mm, actual_thickness_mm, width_out_mm)::text from public.rolling_runs
  where child_id = pg_temp.child('OP2-ROLL')), '(t,finished,2.500,2.500,600.000)', '… in a finished opening rolling');
select lives_ok($$ select public.add_small_slitting_outputs(current_date, null, pg_temp.child('OP2-ROLL'),
  '[{"output_type":"strip","code":"OP2-ROLL-1","width_mm":300,"weight_kg":1500,"weight_source":"typed"},
    {"output_type":"strip","code":"OP2-ROLL-2","width_mm":300,"weight_kg":1500,"weight_source":"typed"}]'::jsonb,
  null, gen_random_uuid()) $$, 'Small slitting slits an opening rolled coil');

-- 17-19: the register, IDs, and the stages still to come.
select is((select count(*)::integer from public.opening_stock_items where code like 'OP2-%' and child_id is not null), 5,
  'every item is in the register with its slit coil');
select is(public.open_stock_save('washed', pg_temp.line('op2-slit '), gen_random_uuid())->'errors'->0->>'message', 'Already used. Check the tag.',
  'an ID already used by a slit coil is refused (case and spaces ignored)');
select throws_ok($$ select public.open_stock_save('nope', pg_temp.line('OP2-STRIP'), gen_random_uuid()) $$,
  'P0001', 'This stage isn''t in the app yet', 'an unknown stage is refused (bundles came with part 4)');

select * from finish();
rollback;
