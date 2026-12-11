begin;

-- Edit a washed coil (PROP-050, EDT-001; process-edit FRD FR-EDT-001–007, 009, 010; DEC-075): the Edit key and a reason;
-- kg out and the washed time only while the coil is not rolled, reference and remarks always (G3); stock moves by the
-- difference (G6); one log row per changed field, kept for good (G5); a replay changes nothing; history and Activity
-- show the edits; the day report reads the new kg out (FR-EDT-009).
select plan(21);

-- Users: 1 Admin; 2 Washing Inventory (no Edit); 3 Washing Inventory and Edit.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9a00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'wshedit-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9a00000-0000-4000-8000-00000000000' || n)::uuid, (array['Kamran','View','Edit'])[n], 'Test', 'wshedit_user_' || n
from generate_series(1, 3) n;
insert into public.app_user_roles(user_id, role_id) select 'd9a00000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9a00000-0000-4000-8000-000000000002','washing.inventory'),
  ('d9a00000-0000-4000-8000-000000000003','washing.inventory'), ('d9a00000-0000-4000-8000-000000000003','washing.edit');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9a00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.coil(p_code text) returns uuid language sql
as $$ select w.id from public.washing_run_coils w where w.child_id = pg_temp.child(p_code) and not w.is_deleted $$;
create function pg_temp.edit(p_code text, p_changes jsonb, p_key uuid default gen_random_uuid()) returns jsonb language sql
as $$ select public.edit_washed_coil(pg_temp.coil(p_code), p_changes, 'Scale re-checked', p_key) $$;
create function pg_temp.moves(p_code text) returns text language sql
as $$ select coalesce(string_agg(m.movement_type || ' ' || trim_scale(m.quantity_kg)::text, ', ' order by m.movement_type), '')
  from public.coil_movements m where m.child_id = pg_temp.child(p_code) and m.movement_type like 'washing_correction%' $$;

-- 4000 kg received, big slit to WE-A 1975 + WE-B 1975 + 50 waste; both washed (A 1950, B 1960); B goes into rolling.
select pg_temp.as_user(1);
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9a10000-0000-4000-8000-000000000001','WE-P',2.5,1250,4000,(now() at time zone 'Asia/Karachi')::date,auth.uid());
do $$
begin
  perform public.post_receiving_draft('d9a10000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((now() at time zone 'Asia/Karachi')::date,'WE-SLIT',
    (select id from public.parent_coils where coil_code='WE-P'),
    '[{"child_type":"coil","child_code":"WE-A","width_mm":620,"weight_kg":1975},
      {"child_type":"coil","child_code":"WE-B","width_mm":620,"weight_kg":1975},
      {"child_type":"waste","child_code":"WE-W","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9a20000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('WE-A'), pg_temp.child('WE-B')], now() - interval '4 hours','WSH-WE',null,
    'd9a20000-0000-4000-8000-000000000002');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-WE'),
    jsonb_build_array(
      jsonb_build_object('child_id',pg_temp.child('WE-A'),'out_at',now() - interval '3 hours','weight_after_kg','1950'),
      jsonb_build_object('child_id',pg_temp.child('WE-B'),'out_at',now() - interval '3 hours','weight_after_kg','1960')),
    'd9a20000-0000-4000-8000-000000000003');
  perform public.start_rolling(pg_temp.child('WE-B'), now() - interval '1 hour','RW-WE',null,'d9a20000-0000-4000-8000-000000000004');
end $$;

select ok(has_function_privilege('authenticated', 'public.edit_washed_coil(uuid, jsonb, text, uuid)', 'execute'), 'signed-in users can call the edit');
select ok(exists(select 1 from public.app_access_catalog where key = 'washing.edit' and is_active and needs_key = 'washing.inventory'),
  'Washing has an Edit tick, under Inventory (G1)');

