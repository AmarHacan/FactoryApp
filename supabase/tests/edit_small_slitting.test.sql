begin;

-- Edit a small slitting (PROP-052, EDT-001; docs/45 FR-EDT-001–007, 009, 010; DEC-075): the Edit key and a reason; per
-- line the ID, width (strips) and kg, while the strip is not on a pipe machine or used (G3); the slitting's date, reference
-- and remarks; IDs stay unique; the save's weight rule holds; a strip's stock moves by the difference (G6); one log row per
-- changed field (G5); a replay changes nothing; history, the Edited tag, Activity and the day report follow.
select plan(21);

-- Users: 1 Admin; 2 Small slitting Inventory (no Edit); 3 Small slitting Inventory and Edit.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9d00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'sedit-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9d00000-0000-4000-8000-00000000000' || n)::uuid, (array['Kamran','View','Edit'])[n], 'Test', 'sedit_user_' || n
from generate_series(1, 3) n;
insert into public.app_user_roles(user_id, role_id) select 'd9d00000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9d00000-0000-4000-8000-000000000002','small_slitting.inventory'),
  ('d9d00000-0000-4000-8000-000000000003','small_slitting.inventory'), ('d9d00000-0000-4000-8000-000000000003','small_slitting.edit');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9d00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.run(p_code text) returns uuid language sql
as $$ select id from public.rolling_runs where child_id = pg_temp.child(p_code) and not is_deleted $$;
create function pg_temp.op() returns uuid language sql
as $$ select id from public.small_slitting_operations where child_id = pg_temp.child('SE-A') and not is_deleted $$;
create function pg_temp.out(p_code text) returns uuid language sql
as $$ select id from public.small_slitting_outputs where code = p_code $$;
create function pg_temp.machine() returns uuid language sql as $$ select id from public.pipe_machines where name = 'SE-M' $$;
-- One line's change: {"lines": [{"id": <line>, ...p_set}]}.
create function pg_temp.ln(p_code text, p_set jsonb) returns jsonb language sql
as $$ select jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('id', pg_temp.out(p_code)) || p_set)) $$;
create function pg_temp.edit(p_changes jsonb, p_key uuid default gen_random_uuid()) returns jsonb language sql
as $$ select public.edit_small_slitting(pg_temp.op(), p_changes, 'Weighed again on the floor scale', p_key) $$;
create function pg_temp.moves() returns text language sql
as $$ select coalesce(string_agg(m.movement_type || ' ' || trim_scale(m.quantity_kg)::text, ', ' order by m.movement_type), '')
  from public.coil_movements m where m.small_slitting_operation_id = pg_temp.op() and m.movement_type like 'small_slitting_output_correction%' $$;

-- 4000 kg received, slit to SE-A 1975 + SE-B 1975 + 50 waste, SE-A washed (1950) and rolled (1940), small slit to
-- SE-A1 1000 + SE-A2 900 strips (200 mm) + 40 waste; SE-A2 is loaded on machine SE-M, so it is locked.
select pg_temp.as_user(1);
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9d10000-0000-4000-8000-000000000001','SE-P',2.5,1250,4000,(now() at time zone 'Asia/Karachi')::date,auth.uid());
do $$
declare v_mold uuid; v_gauge uuid;
begin
  perform public.post_receiving_draft('d9d10000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((now() at time zone 'Asia/Karachi')::date,'SE-SLIT',
    (select id from public.parent_coils where coil_code='SE-P'),
    '[{"child_type":"coil","child_code":"SE-A","width_mm":620,"weight_kg":1975},
      {"child_type":"coil","child_code":"SE-B","width_mm":620,"weight_kg":1975},
      {"child_type":"waste","child_code":"SE-W","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9d20000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('SE-A')], now() - interval '5 hours','WSH-SE',null,
    'd9d20000-0000-4000-8000-000000000002');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-SE'),
    jsonb_build_array(jsonb_build_object('child_id',pg_temp.child('SE-A'),'out_at',now() - interval '4 hours','weight_after_kg','1950')),
    'd9d20000-0000-4000-8000-000000000003');
  perform public.start_rolling(pg_temp.child('SE-A'), now() - interval '3 hours','RW-SE-A',null,'d9d20000-0000-4000-8000-000000000004');
  perform public.finish_rolling(pg_temp.run('SE-A'), now() - interval '2 hours', 1.52, 620, 1940, 'd9d20000-0000-4000-8000-000000000005');
  perform public.add_small_slitting_outputs((now() at time zone 'Asia/Karachi')::date, null, pg_temp.child('SE-A'),
    '[{"output_type":"strip","code":"SE-A1","width_mm":200,"weight_kg":1000,"weight_source":"width"},
      {"output_type":"strip","code":"SE-A2","width_mm":200,"weight_kg":900,"weight_source":"typed"},
      {"output_type":"waste","code":"SE-A-W","weight_kg":40}]'::jsonb, null, 'd9d20000-0000-4000-8000-000000000006');
  v_mold := public.save_pipe_mold(null, 'SE-200', 40, 60, 200, true);
  v_gauge := public.save_pipe_gauge(null, v_mold, 'SE 16 G', 1.2, 1.6, null, null, null, true);
  perform public.save_pipe_machine(null, 'SE-M', null, true);
  perform public.set_machine_setup(pg_temp.machine(), v_mold, v_gauge);
  perform public.load_pipe_strip(pg_temp.out('SE-A2'), pg_temp.machine(), 'd9d20000-0000-4000-8000-000000000007');
