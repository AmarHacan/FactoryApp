begin;

-- Delete from Inventory, part 1 (PROP-038, DEL-002; docs/44 FR-DEL-001–006, 011–013): a delete needs the card's Delete key
-- and a reason, works backwards only (In use names what to delete first), marks the record deleted (soft, DEC-064), writes
-- delete_log, keeps the code blocked, and every total is back to its value before the entry (the day report and the
-- weight left).
select plan(43);

-- Users: 1 Admin; 2 Washing views and Delete only; 3 Receiving's Available only.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9100000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'del-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9100000-0000-4000-8000-00000000000' || n)::uuid, (array['Del','Wash','Recv'])[n], 'Test', 'del_user_' || n
from generate_series(1, 3) n;
insert into public.app_user_roles(user_id, role_id) select 'd9100000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9100000-0000-4000-8000-000000000002','washing.ready'), ('d9100000-0000-4000-8000-000000000002','washing.in_washing'),
  ('d9100000-0000-4000-8000-000000000002','washing.inventory'), ('d9100000-0000-4000-8000-000000000002','washing.delete'),
  ('d9100000-0000-4000-8000-000000000003','receiving.available');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9100000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Karachi')::date $$;
create function pg_temp.parent(p_code text) returns uuid language sql as $$ select id from public.parent_coils where coil_code = p_code $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code and not is_deleted $$;
create function pg_temp.strip(p_code text) returns uuid language sql as $$ select id from public.small_slitting_outputs where code = p_code $$;
create function pg_temp.machine() returns uuid language sql as $$ select id from public.pipe_machines where name = 'DEL-M' $$;
create function pg_temp.run() returns uuid language sql
as $$ select id from public.pipe_runs where machine_id = pg_temp.machine() order by started_at desc, id limit 1 $$;
create function pg_temp.bundle(p_kg numeric) returns uuid language sql
as $$ select b.id from public.pipe_bundles b where b.run_id = pg_temp.run() and b.weight_kg = p_kg $$;
create function pg_temp.receive(p_code text) returns void language plpgsql
as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into public.receiving_drafts(id, coil_id, thickness_mm, width_mm, weight_kg, entry_date, created_by)
  values (v_id, p_code, 2, 1250, 1000, pg_temp.today(), auth.uid());
  perform public.post_receiving_draft(v_id);
end;
$$;
create function pg_temp.slit(p_parent text, p_children jsonb) returns void language sql
as $$ select public.add_big_slitting_children(pg_temp.today(), null, pg_temp.parent(p_parent), p_children, null, gen_random_uuid()) $$;
create function pg_temp.wash(p_child text, p_after numeric) returns void language plpgsql
as $$
declare v_run uuid;
begin
  v_run := public.start_washing(array[pg_temp.child(p_child)], now(), null, null, gen_random_uuid());
  perform public.save_washing_weights(v_run, jsonb_build_array(jsonb_build_object('child_id', pg_temp.child(p_child), 'out_at', now(),
    'weight_after_kg', p_after)), gen_random_uuid());
end;
$$;
create function pg_temp.washing(p_child text) returns uuid language sql
as $$ select id from public.washing_run_coils where child_id = pg_temp.child(p_child) $$;
create function pg_temp.del(p_card text, p_id uuid) returns jsonb language sql
as $$ select public.delete_record(p_card, p_id, 'Entered by mistake') $$;
create function pg_temp.report() returns jsonb language sql as $$ select public.analytics_daily_report(pg_temp.today()) $$;
create temp table snap(name text primary key, r jsonb);
grant all on snap to authenticated;
grant execute on function pg_temp.as_user(integer), pg_temp.today(), pg_temp.parent(text), pg_temp.child(text), pg_temp.strip(text),
  pg_temp.machine(), pg_temp.run(), pg_temp.bundle(numeric), pg_temp.receive(text), pg_temp.slit(text, jsonb), pg_temp.wash(text, numeric),
  pg_temp.washing(text), pg_temp.del(text, uuid), pg_temp.report() to authenticated;

-- 1-2: grants; delete_log is closed to clients.
select ok(not has_function_privilege('anon', 'public.delete_record(text,uuid,text)', 'execute')
    and has_function_privilege('authenticated', 'public.delete_record(text,uuid,text)', 'execute')
    and has_function_privilege('authenticated', 'public.delete_states(text)', 'execute')
    and has_function_privilege('authenticated', 'public.process_activity(text)', 'execute'),
  'the delete functions are for signed-in users only');
