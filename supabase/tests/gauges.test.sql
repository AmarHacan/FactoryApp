begin;

-- Gauges guard (PROP-018; docs/37 FR-SET-002, FR-PIP-034).
select plan(12);

-- Users: 1 has the Admin role; 2 has the Gauges list view only.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d2000000-0000-4000-8000-000000000001','authenticated','authenticated','gauge-admin@example.test','',now(),'{}'),
  ('d2000000-0000-4000-8000-000000000002','authenticated','authenticated','gauge-viewer@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d2000000-0000-4000-8000-000000000001','Gauge','Admin','gauge_admin'),
  ('d2000000-0000-4000-8000-000000000002','Gauge','Viewer','gauge_viewer');
insert into public.app_user_roles(user_id, role_id)
select 'd2000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values ('d2000000-0000-4000-8000-000000000002','gauges.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd2000000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.machine(p_name text) returns uuid language sql
as $$ select id from public.pipe_machines where name = p_name $$;
create function pg_temp.mold(p_code text) returns uuid language sql
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_mold text, p_name text) returns uuid language sql
as $$ select g.id from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id where m.code = p_mold and g.name = p_name $$;
grant execute on function pg_temp.as_user(integer), pg_temp.machine(text), pg_temp.mold(text), pg_temp.gauge(text, text) to authenticated;

select pg_temp.as_user(1);
set local role authenticated;

-- 1-2: two molds, gauge 16 G of SQ-50 on M3 and M1.
select lives_ok($$
  select public.save_pipe_mold(null,'SQ-50',50,50,250,true);
  select public.save_pipe_mold(null,'RT-4060',40,60,200,true);
  select public.save_pipe_gauge(null,pg_temp.mold('SQ-50'),'16 G',1.45,1.65,13.75,13.40,14.10,true);
$$, 'the admin adds SQ-50, RT-4060 and SQ-50 · 16 G');
select lives_ok($$
  select public.set_machine_setup(pg_temp.machine('M3'), pg_temp.mold('SQ-50'), pg_temp.gauge('SQ-50','16 G'));
  select public.set_machine_setup(pg_temp.machine('M1'), pg_temp.mold('SQ-50'), pg_temp.gauge('SQ-50','16 G'));
$$, '16 G is set on M3 and M1');

-- 3-5: FR-SET-002, refused while set on a machine; other edits still save.
select throws_ok($$ select public.save_pipe_gauge(pg_temp.gauge('SQ-50','16 G'),pg_temp.mold('SQ-50'),'16 G',1.45,1.65,13.75,13.40,14.10,false) $$,
  'P0001', '16 G is set on M1, M3. Change the machine''s gauge first.', 'a gauge on machines can''t be made inactive (names sorted)');
select is((select is_active from public.pipe_gauges where id = pg_temp.gauge('SQ-50','16 G')), true, 'the refused gauge stays active');
select lives_ok($$ select public.save_pipe_gauge(pg_temp.gauge('SQ-50','16 G'),pg_temp.mold('SQ-50'),'16 G',1.45,1.70,13.75,null,null,true) $$,
  'a gauge on a machine can still be edited while it stays active');

-- 6: FR-SET-002, a saved gauge keeps its mold.
select throws_ok($$ select public.save_pipe_gauge(pg_temp.gauge('SQ-50','16 G'),pg_temp.mold('RT-4060'),'16 G',1.45,1.70,null,null,null,true) $$,
  'P0001', 'A gauge''s mold can''t change. Add a new gauge instead.', 'a saved gauge''s mold can''t change');

-- 7-9: allowed once no machine has it; then it can't be set.
select lives_ok($$
  select public.set_machine_setup(pg_temp.machine('M1'), pg_temp.mold('SQ-50'), null);
  select public.set_machine_setup(pg_temp.machine('M3'), pg_temp.mold('SQ-50'), null);
$$, 'M1 and M3 keep the mold without a gauge');
select lives_ok($$ select public.save_pipe_gauge(pg_temp.gauge('SQ-50','16 G'),pg_temp.mold('SQ-50'),'16 G',1.45,1.70,13.75,null,null,false) $$,
  'a gauge on no machine can be made inactive');
select throws_ok($$ select public.set_machine_setup(pg_temp.machine('M2'), pg_temp.mold('SQ-50'), pg_temp.gauge('SQ-50','16 G')) $$,
  'P0001', 'Choose an active gauge', 'an inactive gauge can''t be set on a machine');

-- 10-11: reactivating is allowed.
select lives_ok($$ select public.save_pipe_gauge(pg_temp.gauge('SQ-50','16 G'),pg_temp.mold('SQ-50'),'16 G',1.45,1.70,13.75,null,null,true) $$,
  'the gauge is made active again');
select is((select is_active from public.pipe_gauges where id = pg_temp.gauge('SQ-50','16 G')), true, '16 G is active');

-- 12: without Add / edit gauges.
select pg_temp.as_user(2);
select throws_ok($$ select public.save_pipe_gauge(pg_temp.gauge('SQ-50','16 G'),pg_temp.mold('SQ-50'),'16 G',1.45,1.70,13.75,null,null,false) $$,
  '42501', 'You don''t have access to do this.', 'the Gauges list view alone can''t save a gauge');

select * from finish();
rollback;
