begin;

-- Pipe making V2 (PROP-014, FR-PIP-002–034; pipe-making-frd.md §8 acceptance criteria).
select plan(59);

-- Users: admin, DGM, operators C and D (M3), operator X (M2), viewer V (no list, no machine).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('f1000000-0000-4000-8000-000000000001','authenticated','authenticated','pipe-admin@example.test','',now(),'{"full_name":"Pipe Admin"}'),
  ('f1000000-0000-4000-8000-000000000002','authenticated','authenticated','pipe-dgm@example.test','',now(),'{}'),
  ('f1000000-0000-4000-8000-000000000003','authenticated','authenticated','pipe-worker-c@example.test','',now(),'{"full_name":"Worker C"}'),
  ('f1000000-0000-4000-8000-000000000004','authenticated','authenticated','pipe-worker-d@example.test','',now(),'{"full_name":"Worker D"}'),
  ('f1000000-0000-4000-8000-000000000005','authenticated','authenticated','pipe-worker-x@example.test','',now(),'{"full_name":"Worker X"}'),
  ('f1000000-0000-4000-8000-000000000006','authenticated','authenticated','pipe-viewer@example.test','',now(),'{}')
on conflict(id) do nothing;
-- Access (PROP-015, FR-USR-012): 1 has the Admin role; 2 has the former DGM rights (every view, Correct bundle, Set mold
-- & gauge, Assign operators) plus the work operations; 3-5 have the work operations; 6 has the Pipe making views only.
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Pipe', 'User' || right(id::text, 1), 'pipe_user_' || right(id::text, 1) from auth.users
where id::text like 'f1000000-0000-4000-8000-00000000000_';
insert into public.app_user_roles(user_id, role_id)
select 'f1000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key)
select u.id, c.key from (values ('f1000000-0000-4000-8000-000000000002'::uuid), ('f1000000-0000-4000-8000-000000000003'),
  ('f1000000-0000-4000-8000-000000000004'), ('f1000000-0000-4000-8000-000000000005')) u(id)
cross join public.app_access_catalog c
where c.process in ('receiving', 'big_slitting', 'washing', 'cold_rolling', 'small_slitting', 'pipe_making')
  and c.key <> 'pipe_making.correct_bundle';
insert into public.app_user_access(user_id, access_key)
select 'f1000000-0000-4000-8000-000000000002', key from public.app_access_catalog
where (kind = 'section' or key in ('pipe_making.correct_bundle', 'machines.set_mold_gauge', 'operators.assign'))
on conflict do nothing;
insert into public.app_user_access(user_id, access_key)
select 'f1000000-0000-4000-8000-000000000006', key from public.app_access_catalog where process = 'pipe_making' and kind = 'section';

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.machine(p_name text) returns uuid language sql
as $$ select id from public.pipe_machines where name = p_name $$;
create function pg_temp.strip(p_code text) returns uuid language sql
as $$ select id from public.small_slitting_outputs where code = p_code $$;
create function pg_temp.bundle(p_no integer) returns uuid language sql
as $$ select id from public.pipe_bundles where bundle_day = public.pipe_factory_date(now()) and bundle_no = p_no $$;
create function pg_temp.code(p_no integer) returns text language sql
as $$ select to_char(public.pipe_factory_date(now()), 'DDMMYY') || '-' || p_no $$;
create function pg_temp.running(p_name text) returns uuid language sql
as $$ select id from public.pipe_runs where machine_id = pg_temp.machine(p_name) and status = 'in_process' $$;
grant execute on function pg_temp.as_user(integer), pg_temp.machine(text), pg_temp.strip(text), pg_temp.bundle(integer),
  pg_temp.code(integer), pg_temp.running(text) to authenticated;

select pg_temp.as_user(1);
set local role authenticated;