-- Refusals.
select pg_temp.as_user(2);
select throws_ok($$ select pg_temp.edit('WE-A', '{"weight_after_kg":"1970"}') $$, '42501', null, 'without the Edit tick the edit is refused');
select pg_temp.as_user(1);
select throws_ok($$ select public.edit_washed_coil(pg_temp.coil('WE-A'), '{"weight_after_kg":"1970"}', ' ', gen_random_uuid()) $$,
  '22023', 'Enter a reason for the change.', 'a reason is required');
select throws_ok($$ select pg_temp.edit('WE-A', '{"weight_after_kg":"1950.000"}') $$, '22023', 'Nothing changed.', 'the same kg is no change');
select throws_ok($$ select pg_temp.edit('WE-A', '{"weight_before_kg":"1"}') $$, '22023', 'weight_before_kg can''t be edited.',
  'kg in comes from Big slitting and is edited there');
select throws_ok($$ select pg_temp.edit('WE-A', '{"weight_after_kg":"19.5001"}') $$, '22023', null, 'at most 3 decimals');
select throws_ok($$ select pg_temp.edit('WE-A', jsonb_build_object('out_at', now() + interval '1 day')) $$, '22023',
  'The washed time can''t be in the future.', 'the washed time can''t be in the future');

-- Admin raises A's kg out by 20 kg: the coil, the ledger and the log follow.
select is(pg_temp.edit('WE-A', '{"weight_after_kg":"1970"}', 'd9a30000-0000-4000-8000-000000000001')->'changes',
  '[{"line_id": null, "code": "WE-A", "field": "weight_after_kg", "old": "1950.000", "new": "1970.000"}]'::jsonb, 'the edit answers what changed');
select is((select trim_scale(weight_after_kg) from public.washing_run_coils where id = pg_temp.coil('WE-A')), 1970::numeric, 'kg out is 1970');
select is(pg_temp.moves('WE-A'), 'washing_correction_in 20', 'stock goes up by the difference (G6)');
select is(pg_temp.edit('WE-A', '{"weight_after_kg":"1999"}', 'd9a30000-0000-4000-8000-000000000001')->'changes'->0->>'new', '1970.000',
  'a replay of the same edit returns the first result');
select is((select count(*)::integer from public.process_edit_log where record_id = pg_temp.coil('WE-A')), 1,
  'the replay wrote nothing (one log row per changed field)');

-- User 3 (Edit tick only) lowers it to 1940 and sets the run's reference.
select pg_temp.as_user(3);
select is(jsonb_array_length(pg_temp.edit('WE-A', '{"weight_after_kg":"1940","reference":"WR-2026-044"}')->'changes'), 2,
  'with the Edit tick: kg out and reference in one edit');
select is(pg_temp.moves('WE-A'), 'washing_correction_in 20, washing_correction_out 30', 'stock goes down by 30');

-- G3: B is in rolling, so its kg out and washed time are locked; its reference and remarks are not.
select throws_ok($$ select pg_temp.edit('WE-B', '{"weight_after_kg":"1955"}') $$, 'EDT01', null, 'kg out of a rolled coil is locked');
select is(pg_temp.edit('WE-B', '{"remarks":"Second tank"}')->'changes'->0->>'field', 'remarks', 'remarks of a rolled coil can change');

-- History, Activity and the day report.
select pg_temp.as_user(1);
select is((select jsonb_array_length(public.process_record_history('washing', pg_temp.coil('WE-A'))->'edits')), 2,
  'the coil''s history lists both edits, newest first');
select ok(public.process_edited_ids('washing') @> array[pg_temp.coil('WE-A'), pg_temp.coil('WE-B')], 'both coils carry the Edited tag');
select is((select count(*)::integer from public.process_activity('washing') a where a.action = 'edited'), 3,
  'Activity lists the three edits under Changed');
select is((select trim_scale((x->>'kg_out')::numeric) from public.washing_run_coils w,
    jsonb_array_elements(public.analytics_daily_report((w.out_at at time zone 'Asia/Karachi')::date)->'washing') x
    where w.id = pg_temp.coil('WE-A') and x->>'code' = 'WE-A'), 1940::numeric, 'the day report reads the edited kg out (FR-EDT-009)');

select * from finish();
rollback;
