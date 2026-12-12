begin;

-- Manage machines (PROP-019 with USR-008; docs/38 FR-SET-010, FR-PIP-021, 023, 025, FR-SET-003, 008).
select plan(26);

-- Users: 1 Admin role; 2 Machines list only; 3 an operator (Load strip); 4 held the old operators.list (extra and role);
-- 5 Machines list + Assign operators.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d3000000-0000-4000-8000-000000000001','authenticated','authenticated','mm-admin@example.test','',now(),'{}'),
  ('d3000000-0000-4000-8000-000000000002','authenticated','authenticated','mm-viewer@example.test','',now(),'{}'),
  ('d3000000-0000-4000-8000-000000000003','authenticated','authenticated','mm-operator@example.test','',now(),'{}'),
  ('d3000000-0000-4000-8000-000000000004','authenticated','authenticated','mm-old@example.test','',now(),'{}'),
  ('d3000000-0000-4000-8000-000000000005','authenticated','authenticated','mm-assigner@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d3000000-0000-4000-8000-000000000001','Mm','Admin','mm_admin'),
  ('d3000000-0000-4000-8000-000000000002','Mm','Viewer','mm_viewer'),
  ('d3000000-0000-4000-8000-000000000003','Worker','A','mm_operator'),
  ('d3000000-0000-4000-8000-000000000004','Mm','Old','mm_old'),
  ('d3000000-0000-4000-8000-000000000005','Mm','Assigner','mm_assigner');
insert into public.app_user_roles(user_id, role_id)
select 'd3000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d3000000-0000-4000-8000-000000000002','machines.list'),
  ('d3000000-0000-4000-8000-000000000003','pipe_making.my_machines'),
  ('d3000000-0000-4000-8000-000000000003','pipe_making.load_strip'),
  ('d3000000-0000-4000-8000-000000000004','operators.list'),
  ('d3000000-0000-4000-8000-000000000005','machines.list'),
  ('d3000000-0000-4000-8000-000000000005','operators.assign');