-- Strips: a 7,980 kg parent slit into PM-C, PM-D, PM-E; washed to 2,650 kg; C and D rolled to 1.52 mm, E to 1.80 mm;
-- small slit into PM-C1 (200 mm, 1,268 kg), PM-C2 (250 mm), PM-D1 (200 mm, 1,326 kg), PM-D2 (200 mm), PM-E1 (200 mm).
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('f2000000-0000-4000-8000-000000000001','PM-PARENT',2.5,1250,7980,date '2026-11-28',auth.uid());
do $$
declare v_code text; v_n integer := 0;
begin
  perform public.post_receiving_draft('f2000000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children(date '2026-11-28','PM-SLIT',
    (select id from public.parent_coils where coil_code='PM-PARENT'),
    '[{"child_type":"coil","child_code":"PM-C","width_mm":400,"weight_kg":2660},
      {"child_type":"coil","child_code":"PM-D","width_mm":400,"weight_kg":2660},
      {"child_type":"coil","child_code":"PM-E","width_mm":400,"weight_kg":2660}]'::jsonb,
    null,'f3000000-0000-4000-8000-000000000001');
  foreach v_code in array array['PM-C','PM-D','PM-E'] loop
    v_n := v_n + 1;
    perform public.start_washing(array[(select id from public.big_slitting_children where child_code=v_code)],
      now() - interval '5 hours','PWSH-'||v_code,null,('f4000000-0000-4000-8000-00000000000'||v_n)::uuid);
    perform public.save_washing_weights((select id from public.washing_runs where reference='PWSH-'||v_code),
      jsonb_build_array(jsonb_build_object('child_id',(select id from public.big_slitting_children where child_code=v_code),
        'out_at',now() - interval '4 hours','weight_after_kg','2650')),
      ('f5000000-0000-4000-8000-00000000000'||v_n)::uuid);
    perform public.start_rolling((select id from public.big_slitting_children where child_code=v_code),
      now() - interval '3 hours','PROL-'||v_code,null,('f6000000-0000-4000-8000-00000000000'||v_n)::uuid);
    perform public.finish_rolling((select id from public.rolling_runs where reference='PROL-'||v_code),
      now() - interval '2 hours', case when v_code = 'PM-E' then 1.80 else 1.52 end, 620, 2650,
      ('f7000000-0000-4000-8000-00000000000'||v_n)::uuid);
  end loop;
  perform public.add_small_slitting_outputs(date '2026-11-28',null,(select id from public.big_slitting_children where child_code='PM-C'),
    '[{"output_type":"strip","code":"PM-C1","width_mm":200,"weight_kg":1268,"weight_source":"typed"},
      {"output_type":"strip","code":"PM-C2","width_mm":250,"weight_kg":1382,"weight_source":"typed"}]'::jsonb,
    null,'f8000000-0000-4000-8000-000000000001');
  perform public.add_small_slitting_outputs(date '2026-11-28',null,(select id from public.big_slitting_children where child_code='PM-D'),
    '[{"output_type":"strip","code":"PM-D1","width_mm":200,"weight_kg":1326,"weight_source":"typed"},
      {"output_type":"strip","code":"PM-D2","width_mm":200,"weight_kg":1324,"weight_source":"typed"}]'::jsonb,
    null,'f8000000-0000-4000-8000-000000000002');
  perform public.add_small_slitting_outputs(date '2026-11-28',null,(select id from public.big_slitting_children where child_code='PM-E'),
    '[{"output_type":"strip","code":"PM-E1","width_mm":200,"weight_kg":2650,"weight_source":"typed"}]'::jsonb,
    null,'f8000000-0000-4000-8000-000000000003');
end
$$;

-- 1-3: seed, factory time zone, new strips start with their full weight left.
select is((select count(*)::integer from public.pipe_machines where name in ('M1','M2','M3','M4','M5') and mold_id is null), 5,
  'machines M1–M5 are seeded without a mold');
select is(public.pipe_factory_date(timestamptz '2026-11-28 20:00:00+00'), date '2026-11-29',
  'the factory date is the Asia/Karachi date (20:00 UTC is already the next day)');
select is((select remaining_kg from public.small_slitting_outputs where code='PM-C1'), 1268.000::numeric(18,3),
  'a new strip starts with its full weight left');

-- 4-9: settings and roles (FR-PIP-020, 031, 034).
select pg_temp.as_user(2);
select throws_ok($$ select public.save_pipe_mold(null,'SQ-50',50,50,200,true) $$, '42501', 'You don''t have access to do this.',
  'the DGM cannot add a mold');
