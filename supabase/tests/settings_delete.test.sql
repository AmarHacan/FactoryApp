begin;

-- Delete unused molds, gauges and machines (PROP-023; FR-SET-014/015/016).
select plan(23);

-- Users: 1 has the Admin role; 2 has the list views only; 3 is an operator.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d6000000-0000-4000-8000-000000000001','authenticated','authenticated','del-admin@example.test','',now(),'{}'),
  ('d6000000-0000-4000-8000-000000000002','authenticated','authenticated','del-viewer@example.test','',now(),'{}'),
  ('d6000000-0000-4000-8000-000000000003','authenticated','authenticated','del-operator@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d6000000-0000-4000-8000-000000000001','Del','Admin','del_admin'),
  ('d6000000-0000-4000-8000-000000000002','Del','Viewer','del_viewer'),
  ('d6000000-0000-4000-8000-000000000003','Del','Operator','del_operator');
insert into public.app_user_roles(user_id, role_id)
select 'd6000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d6000000-0000-4000-8000-000000000002','molds.list'), ('d6000000-0000-4000-8000-000000000002','gauges.list'),
  ('d6000000-0000-4000-8000-000000000002','machines.list'),
  ('d6000000-0000-4000-8000-000000000003','pipe_making.my_machines');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd6000000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.machine(p_name text) returns uuid language sql
as $$ select id from public.pipe_machines where name = p_name $$;
create function pg_temp.mold(p_code text) returns uuid language sql
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_mold text, p_name text) returns uuid language sql
as $$ select g.id from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id where m.code = p_mold and g.name = p_name $$;
create function pg_temp.state(p_kind text, p_id uuid) returns text language sql
as $$ select coalesce(reason, 'free') from public.settings_delete_state(p_kind) where id = p_id $$;
grant execute on function pg_temp.as_user(integer), pg_temp.machine(text), pg_temp.mold(text), pg_temp.gauge(text, text),
  pg_temp.state(text, uuid) to authenticated;

select pg_temp.as_user(1);
set local role authenticated;

-- 1. Setup: DL-A unused; DL-B with an unused gauge; DL-C · 14 G on DL-M3; DL-D was on DL-M3 before (history only);
--    DL-E (no gauges) on DL-M2. DL-M1 unused; DL-M2 has an operator; DL-M3 has a mold.
select lives_ok($$
  select public.save_pipe_mold(null,'DL-A',40,60,200,true);
  select public.save_pipe_mold(null,'DL-B',50,50,250,true);
  select public.save_pipe_mold(null,'DL-C',30,30,150,true);
  select public.save_pipe_mold(null,'DL-D',20,20,100,true);
  select public.save_pipe_mold(null,'DL-E',25,25,120,true);
  select public.save_pipe_gauge(null,pg_temp.mold('DL-B'),'16 G',1.45,1.65,null,null,null,true);
  select public.save_pipe_gauge(null,pg_temp.mold('DL-C'),'14 G',1.80,2.00,null,null,null,true);
  select public.save_pipe_machine(null,'DL-M1',null,true);
  select public.save_pipe_machine(null,'DL-M2',null,true);
  select public.save_pipe_machine(null,'DL-M3',null,true);
  select public.assign_pipe_operator('d6000000-0000-4000-8000-000000000003', pg_temp.machine('DL-M2'));
  select public.set_machine_setup(pg_temp.machine('DL-M2'), pg_temp.mold('DL-E'), null);
  select public.set_machine_setup(pg_temp.machine('DL-M3'), pg_temp.mold('DL-D'), null);
  select public.set_machine_setup(pg_temp.machine('DL-M3'), pg_temp.mold('DL-C'), pg_temp.gauge('DL-C','14 G'));
$$, 'setup');

-- 2-4: can_delete per list.
select is(array[pg_temp.state('mold', pg_temp.mold('DL-A')), pg_temp.state('mold', pg_temp.mold('DL-B')),
  pg_temp.state('mold', pg_temp.mold('DL-C')), pg_temp.state('mold', pg_temp.mold('DL-D')), pg_temp.state('mold', pg_temp.mold('DL-E'))],
  array['free','gauges','gauges','used','used'],
  'molds: unused (its "created" log row is not use), has gauges, gauges first, in history, on a machine');
select is(array[pg_temp.state('gauge', pg_temp.gauge('DL-B','16 G')), pg_temp.state('gauge', pg_temp.gauge('DL-C','14 G'))],
  array['free','used'], 'gauges: unused, on a machine');
