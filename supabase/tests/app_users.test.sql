begin;

-- Users, roles and access (PROP-015; docs/03 §3a FR-USR-005, 008, 009, 012, 015, 016; FR-ACC-002–006).
select plan(48);

-- Users: 1 and 2 admins; 3 a worker with a role; 4 without access; 5 disabled; 6 and 7 logins made by admin-users.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('ac000000-0000-4000-8000-000000000001','authenticated','authenticated','acc-admin-1@example.test','',now(),'{}'),
  ('ac000000-0000-4000-8000-000000000002','authenticated','authenticated','acc-admin-2@example.test','',now(),'{}'),
  ('ac000000-0000-4000-8000-000000000003','authenticated','authenticated','acc-worker@example.test','',now(),'{}'),
  ('ac000000-0000-4000-8000-000000000004','authenticated','authenticated','acc-none@example.test','',now(),'{}'),
  ('ac000000-0000-4000-8000-000000000005','authenticated','authenticated','acc-off@example.test','',now(),'{}'),
  ('ac000000-0000-4000-8000-000000000006','authenticated','authenticated','acc-new@example.test','',now(),'{}'),
  ('ac000000-0000-4000-8000-000000000007','authenticated','authenticated','acc-refused@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('ac000000-0000-4000-8000-000000000001','Ada','One','acc_admin_1'),
  ('ac000000-0000-4000-8000-000000000002','Bilal','Two','acc_admin_2'),
  ('ac000000-0000-4000-8000-000000000003','Chand','Three','acc_worker'),
  ('ac000000-0000-4000-8000-000000000004','Dua','Four','acc_none'),
  ('ac000000-0000-4000-8000-000000000005','Esa','Five','acc_off');
insert into public.app_user_roles(user_id, role_id)
select u, (select id from public.app_roles where is_admin)
from unnest(array['ac000000-0000-4000-8000-000000000001','ac000000-0000-4000-8000-000000000002']::uuid[]) u;
insert into public.app_user_access(user_id, access_key) values
  ('ac000000-0000-4000-8000-000000000005','washing.ready'), ('ac000000-0000-4000-8000-000000000005','washing.start');
update public.app_users set is_active = false where user_id = 'ac000000-0000-4000-8000-000000000005';
insert into auth.sessions(id, user_id) values ('ac900000-0000-4000-8000-000000000001','ac000000-0000-4000-8000-000000000003');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'ac000000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.role_id(p_name text) returns uuid language sql
as $$ select id from public.app_roles where lower(name) = lower(p_name) $$;
grant execute on function pg_temp.as_user(integer), pg_temp.role_id(text) to authenticated;

-- 1-4: the starting role and the catalog (FR-ACC-004, FR-USR-015).
select is((select array_agg(name) from public.app_roles), array['Admin'], 'only Admin exists at the start');
select throws_ok($$ update public.app_roles set name = 'Boss' where is_admin $$, 'P0001', 'Admin can''t be changed.',
  'Admin can''t be renamed');
select is((select array_agg(c.key order by c.key) from public.app_access_catalog c
  where c.is_active and c.kind = 'operation'
    and not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosrc like '%''' || c.key || '''%')), null,
  'every active operation key is checked by at least one function');
select is((select array_agg(p.oid::regprocedure::text order by 1) from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and p.provolatile = 'v' and p.prokind = 'f'
    and p.prorettype <> 'pg_catalog.trigger'::pg_catalog.regtype
    and pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
    and p.prosrc not like '%require_access%' and p.prosrc not like '%require_admin%'
    and p.prosrc not like '%pipe_require_operate%'
    -- The caller's own messages, phone and switches, and their own heartbeat; every signed-in user may (PROP-033, PROP-034,
    -- PROP-057; docs/43 FR-NTF-005, 008, 010; users-frd FR-USR-024); and closing their own View as session (PROP-058,
    -- FR-USR-033: Exit always works).
    and p.proname not in ('mark_notifications_read', 'register_push_token', 'remove_push_token', 'set_notification_push',
      'save_presence', 'end_view_as')), null,
  'every save function the app can call checks access');

set local role authenticated;

-- 5-7: what each user gets (FR-ACC-005).
select pg_temp.as_user(1);
select is((select (is_admin, roles, cardinality(access_keys))::text from public.my_access()),
  (true, array['Admin'], (select count(*)::integer from public.app_access_catalog where is_active))::text,
  'an Admin-role user has every active key');
select is((select count(*)::integer from public.app_users), 5, 'an admin sees every user');
select pg_temp.as_user(4);
select is((select (is_admin, roles, access_keys)::text from public.my_access()), (false, '{}'::text[], '{}'::text[])::text,
  'a user with no role and no extra access has nothing');

-- 8-9: only an admin manages roles and users (FR-USR-001, 016).
select is((select count(*)::integer from public.app_users), 1, 'a user sees only their own row');
select throws_ok($$ select public.save_app_role(null, 'Hack', array['receiving.available']) $$, '42501', 'Only an admin can do this.',
  'a non-admin cannot save a role');

-- 10-16: role rules (FR-ACC-002).
select pg_temp.as_user(1);
select throws_ok($$ select public.save_app_role(null, '  ', array['receiving.available']) $$, 'P0001', 'Enter a role name.',
  'a role needs a name');
select throws_ok($$ select public.save_app_role(null, 'Coil receiver', '{}') $$, 'P0001', 'Tick at least one view.',
  'a role needs a view');
select throws_ok($$ select public.save_app_role(null, 'Coil receiver', array['receiving.receive_coil']) $$, 'P0001',
  'Receive coil needs the Available view', 'an operation needs its view');
select throws_ok($$ select public.save_app_role(null, 'Coil receiver', array['receiving.nothing']) $$, 'P0001',
  'Unknown access: receiving.nothing', 'an unknown key is refused');
select lives_ok($$ select public.save_app_role(null, 'Coil receiver', array['receiving.available', 'receiving.receive_coil']) $$,
  'the admin adds Coil receiver');
select throws_ok($$ select public.save_app_role(null, 'coil RECEIVER', array['receiving.available']) $$, 'P0001',
  '“coil RECEIVER” is already a role.', 'role names are unique ignoring case');
select throws_ok($$ select public.save_app_role(pg_temp.role_id('Admin'), 'Admin', array['receiving.available']) $$, 'P0001',
  'Admin can''t be changed.', 'Admin can''t be edited');

-- 17-23: user access = roles + extra (FR-USR-005).
select throws_ok($$ select public.save_app_user('ac000000-0000-4000-8000-000000000003', 'Chand', 'Three',
  array[pg_temp.role_id('Admin'), pg_temp.role_id('Coil receiver')], '{}') $$, 'P0001', 'Admin can''t be combined with other roles.',
  'Admin can''t be combined with other roles');
select throws_ok($$ select public.save_app_user('ac000000-0000-4000-8000-000000000003', 'Chand', 'Three', '{}', array['washing.start']) $$,
  'P0001', 'Start washing needs the Ready to wash view', 'an extra operation needs its view');
select throws_ok($$ select public.save_app_user('ac000000-0000-4000-8000-000000000003', 'Chand', 'Three', '{}', '{}') $$,
  'P0001', 'Give a role or tick at least one view.', 'a user needs a role or a view');
select lives_ok($$ select public.save_app_user('ac000000-0000-4000-8000-000000000003', 'Chand', 'Three',
  array[pg_temp.role_id('Coil receiver')], array['receiving.available', 'washing.ready', 'washing.start']) $$,
  'the admin gives Coil receiver plus extra Washing access');
select is((select array_agg(access_key order by access_key) from public.app_user_access where user_id = 'ac000000-0000-4000-8000-000000000003'),
  array['washing.ready', 'washing.start'], 'an extra key the role already gives is dropped');
select pg_temp.as_user(3);
select is((select access_keys from public.my_access()),
  array['receiving.available', 'receiving.receive_coil', 'washing.ready', 'washing.start'], 'access is the union of the role and extra keys');
select throws_ok($$ select public.start_rolling(null, now(), null, null, 'ac800000-0000-4000-8000-000000000001') $$, '42501',
  'You don''t have access to do this.', 'a save function refuses a user without its key');

-- 24-25: Receiving entries need Receive coil.
select pg_temp.as_user(4);
select throws_ok($$ insert into public.receiving_drafts(coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
  values ('ACC-1',2,1000,5000,current_date,auth.uid()) $$, '42501', 'You don''t have access to do this.',
  'a user without Receive coil cannot add a receiving entry');
select pg_temp.as_user(3);
select lives_ok($$ insert into public.receiving_drafts(coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
  values ('ACC-1',2,1000,5000,current_date,auth.uid()) $$, 'a Coil receiver adds a receiving entry');

-- 26-27: disabled users (FR-USR-008).
select pg_temp.as_user(5);
select throws_ok($$ select public.start_washing(array[]::uuid[], now(), null, null, 'ac800000-0000-4000-8000-000000000002') $$, '42501',
  'This account is disabled. Ask your admin.', 'a disabled user is refused even with the key');
select is((select (is_active, access_keys)::text from public.my_access()), (false, '{}'::text[])::text,
  'a disabled user has no access');

-- 28-31: safety (FR-USR-009) and deleting roles (FR-ACC-003).
select pg_temp.as_user(1);
select throws_ok($$ select public.set_app_user_active('ac000000-0000-4000-8000-000000000001', false) $$, 'P0001',
  'You can''t disable yourself.', 'an admin cannot disable themselves');
select throws_ok($$ select public.save_app_user('ac000000-0000-4000-8000-000000000001', 'Ada', 'One', '{}', array['receiving.available']) $$,
  'P0001', 'You can''t remove your own Admin role.', 'an admin cannot remove their own Admin role');
select throws_ok($$ select public.delete_app_role(pg_temp.role_id('Coil receiver')) $$, 'P0001',
  '1 user has this role. Change their roles first.', 'a role in use cannot be deleted');
select throws_ok($$ select public.delete_app_role(pg_temp.role_id('Admin')) $$, 'P0001', 'Admin can''t be changed.',
  'Admin cannot be deleted');

-- 32-33: password reset checks the user before the function changes the auth password (R-59-2).
select throws_ok($$ select public.app_user_password_reset('ac000000-0000-4000-8000-0000000000ff') $$, 'P0001',
  'User not found', 'a password reset for an account without an app user is refused');
select pg_temp.as_user(3);
select throws_ok($$ select public.app_user_password_reset('ac000000-0000-4000-8000-000000000004') $$, '42501',
  'Only an admin can do this.', 'only an admin can reset a password');
select pg_temp.as_user(1);

-- 34-36: disable signs out; the log; deleting an unused role.
select lives_ok($$ select public.set_app_user_active('ac000000-0000-4000-8000-000000000003', false) $$, 'the admin disables a worker');
reset role;
select is((select count(*)::integer from auth.sessions where user_id = 'ac000000-0000-4000-8000-000000000003'), 0,
  'disabling ends their sessions');
select is((select array_agg(action order by id) from public.app_access_log where by = 'ac000000-0000-4000-8000-000000000001'),
  array['create', 'update', 'disable'], 'role create, user change and disable are logged with who did it');

-- 37-41: create adds the user and their access in one transaction; a refusal leaves no row and no log (R-61-1).
set local role authenticated;
select pg_temp.as_user(1);
select lives_ok($$ select public.create_app_user('ac000000-0000-4000-8000-000000000006', 'Fiza', 'Six', 'acc_new',
  array[pg_temp.role_id('Coil receiver')], '{}') $$, 'the admin creates a user with a role');
select is((select array_agg(r.name) from public.app_user_roles ur join public.app_roles r on r.id = ur.role_id
  where ur.user_id = 'ac000000-0000-4000-8000-000000000006'), array['Coil receiver'], 'the new user has their role');
select throws_ok($$ select public.create_app_user('ac000000-0000-4000-8000-000000000007', 'Gul', 'Seven', 'acc_refused', '{}', '{}') $$,
  'P0001', 'Give a role or tick at least one view.', 'a create without access is refused');
reset role;
select is((select count(*)::integer from public.app_users where user_id = 'ac000000-0000-4000-8000-000000000007')
  + (select count(*)::integer from public.app_access_log where entity_id = 'ac000000-0000-4000-8000-000000000007'), 0,
  'a refused create leaves no app user and no log row');
select ok(not has_function_privilege('authenticated', 'public.register_app_user(uuid, text, text, text)', 'EXECUTE'),
  'the app cannot add a user without their access');

-- 42-46: reset password: check first, then sessions and log only after the password changed (R-61-2).
insert into auth.sessions(id, user_id) values ('ac900000-0000-4000-8000-000000000002','ac000000-0000-4000-8000-000000000004');
set local role authenticated;
select throws_ok($$ select public.app_user_password_check('ac000000-0000-4000-8000-0000000000ff') $$, 'P0001',
  'User not found', 'the check refuses an account without an app user');
select pg_temp.as_user(4);
select throws_ok($$ select public.app_user_password_check('ac000000-0000-4000-8000-000000000006') $$, '42501',
  'Only an admin can do this.', 'the check refuses a non-admin');
select pg_temp.as_user(1);
select lives_ok($$ select public.app_user_password_check('ac000000-0000-4000-8000-000000000004') $$, 'the check passes for a user');
reset role;
select is((select count(*)::integer from auth.sessions where user_id = 'ac000000-0000-4000-8000-000000000004')::text || ' '
  || (select count(*)::integer from public.app_access_log where entity_id = 'ac000000-0000-4000-8000-000000000004'), '1 0',
  'the check ends no session and logs nothing');
set local role authenticated;
select pg_temp.as_user(1);
select public.app_user_password_reset('ac000000-0000-4000-8000-000000000004');
reset role;
select is((select count(*)::integer from auth.sessions where user_id = 'ac000000-0000-4000-8000-000000000004')::text || ' '
  || (select array_agg(action)::text from public.app_access_log where entity_id = 'ac000000-0000-4000-8000-000000000004'),
  '0 {reset_password}', 'the reset after the password change ends their sessions and logs it');

-- 47-48: back-fill usernames.
select is(private.backfill_username('Ali.Khan+1@example.test'), 'ali.khan_1', 'a username comes from the email''s local part');
select is(private.backfill_username('acc_worker@example.test'), 'acc_worker2', 'a taken username gets a number');

select * from finish();
rollback;
