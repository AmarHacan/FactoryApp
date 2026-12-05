begin;

-- Opening stock, part 3: strips not piped, and a strip on a machine (PROP-016 part 3; docs/39 FR-OPN-003, 006, Data;
-- FR-OPN-006 revised 3 Dec: with no open run the strip loads waiting; a running process takes it; a waiting run is refused).
select plan(16);

-- User 1 has the Admin role (admins operate every machine).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d5000000-0000-4000-8000-000000000001','authenticated','authenticated','open3-admin@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d5000000-0000-4000-8000-000000000001','Open','Admin','open3_admin');
insert into public.app_user_roles(user_id, role_id)
select 'd5000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;

create function pg_temp.machine(p_name text) returns uuid language sql
as $$ select id from public.pipe_machines where name = p_name $$;
create function pg_temp.strip(p_code text) returns uuid language sql
as $$ select id from public.small_slitting_outputs where code = p_code $$;
create function pg_temp.line(p_code text, p_machine text, p_width text default '200', p_thickness text default '1.5') returns jsonb language sql
as $$ select jsonb_build_object('code', p_code, 'thickness_mm', p_thickness, 'width_mm', p_width, 'weight_kg', '420',
  'machine_id', pg_temp.machine(p_machine)) $$;
grant execute on function pg_temp.machine(text), pg_temp.strip(text), pg_temp.line(text, text, text, text) to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd5000000-0000-4000-8000-000000000001', true);

-- Machines: OP3-A and OP3-B with mold OP3-200 (200 mm strips) and gauge 1.2–1.6 mm; OP3-N with a mold and no gauge.
do $$
declare v_mold uuid; v_gauge uuid;
begin
  v_mold := public.save_pipe_mold(null, 'OP3-200', 40, 60, 200, true);
  v_gauge := public.save_pipe_gauge(null, v_mold, 'OP3 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_machine(null, 'OP3-A', null, true);
  perform public.save_pipe_machine(null, 'OP3-B', null, true);
  perform public.save_pipe_machine(null, 'OP3-N', null, true);
  perform public.set_machine_setup(pg_temp.machine('OP3-A'), v_mold, v_gauge);
  perform public.set_machine_setup(pg_temp.machine('OP3-B'), v_mold, v_gauge);
  perform public.set_machine_setup(pg_temp.machine('OP3-N'), v_mold, null);
end;
$$;

-- 1-3: Strips, not piped: a ready strip with no operation, its full weight left; Load strip takes it as usual.
select is(public.open_stock_save('strips', jsonb_build_array(pg_temp.line('OP3-S1', null)), gen_random_uuid())->>'count', '1',
  'strips are saved');
select is((select (is_opening, operation_id is null, output_type, status, weight_kg, remaining_kg, weight_source)::text
  from public.small_slitting_outputs where code = 'OP3-S1'), '(t,t,strip,available,420.000,420.000,typed)',
  '… as an opening strip with its full weight left');
select lives_ok($$ select public.load_pipe_strip(pg_temp.strip('OP3-S1'), pg_temp.machine('OP3-N'), gen_random_uuid()) $$,
  'Load strip loads an opening strip as usual');

-- 4-6: Strip on a machine with no open run: loaded, waiting for Start (FR-OPN-006, revised 3 Dec).
select is(public.open_stock_save('on_machine', jsonb_build_array(pg_temp.line('OP3-M1', 'OP3-A')), gen_random_uuid())->>'count', '1',
  'a strip on a machine is saved');
select is((select (r.status, rs.start_kg, s.status, s.is_opening)::text from public.pipe_run_strips rs
  join public.pipe_runs r on r.id = rs.run_id join public.small_slitting_outputs s on s.id = rs.strip_id
  where s.code = 'OP3-M1'), '(waiting,420.000,in_process,t)', '… loaded on a waiting run, start kg = the weight left');
select is((select count(*)::integer from public.opening_stock_items where code = 'OP3-M1' and machine_id = pg_temp.machine('OP3-A')
  and strip_id = pg_temp.strip('OP3-M1')), 1, '… and in the register with its machine');

-- 7: a machine with strips waiting is refused for that line.
select is(public.open_stock_save('on_machine', jsonb_build_array(pg_temp.line('OP3-M2', 'OP3-A')), gen_random_uuid())->'errors'->0->>'message',
  'OP3-A has strips waiting. Start or unload them first.', 'a machine with strips waiting is refused');

-- 8-10: once started, a strip on that machine is added to the running process.
select lives_ok($$ select public.start_pipe_run(pg_temp.machine('OP3-A'), gen_random_uuid()) $$, 'Start starts it as usual');
select is(public.open_stock_save('on_machine', jsonb_build_array(pg_temp.line('OP3-M2', 'OP3-A')), gen_random_uuid())->>'count', '1',
  'a strip on a running machine is saved');
select is((select array_agg(rs.strip_code order by rs.seq)::text from public.pipe_run_strips rs join public.pipe_runs r on r.id = rs.run_id
  where r.machine_id = pg_temp.machine('OP3-A') and r.status = 'in_process'), '{OP3-M1,OP3-M2}', '… added to the running process');

-- 11-15: problems per line, nothing written.
select is(public.open_stock_save('on_machine', jsonb_build_array(pg_temp.line('OP3-M3', 'OP3-B'), pg_temp.line('OP3-M4', 'OP3-B')),
  gen_random_uuid())->'errors'->0, '{"line": 2, "field": "machine_id", "message": "OP3-B is on another line."}'::jsonb,
  'a machine can appear once in the lines');
select is(public.open_stock_save('on_machine', jsonb_build_array(pg_temp.line('OP3-M3', 'OP3-N')), gen_random_uuid())->'errors'->0->>'message',
  'Choose a machine with a mold and gauge set.', 'a machine without a gauge is refused');
select is(public.open_stock_save('on_machine', jsonb_build_array(pg_temp.line('OP3-M3', 'OP3-B', '180', '2')), gen_random_uuid())->'errors',
  '[{"line": 1, "field": "width_mm", "message": "OP3-B takes 200 mm strips."},
    {"line": 1, "field": "thickness_mm", "message": "OP3-B takes 1.2 to 1.6 mm strips."}]'::jsonb,
  'width must be the mold''s strip width and thickness within the gauge');
select is(public.open_stock_save('strips', jsonb_build_array(pg_temp.line('op3-s1 ', null)), gen_random_uuid())->'errors'->0->>'message',
  'Already used. Check the tag.', 'an ID used by a strip is refused (case and spaces ignored)');
select is((select count(*)::integer from public.small_slitting_outputs where code in ('OP3-M3','OP3-M4')), 0, 'refused saves write nothing');

-- 16: a stage the app doesn't have is refused (bundles came with part 4).
select throws_ok($$ select public.open_stock_save('nope', '[{"code":"OP3-B1","pipes_qty":"10","weight_kg":"100"}]', gen_random_uuid()) $$,
  'P0001', 'This stage isn''t in the app yet', 'an unknown stage is refused');

select * from finish();
rollback;