select pg_temp.as_user(1);
do $$ begin
  perform public.save_pipe_mold(null,'SQ-50',50,50,200,true);
  perform public.save_pipe_gauge(null,(select id from public.pipe_molds where code='SQ-50'),'16 G',1.45,1.65,13.75,13.40,14.10,true);
end $$;
select is((select (m.code, m.strip_width_mm, g.name, g.std_weight_min_kg, g.std_weight_max_kg)::text
  from public.pipe_molds m join public.pipe_gauges g on g.mold_id = m.id where m.code = 'SQ-50'),
  '(SQ-50,200.00,"16 G",13.400,14.100)', 'the admin adds mold SQ-50 (for 200 mm strips) and gauge 16 G with a tolerance');
select throws_ok($$ select public.save_pipe_mold(null,'sq-50',40,60,200,true) $$, 'P0001', 'This code already exists.',
  'a duplicate mold code is refused, ignoring case');
select throws_ok($$ select public.save_pipe_mold(null,'RT-4060',null,60,200,true) $$, 'P0001', 'Length needs a width',
  'a mold length needs a width');
select throws_ok($$ select public.save_pipe_gauge(null,(select id from public.pipe_molds where code='SQ-50'),'15 G',1.60,1.80,null,null,null,true) $$,
  'P0001', 'Overlaps SQ-50 · 16 G (1.45–1.65 mm).', 'overlapping active gauges of one mold are refused');
select throws_ok($$ select public.save_pipe_gauge(null,(select id from public.pipe_molds where code='SQ-50'),'14 G',1.80,2.00,null,13,null,true) $$,
  'P0001', 'A tolerance needs a standard weight', 'a tolerance needs a standard weight');

-- 10-14: machine setup and operators (FR-PIP-023, 025, 026).
select pg_temp.as_user(3);
select throws_ok($$ select public.set_machine_setup(pg_temp.machine('M3'),(select id from public.pipe_molds where code='SQ-50'),null) $$,
  '42501', 'You don''t have access to do this.', 'an operator cannot attach a mold');
select pg_temp.as_user(2);
do $$ begin
  perform public.set_machine_setup(pg_temp.machine('M3'),(select id from public.pipe_molds where code='SQ-50'),(select id from public.pipe_gauges where name='16 G'));
  perform public.set_machine_setup(pg_temp.machine('M4'),(select id from public.pipe_molds where code='SQ-50'),null);
  perform public.assign_pipe_operator('f1000000-0000-4000-8000-000000000003',pg_temp.machine('M3'));
  perform public.assign_pipe_operator('f1000000-0000-4000-8000-000000000003',pg_temp.machine('M4'));
  perform public.assign_pipe_operator('f1000000-0000-4000-8000-000000000004',pg_temp.machine('M3'));
  perform public.assign_pipe_operator('f1000000-0000-4000-8000-000000000005',pg_temp.machine('M2'));
end $$;
select is((select count(*)::integer from public.pipe_machine_operators o join public.pipe_machines m on m.id = o.machine_id where m.name = 'M3')
  + (select count(*)::integer from public.pipe_machine_mold_log), 4,
  'the DGM attaches molds to M3 and M4 (logged) and assigns two operators to M3');
select throws_ok($$ select public.save_pipe_machine(pg_temp.machine('M3'),'M3','renamed',true) $$, '42501', 'You don''t have access to do this.',
  'the DGM cannot edit a machine');
select is((select (role, machine_ids)::text from public.my_pipe_access()),
  ('dgm', '{}'::uuid[])::text, 'my_pipe_access reports the DGM');
select pg_temp.as_user(3);
select is((select (role, machine_ids)::text from public.my_pipe_access()),
  ('operator', array[pg_temp.machine('M3'), pg_temp.machine('M4')])::text,
  'an operator on two machines gets both (assigning adds, never moves)');

-- 15-16: viewer and picker access.
select pg_temp.as_user(6);
select is((select role from public.my_pipe_access()), 'viewer', 'a user with Pipe making views only and no machine is a viewer');
select throws_ok($$ select * from public.list_pipe_operator_candidates() $$, '42501', 'You don''t have access to do this.',
  'only the admin or DGM can list operator candidates');

