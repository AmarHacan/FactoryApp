begin;

-- PROP-021 (PIP-021; docs/35 FR-PIP-004, 004a, 029, 041, 042): waiting runs, Start process, Unload strip, Add pipe
-- production, and Setup while waiting.
select plan(30);

-- Users: 1 Admin; 3 operator A (with Start process); 4 operator B (no Start process); 7 recorder R (On machine + Add
-- pipe production, no machine).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('f1100000-0000-4000-8000-000000000001','authenticated','authenticated','ps-admin@example.test','',now(),'{}'),
  ('f1100000-0000-4000-8000-000000000003','authenticated','authenticated','ps-a@example.test','',now(),'{}'),
  ('f1100000-0000-4000-8000-000000000004','authenticated','authenticated','ps-b@example.test','',now(),'{}'),
  ('f1100000-0000-4000-8000-000000000007','authenticated','authenticated','ps-r@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Start', 'User' || right(id::text, 1), 'ps_user_' || right(id::text, 1) from auth.users
where id::text like 'f1100000-0000-4000-8000-00000000000_';
insert into public.app_user_roles(user_id, role_id)
select 'f1100000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key)
select u.id::uuid, k from (values
  ('f1100000-0000-4000-8000-000000000003', array['pipe_making.my_machines','pipe_making.load_strip','pipe_making.start_process',
    'pipe_making.add_bundle','pipe_making.end_complete']),
  ('f1100000-0000-4000-8000-000000000004', array['pipe_making.my_machines','pipe_making.load_strip','pipe_making.add_bundle',
    'pipe_making.end_complete']),
  ('f1100000-0000-4000-8000-000000000007', array['pipe_making.on_machine','pipe_making.add_production'])) u(id, keys)
cross join unnest(u.keys) k;

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'f1100000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.machine(p_name text) returns uuid language sql
as $$ select id from public.pipe_machines where name = p_name $$;
create function pg_temp.strip(p_code text) returns uuid language sql
as $$ select id from public.small_slitting_outputs where code = p_code $$;
create function pg_temp.open_run(p_name text) returns uuid language sql
as $$ select id from public.pipe_runs where machine_id = pg_temp.machine(p_name) and status in ('waiting','in_process') $$;
create function pg_temp.finish(p_name text, p_key uuid) returns void language sql
as $$ select public.finish_pipe_run(pg_temp.open_run(p_name),0,null,null,0,null,null,p_key) $$;
grant execute on function pg_temp.as_user(integer), pg_temp.machine(text), pg_temp.strip(text), pg_temp.open_run(text),
  pg_temp.finish(text, uuid) to authenticated;

select pg_temp.as_user(1);
set local role authenticated;

-- Strips from PS-C (washed to 2,650 kg, rolled to 1.52 mm): PS-S1 1,000 kg, PS-S2 800, PS-S3 500, PS-S4 350 (all 200 mm).
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('f2100000-0000-4000-8000-000000000001','PS-PARENT',2.5,1250,7980,date '2026-11-28',auth.uid());
do $$
begin
  perform public.post_receiving_draft('f2100000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children(date '2026-11-28','PS-SLIT',
    (select id from public.parent_coils where coil_code='PS-PARENT'),
    '[{"child_type":"coil","child_code":"PS-C","width_mm":400,"weight_kg":2660},
      {"child_type":"coil","child_code":"PS-D","width_mm":400,"weight_kg":2660},
      {"child_type":"coil","child_code":"PS-E","width_mm":400,"weight_kg":2660}]'::jsonb,
    null,'f3100000-0000-4000-8000-000000000001');
  perform public.start_washing(array[(select id from public.big_slitting_children where child_code='PS-C')],
    now() - interval '5 hours','PSWSH-C',null,'f4100000-0000-4000-8000-000000000001');
  perform public.save_washing_weights((select id from public.washing_runs where reference='PSWSH-C'),
    jsonb_build_array(jsonb_build_object('child_id',(select id from public.big_slitting_children where child_code='PS-C'),
      'out_at',now() - interval '4 hours','weight_after_kg','2650')),
    'f5100000-0000-4000-8000-000000000001');
  perform public.start_rolling((select id from public.big_slitting_children where child_code='PS-C'),
    now() - interval '3 hours','PSROL-C',null,'f6100000-0000-4000-8000-000000000001');
  perform public.finish_rolling((select id from public.rolling_runs where reference='PSROL-C'),
    now() - interval '2 hours', 1.52, 620, 2650, 'f7100000-0000-4000-8000-000000000001');
  perform public.add_small_slitting_outputs(date '2026-11-28',null,(select id from public.big_slitting_children where child_code='PS-C'),
    '[{"output_type":"strip","code":"PS-S1","width_mm":200,"weight_kg":1000,"weight_source":"typed"},
      {"output_type":"strip","code":"PS-S2","width_mm":200,"weight_kg":800,"weight_source":"typed"},
      {"output_type":"strip","code":"PS-S3","width_mm":200,"weight_kg":500,"weight_source":"typed"},
      {"output_type":"strip","code":"PS-S4","width_mm":200,"weight_kg":350,"weight_source":"typed"}]'::jsonb,
    null,'f8100000-0000-4000-8000-000000000001');
  perform public.save_pipe_mold(null,'PS-50',50,50,200,true);
  perform public.set_machine_setup(pg_temp.machine('M1'),(select id from public.pipe_molds where code='PS-50'),null);
  perform public.set_machine_setup(pg_temp.machine('M2'),(select id from public.pipe_molds where code='PS-50'),null);
  perform public.assign_pipe_operator('f1100000-0000-4000-8000-000000000003',pg_temp.machine('M1'));
  perform public.assign_pipe_operator('f1100000-0000-4000-8000-000000000004',pg_temp.machine('M1'));
