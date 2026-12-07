begin;

-- Notifications part 2: phone tokens, switches and the push queue (PROP-034, NTF-003; docs/43 FR-NTF-008 to FR-NTF-010).
select plan(22);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d8700000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'push-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d8700000-0000-4000-8000-00000000000' || n)::uuid, 'Push' || n, 'Test', 'push_user_' || n from generate_series(1, 3) n;

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd8700000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.u(p_n integer) returns uuid language sql
as $$ select ('d8700000-0000-4000-8000-00000000000' || p_n)::uuid $$;
create function pg_temp.tokens() returns text language sql security definer
as $$ select coalesce(string_agg(right(user_id::text, 1) || ':' || lang, ' ' order by token), '') from public.push_tokens $$;
create function pg_temp.queued() returns integer language sql security definer
as $$ select count(*)::integer from net.http_request_queue where convert_from(body, 'UTF8')::jsonb ? 'id' $$;
create function pg_temp.message(p_n integer, p_kind text) returns uuid language sql security definer
as $$ insert into public.notifications(user_id, kind, params) values (pg_temp.u(p_n), p_kind, '{"code": "SO-0001"}') returning id $$;
grant execute on function pg_temp.as_user(integer), pg_temp.u(integer), pg_temp.tokens(), pg_temp.queued(), pg_temp.message(integer, text) to authenticated;

set local role authenticated;

-- 1–5: this phone's token (FR-NTF-008).
select pg_temp.as_user(1);
select lives_ok($$ select public.register_push_token('ExponentPushToken[aaaa]', 'android', 'zh') $$, 'a phone registers after Allow');
select throws_ok($$ select public.register_push_token('not a token', 'android', 'en') $$, 'P0001', 'Not a phone notification token',
  'only an Expo push token is kept');
select pg_temp.as_user(2);
select public.register_push_token('ExponentPushToken[aaaa]', 'android', 'en');
select is(pg_temp.tokens(), '2:en', 'another person signing in on that phone takes its token, in their language');
select pg_temp.as_user(1);
select public.remove_push_token('ExponentPushToken[aaaa]');
select is(pg_temp.tokens(), '2:en', 'signing out removes only one''s own token');
select throws_ok($$ select * from public.push_tokens $$, '42501', null, 'tokens are closed to clients');

-- 6–9: switches per kind (FR-NTF-010); no row means on.
select pg_temp.as_user(2);
select is((select count(*)::int from public.my_notification_settings()), 0, 'every kind is on at first');
select public.set_notification_push('dispatch_ready', false);
select is((select string_agg(kind || ':' || push, ' ') from public.my_notification_settings()), 'dispatch_ready:false', 'a kind switched off');
select throws_ok($$ select public.set_notification_push('coil_received', false) $$, '23514', null, 'only the known kinds');
select pg_temp.as_user(3);
select is((select count(*)::int from public.my_notification_settings()), 0, 'each person sees only their own switches');

-- 10–12: the send-push functions are for the server only.
select throws_ok($$ select public.push_claim(gen_random_uuid()) $$, '42501', null, 'the app can''t claim a message');
select throws_ok($$ select public.push_set_url('https://evil.example/functions/v1/send-push') $$, '42501', null, '… nor set the address');
select throws_ok($$ select public.push_drop_tokens(array['ExponentPushToken[aaaa]']) $$, '42501', null, '… nor drop tokens');

-- 13–17: a new message queues one push, only with the address set, a phone, and the kind on (FR-NTF-009).
reset role;
select pg_temp.message(2, 'order_approved');
select is(pg_temp.queued(), 0, 'nothing is queued before the function saved its address');
select public.push_set_url('http://localhost:54321/functions/v1/send-push');
select pg_temp.message(2, 'order_approved');
select is(pg_temp.queued(), 1, 'a message for a person with a phone queues one push');
select pg_temp.message(2, 'dispatch_ready');
select is(pg_temp.queued(), 1, 'a kind switched off queues nothing (the bell still has it)');
select pg_temp.message(3, 'order_approved');
select is(pg_temp.queued(), 1, 'a person without a phone queues nothing');
select throws_ok($$ select public.push_set_url('https://example.com/other') $$, '23514', null, 'the address must be the send-push function');

-- 18–22: claiming once, and dropping dead tokens.
select is((select public.push_claim(id) - 'id' from public.notifications where user_id = pg_temp.u(2) and kind = 'order_approved' order by id limit 1),
  '{"kind": "order_approved", "params": {"code": "SO-0001"}, "tokens": [{"lang": "en", "token": "ExponentPushToken[aaaa]"}], "order_id": null, "dispatch_id": null}'::jsonb,
  'the function gets the message and the person''s phones');
select is((select public.push_claim(id) from public.notifications where user_id = pg_temp.u(2) and kind = 'order_approved' order by id limit 1),
  null, 'a message is sent once only');
select is((select public.push_claim(id) from public.notifications where user_id = pg_temp.u(2) and kind = 'dispatch_ready'), null,
  'a kind switched off is not sent');
select is(public.push_drop_tokens(array['ExponentPushToken[aaaa]']), 1, 'a token Expo no longer knows is removed');
select is(pg_temp.tokens(), '', '… so that phone gets nothing more');

select * from finish();
rollback;
