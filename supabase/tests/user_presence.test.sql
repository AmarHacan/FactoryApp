begin;

-- Online status and last activity (PROP-057, USR-010; users-frd FR-USR-024–028; DEC-079): the heartbeat writes only the
-- caller's row, once per user, never for a disabled account, and not again for the same screen within 30 seconds; the
-- marks (active in 5 minutes, away earlier in the factory day, none) and the Activity card are for Admin only (not
-- the Users list view); the card shows the screen only while active and the latest record the user saved.
select plan(23);

-- Users: 1 Admin; 2 worker (active now); 3 away; 4 disabled; 5 seen yesterday; 6 never signed in; 7 Users list view.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9f00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'presence-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 7) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username, is_active)
select ('d9f00000-0000-4000-8000-00000000000' || n)::uuid, 'Person' || n, 'Test', 'presence_user_' || n, n <> 4
from generate_series(1, 7) n;
insert into public.app_user_roles(user_id, role_id) select 'd9f00000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values ('d9f00000-0000-4000-8000-000000000007', 'users.list');
-- User 4 was disabled (the users audit row the time text reads).
insert into public.app_access_log(entity, entity_id, action, old, new, at) values
  ('user', 'd9f00000-0000-4000-8000-000000000004', 'update', '{"is_active": true}', '{"is_active": false}', now() - interval '2 days');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9f00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.uid(p_n integer) returns uuid language sql
as $$ select ('d9f00000-0000-4000-8000-00000000000' || p_n)::uuid $$;
create function pg_temp.seen(p_n integer) returns timestamptz language sql
as $$ select last_seen_at from public.app_user_presence where user_id = pg_temp.uid(p_n) $$;
create function pg_temp.status(p_n integer) returns text language sql
as $$ select status from public.user_presence() where user_id = pg_temp.uid(p_n) $$;

-- The heartbeat (FR-USR-024).
select pg_temp.as_user(2);
select lives_ok($$ select public.save_presence('pipe-machine › PE-M', 'android') $$, 'a worker saves their own heartbeat');
select is((select (last_seen_at = now(), last_screen, platform)::text from public.app_user_presence where user_id = pg_temp.uid(2)),
  '(t,"pipe-machine › PE-M",android)', 'one row: the time, the screen and the platform');
update public.app_user_presence set last_seen_at = now() - interval '10 seconds' where user_id = pg_temp.uid(2);
select public.save_presence('pipe-machine › PE-M', 'android');
select is(pg_temp.seen(2), now() - interval '10 seconds', 'the same screen within 30 seconds writes nothing');
select public.save_presence('washing', null);
select is((select (last_seen_at = now(), last_screen, platform)::text from public.app_user_presence where user_id = pg_temp.uid(2)),
  '(t,washing,android)', 'a new screen writes at once; a missing platform keeps the last one');
select is((select count(*)::integer from public.app_user_presence where user_id = pg_temp.uid(2)), 1, 'still one row per user');
select pg_temp.as_user(4);
select public.save_presence('dashboard', 'ios');
select is((select count(*)::integer from public.app_user_presence where user_id = pg_temp.uid(4)), 0, 'a disabled account writes nothing');
select pg_temp.as_user(3);
select public.save_presence(repeat('x', 100), 'pc');
select is((select (char_length(last_screen), platform)::text from public.app_user_presence where user_id = pg_temp.uid(3)), '(80,)',
  'the screen is cut to 80 characters; an unknown platform is not stored');

-- Fixture times: 3 seen 6 minutes ago, 5 yesterday; 4 has an old row from before it was disabled.
update public.app_user_presence set last_seen_at = now() - interval '6 minutes' where user_id = pg_temp.uid(3);
insert into public.app_user_presence(user_id, last_seen_at, last_screen, platform) values
  (pg_temp.uid(5), now() - interval '1 day', 'washing', 'android'),
  (pg_temp.uid(4), now(), 'dashboard', 'ios');

-- Privacy (FR-USR-028).
select throws_ok($$ select public.user_presence() $$, '42501', null, 'a worker can''t read the marks');
select throws_ok($$ select public.user_activity(pg_temp.uid(2)) $$, '42501', null, 'a worker can''t read the Activity card');

-- The marks (FR-USR-025), as Admin.
select pg_temp.as_user(1);
select is(pg_temp.status(2), 'active', 'a signal in the last 5 minutes is active');
-- Away needs the 6-minute-old signal to be in today''s factory day (not just after midnight, P-35).
select is(pg_temp.status(3), case when public.pipe_factory_date(now() - interval '6 minutes') = public.pipe_factory_date(now())
  then 'away' else 'none' end, 'a signal earlier today but not in 5 minutes is away');
