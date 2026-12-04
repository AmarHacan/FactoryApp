begin;

-- PROP-022 (PIP-021 chunk 3): list_pipe_people() names the people in Pipe making records, for any Pipe making view.
select plan(5);

-- Users: 1 Admin; 2 a recorder with On machine only; 3 an operator who started a process; 4 no Pipe making view; 5 in no record.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d5000000-0000-4000-8000-000000000001','authenticated','authenticated','pp-admin@example.test','',now(),'{}'),
  ('d5000000-0000-4000-8000-000000000002','authenticated','authenticated','pp-viewer@example.test','',now(),'{}'),
  ('d5000000-0000-4000-8000-000000000003','authenticated','authenticated','pp-operator@example.test','',now(),'{}'),
  ('d5000000-0000-4000-8000-000000000004','authenticated','authenticated','pp-none@example.test','',now(),'{}'),
  ('d5000000-0000-4000-8000-000000000005','authenticated','authenticated','pp-other@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d5000000-0000-4000-8000-000000000001','Pp','Admin','pp_admin'),
  ('d5000000-0000-4000-8000-000000000002','Pp','Viewer','pp_viewer'),
  ('d5000000-0000-4000-8000-000000000003','Kashif','Ali','pp_operator'),
  ('d5000000-0000-4000-8000-000000000004','Pp','None','pp_none'),
  ('d5000000-0000-4000-8000-000000000005','Pp','Other','pp_other');
insert into public.app_user_roles(user_id, role_id)
select 'd5000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d5000000-0000-4000-8000-000000000002','pipe_making.on_machine'),
  ('d5000000-0000-4000-8000-000000000004','washing.ready');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd5000000-0000-4000-8000-00000000000' || p_n, true) $$;
grant execute on function pg_temp.as_user(integer) to authenticated;

-- A process on M1 started by the operator (inserted directly: only its starter matters here).
select pg_temp.as_user(1);
set local role authenticated;
do $$ begin perform public.save_pipe_mold(null,'PP-50',50,50,200,true); end $$;
reset role;
select set_config('factoryapp.pipe_write', 'on', true);
insert into public.pipe_runs(machine_id, mold_id, mold_code, mold_strip_width_mm, started_by, started_at)
select (select id from public.pipe_machines where name = 'M1'), (select id from public.pipe_molds where code = 'PP-50'), 'PP-50', 200,
  'd5000000-0000-4000-8000-000000000003', now();
select set_config('factoryapp.pipe_write', 'off', true);
set local role authenticated;

select is(pg_get_function_result('public.list_pipe_people()'::regprocedure), 'TABLE(user_id uuid, first_name text, last_name text)',
  'only id, first and last name: no username or email');
select pg_temp.as_user(4);
select throws_ok($$ select * from public.list_pipe_people() $$, '42501', 'You don''t have access to do this.',
  'refused without a Pipe making view');
select pg_temp.as_user(2);
select is((select first_name || ' ' || last_name from public.list_pipe_people() where user_id = 'd5000000-0000-4000-8000-000000000003'),
  'Kashif Ali', 'a recorder with only On machine gets the name of who started a process');
select is((select count(*)::integer from public.list_pipe_people() where user_id = 'd5000000-0000-4000-8000-000000000005'), 0,
  'people in no Pipe making record are not listed');
select is((select count(*)::integer from public.list_pipe_people() where user_id = 'd5000000-0000-4000-8000-000000000002'), 0,
  'the caller is not listed unless they are in a record');

select * from finish();
rollback;
