begin;

-- Daily production report (PROP-036, ANL-003; docs/42 FR-ANL-014, 015, 017): who may read it, and a day's receiving and
-- big slitting entries with the name of who saved them; other days and processes come back empty.
select plan(8);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d8800000-0000-4000-8000-000000000001','authenticated','authenticated','dr-admin@example.test','',now(),'{}'),
  ('d8800000-0000-4000-8000-000000000002','authenticated','authenticated','dr-viewer@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d8800000-0000-4000-8000-000000000001','Dr','Admin','dr_admin'),
  ('d8800000-0000-4000-8000-000000000002','Dr','Viewer','dr_viewer');
insert into public.app_user_roles(user_id, role_id) select 'd8800000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values ('d8800000-0000-4000-8000-000000000002','analytics.view');

create temp table today_k as select (now() at time zone 'Asia/Karachi')::date as d;
grant select on today_k to authenticated;

-- 1-2: grants.
select ok(not has_function_privilege('anon', 'public.analytics_daily_report(date, date)', 'execute'), 'anon can''t read the report');
select ok(has_function_privilege('authenticated', 'public.analytics_daily_report(date, date)', 'execute'), 'signed-in users can call it');

set local role authenticated;

-- 3: the Analytics view alone is refused (FR-ANL-015).
select set_config('request.jwt.claim.sub', 'd8800000-0000-4000-8000-000000000002', true);
select throws_ok($$ select public.analytics_daily_report((select d from today_k)) $$, '42501', null, 'without Export Excel the report is refused');

-- A coil received today and big slit today (Admin).
select set_config('request.jwt.claim.sub', 'd8800000-0000-4000-8000-000000000001', true);
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values ('d8810000-0000-4000-8000-000000000001','DR-HR-1',1.6,1219,1000,(select d from today_k),auth.uid());
do $$ begin perform public.post_receiving_draft('d8810000-0000-4000-8000-000000000001'); end $$;
do $$ begin perform public.add_big_slitting_children((select d from today_k),'DR-SLIT-1',
  (select id from public.parent_coils where source_receiving_draft_id = 'd8810000-0000-4000-8000-000000000001'),
  '[{"child_type":"coil","child_code":"DR-C1","width_mm":600,"weight_kg":990},
    {"child_type":"waste","child_code":"DR-W1","width_mm":19,"weight_kg":10}]'::jsonb,
  null,'d8820000-0000-4000-8000-000000000001'); end $$;

create temp table report as select public.analytics_daily_report((select d from today_k)) as r;

-- 4-8
select is((select jsonb_array_length(r->'receiving') from report), 1, 'the coil received today is listed');
select is((select r->'receiving'->0->>'code' || ' · ' || (r->'receiving'->0->>'by') from report), 'DR-HR-1 · Dr Admin',
  'with its coil ID and who saved it');
select results_eq($$ select e->>'child', e->>'type', (e->>'kg')::numeric, e->>'parent' from report, jsonb_array_elements(r->'big_slitting') e
  order by e->>'child' $$,
  $$ values ('DR-C1', 'coil', 990::numeric, 'DR-HR-1'), ('DR-W1', 'waste', 10::numeric, 'DR-HR-1') $$,
  'big slitting lists each child of the day, waste included');
select is((select jsonb_array_length(r->'washing') + jsonb_array_length(r->'rolling') + jsonb_array_length(r->'small_slitting')
  + jsonb_array_length(r->'pipe_bundles') + jsonb_array_length(r->'pipe_machines') from report), 0, 'nothing else was made today');
select is((select jsonb_array_length(public.analytics_daily_report((select d - 1 from today_k))->'receiving')), 0,
  'another day has none of it');

select * from finish();
rollback;