select ok(not has_table_privilege('authenticated', 'public.delete_log', 'insert')
    and not has_table_privilege('authenticated', 'public.delete_log', 'update')
    and not has_table_privilege('authenticated', 'public.delete_log', 'delete'),
  'nobody writes delete_log from the app');

set local role authenticated;
select pg_temp.as_user(1);

-- Machine DEL-M: mold DEL-200 (200 mm strips), gauge 1.2–1.6 mm.
do $$
declare v_mold uuid; v_gauge uuid;
begin
  v_mold := public.save_pipe_mold(null, 'DEL-200', 40, 60, 200, true);
  v_gauge := public.save_pipe_gauge(null, v_mold, 'DEL 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_machine(null, 'DEL-M', null, true);
  perform public.set_machine_setup(pg_temp.machine(), v_mold, v_gauge);
end;
$$;

-- D1 Receiving ---------------------------------------------------------------------------------------------------------
select pg_temp.receive('DL-R1');
insert into snap select 'r1', pg_temp.report();
select pg_temp.receive('DL-R2');

-- 3-9
select is((select (can_delete, label, kg)::text from public.delete_states('receiving') where id = pg_temp.parent('DL-R2')),
  '(t,DL-R2,1000.000)', 'a received coil not yet slit can be deleted');
select pg_temp.as_user(3);
select throws_ok($$ select pg_temp.del('receiving', pg_temp.parent('DL-R2')) $$, '42501', null, 'without the Delete key it is refused');
select pg_temp.as_user(1);
select throws_ok($$ select public.delete_record('receiving', pg_temp.parent('DL-R2'), '  ') $$, '22023', null, 'a reason is required');
select lives_ok($$ select pg_temp.del('receiving', pg_temp.parent('DL-R2')) $$, 'Admin deletes the coil with a reason');
select is((select (p.is_deleted, p.delete_reason, d.deleted_at is not null)::text
  from public.receiving_drafts d join public.parent_coils p on p.source_receiving_draft_id = d.id where d.coil_id = 'DL-R2'),
  '(t,"Entered by mistake",t)', 'the coil is kept, marked deleted with the reason, and its receiving entry is deleted');
select is((select (kind, record_code, reason, jsonb_array_length(removed->'parent_coils'))::text from public.delete_log where card = 'receiving'),
  '(D1,DL-R2,"Entered by mistake",1)', 'delete_log keeps the reason and a copy of what was removed');
select is(pg_temp.report(), (select r from snap where name = 'r1'), 'the day report is back to its value before the entry');

-- D2 Big slitting, D3 Washing ------------------------------------------------------------------------------------------
select pg_temp.slit('DL-R1', '[{"child_type":"coil","child_code":"DL-C1","width_mm":600,"weight_kg":500},
  {"child_type":"coil","child_code":"DL-C2","width_mm":600,"weight_kg":490},{"child_type":"waste","child_code":"DL-W1","width_mm":50,"weight_kg":10}]');
select pg_temp.wash('DL-C1', 495);

-- 10-17
select is((select (can_delete, reason, ref, items)::text from public.delete_states('big_slitting') where id = pg_temp.child('DL-C2')),
  '(f,washed,DL-C1,"[""DL-C1"", ""DL-C2""]")', 'a slitting with a washed child is In use, naming the child');
select throws_ok($$ select pg_temp.del('big_slitting', pg_temp.child('DL-C2')) $$, 'DEL01',
  'In use: DL-C1 has been washed. Delete that washing first in Washing › Inventory.', '… and its delete is refused');
select pg_temp.as_user(2);
select throws_ok($$ select pg_temp.del('big_slitting', pg_temp.child('DL-C2')) $$, '42501', null,
  'Washing''s Delete tick doesn''t delete in Big slitting');
select lives_ok($$ select pg_temp.del('washing', pg_temp.washing('DL-C1')) $$, '… but deletes the washing');
select is((select count(*)::integer from public.washing_run_coils where child_id = pg_temp.child('DL-C1')), 0,
  'the coil is back in Ready to wash');
select pg_temp.as_user(1);
select lives_ok($$ select pg_temp.del('big_slitting', pg_temp.child('DL-C2')) $$, 'then the slitting is deleted');
select is((select (p.status, (select count(*) from public.big_slitting_operations o where o.parent_coil_id = p.id),
  (select count(*) from public.big_slitting_children c where c.child_code like 'DL-%' and not c.is_deleted))::text from public.parent_coils p where p.coil_code = 'DL-R1'),
  '(available,0,0)', 'every child and the waste are removed; the parent is back in Available coils');
select is(pg_temp.report(), (select r from snap where name = 'r1'), 'the day report is back to its value before the slitting');

-- D4 Cold rolling, D5 Small slitting, D6 Pipe making ---------------------------------------------------------------------
select pg_temp.slit('DL-R1', '[{"child_type":"coil","child_code":"DL-C3","width_mm":1200,"weight_kg":990},
  {"child_type":"waste","child_code":"DL-W2","width_mm":50,"weight_kg":10}]');
select pg_temp.wash('DL-C3', 980);
select public.start_rolling(pg_temp.child('DL-C3'), now(), null, null, gen_random_uuid());
select public.finish_rolling((select id from public.rolling_runs where child_id = pg_temp.child('DL-C3')), now(), 1.5, 1200, 970, gen_random_uuid());
insert into snap select 'r2', pg_temp.report();
select public.add_small_slitting_outputs(pg_temp.today(), null, pg_temp.child('DL-C3'), '[
  {"output_type":"strip","code":"DL-S1","width_mm":200,"weight_kg":400,"weight_source":"typed"},
  {"output_type":"strip","code":"DL-S2","width_mm":200,"weight_kg":400,"weight_source":"typed"},
  {"output_type":"strip","code":"DL-S3","width_mm":200,"weight_kg":160,"weight_source":"typed"},
  {"output_type":"waste","code":"DL-SW","weight_kg":10}]', null, gen_random_uuid());
insert into snap select 'r3', pg_temp.report();
select public.load_pipe_strip(pg_temp.strip('DL-S1'), pg_temp.machine(), gen_random_uuid());
select public.start_pipe_run(pg_temp.machine(), gen_random_uuid());
select public.add_pipe_bundle(pg_temp.machine(), 30, 300, gen_random_uuid());
reset role;
create temp table first_bundle as select bundle_code, bundle_no from public.pipe_bundles where id = pg_temp.bundle(300);
grant select on first_bundle to authenticated;
set local role authenticated;

-- 18-20
select throws_ok($$ select pg_temp.del('cold_rolling', (select id from public.rolling_runs where child_id = pg_temp.child('DL-C3'))) $$,
  'DEL01', 'In use: DL-C3 has been small slit. Delete that small slitting first in Small slitting › Inventory.',
  'a rolling whose coil is small slit is In use');
select is((select (can_delete, reason, ref, place)::text from public.delete_states('small_slitting') where id = pg_temp.strip('DL-S2')),
  '(f,on_machine,DL-S1,DEL-M)', 'a small slitting with a strip on a machine is In use, naming the strip and machine');
select is((select (can_delete, back, pipes)::text from public.delete_states('pipe_making') where id = pg_temp.bundle(300)),
  '(t,strips,30)', 'a bundle of a running process goes back to its strips');

-- 21-24: a bundle of a running process: its weight goes back to the strip; its number is not given again.
select lives_ok($$ select pg_temp.del('pipe_making', pg_temp.bundle(300)) $$, 'the bundle is deleted');
select is((select (s.remaining_kg, s.status, rs.used_kg)::text from public.small_slitting_outputs s
  join public.pipe_run_strips rs on rs.strip_id = s.id where s.code = 'DL-S1'), '(400.000,in_process,0.000)',
  'the strip gets its weight back');
select public.add_pipe_bundle(pg_temp.machine(), 20, 200, gen_random_uuid());
select public.add_pipe_bundle(pg_temp.machine(), 10, 100, gen_random_uuid());
select is((select b.bundle_no - f.bundle_no from public.pipe_bundles b, first_bundle f where b.id = pg_temp.bundle(200)), 1,
  'the next bundle takes the next number: a deleted number is not used again');
select public.finish_pipe_run(pg_temp.run(), 0, null, null, 100, null, null, gen_random_uuid());
reset role;
create temp table bund as select id, weight_kg from public.pipe_bundles where run_id = pg_temp.run();
grant select on bund to authenticated;
set local role authenticated;
select is((select (can_delete, back)::text from public.delete_states('pipe_making') where id = pg_temp.bundle(100)), '(t,waste)',
  'a bundle of a completed process goes to its waste');

-- 25-28: completed process: a bundle's weight becomes waste; the last bundle undoes the process.
select lives_ok($$ select pg_temp.del('pipe_making', pg_temp.bundle(100)) $$, 'a bundle of the completed process is deleted');
select is((select (r.waste_weight_kg, rs.used_kg, rs.waste_kg)::text from public.pipe_runs r join public.pipe_run_strips rs on rs.run_id = r.id
  where r.id = pg_temp.run()), '(200.000,200.000,200.000)', '… and its weight is the process''s waste');
select is((select count(*)::integer from public.coil_movements where pipe_bundle_id = (select id from bund where weight_kg = 100)
  and movement_type = 'pipe_making'), 1, 'the deleted bundle''s ledger row stays as it was');
select is((select (can_delete, back)::text from public.delete_states('pipe_making') where id = pg_temp.bundle(200)), '(t,ready_strips)',
  'the last bundle of a completed process sends its strips back to Ready strips');

-- 29-31
select lives_ok($$ select pg_temp.del('pipe_making', pg_temp.bundle(200)) $$, 'the last bundle is deleted');
select is((select (r.status, s.status, s.remaining_kg)::text from public.pipe_runs r, public.small_slitting_outputs s
  where r.id = pg_temp.run() and s.code = 'DL-S1'), '(cancelled,available,400.000)', 'the process is cancelled and the strip is whole again');
select is(pg_temp.report(), (select r from snap where name = 'r3'), 'the day report is back to its value before pipe making');

-- 32-35: then the small slitting, and the rolling.
reset role;
create temp table rolled as select id from public.rolling_runs where child_id = pg_temp.child('DL-C3');
grant select on rolled to authenticated;
set local role authenticated;
select lives_ok($$ select pg_temp.del('small_slitting', pg_temp.strip('DL-S2')) $$, 'the small slitting is deleted');
select is((select (c.status, (select count(*) from public.small_slitting_outputs s where s.code like 'DL-S%'))::text
  from public.big_slitting_children c where c.child_code = 'DL-C3'), '(available,0)', 'its strips are gone; the coil is back in Available coils');
select is(pg_temp.report(), (select r from snap where name = 'r2'), 'the day report is back to its value before the small slitting');
select lives_ok($$ select pg_temp.del('cold_rolling', (select id from rolled)) $$,
  'the rolling is deleted; the coil is back in Ready to roll');

-- 36: two phones: the second delete (it waited on the row lock) finds the record gone.
select throws_ok($$ select pg_temp.del('cold_rolling', (select id from rolled)) $$,
  'DEL02', 'This record is no longer there. Pull down to refresh.', 'the same record can''t be deleted twice');

-- 37-38: the record is kept, marked deleted; the coil can be rolled again.
reset role;
select is((select (is_deleted, delete_reason, deleted_by is not null, delete_log_id is not null)::text from public.rolling_runs
  where id = (select id from rolled)), '(t,"Entered by mistake",t,t)', 'the deleted rolling is kept with who, why and its log row');
set local role authenticated;
select pg_temp.as_user(1);
select lives_ok($$ select public.start_rolling(pg_temp.child('DL-C3'), now(), null, null, gen_random_uuid()) $$,
  'the coil is in Ready to roll again and can be rolled');

-- 39-40: Activity and its readers.
select pg_temp.as_user(2);
select is((select (count(*), min(reason), min(by_name))::text from public.process_activity('washing') where kind = 'deleted'),
  '(1,"Entered by mistake","Wash Test")', 'Washing''s Activity lists its deletes with the reason and who');
select pg_temp.as_user(3);
select throws_ok($$ select * from public.process_activity('washing') $$, '42501', null, 'without a Washing view there is no Activity');

-- 41-43: codes stay blocked (owner, 7 Dec 2026); an opening stock delete still frees its ID (P-09: the widened index).
reset role;
select is((public.coil_code_in_use('DL-R2'), public.coil_code_in_use('DL-C1'), public.coil_code_in_use('DL-S1'))::text, '(t,t,t)',
  'the codes of a deleted coil, slit coil and strip stay taken');
select lives_ok($$ insert into public.parent_coils(coil_code, thickness_mm, width_mm, original_weight_kg, created_by, is_opening, is_deleted)
  values ('DL-P09', 2, 1250, 1000, 'd9100000-0000-4000-8000-000000000001', true, true),
         ('DL-P09', 2, 1250, 1000, 'd9100000-0000-4000-8000-000000000001', true, false) $$,
  'an ID deleted as opening stock can be used again');
select throws_ok($$ insert into public.parent_coils(coil_code, thickness_mm, width_mm, original_weight_kg, created_by, is_opening)
  values ('DL-R2', 2, 1250, 1000, 'd9100000-0000-4000-8000-000000000001', true) $$, '23505', null,
  '… but the ID of a coil deleted from Inventory can''t');

select * from finish();
rollback;
