begin;

-- Edit a pipe bundle (PROP-053, EDT-001; docs/45 FR-EDT-001–008, 010; G7; DEC-075): the Edit key replaces Correct
-- bundle; a reason; pipes and kg while no pipe is dispatched or locked to an order (G3); the kg goes back to the process
-- as the live correction moves it; one log row per changed field (G5) and one correction row (the bundle's history); a
-- replay changes nothing; Activity lists the edit once; the Edited tag and the day report follow.
select plan(17);

-- Users: 1 Admin; 2 Pipe making Inventory (no Edit); 3 Pipe making Inventory and Edit.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9e00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'pedit-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9e00000-0000-4000-8000-00000000000' || n)::uuid, (array['Kamran','View','Edit'])[n], 'Test', 'pedit_user_' || n
from generate_series(1, 3) n;
insert into public.app_user_roles(user_id, role_id) select 'd9e00000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9e00000-0000-4000-8000-000000000002','pipe_making.inventory'),
  ('d9e00000-0000-4000-8000-000000000003','pipe_making.inventory'), ('d9e00000-0000-4000-8000-000000000003','pipe_making.edit');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9e00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.rolled(p_code text) returns uuid language sql
as $$ select id from public.rolling_runs where child_id = pg_temp.child(p_code) and not is_deleted $$;
create function pg_temp.strip(p_code text) returns uuid language sql as $$ select id from public.small_slitting_outputs where code = p_code $$;
create function pg_temp.machine() returns uuid language sql as $$ select id from public.pipe_machines where name = 'PE-M' $$;
-- Bundle 1 (70 pipes, 963 kg) and bundle 2 (2 pipes, 30 kg) of the process on PE-M.
create function pg_temp.bundle(p_n integer) returns uuid language sql
as $$ select b.id from public.pipe_bundles b join public.pipe_runs r on r.id = b.run_id
  where r.machine_id = pg_temp.machine() order by b.bundle_no offset p_n - 1 limit 1 $$;
create function pg_temp.edit(p_n integer, p_changes jsonb, p_key uuid default gen_random_uuid()) returns jsonb language sql
as $$ select public.edit_pipe_bundle(pg_temp.bundle(p_n), p_changes, 'Counted and weighed again', p_key) $$;