-- 17-22: Load strip rules (FR-PIP-002–005; acceptance 1, 2, 5, 6, 8a).
select pg_temp.as_user(5);
select throws_ok($$ select public.load_pipe_strip(pg_temp.strip('PM-C1'),pg_temp.machine('M3'),'f9000000-0000-4000-8000-000000000001') $$,
  'P0001', 'You aren''t assigned to M3', 'an operator of M2 cannot load on M3');
select pg_temp.as_user(3);
select throws_ok($$ select public.load_pipe_strip(pg_temp.strip('PM-C2'),pg_temp.machine('M3'),'f9000000-0000-4000-8000-000000000002') $$,
  'P0001', 'Mold SQ-50 takes 200 mm strips.', 'a strip of another width is refused');
select throws_ok($$ select public.load_pipe_strip(pg_temp.strip('PM-E1'),pg_temp.machine('M3'),'f9000000-0000-4000-8000-000000000003') $$,
  'P0001', 'Gauge 16 G takes 1.45 to 1.65 mm strips', 'a 1.80 mm strip is refused by gauge 16 G');
select is((select public.load_pipe_strip(pg_temp.strip('PM-C1'),pg_temp.machine('M3'),'f9000000-0000-4000-8000-000000000004') - 'run_id' - 'run_strip_id'),
  '{"seq": 1, "status": "waiting"}'::jsonb, 'the first Load strip puts the strip on the machine as strip 1, waiting (PROP-021)');
select is((select status from public.small_slitting_outputs where code='PM-C1'), 'in_process', 'a loaded strip is in_process');
select throws_ok($$ select public.load_pipe_strip(pg_temp.strip('PM-C1'),pg_temp.machine('M3'),'f9000000-0000-4000-8000-000000000005') $$,
  'P0001', 'PM-C1 was just used by someone else.', 'a strip can be loaded only once');

-- 23-25: retry, Start, and the second strip (FR-PIP-004a, 018, 041).
select is((select (public.load_pipe_strip(pg_temp.strip('PM-C1'),pg_temp.machine('M3'),'f9000000-0000-4000-8000-000000000004')->>'seq')::integer), 1,
  'a retried load with the same key returns the same strip');
do $$ begin perform public.start_pipe_run(pg_temp.machine('M3'),'fd000000-0000-4000-8000-000000000001'); end $$;
select pg_temp.as_user(4);
select is((select public.load_pipe_strip(pg_temp.strip('PM-D1'),pg_temp.machine('M3'),'f9000000-0000-4000-8000-000000000006') - 'run_id' - 'run_strip_id'),
  '{"seq": 2, "status": "in_process"}'::jsonb, 'Worker D adds PM-D1 to the running process as strip 2');
select is((select count(*)::integer from public.pipe_runs where machine_id = pg_temp.machine('M3') and status = 'in_process'), 1,
  'one running process per machine');

-- 26-33: bundles, IDs, allocation in load order, consumption, refusal over left (FR-PIP-007, 014, 028; acceptance 3, 9a).
select pg_temp.as_user(3);
select is((select public.add_pipe_bundle(pg_temp.machine('M3'),48,660,'fa000000-0000-4000-8000-000000000001')->>'bundle_code'), pg_temp.code(1),
  'the first bundle of the day gets DDMMYY-1');
select pg_temp.as_user(4);
select is((select public.add_pipe_bundle(pg_temp.machine('M3'),40,551,'fa000000-0000-4000-8000-000000000002')->>'bundle_code'), pg_temp.code(2),
  'Worker D saves the next bundle as DDMMYY-2');
select is((select remaining_kg from public.small_slitting_outputs where code='PM-C1'), 57.000::numeric(18,3),
  'after 660 and 551 kg, PM-C1 has 57 kg left');
select throws_ok($$ select public.remove_pipe_strip((select id from public.pipe_run_strips where strip_id = pg_temp.strip('PM-D1'))) $$,
  'P0001', 'PM-D1 can no longer be removed: a bundle was saved after it was loaded', 'a strip cannot be removed after the next bundle');
select lives_ok($$ select public.add_pipe_bundle(pg_temp.machine('M3'),50,690,'fa000000-0000-4000-8000-000000000003') $$,
  'bundle 3 (690 kg) is saved');
