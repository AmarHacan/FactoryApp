begin;

-- Opening stock, part 5: see, edit and delete until normal work uses the item (PROP-016 part 5; docs/39 FR-OPN-009,
-- Data "Edit / delete until used").
select plan(30);

-- User 1 has the Admin role; user 2 is signed in without it.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d7000000-0000-4000-8000-000000000001','authenticated','authenticated','open5-admin@example.test','',now(),'{}'),
  ('d7000000-0000-4000-8000-000000000002','authenticated','authenticated','open5-user@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d7000000-0000-4000-8000-000000000001','Open','Admin','open5_admin'),
  ('d7000000-0000-4000-8000-000000000002','Open','User','open5_user');
insert into public.app_user_roles(user_id, role_id)
select 'd7000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;

create function pg_temp.machine(p_name text) returns uuid language sql
as $$ select id from public.pipe_machines where name = p_name $$;
create function pg_temp.item(p_code text) returns uuid language sql
as $$ select id from public.opening_stock_items where code = p_code and deleted_at is null $$;
create function pg_temp.coil(p_code text, p_weight text default '18400') returns jsonb language sql
as $$ select jsonb_build_object('code', p_code, 'thickness_mm', '2', 'width_mm', '1250', 'weight_kg', p_weight) $$;
create function pg_temp.strip(p_code text, p_machine text default null, p_weight text default '420') returns jsonb language sql
as $$ select jsonb_build_object('code', p_code, 'thickness_mm', '1.5', 'width_mm', '200', 'weight_kg', p_weight,
  'machine_id', pg_temp.machine(p_machine)) $$;
grant execute on function pg_temp.machine(text), pg_temp.item(text), pg_temp.coil(text, text), pg_temp.strip(text, text, text)
  to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd7000000-0000-4000-8000-000000000001', true);

