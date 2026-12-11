begin;

-- Edit a big slitting (PROP-049, EDT-001; docs/45 FR-EDT-001–007, 009, 010; DEC-075): the Edit key and a reason; per line
-- the ID, width and kg, and the slitting's date, reference and remarks; a coil already washed is locked (G3); IDs stay
-- unique, deleted ones included; stock moves by the difference (G6); one log row per changed field (G5); a replay changes
-- nothing; history, the Edited tag, Activity and the day report follow.
select plan(22);

-- Users: 1 Admin; 2 Big slitting Inventory (no Edit); 3 Big slitting Inventory and Edit.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9b00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'bsedit-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9b00000-0000-4000-8000-00000000000' || n)::uuid, (array['Kamran','View','Edit'])[n], 'Test', 'bsedit_user_' || n
from generate_series(1, 3) n;
insert into public.app_user_roles(user_id, role_id) select 'd9b00000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9b00000-0000-4000-8000-000000000002','big_slitting.inventory'),
  ('d9b00000-0000-4000-8000-000000000003','big_slitting.inventory'), ('d9b00000-0000-4000-8000-000000000003','big_slitting.edit');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9b00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code and not is_deleted $$;
create function pg_temp.op() returns uuid language sql
as $$ select o.id from public.big_slitting_operations o join public.parent_coils p on p.id = o.parent_coil_id where p.coil_code = 'BE-P' $$;
create function pg_temp.edit(p_changes jsonb, p_key uuid default gen_random_uuid()) returns jsonb language sql
as $$ select public.edit_big_slitting(pg_temp.op(), p_changes, 'Tag says 1,880', p_key) $$;
create function pg_temp.line(p_code text, p_values jsonb) returns jsonb language sql
as $$ select jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('id', pg_temp.child(p_code)) || p_values)) $$;
create function pg_temp.moves(p_code text) returns text language sql
as $$ select coalesce(string_agg(m.movement_type || ' ' || trim_scale(m.quantity_kg)::text, ', ' order by m.movement_type), '')
  from public.coil_movements m where m.child_id = pg_temp.child(p_code) and m.movement_type like 'slitting_output_correction%' $$;