end
$$;

-- 1-7: Load never starts; a waiting run (FR-PIP-004, 004a, 041; Setup and deactivation while waiting).
select pg_temp.as_user(3);
select is((select public.load_pipe_strip(pg_temp.strip('PS-S1'),pg_temp.machine('M1'),'f9100000-0000-4000-8000-000000000001')->>'status'),
  'waiting', 'Load strip puts PS-S1 on M1 without starting a process');
select is((select (status, started_at is null, started_by is null)::text from public.pipe_runs where id = pg_temp.open_run('M1')),
  '(waiting,t,t)', 'the run is waiting, with no start time');
select throws_ok($$ select public.add_pipe_bundle(pg_temp.machine('M1'),10,100,'fa100000-0000-4000-8000-000000000001') $$,
  'P0001', 'Start the process first.', 'Add bundle on a waiting run is refused');
select throws_ok($$ select public.remove_pipe_strip((select id from public.pipe_run_strips where strip_id = pg_temp.strip('PS-S1'))) $$,
  'P0001', 'The process hasn''t started: unload PS-S1 instead.', 'a waiting strip is unloaded, not removed');
select pg_temp.as_user(1);
select throws_ok($$ select public.set_machine_setup(pg_temp.machine('M1'),null,null) $$,
  'P0001', 'Unload the strips on M1 before changing the mold.', 'the mold cannot change while strips wait on the machine');
select throws_ok($$ select public.save_pipe_machine(pg_temp.machine('M1'),'M1',null,false) $$,
  'P0001', 'M1 has strips loaded. Unload them first.', 'a machine with strips waiting can''t be made inactive (FR-PIP-022)');
select pg_temp.as_user(7);
select throws_ok($$ select public.add_pipe_bundle(pg_temp.machine('M1'),10,100,'fa100000-0000-4000-8000-000000000002') $$,
  'P0001', 'Start the process first.', 'Add pipe production cannot add on a waiting run');

-- 8-10: Unload of the last waiting strip frees the machine; Start needs something loaded.
select pg_temp.as_user(3);
select lives_ok($$ select public.unload_pipe_strip(pg_temp.strip('PS-S1')) $$, 'operator A unloads PS-S1 (Undo before Start)');
select is((select (pg_temp.open_run('M1') is null, (select count(*) from public.pipe_run_strips where strip_id = pg_temp.strip('PS-S1')),
  (select status from public.small_slitting_outputs where code = 'PS-S1')))::text,
  '(t,0,available)', 'the emptied waiting run is deleted and PS-S1 is back in Ready strips');
