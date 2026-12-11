begin;

-- Edit a rolled coil (PROP-051, EDT-001; docs/45 FR-EDT-001–007, 009, 010; DEC-075): the Edit key and a reason; sizes, kg
-- out and times while the coil is not small slit, reference and remarks always (G3); the finish's own checks; waste follows
-- (in − out); stock moves by the difference (G6); one log row per changed field (G5); a replay changes nothing; history,
-- the Edited tag, Activity and the day report follow.
select plan(21);

-- Users: 1 Admin; 2 Cold rolling Inventory (no Edit); 3 Cold rolling Inventory and Edit.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9c00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'credit-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9c00000-0000-4000-8000-00000000000' || n)::uuid, (array['Kamran','View','Edit'])[n], 'Test', 'credit_user_' || n
from generate_series(1, 3) n;
insert into public.app_user_roles(user_id, role_id) select 'd9c00000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9c00000-0000-4000-8000-000000000002','cold_rolling.inventory'),
  ('d9c00000-0000-4000-8000-000000000003','cold_rolling.inventory'), ('d9c00000-0000-4000-8000-000000000003','cold_rolling.edit');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9c00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.run(p_code text) returns uuid language sql
as $$ select id from public.rolling_runs where child_id = pg_temp.child(p_code) and not is_deleted $$;
create function pg_temp.edit(p_code text, p_changes jsonb, p_key uuid default gen_random_uuid()) returns jsonb language sql
as $$ select public.edit_rolled_coil(pg_temp.run(p_code), p_changes, 'Weighed again after cooling', p_key) $$;
create function pg_temp.moves(p_code text) returns text language sql
as $$ select coalesce(string_agg(m.movement_type || ' ' || trim_scale(m.quantity_kg)::text, ', ' order by m.movement_type), '')
  from public.coil_movements m where m.child_id = pg_temp.child(p_code) and m.movement_type like 'rolling_correction%' $$;

-- 4000 kg received, slit to CE-A 1975 + CE-B 1975 + 50 waste, washed (A 1950, B 1960), rolled (A 1930, B 1940);
-- CE-B is small slit (1000 + 900 strips + 40 waste), so it is locked.
select pg_temp.as_user(1);
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9c10000-0000-4000-8000-000000000001','CE-P',2.5,1250,4000,(now() at time zone 'Asia/Karachi')::date,auth.uid());
do $$
begin
  perform public.post_receiving_draft('d9c10000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((now() at time zone 'Asia/Karachi')::date,'CE-SLIT',
    (select id from public.parent_coils where coil_code='CE-P'),
    '[{"child_type":"coil","child_code":"CE-A","width_mm":620,"weight_kg":1975},
      {"child_type":"coil","child_code":"CE-B","width_mm":620,"weight_kg":1975},
      {"child_type":"waste","child_code":"CE-W","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9c20000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('CE-A'), pg_temp.child('CE-B')], now() - interval '5 hours','WSH-CE',null,
    'd9c20000-0000-4000-8000-000000000002');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-CE'),
    jsonb_build_array(
      jsonb_build_object('child_id',pg_temp.child('CE-A'),'out_at',now() - interval '4 hours','weight_after_kg','1950'),
      jsonb_build_object('child_id',pg_temp.child('CE-B'),'out_at',now() - interval '4 hours','weight_after_kg','1960')),
    'd9c20000-0000-4000-8000-000000000003');
  perform public.start_rolling(pg_temp.child('CE-A'), now() - interval '3 hours','RW-CE-A',null,'d9c20000-0000-4000-8000-000000000004');
  perform public.finish_rolling(pg_temp.run('CE-A'), now() - interval '2 hours', 1.52, 620, 1930, 'd9c20000-0000-4000-8000-000000000005');
  perform public.start_rolling(pg_temp.child('CE-B'), now() - interval '3 hours','RW-CE-B',null,'d9c20000-0000-4000-8000-000000000006');
  perform public.finish_rolling(pg_temp.run('CE-B'), now() - interval '2 hours', 1.52, 620, 1940, 'd9c20000-0000-4000-8000-000000000007');
  perform public.add_small_slitting_outputs((now() at time zone 'Asia/Karachi')::date, null, pg_temp.child('CE-B'),
    '[{"output_type":"strip","code":"CE-B-1","width_mm":117,"weight_kg":1000,"weight_source":"typed"},
      {"output_type":"strip","code":"CE-B-2","width_mm":117,"weight_kg":900,"weight_source":"typed"},
      {"output_type":"waste","code":"CE-B-W","weight_kg":40}]'::jsonb, null, 'd9c20000-0000-4000-8000-000000000008');
end $$;

select ok(exists(select 1 from public.app_access_catalog where key = 'cold_rolling.edit' and is_active and needs_key = 'cold_rolling.inventory'),
  'Cold rolling has an Edit tick, under Inventory (G1)');

