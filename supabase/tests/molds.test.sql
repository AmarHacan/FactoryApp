begin;

-- Molds deactivate guard (PROP-017; docs/36 FR-SET-001, FR-PIP-031).
select plan(12);

-- Users: 1 has the Admin role; 2 has the Molds list view only.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d1000000-0000-4000-8000-000000000001','authenticated','authenticated','mold-admin@example.test','',now(),'{}'),
  ('d1000000-0000-4000-8000-000000000002','authenticated','authenticated','mold-viewer@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d1000000-0000-4000-8000-000000000001','Mold','Admin','mold_admin'),
  ('d1000000-0000-4000-8000-000000000002','Mold','Viewer','mold_viewer');
insert into public.app_user_roles(user_id, role_id)
select 'd1000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values ('d1000000-0000-4000-8000-000000000002','molds.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd1000000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.machine(p_name text) returns uuid language sql
as $$ select id from public.pipe_machines where name = p_name $$;
create function pg_temp.mold(p_code text) returns uuid language sql
as $$ select id from public.pipe_molds where code = p_code $$;
grant execute on function pg_temp.as_user(integer), pg_temp.machine(text), pg_temp.mold(text) to authenticated;

select pg_temp.as_user(1);
set local role authenticated;

-- 1-2: a mold on two machines.
select lives_ok($$ select public.save_pipe_mold(null,'RT-4060',40,60,200,true) $$, 'the admin adds RT-4060');
select lives_ok($$
  select public.set_machine_setup(pg_temp.machine('M3'), pg_temp.mold('RT-4060'), null);
  select public.set_machine_setup(pg_temp.machine('M1'), pg_temp.mold('RT-4060'), null);
$$, 'RT-4060 goes on M3 and M1');

-- 3-5: FR-SET-001, refused while attached; other edits still save.
select throws_ok($$ select public.save_pipe_mold(pg_temp.mold('RT-4060'),'RT-4060',40,60,200,false) $$,
  'P0001', 'RT-4060 is on M1, M3. Change their mold first.', 'a mold on machines can''t be made inactive (names sorted)');
select is((select is_active from public.pipe_molds where code = 'RT-4060'), true, 'the refused mold stays active');
select lives_ok($$ select public.save_pipe_mold(pg_temp.mold('RT-4060'),'RT-4060',40,65,200,true) $$,
  'an attached mold can still be edited while it stays active');

-- 6-8: allowed once no machine has it; then it can't be attached.
select lives_ok($$
  select public.set_machine_setup(pg_temp.machine('M1'), null, null);
  select public.set_machine_setup(pg_temp.machine('M3'), null, null);
$$, 'M1 and M3 drop the mold');
select lives_ok($$ select public.save_pipe_mold(pg_temp.mold('RT-4060'),'RT-4060',40,65,200,false) $$,
  'a mold on no machine can be made inactive');
select throws_ok($$ select public.set_machine_setup(pg_temp.machine('M2'), pg_temp.mold('RT-4060'), null) $$,
  'P0001', 'Choose an active mold', 'an inactive mold can''t be put on a machine');

-- 9-10: reactivating is always allowed.
select lives_ok($$ select public.save_pipe_mold(pg_temp.mold('RT-4060'),'RT-4060',40,65,200,true) $$, 'the mold is made active again');
select is((select is_active from public.pipe_molds where code = 'RT-4060'), true, 'RT-4060 is active');

-- 11: without Add / edit molds.
select pg_temp.as_user(2);
select throws_ok($$ select public.save_pipe_mold(pg_temp.mold('RT-4060'),'RT-4060',40,65,200,false) $$,
  '42501', 'You don''t have access to do this.', 'the Molds list view alone can''t save a mold');

-- 12: machine setup waits for a mold being deactivated (share lock on the mold).
reset role;
select ok((select prosrc from pg_catalog.pg_proc where oid = 'public.set_machine_setup(uuid,uuid,uuid)'::regprocedure)
  like '%from public.pipe_molds where id = p_mold_id for share;%', 'set_machine_setup locks the mold it attaches');

select * from finish();
rollback;
