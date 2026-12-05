begin;

-- Cold rolling weight at Finish and rolling waste (PROP-025, ROL-001; docs/28 FR-ROL-006, 008, 013, 018).
select plan(22);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('d1100000-0000-4000-8000-000000000001','authenticated','authenticated','rolling-weight@example.test','',now())
on conflict(id) do nothing;
-- Access (PROP-015): the test user is an admin, so every save is allowed.
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Test', 'User', 't' || substr(md5(id::text), 1, 12) from auth.users u
where not exists(select 1 from public.app_users a where a.user_id = u.id);
insert into public.app_user_roles(user_id, role_id)
select a.user_id, r.id from public.app_users a join public.app_roles r on r.is_admin
where not exists(select 1 from public.app_user_roles x where x.user_id = a.user_id);
select set_config('request.jwt.claim.sub','d1100000-0000-4000-8000-000000000001',true);

create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.run(p_code text) returns uuid language sql
as $$ select id from public.rolling_runs where child_id = pg_temp.child(p_code) $$;
grant execute on function pg_temp.child(text), pg_temp.run(text) to authenticated;
set local role authenticated;

-- Setup: RW-C1 and RW-C2 washed to 3931 kg and on the mill.
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d2100000-0000-4000-8000-000000000001','RW-PARENT',2.5,1250,7980,date '2026-12-05',auth.uid());
do $$
declare v_code text; v_n integer := 0;
begin
  perform public.post_receiving_draft('d2100000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children(date '2026-12-05','RW-SLIT',
    (select id from public.parent_coils where coil_code='RW-PARENT'),
    '[{"child_type":"coil","child_code":"RW-C1","width_mm":620,"weight_kg":3950},
      {"child_type":"coil","child_code":"RW-C2","width_mm":620,"weight_kg":3950},
      {"child_type":"waste","child_code":"RW-W1","width_mm":10,"weight_kg":80}]'::jsonb,
    null,'d3100000-0000-4000-8000-000000000001');
  foreach v_code in array array['RW-C1','RW-C2'] loop
    v_n := v_n + 1;
    perform public.start_washing(array[pg_temp.child(v_code)], now() - interval '4 hours','WSH-'||v_code,null,
      ('d4100000-0000-4000-8000-00000000000'||v_n)::uuid);
    perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-'||v_code),
      jsonb_build_array(jsonb_build_object('child_id',pg_temp.child(v_code),'out_at',now() - interval '3 hours','weight_after_kg','3931')),
      ('d5100000-0000-4000-8000-00000000000'||v_n)::uuid);
    perform public.start_rolling(pg_temp.child(v_code), now() - interval '2 hours','RW-REF-'||v_n,null,
      ('d6100000-0000-4000-8000-00000000000'||v_n)::uuid);
  end loop;
end
$$;

-- 1-4: the weight is required, above 0, at most 3 decimals, and not more than the weight in (FR-ROL-006).
select throws_ok($$ select public.finish_rolling(pg_temp.run('RW-C1'), now(), 1.52, 620, null, gen_random_uuid()) $$,
  'P0001','Enter actual weight','a finish without a weight is refused');
select throws_ok($$ select public.finish_rolling(pg_temp.run('RW-C1'), now(), 1.52, 620, 0, gen_random_uuid()) $$,
  'P0001','Actual weight must be a number above 0 with at most 3 decimals','a weight of 0 is refused');
select throws_ok($$ select public.finish_rolling(pg_temp.run('RW-C1'), now(), 1.52, 620, 3878.0005, gen_random_uuid()) $$,
  'P0001','Actual weight must be a number above 0 with at most 3 decimals','more than 3 decimals is refused');
select throws_ok($$ select public.finish_rolling(pg_temp.run('RW-C1'), now(), 1.52, 620, 3931.001, gen_random_uuid()) $$,
  'P0001','Weight can''t be more than 3931 kg','a weight above the weight in is refused');

-- 5-8: finish stores weight in, weight out and waste; the movement carries the weight after rolling (FR-ROL-008, 018).
select lives_ok($$ select public.finish_rolling(pg_temp.run('RW-C1'), now() - interval '10 minutes', 1.52, 620, 3878,
  'd7100000-0000-4000-8000-000000000001') $$, 'a rolling is finished with its actual weight');
select is((select (weight_in_kg, weight_out_kg, waste_kg)::text from public.rolling_runs where id = pg_temp.run('RW-C1')),
  '(3931.000,3878.000,53.000)', 'weight in (after washing), weight after rolling and the waste are stored');
select is((select quantity_kg from public.coil_movements where movement_type='rolling' and rolling_run_id = pg_temp.run('RW-C1')),
  3878.000::numeric, 'the rolling movement carries the weight after rolling');
select lives_ok($$ select public.finish_rolling(pg_temp.run('RW-C2'), now() - interval '10 minutes', 1.52, 620, 3931,
  gen_random_uuid()) $$, 'a weight equal to the weight in is allowed (no waste)');

-- 9-12: the waste can't be edited; a finished row needs its weights; an open row has none.
reset role;
select throws_ok($$ update public.rolling_runs set waste_kg = 0 where id = pg_temp.run('RW-C1') $$,
  'P0001','A finished rolling cannot be changed','the waste is never edited');
