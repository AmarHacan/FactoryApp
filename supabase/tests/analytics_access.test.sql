begin;

-- Analytics access (PROP-032, ANL-001; docs/42 FR-ANL-001, FR-ANL-015): the two keys, and the export check ANL-003
-- calls before it builds the Excel file.
select plan(7);

-- Users: 1 has the Admin role; 2 has the Analytics view only; 3 has the view and Export Excel.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d8600000-0000-4000-8000-000000000001','authenticated','authenticated','anl-admin@example.test','',now(),'{}'),
  ('d8600000-0000-4000-8000-000000000002','authenticated','authenticated','anl-viewer@example.test','',now(),'{}'),
  ('d8600000-0000-4000-8000-000000000003','authenticated','authenticated','anl-export@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d8600000-0000-4000-8000-000000000001','Anl','Admin','anl_admin'),
  ('d8600000-0000-4000-8000-000000000002','Anl','Viewer','anl_viewer'),
  ('d8600000-0000-4000-8000-000000000003','Anl','Export','anl_export');
insert into public.app_user_roles(user_id, role_id)
select 'd8600000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d8600000-0000-4000-8000-000000000002','analytics.view'),
  ('d8600000-0000-4000-8000-000000000003','analytics.view'), ('d8600000-0000-4000-8000-000000000003','analytics.export');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd8600000-0000-4000-8000-00000000000' || p_n, true) $$;
grant execute on function pg_temp.as_user(integer) to authenticated;

-- 1-2: the keys (FR-ANL-001, 015).
select results_eq($$ select key, kind, needs_key, is_active from public.app_access_catalog where process = 'analytics' order by sort $$,
  $$ values ('analytics.view', 'section', null::text, true), ('analytics.export', 'operation', 'analytics.view', true) $$,
  'Analytics has its view and the Export Excel operation');
select is((select label from public.app_access_catalog where key = 'approvals.decide'), 'Order Approve / Reject',
  'approvals.decide reads Order Approve / Reject');

-- 3-4: who may call the export check.
select ok(not has_function_privilege('anon', 'public.analytics_export_check()', 'execute'), 'anon can''t call the export check');
select ok(has_function_privilege('authenticated', 'public.analytics_export_check()', 'execute'), 'signed-in users can call it');

set local role authenticated;

-- 5-7: Admin and a user with Export Excel pass; the view alone is refused.
select pg_temp.as_user(1);
select lives_ok($$ select public.analytics_export_check() $$, 'Admin passes the export check');
select pg_temp.as_user(2);
select throws_ok($$ select public.analytics_export_check() $$, '42501', 'You don''t have access to do this.',
  'the Analytics view without Export Excel is refused');
select pg_temp.as_user(3);
select lives_ok($$ select public.analytics_export_check() $$, 'Export Excel passes the export check');

select * from finish();
rollback;
