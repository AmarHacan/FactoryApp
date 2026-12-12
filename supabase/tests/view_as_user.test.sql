begin;

-- View as user, read only (PROP-058, USR-011; view-as-user-frd FR-USR-029–034; DEC-080): Admin only, not self, an active
-- user; the Admin keeps their own session and the viewed user's access only narrows theirs; every write path is refused
-- with VIW01 while the view is on (a key check, an Admin function, the caller's own rows, a table, storage); the
-- heartbeat stays the Admin's with the view label; the view ends on Exit or after 30 minutes (server time); every view
-- is logged and the log keeps it.
select plan(30);

-- Users (sample names, P-41): 1 Admin; 2 machine operator on M1; 3 disabled; 4 a second Admin; 5 worker with nothing.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9e00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'viewas-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 5) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username, is_active)
select ('d9e00000-0000-4000-8000-00000000000' || n)::uuid, 'Person' || n, 'Test', 'viewas_user_' || n, n <> 3
from generate_series(1, 5) n;
insert into public.app_user_roles(user_id, role_id)
select u, id from public.app_roles, unnest(array['d9e00000-0000-4000-8000-000000000001', 'd9e00000-0000-4000-8000-000000000004']::uuid[]) u
where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9e00000-0000-4000-8000-000000000002', 'pipe_making.my_machines'), ('d9e00000-0000-4000-8000-000000000002', 'pipe_making.load_strip');
select set_config('factoryapp.pipe_write', 'on', true);
insert into public.pipe_machine_operators(user_id, machine_id, assigned_by)
select 'd9e00000-0000-4000-8000-000000000002', id, 'd9e00000-0000-4000-8000-000000000001' from public.pipe_machines where name = 'M1';
select set_config('factoryapp.pipe_write', 'off', true);

create function pg_temp.uid(p_n integer) returns uuid language sql
as $$ select ('d9e00000-0000-4000-8000-00000000000' || p_n)::uuid $$;
create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9e00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.open_views(p_n integer) returns integer language sql
as $$ select count(*)::integer from private.view_as_log where admin_id = pg_temp.uid(p_n) and ended_at is null and expires_at > now() $$;

-- Who may start (FR-USR-029, 030; V1).
select pg_temp.as_user(5);
select throws_ok($$ select public.start_view_as(pg_temp.uid(2)) $$, '42501', null, 'only an Admin can view as a user');
select pg_temp.as_user(1);
select throws_ok($$ select public.start_view_as(pg_temp.uid(1)) $$, '22023', 'You can''t view the app as yourself.', 'not yourself');
select throws_ok($$ select public.start_view_as(pg_temp.uid(3)) $$, '22023', 'Only an active user can be viewed.', 'not a disabled user');

-- Start: the viewed user's access comes back, the view is logged, 30 minutes on the server's clock.
select is((select (is_admin, 'pipe_making.my_machines' = any(access_keys), 'users.list' = any(access_keys), username,
    expires_at = now() + interval '30 minutes')::text from public.start_view_as(pg_temp.uid(2))),
  '(f,t,f,viewas_user_2,t)', 'start returns the operator''s access and the 30-minute expiry');
select is((select (user_id, started_at = now(), ended_at is null)::text from private.view_as_log where admin_id = pg_temp.uid(1)),
  (select (pg_temp.uid(2), true, true)::text), 'the view is logged: Admin, user, start');
select is((public.view_as_state()->>'user_id')::uuid, pg_temp.uid(2), 'view_as_state says who is viewed');

-- The overlay only narrows (FR-USR-030, 032; V4).
select is(array[private.is_admin(pg_temp.uid(1)), private.require_access('users.list'), private.require_access('pipe_making.my_machines')],
  array[false, false, true], 'while viewing, the Admin has the operator''s access, not their own');
select is((select machine_ids from public.my_pipe_access()), array[(select id from public.pipe_machines where name = 'M1')],
  'My machines lists the operator''s machines');
select is((select is_admin from public.my_access()), true, 'my_access is still the Admin''s own access');
select is(private.is_admin(pg_temp.uid(4)), true, 'other users'' checks are unchanged');

-- Every write path is refused with VIW01 (FR-USR-031; V3).
select throws_ok($$ insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
  values ('d9e10000-0000-4000-8000-000000000001','VAS-1',2.5,1250,4000,public.pipe_factory_date(),auth.uid()) $$,
  'VIW01', 'Read only while viewing as another user.', 'a table write');
select throws_ok($$ select public.save_customer(null, 'Customer V', 'Lahore', null, '0300-555 0101', true) $$,
  'VIW01', null, 'a function behind a key check (require_access)');
select throws_ok($$ select public.save_app_user(pg_temp.uid(5), 'Person5', 'Changed', array[]::uuid[], array[]::text[]) $$,
  'VIW01', null, 'an Admin function (require_admin)');
select throws_ok($$ select public.mark_notifications_read(null) $$, 'VIW01', null, 'the caller''s own messages');
select throws_ok($$ select public.register_push_token('ExponentPushToken[viewas]', 'android', 'en') $$, 'VIW01', null, 'the caller''s own phone');
select throws_ok($$ select public.start_view_as(pg_temp.uid(5)) $$, 'VIW01', null,
  'a new view while viewing a non-Admin needs Exit first');
select is(pg_temp.open_views(1), 1, 'and the refused call kept the view on');

-- The heartbeat stays the Admin's, labelled; the viewed user's presence is untouched (FR-USR-031; V5).
select public.save_presence('pipe-machine', 'android');
select is((select last_screen from public.app_user_presence where user_id = pg_temp.uid(1)), 'view-as › viewas_user_2 › pipe-machine',
  'the Admin''s heartbeat says whom they view');
select is((select count(*)::integer from public.app_user_presence where user_id = pg_temp.uid(2)), 0, 'the viewed user gets no heartbeat');

-- Exit: writes work again, and the log has the end (FR-USR-033).
select public.end_view_as();
select is((select (ended_at = now())::text from private.view_as_log where admin_id = pg_temp.uid(1)), 'true', 'Exit closes the view');
select lives_ok($$ select public.save_customer(null, 'Customer W', 'Lahore', null, '0300-555 0102', true) $$, 'after Exit, saves work');

-- Storage: no upload while viewing, even as a viewed Admin whose access the upload rule allows; the same upload works
-- without a view.
select count(*) from public.start_view_as(pg_temp.uid(4));
set local role authenticated;
select throws_ok($$ insert into storage.objects(bucket_id, name, owner) values ('dispatch-photos',
    'd9e20000-0000-4000-8000-000000000001/front-d9e20000-0000-4000-8000-000000000002.jpg', auth.uid()) $$,
  '42501', null, 'a file upload while viewing');
reset role;
select public.end_view_as();
set local role authenticated;
select lives_ok($$ insert into storage.objects(bucket_id, name, owner) values ('dispatch-photos',
    'd9e20000-0000-4000-8000-000000000001/back-d9e20000-0000-4000-8000-000000000003.jpg', auth.uid()) $$,
  'the same upload works without a view');
reset role;

-- Expiry: a view older than 30 minutes is off on the server, even if the app never called back.
insert into private.view_as_log(admin_id, user_id, started_at, expires_at)
values (pg_temp.uid(1), pg_temp.uid(2), now() - interval '31 minutes', now() - interval '1 minute');
select is(array[(public.view_as_state() is null)::text, private.is_admin(pg_temp.uid(1))::text], array['true', 'true'],
  'an expired view is off: the Admin has their own access');
select lives_ok($$ select public.save_customer(null, 'Customer X', 'Lahore', null, '0300-555 0103', true) $$, 'after the expiry, saves work');
select public.end_view_as();
select is((select count(*)::integer from private.view_as_log where admin_id = pg_temp.uid(1) and ended_at = expires_at), 1,
  'Exit after the expiry still works and closes it at the expiry time');

-- The log keeps every view (FR-USR-034).
select throws_ok($$ delete from private.view_as_log $$, 'P0001', 'The view log keeps every view.', 'no delete');
select throws_ok($$ update private.view_as_log set user_id = pg_temp.uid(4) $$, 'P0001', 'A view can only be closed, once.', 'no change');

-- The Activity card shows the last view (FR-USR-027).
select is((select a->'last_viewed'->>'admin' from public.user_activity(pg_temp.uid(2)) a), 'Person1 Test',
  'the Activity card names the Admin who last viewed as the user');

-- Every public table has the guard but the heartbeat (a new table must add it).
select is((select array_agg(c.relname::text order by c.relname) from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition and c.relname <> 'app_user_presence'
      and not exists(select 1 from pg_catalog.pg_trigger t where t.tgrelid = c.oid and t.tgname = 'view_as_read_only')),
  null, 'every public table refuses writes while viewing');

select * from finish();
rollback;
