begin;

-- The user's language (PROP-024; LNG-001 FR-LNG-001): default English, set by an admin, logged, returned by my_access.
select plan(14);

-- Users: 1 an admin; 2 a worker with a view; 3 and 4 logins made by admin-users.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('ad000000-0000-4000-8000-000000000001','authenticated','authenticated','lng-admin@example.test','',now(),'{}'),
  ('ad000000-0000-4000-8000-000000000002','authenticated','authenticated','lng-worker@example.test','',now(),'{}'),
  ('ad000000-0000-4000-8000-000000000003','authenticated','authenticated','lng-new-zh@example.test','',now(),'{}'),
  ('ad000000-0000-4000-8000-000000000004','authenticated','authenticated','lng-new-en@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('ad000000-0000-4000-8000-000000000001','Ada','Lang','lng_admin'),
  ('ad000000-0000-4000-8000-000000000002','Chand','Lang','lng_worker');
insert into public.app_user_roles(user_id, role_id)
values ('ad000000-0000-4000-8000-000000000001', (select id from public.app_roles where is_admin));
insert into public.app_user_access(user_id, access_key) values ('ad000000-0000-4000-8000-000000000002','washing.ready');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'ad000000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.lang(p_n integer) returns text language sql
as $$ select language from public.app_users where user_id = ('ad000000-0000-4000-8000-00000000000' || p_n)::uuid $$;
grant execute on function pg_temp.as_user(integer), pg_temp.lang(integer) to authenticated;

-- 1-2: the column.
select is(pg_temp.lang(2), 'en', 'a user starts in English');
select throws_ok($$ update public.app_users set language = 'fr' where user_id = 'ad000000-0000-4000-8000-000000000002' $$,
  '23514', null, 'the column refuses a language other than en and zh');

set local role authenticated;

-- 3-7: Edit user (save_app_user).
select pg_temp.as_user(1);
select lives_ok($$ select public.save_app_user('ad000000-0000-4000-8000-000000000002', 'Chand', 'Lang', '{}',
  array['washing.ready'], 'zh') $$, 'the admin sets a user to Chinese');
select is(pg_temp.lang(2), 'zh', 'the language is saved');
select lives_ok($$ select public.save_app_user('ad000000-0000-4000-8000-000000000002', 'Chand', 'Lang', '{}',
  array['washing.ready']) $$, 'a save without the language works as before');
select is(pg_temp.lang(2), 'zh', 'a save without the language keeps it');
select throws_ok($$ select public.save_app_user('ad000000-0000-4000-8000-000000000002', 'Chand', 'Lang', '{}',
  array['washing.ready'], 'fr') $$, 'P0001', 'Choose English or Chinese.', 'a language other than en and zh is refused');

-- 8: a user without the Users access (not an admin) is refused.
select pg_temp.as_user(2);
select throws_ok($$ select public.save_app_user('ad000000-0000-4000-8000-000000000002', 'Chand', 'Lang', '{}',
  array['washing.ready'], 'en') $$, '42501', 'Only an admin can do this.', 'a non-admin can''t set a language');

-- 9: my_access still returns a non-admin's own row, now with the language.
select is((select (is_admin, username, language)::text from public.my_access()), (false, 'lng_worker', 'zh')::text,
  'a non-admin gets their own row with their language');

-- 10-12: Add user (create_app_user).
select pg_temp.as_user(1);
select lives_ok($$ select public.create_app_user('ad000000-0000-4000-8000-000000000003', 'Fiza', 'Lang', 'lng_new_zh',
  '{}', array['washing.ready'], 'zh') $$, 'the admin creates a user in Chinese');
select lives_ok($$ select public.create_app_user('ad000000-0000-4000-8000-000000000004', 'Gul', 'Lang', 'lng_new_en',
  '{}', array['washing.ready']) $$, 'a create without the language works as before');
select is(array[pg_temp.lang(3), pg_temp.lang(4)], array['zh', 'en'], 'create saves the language, English by default');

-- 13-14: the audit and the grants.
reset role;
select is((select array_agg((old->>'language') || '>' || (new->>'language') order by id) from public.app_access_log
  where entity_id = 'ad000000-0000-4000-8000-000000000002' and action = 'update'), array['en>zh', 'zh>zh'],
  'a language change is logged like any other user edit');
select ok(not has_function_privilege('anon', 'public.my_access()', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.my_access()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.save_app_user(uuid, text, text, uuid[], text[], text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.save_app_user(uuid, text, text, uuid[], text[], text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.create_app_user(uuid, text, text, text, uuid[], text[], text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.create_app_user(uuid, text, text, text, uuid[], text[], text)', 'EXECUTE'),
  'the recreated functions keep their grants');

select * from finish();
rollback;