select throws_ok($$ update public.rolling_runs set weight_out_kg = 3900 where id = pg_temp.run('RW-C1') $$,
  'P0001','A finished rolling cannot be changed','the weight after rolling is never edited');
select throws_ok($$ insert into public.rolling_runs(child_id,thickness_in_mm,width_in_mm,actual_thickness_mm,width_out_mm,status,started_at,
    finished_at,started_by,finished_by,idempotency_key,finish_idempotency_key)
  values(pg_temp.child('RW-W1'),2.5,620,1.5,620,'finished',now(),now(),auth.uid(),auth.uid(),gen_random_uuid(),gen_random_uuid()) $$,
  '23514',null,'a finished rolling without weights is refused');
select throws_ok($$ insert into public.rolling_runs(child_id,thickness_in_mm,width_in_mm,status,started_at,started_by,idempotency_key,weight_in_kg)
  values(pg_temp.child('RW-W1'),2.5,620,'rolling',now(),auth.uid(),gen_random_uuid(),100) $$,
  '23514',null,'a rolling still on the mill has no weights');
set local role authenticated;

-- 13-15: Small slitting starts from the weight after rolling (FR-ROL-008).
select throws_ok($$ select public.add_small_slitting_outputs(current_date, null, pg_temp.child('RW-C1'),
  '[{"output_type":"strip","code":"RW-C1-1","width_mm":300,"weight_kg":1950,"weight_source":"typed"},
    {"output_type":"strip","code":"RW-C1-2","width_mm":300,"weight_kg":1950,"weight_source":"typed"}]'::jsonb, null, gen_random_uuid()) $$,
  'P0001', null, 'strips heavier than the weight after rolling are refused (3900 > 3878, though below 3931)');
select lives_ok($$ select public.add_small_slitting_outputs(current_date, null, pg_temp.child('RW-C1'),
  '[{"output_type":"strip","code":"RW-C1-1","width_mm":300,"weight_kg":1939,"weight_source":"typed"},
    {"output_type":"strip","code":"RW-C1-2","width_mm":300,"weight_kg":1939,"weight_source":"typed"}]'::jsonb, null, gen_random_uuid()) $$,
  'strips that add up to the weight after rolling are saved');
select is((select weight_in_kg from public.small_slitting_operations where child_id = pg_temp.child('RW-C1')), 3878.000::numeric,
  'the Small slitting weight in is the weight after rolling');

-- 16-17: an opening rolled coil has its typed weight in and out, no waste (docs/39).
select is(public.open_stock_save('rolled', jsonb_build_array(jsonb_build_object('code','RW-OPEN','thickness_mm','2.5','width_mm','600',
  'weight_kg','3000')), gen_random_uuid())->>'count', '1', 'an opening rolled coil is saved');
select is((select (weight_in_kg, weight_out_kg, waste_kg)::text from public.rolling_runs where child_id = pg_temp.child('RW-OPEN')),
  '(3000.000,3000.000,0.000)', '… with its weight in and out and no waste');

-- 18-22: backfill (owner 6 Dec): rollings finished before PROP-025 get the weight after washing in and out, no waste.
reset role;
alter table public.rolling_runs drop constraint rolling_runs_weight;
alter table public.rolling_runs disable trigger rolling_runs_immutable;
update public.rolling_runs set weight_in_kg = null, weight_out_kg = null, waste_kg = null
  where child_id in (pg_temp.child('RW-C2'), pg_temp.child('RW-OPEN'));
-- The migration fills before the guard covers the weights (section 3); the trigger stays off here to match.
select lives_ok($$ select private.fill_rolling_weights() $$, 'finished rollings with no weight are filled');
select is((select (weight_in_kg, weight_out_kg, waste_kg)::text from public.rolling_runs where child_id = pg_temp.child('RW-C2')),
  '(3931.000,3931.000,0.000)', 'a washed coil gets its weight after washing in and out, no waste');
select is((select (weight_in_kg, weight_out_kg, waste_kg)::text from public.rolling_runs where child_id = pg_temp.child('RW-OPEN')),
  '(3000.000,3000.000,0.000)', 'an opening rolled coil gets its typed weight in and out, no waste');
select lives_ok($$ select private.fill_rolling_weights() $$, 'nothing to fill: no change, no error');
insert into public.rolling_runs(child_id,thickness_in_mm,width_in_mm,actual_thickness_mm,width_out_mm,status,started_at,
  finished_at,started_by,finished_by,idempotency_key,finish_idempotency_key)
values(pg_temp.child('RW-W1'),2.5,620,1.5,620,'finished',now(),now(),auth.uid(),auth.uid(),gen_random_uuid(),gen_random_uuid());
select throws_ok($$ select private.fill_rolling_weights() $$, 'P0001',
  'Finished rollings with no weight after washing, fill them first: RW-W1', 'a finished rolling with no wash weight stops it, naming the coil');
alter table public.rolling_runs enable trigger rolling_runs_immutable;

select * from finish();
rollback;