-- Refusals.
select pg_temp.as_user(2);
select throws_ok($$ select pg_temp.edit('CE-A', '{"weight_out_kg":"1920"}') $$, '42501', null, 'without the Edit tick the edit is refused');
select pg_temp.as_user(1);
select throws_ok($$ select public.edit_rolled_coil(pg_temp.run('CE-A'), '{"weight_out_kg":"1920"}', ' ', gen_random_uuid()) $$,
  '22023', 'Enter a reason for the change.', 'a reason is required');
select throws_ok($$ select pg_temp.edit('CE-A', '{"weight_out_kg":"1930.000"}') $$, '22023', 'Nothing changed.', 'the same kg is no change');
select throws_ok($$ select pg_temp.edit('CE-A', '{"weight_in_kg":"1"}') $$, '22023', 'weight_in_kg can''t be edited.',
  'kg in comes from Washing and is edited there');
select throws_ok($$ select pg_temp.edit('CE-A', '{"actual_thickness_mm":"2.5"}') $$, '22023', 'Actual thickness must be thinner than 2.5 mm.',
  'rolled thinner than it went in');
select throws_ok($$ select pg_temp.edit('CE-A', '{"weight_out_kg":"1951"}') $$, '22023', 'kg out can''t be more than 1950 kg.',
  'kg out at most kg in');
select throws_ok($$ select pg_temp.edit('CE-A', jsonb_build_object('finished_at', now() + interval '1 day')) $$, '22023',
  'The finish time can''t be in the future.', 'the finish can''t be in the future');

-- Admin lowers A's kg out by 10 kg (acceptance 4): the rolling, its waste, the ledger and the log follow.
select is(pg_temp.edit('CE-A', '{"weight_out_kg":"1920"}', 'd9c30000-0000-4000-8000-000000000001')->'changes',
  '[{"line_id": null, "code": "CE-A", "field": "weight_out_kg", "old": "1930.000", "new": "1920.000"}]'::jsonb, 'the edit answers what changed');
select is((select trim_scale(waste_kg) from public.rolling_runs where id = pg_temp.run('CE-A')), 30::numeric, 'waste follows: 1950 − 1920');
select is(pg_temp.moves('CE-A'), 'rolling_correction_out 10', 'stock goes down by the difference (G6)');
select is(pg_temp.edit('CE-A', '{"weight_out_kg":"1"}', 'd9c30000-0000-4000-8000-000000000001')->'changes'->0->>'new', '1920.000',
  'a replay of the same edit returns the first result');
select is((select count(*)::integer from public.process_edit_log where record_id = pg_temp.run('CE-A')), 1, 'the replay wrote nothing');

-- With the Edit tick only: actual thickness and the finish time.
select pg_temp.as_user(3);
select is(jsonb_array_length(pg_temp.edit('CE-A', jsonb_build_object('actual_thickness_mm', '1.5',
    'finished_at', (select finished_at - interval '10 minutes' from public.rolling_runs where id = pg_temp.run('CE-A'))))->'changes'), 2,
  'with the Edit tick: thickness and finish time in one edit');

-- G3: CE-B is small slit, so its sizes, kg and times are locked; its remarks are not.
select throws_ok($$ select pg_temp.edit('CE-B', '{"weight_out_kg":"1935"}') $$, 'EDT01', null, 'kg out of a small slit coil is locked');
select is(pg_temp.edit('CE-B', '{"remarks":"Cooled overnight"}')->'changes'->0->>'field', 'remarks', 'remarks of a small slit coil can change');

-- History, Edited tag, Activity and the day report.
select pg_temp.as_user(1);
select is((select jsonb_array_length(public.process_record_history('cold_rolling', pg_temp.run('CE-A'))->'edits')), 2,
  'the coil''s history lists both edits');
select ok(public.process_edited_ids('cold_rolling') @> array[pg_temp.run('CE-A'), pg_temp.run('CE-B')], 'both rollings carry the Edited tag');
select is((select count(*)::integer from public.process_activity('cold_rolling') a where a.action = 'edited'), 3,
  'Activity lists the three edits under Changed');
select is((select array[trim_scale((x->>'kg_out')::numeric), trim_scale((x->>'waste_kg')::numeric)] from public.rolling_runs r,
    jsonb_array_elements(public.analytics_daily_report((r.finished_at at time zone 'Asia/Karachi')::date)->'rolling') x
    where r.id = pg_temp.run('CE-A') and x->>'code' = 'CE-A'), array[1920, 30]::numeric[], 'the day report reads the edited kg and waste (FR-EDT-009)');
select is((select trim_scale(actual_thickness_mm) from public.rolling_runs where id = pg_temp.run('CE-A')), 1.5::numeric, 'the thickness changed');

select * from finish();
rollback;
