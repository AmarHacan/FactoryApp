begin;

-- Feature access (PROP-027; ACC-001, docs/03 FR-ACC-007–011): admin features as keys, so the admin can build a CEO role.
select plan(28);

-- Users: 1 an admin; 2 the CEO (role built below); 3 a worker with one view; 4 opening stock entry only.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('acc00000-0000-4000-8000-000000000001','authenticated','authenticated','acc-admin@example.test','',now(),'{}'),
  ('acc00000-0000-4000-8000-000000000002','authenticated','authenticated','acc-ceo@example.test','',now(),'{}'),
  ('acc00000-0000-4000-8000-000000000003','authenticated','authenticated','acc-worker@example.test','',now(),'{}'),
  ('acc00000-0000-4000-8000-000000000004','authenticated','authenticated','acc-opening@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('acc00000-0000-4000-8000-000000000001','Ada','Access','acc_admin'),
  ('acc00000-0000-4000-8000-000000000002','Tariq','Access','acc_ceo'),
  ('acc00000-0000-4000-8000-000000000003','Bilal','Access','acc_worker'),
  ('acc00000-0000-4000-8000-000000000004','Omar','Access','acc_opening');
insert into public.app_user_roles(user_id, role_id)
values ('acc00000-0000-4000-8000-000000000001', (select id from public.app_roles where is_admin));
insert into public.app_user_access(user_id, access_key) values
  ('acc00000-0000-4000-8000-000000000003','washing.ready'),
  ('acc00000-0000-4000-8000-000000000004','opening_stock.list'),
  ('acc00000-0000-4000-8000-000000000004','opening_stock.enter');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'acc00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.def(p_fn regprocedure) returns text language sql
as $$ select pg_get_functiondef(p_fn) $$;
-- The SQLSTATE a statement ends with ('ok' when it works).
create function pg_temp.state(p_sql text) returns text language plpgsql
as $$ begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
grant execute on function pg_temp.as_user(integer), pg_temp.state(text) to authenticated;

-- 1-3: the catalog (acceptance 5: no role gets the new keys; the Sales keys stay on).
select set_eq($$ select key from public.app_access_catalog where is_active and key in ('pipe_making.all_machines', 'users.list',
    'roles.list', 'opening_stock.list', 'opening_stock.enter', 'slitting_planner.use') $$,
  array['pipe_making.all_machines', 'users.list', 'roles.list', 'opening_stock.list', 'opening_stock.enter', 'slitting_planner.use'],
  'the six admin feature keys are active catalog rows');
select is((select count(*)::integer from public.app_role_access where access_key in ('pipe_making.all_machines', 'users.list',
    'roles.list', 'opening_stock.list', 'opening_stock.enter', 'slitting_planner.use')), 0,
  'no existing role is given an admin feature key');
select set_eq($$ select key from public.app_access_catalog where is_active and key in ('customers.list', 'customers.edit', 'prices.list', 'prices.edit') $$,
  array['customers.list', 'customers.edit', 'prices.list', 'prices.edit'], 'the Sales keys stay active after the regenerated catalog');

set local role authenticated;

-- 4-5: acceptance 1, the admin builds "CEO" (every view, no operation) and gives it to user 2.
select pg_temp.as_user(1);
select lives_ok($$ select public.save_app_role(null, 'ACC CEO', (select array_agg(key order by sort) from public.app_access_catalog
    where is_active and kind = 'section')) $$, 'the admin saves a CEO role with every view and the admin features');
select lives_ok($$ select public.save_app_user('acc00000-0000-4000-8000-000000000002', 'Tariq', 'Access',
    array[(select id from public.app_roles where name = 'ACC CEO')], '{}') $$, 'the admin gives the CEO role to a user');
select ok((select access_keys @> array['users.list', 'roles.list', 'opening_stock.list', 'slitting_planner.use', 'pipe_making.all_machines']
    from public.my_access()), 'Admin has every admin feature key');

-- 7-11: the CEO reads users, roles' user counts and opening stock (acceptance 2, 4).
select pg_temp.as_user(2);
select ok((select access_keys @> array['users.list', 'roles.list', 'opening_stock.list', 'slitting_planner.use', 'pipe_making.all_machines']
    and not access_keys && array['opening_stock.enter', 'users.edit'] from public.my_access()),
  'the CEO has the views, All machines and no opening stock entry');
select is((select count(*)::integer from public.app_users where username like 'acc\_%'), 4, 'Users list sees every user');
select is((select count(*)::integer from public.app_user_access where user_id = 'acc00000-0000-4000-8000-000000000003'), 1,
  'Users list sees another user''s extra access');
select is((select count(*)::integer from public.app_user_roles where user_id = 'acc00000-0000-4000-8000-000000000001'), 1,
  'Users list and Roles list see another user''s roles (the role user counts)');
select lives_ok($$ select public.open_stock_items('coils') $$, 'Opening stock view lists a stage''s items');

-- 12-18: acceptance 3, every user and role change stays Admin only; no opening stock entry without its key.
select throws_ok($$ select public.save_app_role(null, 'ACC Other', array['washing.ready']) $$, '42501', 'Only an admin can do this.',
  'the CEO can''t add a role');
select throws_ok($$ select public.delete_app_role((select id from public.app_roles where name = 'ACC CEO')) $$, '42501',
  'Only an admin can do this.', 'the CEO can''t delete a role');
select throws_ok($$ select public.save_app_user('acc00000-0000-4000-8000-000000000003', 'Bilal', 'Access', '{}', array['washing.ready']) $$,
  '42501', 'Only an admin can do this.', 'the CEO can''t edit a user');
select throws_ok($$ select public.create_app_user('acc00000-0000-4000-8000-000000000009', 'New', 'Access', 'acc_new', '{}', array['washing.ready']) $$,
  '42501', 'Only an admin can do this.', 'the CEO can''t add a user');
select throws_ok($$ select public.set_app_user_active('acc00000-0000-4000-8000-000000000003', false) $$, '42501',
  'Only an admin can do this.', 'the CEO can''t disable a user');
select throws_ok($$ select public.app_user_password_reset('acc00000-0000-4000-8000-000000000003') $$, '42501',
  'Only an admin can do this.', 'the CEO can''t reset a password');
select throws_ok($$ select public.open_stock_save('coils', '[]'::jsonb, gen_random_uuid()) $$, '42501',
  'You don''t have access to do this.', 'the CEO can''t enter opening stock');
select throws_ok($$ select public.open_stock_update(gen_random_uuid(), '{}'::jsonb) $$, '42501',
  'You don''t have access to do this.', 'the CEO can''t fix an opening stock item');
select throws_ok($$ select public.open_stock_delete(gen_random_uuid()) $$, '42501',
  'You don''t have access to do this.', 'the CEO can''t delete an opening stock item');

-- 19-21: a worker without the keys sees only themselves and no opening stock.
select pg_temp.as_user(3);
select is((select count(*)::integer from public.app_users where username like 'acc\_%'), 1, 'a worker sees only their own user row');
select is((select count(*)::integer from public.app_user_roles where user_id = 'acc00000-0000-4000-8000-000000000001'), 0,
  'a worker doesn''t see other users'' roles');
select throws_ok($$ select public.open_stock_items('coils') $$, '42501', 'You don''t have access to do this.',
  'a worker can''t list opening stock');

-- 22: Enter opening stock without Admin gets past the key check (then the usual line checks run).
select pg_temp.as_user(4);
select is(pg_temp.state($$ select public.open_stock_save('coils', '[]'::jsonb, gen_random_uuid()) $$), 'P0001',
  'Enter opening stock without Admin passes the key check and reaches the line check');
-- Fix and delete (lead, 6 Dec: the screen offers them, so they share the Enter key): past the key check, an unknown item.
select is(pg_temp.state($$ select public.open_stock_update(gen_random_uuid(), '{}'::jsonb) $$), 'P0001',
  'Enter opening stock without Admin may fix an item (passes the key check: "already deleted")');
select is(pg_temp.state($$ select public.open_stock_delete(gen_random_uuid(), 'Entered twice') $$), '42501',
  'Enter opening stock no longer deletes: that needs opening_stock.delete (PROP-038, FR-DEL-006)');

-- 23-24: the functions' checks and the helper's grants.
reset role;
select ok(pg_temp.def('public.open_stock_save(text,jsonb,uuid)') like '%require_access(''opening_stock.enter'')%'
    and pg_temp.def('public.open_stock_update(uuid,jsonb)') like '%require_access(''opening_stock.enter'')%'
    and pg_temp.def('public.open_stock_delete(uuid,text)') like '%require_access(''opening_stock.delete'')%'
    and pg_temp.def('public.open_stock_items(text)') like '%require_access(''opening_stock.list'')%'
    and pg_temp.def('public.open_stock_save(text,jsonb,uuid)') not like '%require_admin%'
    and pg_temp.def('public.save_app_role(uuid,text,text[])') like '%require_admin()%',
  'opening stock functions check their keys; role save stays Admin only');
select ok(has_function_privilege('authenticated', 'private.can_read(text[])', 'EXECUTE')
    and not has_function_privilege('anon', 'private.can_read(text[])', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.open_stock_save(text,jsonb,uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.open_stock_save(text,jsonb,uuid)', 'EXECUTE'),
  'grants: can_read for authenticated only; the patched functions keep theirs');

select * from finish();
rollback;