select is(array[pg_temp.state('machine', pg_temp.machine('DL-M1')), pg_temp.state('machine', pg_temp.machine('DL-M2')),
  pg_temp.state('machine', pg_temp.machine('DL-M3'))], array['free','used','used'], 'machines: unused, operator, mold');

-- 5-7: the Add / edit key is needed.
select pg_temp.as_user(2);
select throws_ok($$ select * from public.settings_delete_state('mold') $$, '42501', 'You don''t have access to do this.',
  'the list view alone can''t read can_delete');
select throws_ok($$ select public.settings_delete('mold', pg_temp.mold('DL-A')) $$, '42501', 'You don''t have access to do this.',
  'the list view alone can''t delete');
select is((select count(*)::integer from public.pipe_molds where code = 'DL-A'), 1, '… and the mold stays');
select pg_temp.as_user(1);

-- 8-13: each kind of use is refused, in words.
select throws_ok($$ select public.settings_delete('mold', pg_temp.mold('DL-B')) $$, 'P0001',
  'DL-B has gauges. Delete its gauges first.', 'a mold with gauges is refused');
select throws_ok($$ select public.settings_delete('mold', pg_temp.mold('DL-E')) $$, 'P0001',
  'DL-E is used, so it can''t be deleted. Turn Active off to hide it.', 'a mold on a machine is refused');
select throws_ok($$ select public.settings_delete('mold', pg_temp.mold('DL-D')) $$, 'P0001',
  'DL-D is used, so it can''t be deleted. Turn Active off to hide it.', 'a mold in the change history is refused');
select throws_ok($$ select public.settings_delete('gauge', pg_temp.gauge('DL-C','14 G')) $$, 'P0001',
  'DL-C · 14 G is used, so it can''t be deleted. Turn Active off to hide it.', 'a gauge on a machine is refused');
select throws_ok($$ select public.settings_delete('machine', pg_temp.machine('DL-M2')) $$, 'P0001',
  'DL-M2 is used, so it can''t be deleted. Turn Active off to hide it.', 'a machine with an operator is refused');
select throws_ok($$ select public.settings_delete('machine', pg_temp.machine('DL-M3')) $$, 'P0001',
  'DL-M3 is used, so it can''t be deleted. Turn Active off to hide it.', 'a machine with a mold is refused');

-- 14-20: unused items are deleted and audited.
select lives_ok($$ select public.settings_delete('gauge', pg_temp.gauge('DL-B','16 G')) $$, 'an unused gauge is deleted');
select is((select (old->>'label', old->>'name', by::text) from public.app_access_log where entity = 'gauge' and action = 'delete'
  and old->>'label' = 'DL-B · 16 G')::text, '("DL-B · 16 G","16 G",d6000000-0000-4000-8000-000000000001)',
  '… with an audit row: who, and the gauge as it was');
select is(pg_temp.state('mold', pg_temp.mold('DL-B')), 'free', 'its mold can now be deleted');
select lives_ok($$ select public.settings_delete('mold', pg_temp.mold('DL-B')) $$, '… and is');
select lives_ok($$ select public.settings_delete('mold', pg_temp.mold('DL-A')) $$, 'an unused mold is deleted');
select lives_ok($$ select public.settings_delete('machine', pg_temp.machine('DL-M1')) $$, 'an unused machine is deleted');
select is((select count(*)::integer from public.pipe_molds where code in ('DL-A','DL-B'))
  + (select count(*)::integer from public.pipe_machines where name = 'DL-M1')
  + (select count(*)::integer from public.app_access_log where action = 'delete' and old->>'label' in ('DL-A','DL-B','DL-M1')),
  3, '… they leave the lists, each with an audit row');

-- 21-23: nothing else deletes them.
select throws_ok($$ select public.settings_delete('mold', pg_temp.mold('DL-A')) $$, 'P0001', 'This mold no longer exists.',
  'a deleted mold can''t be deleted again');
select throws_ok($$ delete from public.pipe_molds where code = 'DL-C' $$, '42501', null, 'the app can''t delete a mold directly');
reset role;
select private.pipe_write(true);
select throws_ok($$ delete from public.pipe_machines where name = 'DL-M2' $$, 'P0001', 'Pipe making records cannot be deleted',
  'outside settings_delete the guard still refuses a delete');

select * from finish();
rollback;