-- 4000 kg received, slit to BE-A 1950 + BE-B 2000 + waste BE-W 50; BE-A goes into washing.
select pg_temp.as_user(1);
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9b10000-0000-4000-8000-000000000001','BE-P',2.5,1250,4000,(now() at time zone 'Asia/Karachi')::date,auth.uid());
do $$
begin
  perform public.post_receiving_draft('d9b10000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((now() at time zone 'Asia/Karachi')::date,'BS-REF',
    (select id from public.parent_coils where coil_code='BE-P'),
    '[{"child_type":"coil","child_code":"BE-A","width_mm":610,"weight_kg":1950},
      {"child_type":"coil","child_code":"BE-B","width_mm":620,"weight_kg":2000},
      {"child_type":"waste","child_code":"BE-W","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9b20000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('BE-A')], now() - interval '1 hour','WSH-BE',null,'d9b20000-0000-4000-8000-000000000002');
end $$;

select ok(exists(select 1 from public.app_access_catalog where key = 'big_slitting.edit' and is_active and needs_key = 'big_slitting.inventory'),
  'Big slitting has an Edit tick, under Inventory (G1)');

-- Refusals.
select pg_temp.as_user(2);
select throws_ok($$ select pg_temp.edit(pg_temp.line('BE-B', '{"weight_kg":"1880"}')) $$, '42501', null, 'without the Edit tick the edit is refused');
select pg_temp.as_user(1);
select throws_ok($$ select public.edit_big_slitting(pg_temp.op(), pg_temp.line('BE-B', '{"weight_kg":"1880"}'), '', gen_random_uuid()) $$,
  '22023', 'Enter a reason for the change.', 'a reason is required');
select throws_ok($$ select pg_temp.edit(pg_temp.line('BE-B', '{"weight_kg":"2000.000"}')) $$, '22023', 'Nothing changed.', 'the same kg is no change');
select throws_ok($$ select pg_temp.edit(pg_temp.line('BE-B', '{"child_type":"waste"}')) $$, '22023', 'child_type can''t be edited.',
  'values only: a line can''t change its type (G4)');
select throws_ok($$ select pg_temp.edit(pg_temp.line('BE-A', '{"weight_kg":"1940"}')) $$, 'EDT01', null,
  'a coil already in washing is locked (G3)');
select throws_ok($$ select pg_temp.edit(pg_temp.line('BE-B', '{"child_code":"be-a"}')) $$, '23505', null, 'another line''s ID is taken');
select throws_ok($$ select pg_temp.edit(pg_temp.line('BE-B', '{"child_code":"BE-P"}')) $$, '23505', null, 'the parent''s ID is taken');
select throws_ok($$ select pg_temp.edit('{"operation_date":"2999-01-01"}') $$, '22023', 'The slitting date can''t be in the future.',
  'the date can''t be in the future');

-- Admin lowers BE-B by 120 kg (acceptance 2): the line, the ledger, the slitting total and the log follow.
select is(pg_temp.edit(pg_temp.line('BE-B', '{"weight_kg":"1880"}'), 'd9b30000-0000-4000-8000-000000000001')->'changes',
  jsonb_build_array(jsonb_build_object('line_id', pg_temp.child('BE-B'), 'code', 'BE-B', 'field', 'weight_kg', 'old', '2000.000', 'new', '1880.000')),
  'the edit answers what changed');
select is(pg_temp.moves('BE-B'), 'slitting_output_correction_out 120', 'stock goes down by the difference (G6)');
select is((select trim_scale(child_output_weight_kg) from public.big_slitting_operations where id = pg_temp.op()), 3880::numeric,
  'the slitting total follows, so the difference against the parent is −120 kg');
select is(pg_temp.edit(pg_temp.line('BE-B', '{"weight_kg":"1"}'), 'd9b30000-0000-4000-8000-000000000001')->'changes'->0->>'new', '1880.000',
  'a replay of the same edit returns the first result');
select is((select count(*)::integer from public.process_edit_log where record_id = pg_temp.op()), 1, 'the replay wrote nothing');

-- With the Edit tick only: a waste line's ID and kg, and the slitting's reference, in one edit; BE-A's line can stay as it is.
select pg_temp.as_user(3);
select is(jsonb_array_length(pg_temp.edit(jsonb_build_object('reference', 'BS-2026-015', 'lines', jsonb_build_array(
    jsonb_build_object('id', pg_temp.child('BE-W'), 'child_code', 'BE-W2', 'weight_kg', '60'))))->'changes'), 3,
  'with the Edit tick: reference, waste ID and waste kg in one edit');
select is(pg_temp.moves('BE-W2'), '', 'waste is not stock: no ledger row');
select is((select reference from public.big_slitting_operations where id = pg_temp.op()), 'BS-2026-015', 'the reference changed');

-- A free ID can be taken.
select pg_temp.as_user(1);
select is(pg_temp.edit(pg_temp.line('BE-B', '{"child_code":"BE-B1"}'))->'changes'->0->>'new', 'BE-B1', 'a line takes a free ID');

-- History, Edited tag, Activity and the day report.
select is((select jsonb_array_length(public.process_record_history('big_slitting', pg_temp.op())->'edits')), 3,
  'the slitting''s history lists the three edits');
select ok(public.process_edited_ids('big_slitting') @> array[pg_temp.op(), pg_temp.child('BE-B1'), pg_temp.child('BE-W2')],
  'the slitting and its edited lines carry the Edited tag');
select is((select count(*)::integer from public.process_activity('big_slitting') a where a.action = 'edited'), 3,
  'Activity lists the edits under Changed');
select is((select trim_scale((x->>'kg')::numeric) from jsonb_array_elements(
    public.analytics_daily_report((now() at time zone 'Asia/Karachi')::date)->'big_slitting') x where x->>'child' = 'BE-B1'),
  1880::numeric, 'the day report reads the edited kg (FR-EDT-009)');

select * from finish();
rollback;