-- 4000 kg received, slit to PE-A 1975 + PE-B 1975 + 50 waste, PE-A washed (1950) and rolled (1940), small slit to
-- PE-A1 1000 + PE-A2 900 strips (200 mm) + 40 waste; PE-A1 runs on machine PE-M and makes bundles 1 and 2.
select pg_temp.as_user(1);
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9e10000-0000-4000-8000-000000000001','PE-P',2.5,1250,4000,(now() at time zone 'Asia/Karachi')::date,auth.uid());
do $$
declare v_mold uuid; v_gauge uuid;
begin
  perform public.post_receiving_draft('d9e10000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((now() at time zone 'Asia/Karachi')::date,'PE-SLIT',
    (select id from public.parent_coils where coil_code='PE-P'),
    '[{"child_type":"coil","child_code":"PE-A","width_mm":620,"weight_kg":1975},
      {"child_type":"coil","child_code":"PE-B","width_mm":620,"weight_kg":1975},
      {"child_type":"waste","child_code":"PE-W","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9e20000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('PE-A')], now() - interval '5 hours','WSH-PE',null,
    'd9e20000-0000-4000-8000-000000000002');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-PE'),
    jsonb_build_array(jsonb_build_object('child_id',pg_temp.child('PE-A'),'out_at',now() - interval '4 hours','weight_after_kg','1950')),
    'd9e20000-0000-4000-8000-000000000003');
  perform public.start_rolling(pg_temp.child('PE-A'), now() - interval '3 hours','RW-PE-A',null,'d9e20000-0000-4000-8000-000000000004');
  perform public.finish_rolling(pg_temp.rolled('PE-A'), now() - interval '2 hours', 1.52, 620, 1940, 'd9e20000-0000-4000-8000-000000000005');
  perform public.add_small_slitting_outputs((now() at time zone 'Asia/Karachi')::date, null, pg_temp.child('PE-A'),
    '[{"output_type":"strip","code":"PE-A1","width_mm":200,"weight_kg":1000,"weight_source":"typed"},
      {"output_type":"strip","code":"PE-A2","width_mm":200,"weight_kg":900,"weight_source":"typed"},
      {"output_type":"waste","code":"PE-A-W","weight_kg":40}]'::jsonb, null, 'd9e20000-0000-4000-8000-000000000006');
  v_mold := public.save_pipe_mold(null, 'PE-200', 40, 60, 200, true);
  v_gauge := public.save_pipe_gauge(null, v_mold, 'PE 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_machine(null, 'PE-M', null, true);
  perform public.set_machine_setup(pg_temp.machine(), v_mold, v_gauge);
  perform public.load_pipe_strip(pg_temp.strip('PE-A1'), pg_temp.machine(), 'd9e20000-0000-4000-8000-000000000007');
  perform public.start_pipe_run(pg_temp.machine(), 'd9e20000-0000-4000-8000-000000000008');
  perform public.add_pipe_bundle(pg_temp.machine(), 70, 963, 'd9e20000-0000-4000-8000-000000000009');
  perform public.add_pipe_bundle(pg_temp.machine(), 2, 30, 'd9e20000-0000-4000-8000-000000000010');
end $$;
-- One pipe of bundle 2 has left on a dispatch (only the bundle's pipes left matter for the lock).
-- The pipe guard needs factoryapp.pipe_write and the dispatch guard factoryapp.sales_write (P-34).
select set_config('factoryapp.pipe_write', 'on', true), set_config('factoryapp.sales_write', 'on', true);
update public.pipe_bundles set pipes_left = 1 where id = pg_temp.bundle(2);
select set_config('factoryapp.pipe_write', 'off', true), set_config('factoryapp.sales_write', 'off', true);

select ok(exists(select 1 from public.app_access_catalog where key = 'pipe_making.edit' and is_active and needs_key = 'pipe_making.inventory')
  and not exists(select 1 from public.app_access_catalog where key = 'pipe_making.correct_bundle' and is_active),
  'Pipe making has an Edit tick under Inventory; Correct bundle is retired (G1, FR-EDT-008)');

-- Refusals.
select pg_temp.as_user(2);
select throws_ok($$ select pg_temp.edit(1, '{"pipes_qty":"68"}') $$, '42501', null, 'without the Edit tick the edit is refused');
select throws_ok($$ select public.correct_pipe_bundle(pg_temp.bundle(1), 68, 963, 'Recount', gen_random_uuid()) $$, '42501', null,
  'the old correction needs the Edit tick too');
select pg_temp.as_user(1);
select throws_ok($$ select public.edit_pipe_bundle(pg_temp.bundle(1), '{"pipes_qty":"68"}', ' ', gen_random_uuid()) $$,
  '22023', 'Enter a reason for the change.', 'a reason is required');
select throws_ok($$ select pg_temp.edit(1, '{"pipes_qty":"70","weight_kg":"963.000"}') $$, '22023', 'Nothing changed.', 'the same values are no change');
select throws_ok($$ select pg_temp.edit(1, '{"bundle_code":"X"}') $$, '22023', 'bundle_code can''t be edited.', 'the bundle ID never changes');
select throws_ok($$ select pg_temp.edit(1, '{"pipes_qty":"68.5"}') $$, '22023', 'Enter the pipes as a whole number above 0.', 'pipes are whole');
select throws_ok($$ select pg_temp.edit(2, '{"pipes_qty":"3"}') $$, 'EDT01', null, 'a bundle with a dispatched pipe is locked (G3)');

-- Acceptance 6: Admin changes bundle 1 from 70 to 68 pipes and 963 to 935 kg; the process gets the 28 kg back.
select is(jsonb_array_length(pg_temp.edit(1, '{"pipes_qty":"68","weight_kg":"935"}', 'd9e30000-0000-4000-8000-000000000001')->'changes'), 2,
  'the edit answers both changes');
select is((select (pipes_qty, weight_kg, corrected)::text from public.pipe_bundles where id = pg_temp.bundle(1)), '(68,935.000,t)',
  'the bundle keeps its ID with the new pipes and kg');
select is((select (c.booked_to, c.reason, (select trim_scale(sum(m.quantity_kg)) from public.coil_movements m
      where m.pipe_bundle_correction_id = c.id and m.movement_type = 'pipe_making_correction_in'))::text
    from public.pipe_bundle_corrections c where c.idempotency_key = 'd9e30000-0000-4000-8000-000000000001'),
  '(left_in_process,"Counted and weighed again",28)', 'the 28 kg go back to the running process, as the correction always did');
select ok(pg_temp.edit(1, '{"pipes_qty":"1"}', 'd9e30000-0000-4000-8000-000000000001')->'changes'
    @> '[{"field": "pipes_qty", "new": "68"}, {"field": "weight_kg", "new": "935.000"}]'::jsonb, 'a replay returns the first result');
select is((select array[(select count(*) from public.process_edit_log where record_id = pg_temp.bundle(1)),
    (select count(*) from public.pipe_bundle_corrections where bundle_id = pg_temp.bundle(1))]::integer[]), array[2, 1],
  'the replay wrote nothing');

-- With the Edit tick only.
select pg_temp.as_user(3);
select is(pg_temp.edit(1, '{"weight_kg":"940"}')->'changes'->0->>'new', '940.000', 'with the Edit tick: the kg');

-- Activity, Edited tag and the day report.
select pg_temp.as_user(1);
select is((select array[count(*) filter (where a.action = 'edited'), count(*) filter (where a.action = 'corrected')]::integer[]
    from public.process_activity('pipe_making') a), array[2, 0], 'Activity lists each edit once, as an edit');
select ok(public.process_edited_ids('pipe_making') @> array[pg_temp.bundle(1)], 'the bundle carries the Edited tag');
select is((select trim_scale(sum((x->>'kg')::numeric))
    from jsonb_array_elements(public.analytics_daily_report((now() at time zone 'Asia/Karachi')::date)->'pipe_bundles') x
    where x->>'machine' = 'PE-M'), 970::numeric, 'the day report reads the edited kg (FR-EDT-009)');

select * from finish();
rollback;