end $$;

select ok(exists(select 1 from public.app_access_catalog where key = 'small_slitting.edit' and is_active and needs_key = 'small_slitting.inventory'),
  'Small slitting has an Edit tick, under Inventory (G1)');

-- Refusals.
select pg_temp.as_user(2);
select throws_ok($$ select pg_temp.edit(pg_temp.ln('SE-A1', '{"weight_kg":"990"}')) $$, '42501', null, 'without the Edit tick the edit is refused');
select pg_temp.as_user(1);
select throws_ok($$ select public.edit_small_slitting(pg_temp.op(), pg_temp.ln('SE-A1', '{"weight_kg":"990"}'), ' ', gen_random_uuid()) $$,
  '22023', 'Enter a reason for the change.', 'a reason is required');
select throws_ok($$ select pg_temp.edit(pg_temp.ln('SE-A1', '{"weight_kg":"1000.000"}')) $$, '22023', 'Nothing changed.', 'the same kg is no change');
select throws_ok($$ select pg_temp.edit('{"weight_in_kg":"1"}') $$, '22023', 'weight_in_kg can''t be edited.',
  'kg in comes from Cold rolling and is edited there');
select throws_ok($$ select pg_temp.edit(pg_temp.ln('SE-A-W', '{"width_mm":"10"}')) $$, '22023', 'Waste has no width.', 'waste takes no width');
select throws_ok($$ select pg_temp.edit(pg_temp.ln('SE-A2', '{"weight_kg":"890"}')) $$, 'EDT01', null, 'a strip on a pipe machine is locked (G3)');
select throws_ok($$ select pg_temp.edit(pg_temp.ln('SE-A1', '{"code":"se-b"}')) $$, '23505', 'ID already exists: se-b',
  'a new ID must be free, Big slitting IDs included');
select throws_ok($$ select pg_temp.edit(pg_temp.ln('SE-A1', '{"weight_kg":"1100"}')) $$, '22023',
  'Strips and waste (2040 kg) can''t be more than the coil''s 1940 kg.', 'strips and waste at most the coil''s kg in');
select throws_ok($$ select pg_temp.edit(pg_temp.ln('SE-A1', '{"weight_kg":"500"}')) $$, '22023', null,
  'anything left stays within the slitting''s tolerance');

-- Admin moves 10 kg from SE-A1 to the waste in one edit: the strip, its kg left, the ledger and the log follow.
select is(jsonb_array_length(public.edit_small_slitting(pg_temp.op(), jsonb_build_object('lines', jsonb_build_array(
    jsonb_build_object('id', pg_temp.out('SE-A1'), 'weight_kg', '990'), jsonb_build_object('id', pg_temp.out('SE-A-W'), 'weight_kg', '50'))),
    'Weighed again on the floor scale', 'd9d30000-0000-4000-8000-000000000001')->'changes'), 2, 'the edit answers both changed lines');
select is(pg_temp.moves(), 'small_slitting_output_correction_out 10', 'the strip''s stock goes down by the difference; waste is not stock (G6)');
select is((select (weight_kg, remaining_kg, weight_source)::text from public.small_slitting_outputs where code = 'SE-A1'),
  '(990.000,990.000,typed)', 'kg left follows the kg, and the kg is now typed');
select ok(pg_temp.edit(pg_temp.ln('SE-A1', '{"weight_kg":"1"}'), 'd9d30000-0000-4000-8000-000000000001')->'changes'
    @> '[{"code": "SE-A1", "field": "weight_kg", "new": "990.000"}, {"code": "SE-A-W", "field": "weight_kg", "new": "50.000"}]'::jsonb,
  'a replay of the same edit returns the first result');
select is((select count(*)::integer from public.process_edit_log where record_id = pg_temp.op()), 2, 'the replay wrote nothing');

-- With the Edit tick only: a new ID and the slitting's reference in one edit.
select pg_temp.as_user(3);
select is(jsonb_array_length(pg_temp.edit(pg_temp.ln('SE-A1', '{"code":"SE-A1X"}') || '{"reference":"SS-SE"}')->'changes'), 2,
  'with the Edit tick: a line''s ID and the reference in one edit');
select is((select reference from public.small_slitting_operations where id = pg_temp.op()), 'SS-SE', 'the reference changed');

-- History, Edited tag, Activity and the day report.
select pg_temp.as_user(1);
select is((select jsonb_array_length(public.process_record_history('small_slitting', pg_temp.op())->'edits')), 2,
  'the slitting''s history lists both edits');
select ok(public.process_edited_ids('small_slitting') @> array[pg_temp.op(), pg_temp.out('SE-A1X'), pg_temp.out('SE-A-W')],
  'the slitting and its edited lines carry the Edited tag');
select is((select count(*)::integer from public.process_activity('small_slitting') a where a.action = 'edited'), 2,
  'Activity lists the two edits under Changed');
select is((select trim_scale(sum((x->>'kg')::numeric))
    from jsonb_array_elements(public.analytics_daily_report((now() at time zone 'Asia/Karachi')::date)->'small_slitting') x
    where x->>'operation' = pg_temp.op()::text and x->>'type' = 'strip'), 1890::numeric, 'the day report reads the edited strip kg (FR-EDT-009)');

select * from finish();
rollback;