select is(array[pg_temp.status(5), pg_temp.status(6), pg_temp.status(4)], array['none', 'none', 'none'],
  'yesterday, never signed in and disabled are none');
select is((select disabled_at from public.user_presence() where user_id = pg_temp.uid(4)), now() - interval '2 days',
  'a disabled user carries the day they were disabled');

-- The Users list view alone can't read presence (Admin only, FR-USR-026, 027).
select pg_temp.as_user(7);
select throws_ok($$ select public.user_presence() $$, '42501', null, 'the Users list view can''t read the marks');

-- The Activity card (FR-USR-027): user 1 receives a coil, so their last saved record is that coil.
select pg_temp.as_user(1);
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9f10000-0000-4000-8000-000000000001','PRS-P',2.5,1250,4000,public.pipe_factory_date(),auth.uid());
select public.post_receiving_draft('d9f10000-0000-4000-8000-000000000001');
select public.save_presence('receiving', 'web');
select ok(public.user_activity(pg_temp.uid(1)) @> jsonb_build_object('status', 'active', 'screen', 'receiving', 'platform', 'web',
    'last_saved', jsonb_build_object('card', 'receiving', 'code', 'PRS-P', 'record_id', 'd9f10000-0000-4000-8000-000000000001')),
  'the card: active, the screen, the platform and the coil they received');
select is((select (a->'screen', a->>'last_seen_at' is not null, a->'last_saved')::text from public.user_activity(pg_temp.uid(5)) a),
  '(null,t,null)', 'not active: no screen, but the last active time; nothing saved');
select throws_ok($$ select public.user_activity('d9f00000-0000-4000-8000-0000000000ff') $$, '22023', 'User not found.',
  'an unknown user is refused');

-- Before their first heartbeat (fix, P-38): last active falls back to the sign-in and the last saved record. User 8
-- signed in 2 days ago and receives a coil now; user 9 signed in yesterday only; user 10 signed in 6 minutes ago.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data,last_sign_in_at) values
  ('d9f00000-0000-4000-8000-000000000008','authenticated','authenticated','presence-8@example.test','',now(),'{}',now() - interval '2 days'),
  ('d9f00000-0000-4000-8000-000000000009','authenticated','authenticated','presence-9@example.test','',now(),'{}',now() - interval '1 day'),
  ('d9f00000-0000-4000-8000-000000000010','authenticated','authenticated','presence-10@example.test','',now(),'{}',now() - interval '6 minutes')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d9f00000-0000-4000-8000-000000000008','Person8','Test','presence_user_8'),
  ('d9f00000-0000-4000-8000-000000000009','Person9','Test','presence_user_9'),
  ('d9f00000-0000-4000-8000-000000000010','Person10','Test','presence_user_10');
insert into public.app_user_roles(user_id, role_id) select 'd9f00000-0000-4000-8000-000000000008', id from public.app_roles where is_admin;
select set_config('request.jwt.claim.sub', 'd9f00000-0000-4000-8000-000000000008', true);
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9f10000-0000-4000-8000-000000000002','PRS-Q',2.5,1250,4000,public.pipe_factory_date(),auth.uid());
select public.post_receiving_draft('d9f10000-0000-4000-8000-000000000002');
select pg_temp.as_user(1);
select is((select (a->>'status', (a->>'last_seen_at')::timestamptz = now(), a->'screen')::text
    from public.user_activity('d9f00000-0000-4000-8000-000000000008') a), '(active,t,null)',
  'no heartbeat yet: last active is the record saved now, not "never"; no screen without a heartbeat');
select is((select (status, last_seen_at = now())::text from public.user_presence() where user_id = 'd9f00000-0000-4000-8000-000000000008'),
  '(active,t)', 'the list too: the record saved now makes them active');
select is((select (status, last_seen_at)::text from public.user_presence() where user_id = 'd9f00000-0000-4000-8000-000000000009'),
  (select ('none', now() - interval '1 day')::text), 'signed in yesterday only: none, with the sign-in time');
select is((select status from public.user_presence() where user_id = 'd9f00000-0000-4000-8000-000000000010'),
  case when public.pipe_factory_date(now() - interval '6 minutes') = public.pipe_factory_date(now()) then 'away' else 'none' end,
  'signed in 6 minutes ago, no heartbeat: away (P-35 edge)');
select is((select last_seen_at from public.user_presence() where user_id = pg_temp.uid(6)), null::timestamptz,
  'no sign-in, no heartbeat, nothing saved: never');

-- The table is closed to direct reads.
set local role authenticated;
select throws_ok($$ select * from public.app_user_presence $$, '42501', null, 'the presence table can''t be read directly');
reset role;

select * from finish();
rollback;