select is((select (status, remaining_kg)::text from public.small_slitting_outputs where code='PM-C1'), '(consumed,0.000)',
  'bundle 3 uses the last 57 kg of PM-C1, which becomes consumed');
select is((select remaining_kg from public.small_slitting_outputs where code='PM-D1'), 693.000::numeric(18,3),
  'and takes 633 kg from PM-D1');
select throws_ok($$ select public.add_pipe_bundle(pg_temp.machine('M3'),100,2000,'fa000000-0000-4000-8000-000000000004') $$,
  'P0001', 'Only 693 kg left in the process. Load another strip first.', 'a bundle heavier than the weight left is refused');

-- 34-36: tolerance states (FR-PIP-007).
select is((select array_agg(tolerance_state order by bundle_no) from public.pipe_bundles where bundle_day = public.pipe_factory_date(now())),
  array['within','within','within'], '13.75, 13.775 and 13.8 kg per pipe are within 13.40–14.10');
select lives_ok($$ select public.add_pipe_bundle(pg_temp.machine('M3'),10,130,'fa000000-0000-4000-8000-000000000005') $$,
  'a light bundle can still be saved (warning only)');
select is((select tolerance_state from public.pipe_bundles where id = pg_temp.bundle(4)), 'below', '13 kg per pipe is below the tolerance');

-- 37-43: End & complete, carry-over (FR-PIP-009, 011–015, 029; acceptance 4a, 4b, 9b).
select throws_ok($$ select public.cancel_pipe_run(pg_temp.running('M3')) $$, 'P0001',
  'A process with bundles can''t be cancelled. Use End & complete.', 'a process with bundles cannot be cancelled');
select throws_ok($$ select public.finish_pipe_run(pg_temp.running('M3'),3,null,null,40,null,null,'fb000000-0000-4000-8000-000000000001') $$,
  'P0001', 'Choose a reason for the rejected pipes', 'rejected pipes need a reason');
select throws_ok($$ select public.finish_pipe_run(pg_temp.running('M3'),0,null,null,600,null,null,'fb000000-0000-4000-8000-000000000001') $$,
  'P0001', 'Only 563 kg left in the process', 'waste above the weight left is refused');
select lives_ok($$ select public.finish_pipe_run(pg_temp.running('M3'),3,'Weld',null,40,'SHIFT-1',null,'fb000000-0000-4000-8000-000000000001') $$,
  'Worker D completes the process with 3 rejected (Weld) and 40 kg waste');
select is((select (status, rejected_qty, rejection_reason, waste_weight_kg)::text from public.pipe_runs where machine_id = pg_temp.machine('M3')),
  '(finished,3,weld,40.000)', 'the process is finished with rejects and waste');
select is((select (remaining_kg, picked_up_at is null)::text from public.pipe_machine_carryover where strip_id = pg_temp.strip('PM-D1')),
  '(523.000,t)', 'PM-D1 stays loaded on M3 with 563 − 40 = 523 kg');
select is((select status from public.small_slitting_outputs where code='PM-D1'), 'in_process',
  'a strip left on the machine is not back in Ready strips');

-- 44: mold changes wait for the carry-over (FR-PIP-029).
select pg_temp.as_user(2);
select throws_ok($$ select public.set_machine_setup(pg_temp.machine('M3'),null,null) $$, 'P0001',
  'A strip is still loaded on M3. Process it before changing the mold.', 'the mold cannot change while a strip is still loaded');

-- 45-49: corrections after completion (FR-PIP-016a, 016b; acceptance 9c).
select pg_temp.as_user(3);
select throws_ok($$ select public.correct_pipe_bundle(pg_temp.bundle(1),48,680,'scale','fc000000-0000-4000-8000-000000000001') $$,
  '42501', 'You don''t have access to do this.', 'an operator cannot correct a bundle');
select pg_temp.as_user(2);
select lives_ok($$ select public.correct_pipe_bundle(pg_temp.bundle(1),48,680,'Re-weighed on the floor scale','fc000000-0000-4000-8000-000000000002') $$,
  'the DGM corrects bundle 1 from 660 to 680 kg');