select throws_ok($$ select public.start_pipe_run(pg_temp.machine('M1'),'fd100000-0000-4000-8000-000000000001') $$,
  'P0001', 'Load a strip first', 'Start with nothing loaded is refused');

-- 11-15: Start process (FR-PIP-041) and Add pipe production (FR-PIP-042).
do $$ begin
  perform public.load_pipe_strip(pg_temp.strip('PS-S1'),pg_temp.machine('M1'),'f9100000-0000-4000-8000-000000000002');
  perform public.load_pipe_strip(pg_temp.strip('PS-S2'),pg_temp.machine('M1'),'f9100000-0000-4000-8000-000000000003');
end $$;
select pg_temp.as_user(4);
select throws_ok($$ select public.start_pipe_run(pg_temp.machine('M1'),'fd100000-0000-4000-8000-000000000002') $$,
  '42501', 'You don''t have access to do this.', 'Start needs the Start process operation');
select pg_temp.as_user(3);
do $$ begin perform public.start_pipe_run(pg_temp.machine('M1'),'fd100000-0000-4000-8000-000000000003'); end $$;
select is((select (r.status, r.started_at is not null, r.started_by = auth.uid())::text from public.pipe_runs r
  where r.start_idempotency_key = 'fd100000-0000-4000-8000-000000000003'),
  '(in_process,t,t)', 'Start sets the start time and who started');
select throws_ok($$ select public.unload_pipe_strip(pg_temp.strip('PS-S2')) $$,
  'P0001', 'The process on M1 has started. Unload is only before Start.', 'Unload after Start is refused');
select pg_temp.as_user(7);
do $$ begin perform public.add_pipe_bundle(pg_temp.machine('M1'),80,1100,'fa100000-0000-4000-8000-000000000003'); end $$;
select is((select b.created_by::text from public.pipe_bundles b where b.idempotency_key = 'fa100000-0000-4000-8000-000000000003'),
  'f1100000-0000-4000-8000-000000000007', 'a recorder with Add pipe production adds a bundle on a running machine without assignment');
select throws_ok($$ select public.add_pipe_bundle(pg_temp.machine('M2'),10,100,'fa100000-0000-4000-8000-000000000004') $$,
  'P0001', 'Start the process first.', 'Add pipe production needs a running process');

-- 16-17: the leftover is strip 1 after Start (FR-PIP-029): PS-S1 used up, PS-S2 700 kg stays on M1.
select pg_temp.as_user(3);
do $$ begin perform pg_temp.finish('M1','fb100000-0000-4000-8000-000000000001'); end $$;
do $$ begin perform public.start_pipe_run(pg_temp.machine('M1'),'fd100000-0000-4000-8000-000000000004'); end $$;
select is((select (rs.seq, rs.carried_over, rs.start_kg)::text from public.pipe_run_strips rs
  join public.pipe_runs r on r.id = rs.run_id where r.start_idempotency_key = 'fd100000-0000-4000-8000-000000000004'),
  '(1,t,700.000)', 'Start from the leftover alone makes PS-S2 strip 1 of the new process');
select pg_temp.as_user(7);
do $$ begin perform public.add_pipe_bundle(pg_temp.machine('M1'),10,100,'fa100000-0000-4000-8000-000000000005'); end $$;
select pg_temp.as_user(3);
do $$ begin perform pg_temp.finish('M1','fb100000-0000-4000-8000-000000000002'); end $$;
select is((select remaining_kg from public.pipe_machine_carryover where strip_id = pg_temp.strip('PS-S2') and picked_up_at is null),
  600.000::numeric(18,3), 'PS-S2 stays on M1 with 600 kg');

-- 18-20: Unload of a leftover in a waiting run.
select is((select public.load_pipe_strip(pg_temp.strip('PS-S3'),pg_temp.machine('M1'),'f9100000-0000-4000-8000-000000000004')->>'seq'),
  '2', 'loading PS-S3 opens a waiting run with the leftover PS-S2 as strip 1');