-- Machines OP5-A, OP5-B and OP5-C: mold OP5-200 (200 mm strips), gauge 1.2–1.6 mm.
do $$
declare v_mold uuid; v_gauge uuid;
begin
  v_mold := public.save_pipe_mold(null, 'OP5-200', 40, 60, 200, true);
  v_gauge := public.save_pipe_gauge(null, v_mold, 'OP5 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_machine(null, 'OP5-A', null, true);
  perform public.save_pipe_machine(null, 'OP5-B', null, true);
  perform public.save_pipe_machine(null, 'OP5-C', null, true);
  perform public.set_machine_setup(pg_temp.machine('OP5-A'), v_mold, v_gauge);
  perform public.set_machine_setup(pg_temp.machine('OP5-B'), v_mold, v_gauge);
  perform public.set_machine_setup(pg_temp.machine('OP5-C'), v_mold, v_gauge);
end;
$$;

select public.open_stock_save('coils', jsonb_build_array(pg_temp.coil('OP5-C1'), pg_temp.coil('OP5-C2'), pg_temp.coil('OP5-C3')), gen_random_uuid());

-- 1-2: See lists a stage's items, not used yet; only an admin can see.
select is((select count(*)::integer from jsonb_array_elements(public.open_stock_items('coils')) e
  where e->>'code' like 'OP5-%' and not (e->>'in_use')::boolean), 3, 'See lists the stage''s items, none in use');
select set_config('request.jwt.claim.sub', 'd7000000-0000-4000-8000-000000000002', true);
select throws_ok($$ select public.open_stock_items('coils') $$, '42501', 'You don''t have access to do this.', 'a user without the Opening stock view can''t see them (FR-ACC-011)');
select set_config('request.jwt.claim.sub', 'd7000000-0000-4000-8000-000000000001', true);

-- 3-5: Edit a coil: same ID, new weight; the old coil is reversed and the new one is live.
select ok(public.open_stock_update(pg_temp.item('OP5-C1'), pg_temp.coil('OP5-C1', '18500')) ? 'id', 'a coil is changed');
select is((select array_agg(original_weight_kg::text order by is_deleted)::text from public.parent_coils where coil_code = 'OP5-C1'),
  '{18500.000,18400.000}', '… one live coil with the new weight, the old one deleted');
select is((select count(*)::integer from public.coil_movements m join public.parent_coils p on p.id = m.parent_coil_id
  where p.coil_code = 'OP5-C1' and m.movement_type = 'opening_reversal' and m.quantity_kg = 18400), 1,
  '… and the old weight reversed in the ledger');

-- 6-7: problems come back per field and nothing changes.
select is(public.open_stock_update(pg_temp.item('OP5-C1'), pg_temp.coil('op5-c2 '))->'errors'->0,
  '{"line": 1, "field": "code", "message": "Already used. Check the tag."}'::jsonb, 'an ID used elsewhere is refused');
select is((select (code, weight_kg)::text from public.opening_stock_items where id = pg_temp.item('OP5-C1')), '(OP5-C1,18500.000)',
  '… and the item is unchanged');

-- 8-9: Delete frees the ID.
select lives_ok($$ select public.open_stock_delete(pg_temp.item('OP5-C2'), 'Entered twice') $$, 'a coil is deleted');
select is(public.open_stock_save('coils', jsonb_build_array(pg_temp.coil('OP5-C2')), gen_random_uuid())->>'count', '1',
  '… and its ID can be entered again');

-- 10-12: once normal work uses an item it is locked.
reset role;
update public.parent_coils set status = 'reserved' where coil_code = 'OP5-C3' and not is_deleted;
set local role authenticated;
select is((select (e->>'in_use')::boolean from jsonb_array_elements(public.open_stock_items('coils')) e where e->>'code' = 'OP5-C3'), true,
  'See marks an item normal work has used');
select throws_ok($$ select public.open_stock_update(pg_temp.item('OP5-C3'), pg_temp.coil('OP5-C3', '1')) $$,
  'P0001', 'OP5-C3 is already in use and can''t be changed here.', 'an item in use can''t be changed');
select throws_ok($$ select public.open_stock_delete(pg_temp.item('OP5-C3'), 'Entered twice') $$,
  'DEL01', 'In use: OP5-C3 has been slit. Delete its slitting first in Big slitting › Inventory.', '… nor deleted (PROP-038: with what uses it)');

-- 13-14: an item in the tank: deleting it removes its opening wash.
select public.open_stock_save('in_tank', '[{"code":"OP5-T1","thickness_mm":"2","width_mm":"400","weight_kg":"5000"}]', gen_random_uuid());
select lives_ok($$ select public.open_stock_delete(pg_temp.item('OP5-T1'), 'Entered twice') $$, 'a coil in the tank is deleted');
select is((select count(*)::integer from public.washing_run_coils w join public.big_slitting_children c on c.id = w.child_id
  where c.child_code = 'OP5-T1'), 0, '… and its opening wash is gone');

-- 15-18: a strip: loading it locks it; a deleted strip leaves the lists.
select public.open_stock_save('strips', jsonb_build_array(pg_temp.strip('OP5-S1'), pg_temp.strip('OP5-S2')), gen_random_uuid());
select lives_ok($$ select public.open_stock_delete(pg_temp.item('OP5-S1'), 'Entered twice') $$, 'a strip is deleted');
select is((select count(*)::integer from public.small_slitting_outputs where code = 'OP5-S1'), 0,
  '… and no list reads it any more');
select lives_ok($$ select public.load_pipe_strip((select strip_id from public.opening_stock_items where id = pg_temp.item('OP5-S2')),
  pg_temp.machine('OP5-C'), gen_random_uuid()) $$, 'the other strip is loaded as usual');
select throws_ok($$ select public.open_stock_delete(pg_temp.item('OP5-S2'), 'Entered twice') $$,
  'DEL01', 'In use: OP5-S2 was loaded on OP5-C. Take it off in Pipe making first.', '… and is then locked');

-- 19-20: a strip on a machine with no process started: edit keeps it on its machine, delete unloads it.
select public.open_stock_save('on_machine', jsonb_build_array(pg_temp.strip('OP5-M1', 'OP5-A')), gen_random_uuid());
select public.open_stock_update(pg_temp.item('OP5-M1'), pg_temp.strip('OP5-M1', null, '400'));
select is((select (r.status, rs.start_kg, r.machine_id = pg_temp.machine('OP5-A'))::text from public.pipe_run_strips rs
  join public.pipe_runs r on r.id = rs.run_id where rs.strip_code = 'OP5-M1' and rs.removed_at is null),
  '(waiting,400.000,t)', 'an edited strip stays waiting on its machine with the new weight');
select public.open_stock_delete(pg_temp.item('OP5-M1'), 'Entered twice');
select is((select count(*)::integer from public.pipe_runs where machine_id = pg_temp.machine('OP5-A')), 0,
  '… deleting it unloads it and the empty waiting run goes');

-- 21-22: on a running process: delete cancels a process left empty with no bundles.
select public.open_stock_save('on_machine', jsonb_build_array(pg_temp.strip('OP5-M2', 'OP5-B')), gen_random_uuid());
select public.start_pipe_run(pg_temp.machine('OP5-B'), gen_random_uuid());
select lives_ok($$ select public.open_stock_delete(pg_temp.item('OP5-M2'), 'Entered twice') $$, 'a strip on a running process is deleted');
select is((select status from public.pipe_runs where machine_id = pg_temp.machine('OP5-B')), 'cancelled',
  '… and the process, left empty, is cancelled');

-- 23-30: pipe bundles (part 4): edited in place, deleted softly, locked once corrected.
reset role;
create function pg_temp.bundle(p_code text, p_pipes text default '120', p_weight text default '1450') returns jsonb language sql
as $$ select jsonb_build_object('code', p_code, 'pipes_qty', p_pipes, 'weight_kg', p_weight,
  'mold_id', (select id from public.pipe_molds where code = 'OP5-200'), 'gauge_id', (select id from public.pipe_gauges where name = 'OP5 16 G')) $$;
grant execute on function pg_temp.bundle(text, text, text) to authenticated;
set local role authenticated;
select public.open_stock_save('bundles', jsonb_build_array(pg_temp.bundle('OP5-B1'), pg_temp.bundle('', '10', '100')), gen_random_uuid());
reset role;
create temp table op5_app_bundle as select id, bundle_code from public.pipe_bundles where is_opening and weight_kg = 100;
grant select on op5_app_bundle to authenticated;
set local role authenticated;

select ok(public.open_stock_update((select i.id from public.opening_stock_items i join op5_app_bundle b on b.id = i.bundle_id),
  pg_temp.bundle('', '12', '110')) ? 'id', 'an app-given bundle is changed, its ID kept');
select is((select (b.bundle_code = a.bundle_code, b.bundle_day is not null, b.pipes_qty, b.weight_kg)::text
  from public.pipe_bundles b join op5_app_bundle a on a.id = b.id), '(t,t,12,110.000)', '… with the new pipes and weight');
select ok(public.open_stock_update(pg_temp.item('OP5-B1'), pg_temp.bundle('OP5-B9', '120', '1500')) ? 'id',
  'a typed bundle ID is changed');
select is((select (b.bundle_code, b.weight_kg, i.weight_kg)::text from public.opening_stock_items i join public.pipe_bundles b on b.id = i.bundle_id
  where i.code = 'OP5-B9' and i.deleted_at is null), '(OP5-B9,1500.000,1500.000)', '… in the bundle and the register');
select lives_ok($$ select public.open_stock_delete(pg_temp.item('OP5-B9'), 'Entered twice') $$, 'a bundle is deleted');
select is((select count(*)::integer from public.pipe_bundles where bundle_code = 'OP5-B9'), 0, '… and leaves every list');
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.bundle('OP5-B9')), gen_random_uuid())->>'count', '1',
  '… and its ID can be entered again');
select public.correct_pipe_bundle((select id from op5_app_bundle), 12, 115, 'Reweighed', gen_random_uuid());
select throws_ok($$ select public.open_stock_delete((select i.id from public.opening_stock_items i join op5_app_bundle b on b.id = i.bundle_id), 'Entered twice') $$,
  'DEL01', 'In use: Bundle ' || (select bundle_code from op5_app_bundle) || ' was corrected, so it can''t be deleted.', 'a corrected bundle is locked');

select * from finish();