insert into public.app_roles(id, name) values ('d3100000-0000-4000-8000-000000000001', 'MM old setup');
insert into public.app_role_access(role_id, access_key) values
  ('d3100000-0000-4000-8000-000000000001','operators.list'), ('d3100000-0000-4000-8000-000000000001','machines.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd3000000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.machine(p_name text) returns uuid language sql
as $$ select id from public.pipe_machines where name = p_name $$;
create function pg_temp.mold(p_code text) returns uuid language sql
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.op() returns uuid language sql as $$ select 'd3000000-0000-4000-8000-000000000003'::uuid $$;
grant execute on function pg_temp.as_user(integer), pg_temp.machine(text), pg_temp.mold(text), pg_temp.op() to authenticated;

-- 1-5: USR-008 grants. The migration moved every operators.list grant; the same helper moves these fixture grants.
select lives_ok($$ select private.move_access_grants('operators.list', 'machines.list') $$, 'operators.list grants move to machines.list');
select ok(exists(select 1 from public.app_user_access where user_id = 'd3000000-0000-4000-8000-000000000004' and access_key = 'machines.list'),
  'a user who had operators.list now has machines.list');
select is((select count(*)::int from public.app_role_access where role_id = 'd3100000-0000-4000-8000-000000000001' and access_key = 'machines.list'),
  1, 'a role that had both keys keeps one machines.list row');
select is((select count(*)::int from public.app_role_access where access_key = 'operators.list')
  + (select count(*)::int from public.app_user_access where access_key = 'operators.list'), 0, 'no grant is left on operators.list');
select is((select is_active from public.app_access_catalog where key = 'operators.list'), false, 'operators.list stays in the catalog, inactive');

-- Setup as the admin: RT-4060 and SQ-50; Ali on M4.
select pg_temp.as_user(1);
set local role authenticated;
select lives_ok($$
  select public.save_pipe_mold(null,'RT-4060',40,60,200,true);
  select public.save_pipe_mold(null,'SQ-50',50,50,250,true);
  select public.set_machine_setup(pg_temp.machine('M1'), pg_temp.mold('RT-4060'), null);
  select public.assign_pipe_operator(pg_temp.op(), pg_temp.machine('M4'));
$$, 'the admin adds two molds, puts RT-4060 on M1 and Ali on M4');

-- 7-10: FR-SET-010, an inactive machine refuses setup and operator changes.
select lives_ok($$ select public.save_pipe_machine(pg_temp.machine('M4'), 'M4', null, false) $$, 'M4 is made inactive');
select throws_ok($$ select public.set_machine_setup(pg_temp.machine('M4'), pg_temp.mold('RT-4060'), null) $$,
  'P0001', 'M4 is inactive. Turn it on in Edit machine first.', 'mold and gauge are refused on an inactive machine');
select throws_ok($$ select public.assign_pipe_operator(pg_temp.op(), pg_temp.machine('M4')) $$,
  'P0001', 'M4 is inactive. Turn it on in Edit machine first.', 'assigning is refused on an inactive machine');
select throws_ok($$ select public.unassign_pipe_operator(pg_temp.op(), pg_temp.machine('M4')) $$,
  'P0001', 'M4 is inactive. Turn it on in Edit machine first.', 'removing an operator is refused on an inactive machine');

-- 11-13: a running process on M1 (inserted directly: only its status matters here).
reset role;
select set_config('factoryapp.pipe_write', 'on', true);
insert into public.pipe_runs(machine_id, mold_id, mold_code, mold_strip_width_mm, started_by, started_at)
select pg_temp.machine('M1'), pg_temp.mold('RT-4060'), 'RT-4060', 200, 'd3000000-0000-4000-8000-000000000001', '2026-11-30 08:10+05';
select set_config('factoryapp.pipe_write', 'off', true);
set local role authenticated;
select throws_ok($$ select public.set_machine_setup(pg_temp.machine('M1'), pg_temp.mold('SQ-50'), null) $$,
  'P0001', 'Finish the process on M1 before changing the mold.', 'mold and gauge are still refused while a process runs');
select lives_ok($$ select public.assign_pipe_operator(pg_temp.op(), pg_temp.machine('M1')) $$, 'an operator can be added while a process runs');
select lives_ok($$ select public.unassign_pipe_operator(pg_temp.op(), pg_temp.machine('M1')) $$, 'an operator can be removed while a process runs');

-- 14-15: access stays per operation.
select pg_temp.as_user(2);
select throws_ok($$ select public.assign_pipe_operator(pg_temp.op(), pg_temp.machine('M2')) $$,
  '42501', 'You don''t have access to do this.', 'Machines list alone can''t assign');
select throws_ok($$ select public.set_machine_setup(pg_temp.machine('M2'), pg_temp.mold('SQ-50'), null) $$,
  '42501', 'You don''t have access to do this.', 'Machines list alone can''t set the mold');

-- 16-19: the operator picker needs Assign operators, and shows the username (never the email).
select throws_ok($$ select * from public.list_pipe_operator_candidates() $$,
  '42501', 'You don''t have access to do this.', 'Machines list alone can''t open the operator picker');
select pg_temp.as_user(5);
select ok((select count(*) from public.list_pipe_operator_candidates() where user_id = pg_temp.op()) = 1,
  'Assign operators lists Ali in the picker');
select is((select display_name || ' / ' || username from public.list_pipe_operator_candidates() where user_id = pg_temp.op()),
  'Worker A / mm_operator', 'The picker gets the username with the name');
select is(pg_get_function_result('public.list_pipe_operator_candidates()'::regprocedure),
  'TABLE(user_id uuid, display_name text, username text, machine_ids uuid[], machine_names text[])',
  'The picker returns names, username and machines only: no email');

-- 20-23: people on machines, with Machines list; names only.
select pg_temp.as_user(3);
select throws_ok($$ select * from public.list_pipe_machine_people() $$,
  '42501', 'You don''t have access to do this.', 'without Machines list the people list is refused');
select pg_temp.as_user(2);
select results_eq($$ select m.name, p.first_name || ' ' || p.last_name, p.kind from public.list_pipe_machine_people() p join public.pipe_machines m on m.id = p.machine_id
  where m.name in ('M1','M4') order by 1, 3 $$,
  $$ values ('M1'::text, 'Mm Admin'::text, 'started_run'::text), ('M4', 'Worker A', 'operator') $$,
  'Machines list reads operator names and who started the running process');
select is(pg_get_function_result('public.list_pipe_machine_people()'::regprocedure),
  'TABLE(machine_id uuid, user_id uuid, first_name text, last_name text, kind text, at timestamp with time zone)', 'the people list returns no email or username');
select is((select at from public.list_pipe_machine_people() where kind = 'started_run' and machine_id = pg_temp.machine('M1')),
  '2026-11-30 08:10+05'::timestamptz, 'the running process shows when it started');

-- 24: turned on again, M4 can be set up.
select pg_temp.as_user(1);
select lives_ok($$
  select public.save_pipe_machine(pg_temp.machine('M4'), 'M4', null, true);
  select public.set_machine_setup(pg_temp.machine('M4'), pg_temp.mold('SQ-50'), null);
$$, 'an active machine can be set up again');

-- 25-26: R-66-1, set_machine_setup still reads the mold for share, before the gauge.
reset role;
select ok((select prosrc from pg_catalog.pg_proc where oid = 'public.set_machine_setup(uuid,uuid,uuid)'::regprocedure)
  like '%from public.pipe_molds where id = p_mold_id for share;%', 'set_machine_setup still locks the mold it attaches');
select ok((select strpos(prosrc, 'from public.pipe_molds where id = p_mold_id') < strpos(prosrc, 'from public.pipe_gauges where id = p_gauge_id')
  from pg_catalog.pg_proc where oid = 'public.set_machine_setup(uuid,uuid,uuid)'::regprocedure), 'the mold is read before the gauge');

select * from finish();
rollback;