do $$ begin perform public.unload_pipe_strip(pg_temp.strip('PS-S2')); end $$;
select is((select (count(c.id) filter (where c.picked_up_at is null or c.picked_up_run_id = pg_temp.open_run('M1')), o.status, o.remaining_kg)::text
  from public.small_slitting_outputs o left join public.pipe_machine_carryover c on c.strip_id = o.id
  where o.code = 'PS-S2' group by o.status, o.remaining_kg),
  '(0,available,600.000)', 'the unloaded leftover leaves pipe_machine_carryover and is back in Ready strips with 600 kg');
select is((select array_agg(rs.strip_code order by rs.seq) from public.pipe_run_strips rs
  where rs.run_id = pg_temp.open_run('M1') and rs.removed_at is null), array['PS-S3'], 'the waiting run keeps PS-S3');

-- 21-24: Unload of a leftover with no run (carry-over only); deactivation waits for it.
do $$ begin
  perform public.start_pipe_run(pg_temp.machine('M1'),'fd100000-0000-4000-8000-000000000005');
  perform public.add_pipe_bundle(pg_temp.machine('M1'),10,100,'fa100000-0000-4000-8000-000000000006');
  perform pg_temp.finish('M1','fb100000-0000-4000-8000-000000000003');
end $$;
select pg_temp.as_user(1);
select throws_ok($$ select public.save_pipe_machine(pg_temp.machine('M1'),'M1',null,false) $$,
  'P0001', 'M1 has strips loaded. Unload them first.', 'a machine with a leftover and no run can''t be made inactive (FR-PIP-022)');
select pg_temp.as_user(7);
select throws_ok($$ select public.unload_pipe_strip(pg_temp.strip('PS-S3')) $$,
  '42501', 'You don''t have access to do this.', 'Unload needs the Load strip operation');
select pg_temp.as_user(3);
do $$ begin perform public.unload_pipe_strip(pg_temp.strip('PS-S3')); end $$;
select is((select (exists(select 1 from public.pipe_machine_carryover where strip_id = o.id), o.status, o.remaining_kg)::text
  from public.small_slitting_outputs o where o.code = 'PS-S3'),
  '(f,available,400.000)', 'a leftover with no run is unloaded: carry-over row removed, back in Ready strips with 400 kg');
select pg_temp.as_user(1);
select lives_ok($$ select public.set_machine_setup(pg_temp.machine('M1'),null,null) $$, 'with nothing loaded, M1''s mold can change');

-- 25-30: Admin operates any machine without an assignment (PIP-035; FR-PIP-001 revised 5 Dec): Load, Unload, Start,
-- Add bundle, End & complete on M2.
select is((select count(*)::integer from public.pipe_machine_operators where user_id = auth.uid()), 0, 'the Admin is assigned to no machine');
select is((select public.load_pipe_strip(pg_temp.strip('PS-S4'),pg_temp.machine('M2'),'f9100000-0000-4000-8000-000000000011')->>'status'),
  'waiting', 'Admin loads PS-S4 on M2 without an assignment');
select lives_ok($$ select public.unload_pipe_strip(pg_temp.strip('PS-S4')) $$, 'Admin unloads PS-S4 from M2');
do $$ begin perform public.load_pipe_strip(pg_temp.strip('PS-S4'),pg_temp.machine('M2'),'f9100000-0000-4000-8000-000000000012'); end $$;
select lives_ok($$ select public.start_pipe_run(pg_temp.machine('M2'),'fd100000-0000-4000-8000-000000000011') $$, 'Admin starts the process on M2');
select lives_ok($$ select public.add_pipe_bundle(pg_temp.machine('M2'),10,100,'fa100000-0000-4000-8000-000000000011') $$,
  'Admin adds a bundle on M2');
select lives_ok($$ select pg_temp.finish('M2','fb100000-0000-4000-8000-000000000011') $$, 'Admin ends and completes the process on M2');

select * from finish();
rollback;