select is((select (bundle_code, weight_kg, corrected, tolerance_state)::text from public.pipe_bundles where id = pg_temp.bundle(1)),
  (pg_temp.code(1), 680.000, true, 'above')::text, 'the bundle keeps its ID, is marked Corrected and re-checked (14.167 kg per pipe is above)');
select is((select waste_weight_kg from public.pipe_runs where machine_id = pg_temp.machine('M3') and status = 'finished'), 20.000::numeric(18,3),
  'after completion the 20 kg are booked against the waste (40 → 20)');
select throws_ok($$ select public.correct_pipe_bundle(pg_temp.bundle(1),48,720,'again','fc000000-0000-4000-8000-000000000003') $$,
  'P0001', 'Waste would go below 0: only 20 kg waste on this process', 'a correction that would take waste below 0 is refused');

-- 50-52: the next process starts from the carry-over; corrections while running (FR-PIP-029, 016a).
select pg_temp.as_user(3);
do $$ begin perform public.start_pipe_run(pg_temp.machine('M3'),'fd000000-0000-4000-8000-000000000002'); end $$;
select is((select public.add_pipe_bundle(pg_temp.machine('M3'),10,100,'fa000000-0000-4000-8000-000000000006')->>'bundle_code'), pg_temp.code(5),
  'after Start, the next process uses the strip still loaded first');
select throws_ok($$ select public.remove_pipe_strip((select id from public.pipe_run_strips where run_id = pg_temp.running('M3') and seq = 1)) $$,
  'P0001', 'PM-D1 stays loaded on this machine', 'a carried-over strip cannot be removed');
select pg_temp.as_user(2);
do $$ begin perform public.correct_pipe_bundle(pg_temp.bundle(5),10,60,'Counted twice','fc000000-0000-4000-8000-000000000004'); end $$;
select is((select remaining_kg from public.small_slitting_outputs where code='PM-D1'), 463.000::numeric(18,3),
  'while running, a lighter bundle gives its weight back to the strip (523 − 100 + 40 = 463)');

-- 53-55: genealogy and the ledger: weight − making − waste − correction_out + correction_in = weight left.
select is((select array_agg(a.kg order by rs.seq) from public.pipe_bundle_allocations a join public.pipe_run_strips rs on rs.id = a.run_strip_id
  where a.bundle_id = pg_temp.bundle(3)), array[57.000, 633.000]::numeric[], 'bundle 3 holds 57 kg of PM-C1 and 633 kg of PM-D1');
select is((select kg from public.pipe_bundle_allocations where bundle_id = pg_temp.bundle(5)), 60.000::numeric(18,3),
  'the corrected bundle 5 now holds 60 kg of PM-D1');
select is((select 1326 - sum(case when movement_type = 'pipe_making_correction_in' then -quantity_kg else quantity_kg end)
  from public.coil_movements where small_slitting_output_id = pg_temp.strip('PM-D1') and movement_type like 'pipe_making%'),
  463.000::numeric, 'PM-D1 movements balance with its weight left');

-- 56-58: no process to add to; cancel; guards (FR-PIP-008; RLS).
select pg_temp.as_user(1);
select throws_ok($$ select public.add_pipe_bundle(pg_temp.machine('M5'),10,100,'fa000000-0000-4000-8000-000000000007') $$,
  'P0001', 'Start the process first.', 'Add bundle with no running process is refused');
select pg_temp.as_user(3);
select lives_ok($$ select public.load_pipe_strip(pg_temp.strip('PM-E1'),pg_temp.machine('M4'),'f9000000-0000-4000-8000-000000000007') $$,
  'M4 without a gauge takes the 1.80 mm strip (width rule only)');
do $$ begin
  perform public.start_pipe_run(pg_temp.machine('M4'),'fd000000-0000-4000-8000-000000000003');
  perform public.cancel_pipe_run(pg_temp.running('M4'));
end $$;
select is((select status from public.small_slitting_outputs where code='PM-E1'), 'available', 'cancelling returns the loaded strip to Ready strips');
select throws_ok($$ update public.pipe_bundles set weight_kg = 1 where id = pg_temp.bundle(1) $$, '42501', null,
  'bundles cannot be changed directly');

select * from finish();
rollback;
