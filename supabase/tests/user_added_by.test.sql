begin;

-- "Added by" keeps the creator's name after the creator is deleted (USR-009 follow-up; FR-USR-006, FR-USR-022).
-- Users: 1 and 2 admins; 3 created by 2; 4 a worker with no Users list key.
select plan(5);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('dab00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'ab-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 4) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('dab00000-0000-4000-8000-00000000000' || n)::uuid, (array['Ada','Bilal','Kamran','Dua'])[n], 'Test', 'ab_user_' || n
from generate_series(1, 4) n;
update public.app_users set created_by = 'dab00000-0000-4000-8000-000000000002' where user_id = 'dab00000-0000-4000-8000-000000000003';
insert into public.app_user_roles(user_id, role_id)
select u, (select id from public.app_roles where is_admin)
from unnest(array['dab00000-0000-4000-8000-000000000001','dab00000-0000-4000-8000-000000000002']::uuid[]) u;

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'dab00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.uid(p_n integer) returns uuid language sql as $$ select ('dab00000-0000-4000-8000-00000000000' || p_n)::uuid $$;
grant execute on function pg_temp.as_user(integer), pg_temp.uid(integer) to authenticated;

set local role authenticated;
select pg_temp.as_user(1);
select is(public.app_user_added_by(pg_temp.uid(3)), 'Bilal Test', 'an admin sees who added the user');
select lives_ok($$ select public.delete_app_user(pg_temp.uid(2), 'Left') $$, 'the creator is deleted');
select is(public.app_user_added_by(pg_temp.uid(3)), 'Bilal Test', 'the name is kept after the creator is deleted');
select pg_temp.as_user(3);
select is(public.app_user_added_by(pg_temp.uid(3)), 'Bilal Test', 'users see who added themselves');
select pg_temp.as_user(4);
select is(public.app_user_added_by(pg_temp.uid(3)), null, 'a user without Users list gets no name for someone else');

select * from finish();
rollback;
