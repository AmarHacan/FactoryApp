begin;

-- Delete a user (USR-009, PROP-056, DEC-078; users-frd FR-USR-020-023, U1-U6).
-- Users: 1 and 2 admins; 3 a worker with a role, an extra key, a machine and a session; 4 a worker with no admin.
select plan(20);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9b00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'du-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 5) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9b00000-0000-4000-8000-00000000000' || n)::uuid, (array['Ada','Bilal','Kamran','Dua'])[n], 'Test', 'du_user_' || n
from generate_series(1, 4) n;
insert into public.app_user_roles(user_id, role_id)
select u, (select id from public.app_roles where is_admin)
from unnest(array['d9b00000-0000-4000-8000-000000000001','d9b00000-0000-4000-8000-000000000002']::uuid[]) u;
insert into public.app_roles(id, name) values ('d9b10000-0000-4000-8000-000000000001', 'DU Washing');
insert into public.app_role_access(role_id, access_key) values ('d9b10000-0000-4000-8000-000000000001', 'washing.ready');
insert into public.app_user_roles(user_id, role_id) values
  ('d9b00000-0000-4000-8000-000000000003', 'd9b10000-0000-4000-8000-000000000001'),
  ('d9b00000-0000-4000-8000-000000000004', 'd9b10000-0000-4000-8000-000000000001');
insert into public.app_user_access(user_id, access_key) values ('d9b00000-0000-4000-8000-000000000003', 'washing.start');
insert into auth.sessions(id, user_id) values ('d9b90000-0000-4000-8000-000000000001', 'd9b00000-0000-4000-8000-000000000003');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9b00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.uid(p_n integer) returns uuid language sql as $$ select ('d9b00000-0000-4000-8000-00000000000' || p_n)::uuid $$;
grant execute on function pg_temp.as_user(integer), pg_temp.uid(integer) to authenticated;

set local role authenticated;
select pg_temp.as_user(1);
select public.assign_pipe_operator(pg_temp.uid(3), (select id from public.pipe_machines where name = 'M1'));

-- 1-5. Who and what is refused (FR-USR-023, U1, U5, U6).
select pg_temp.as_user(4);
select throws_ok($$ select public.delete_app_user(pg_temp.uid(3), 'Left') $$, '42501', 'Only an admin can do this.', 'only an admin deletes a user');
select pg_temp.as_user(1);
select throws_ok($$ select public.delete_app_user(pg_temp.uid(3), '   ') $$, '22023', 'Type a reason.', 'a reason is required');
select throws_ok($$ select public.delete_app_user(pg_temp.uid(1), 'Me') $$, 'P0001', 'You can''t delete yourself.', 'you can''t delete yourself');
select throws_ok($$ select public.delete_app_role('d9b10000-0000-4000-8000-000000000001') $$, 'P0001',
  '2 users have this role. Change their roles first.', 'a role with users can''t be deleted (before)');
select throws_ok($$ select public.delete_app_user(gen_random_uuid(), 'Left') $$, 'P0001', 'User not found', 'an unknown user is refused');

-- 6-14. What delete does (FR-USR-022, U2-U4).
select lives_ok($$ select public.delete_app_user(pg_temp.uid(3), '  Left the company ') $$, 'the admin deletes Kamran with a reason');
reset role;
select is((select (is_deleted, is_active, delete_reason, deleted_by = pg_temp.uid(1), deleted_at is not null, first_name)::text
    from public.app_users where user_id = pg_temp.uid(3)),
  '(t,f,"Left the company",t,t,Kamran)', 'soft delete: the row stays with its name, inactive, with who, when and the reason');
select is((select count(*)::integer from public.app_user_roles where user_id = pg_temp.uid(3))
    + (select count(*)::integer from public.app_user_access where user_id = pg_temp.uid(3)), 0, 'roles and extra access are removed');
select is((select count(*)::integer from public.pipe_machine_operators where user_id = pg_temp.uid(3)), 0, 'machine assignments end');
select is((select count(*)::integer from public.pipe_machine_operator_log where user_id = pg_temp.uid(3) and from_machine_id is not null), 1,
  '... logged as an unassign');
select is((select count(*)::integer from auth.sessions where user_id = pg_temp.uid(3)), 0, 'every session ends');
select is((select (action, new->>'reason', old->'roles' ? 'DU Washing', jsonb_array_length(old->'machine_ids'))::text
    from public.app_access_log where entity = 'user' and entity_id = pg_temp.uid(3) and action = 'delete'),
  '(delete,"Left the company",t,1)', 'the users audit keeps the delete, the reason, and what the user had');
set local role authenticated;
select pg_temp.as_user(1);
select is((select count(*)::integer from public.app_users where user_id = pg_temp.uid(3)), 0, 'the Users list no longer shows them');
select ok(not exists(select 1 from public.list_pipe_operator_candidates() where user_id = pg_temp.uid(3)), '... nor the operator picker');
select is((select count(*)::integer from public.app_users where username like 'du_user_%'), 3, 'the others are still listed');

-- 15-18. No restore, no edit, username kept forever (U2, U4).
select throws_ok($$ select public.delete_app_user(pg_temp.uid(3), 'Again') $$, 'P0001', 'User not found', 'a deleted user can''t be deleted again');
select throws_ok($$ select public.set_app_user_active(pg_temp.uid(3), true) $$, 'P0001', 'This user was deleted.', 'nor enabled');
select throws_ok($$ select public.save_app_user(pg_temp.uid(3), 'Kamran', 'New', '{d9b10000-0000-4000-8000-000000000001}', '{}') $$,
  'P0001', 'This user was deleted.', 'nor edited');
select throws_ok($$ select public.create_app_user(pg_temp.uid(5), 'Other', 'Person', 'du_user_3', '{d9b10000-0000-4000-8000-000000000001}', '{}') $$,
  'P0001', '“du_user_3” is already used. Try another username.', 'the username can''t be used again');

-- 19-20. Role screens: the deleted user no longer counts (FR-USR-022).
select is((select count(*)::integer from public.app_user_roles where role_id = 'd9b10000-0000-4000-8000-000000000001'), 1,
  'the role now has one user');
select throws_ok($$ select public.delete_app_role('d9b10000-0000-4000-8000-000000000001') $$, 'P0001',
  '1 user has this role. Change their roles first.', 'and its delete names only the users still listed');

select * from finish();
rollback;
