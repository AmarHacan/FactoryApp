begin;

-- Edit a received coil (PROP-046, REC-001; docs/25 FR-REC-025–031, DEC-072): the Edit key and a reason; while the coil is
-- Available every field changes, once big slit only the date and references (E2); a new ID must be free, deleted ones
-- included; stock and the day report follow the new weight and date (E5); one log row per changed field, kept for good
-- (E3); a replay of the same edit changes nothing; history and Activity show the edits.
select plan(30);

-- Users: 1 Admin; 2 Receiving Available and History (no Edit); 3 Receiving Available and Edit.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9900000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'recedit-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9900000-0000-4000-8000-00000000000' || n)::uuid, (array['Kamran','View','Edit'])[n], 'Test', 'recedit_user_' || n
from generate_series(1, 3) n;
insert into public.app_user_roles(user_id, role_id) select 'd9900000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9900000-0000-4000-8000-000000000002','receiving.available'), ('d9900000-0000-4000-8000-000000000002','receiving.history'),
  ('d9900000-0000-4000-8000-000000000003','receiving.available'), ('d9900000-0000-4000-8000-000000000003','receiving.edit');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9900000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Karachi')::date $$;
create function pg_temp.parent(p_code text) returns uuid language sql
as $$ select id from public.parent_coils where coil_code = p_code and not is_deleted $$;
create function pg_temp.receive(p_code text) returns void language plpgsql
as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into public.receiving_drafts(id, coil_id, thickness_mm, width_mm, weight_kg, entry_date, bilty_number, created_by)
  values (v_id, p_code, 2.8, 1210, 1000, pg_temp.today(), 'BL-1', auth.uid());
  perform public.post_receiving_draft(v_id);
end;
$$;
create function pg_temp.edit(p_code text, p_changes jsonb, p_key uuid default gen_random_uuid()) returns jsonb language sql
as $$ select public.edit_received_coil(pg_temp.parent(p_code), p_changes, 'Weighbridge slip', p_key) $$;
create function pg_temp.day_kg(p_day date, p_code text) returns numeric language sql
as $$ select (x->>'kg')::numeric from jsonb_array_elements(public.analytics_daily_report(p_day)->'receiving') x where x->>'code' = p_code $$;
create function pg_temp.moves(p_code text, p_type text) returns text language sql
as $$ select coalesce(string_agg(quantity_kg::text, ',' order by occurred_at), '') from public.coil_movements
  where parent_coil_id = pg_temp.parent(p_code) and movement_type = p_type $$;
grant execute on function pg_temp.as_user(integer), pg_temp.today(), pg_temp.parent(text), pg_temp.receive(text),
  pg_temp.edit(text, jsonb, uuid), pg_temp.day_kg(date, text), pg_temp.moves(text, text) to authenticated;

-- 1-3: grants and the key.
select ok(not has_function_privilege('anon', 'public.edit_received_coil(uuid,jsonb,text,uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.edit_received_coil(uuid,jsonb,text,uuid)', 'execute')
    and not has_function_privilege('anon', 'public.receiving_coil_history(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.receiving_coil_history(uuid)', 'execute'),
  'the edit and history functions are for signed-in users only');
select ok(not has_table_privilege('authenticated', 'public.receiving_edit_log', 'insert')
    and not has_table_privilege('authenticated', 'public.receiving_edit_log', 'update')
    and not has_table_privilege('authenticated', 'public.receiving_edit_log', 'delete')
    and has_table_privilege('authenticated', 'public.receiving_edit_log', 'select'),
  'nobody writes the edit log from the app');
select is((select (process, kind, needs_key, is_active)::text from public.app_access_catalog where key = 'receiving.edit'),
  '(receiving,operation,receiving.available,t)', 'receiving.edit is an operation on the Receiving card that needs Available');

set local role authenticated;
select pg_temp.as_user(1);
select pg_temp.receive('RE-A');
select pg_temp.receive('RE-B');
select pg_temp.receive('RE-C');
select public.add_big_slitting_children(pg_temp.today(), null, pg_temp.parent('RE-B'),
  '[{"child_type":"coil","child_code":"RE-B1","width_mm":600,"weight_kg":500},{"child_type":"coil","child_code":"RE-B2","width_mm":600,"weight_kg":490},
    {"child_type":"waste","child_code":"RE-BW1","width_mm":10,"weight_kg":10}]', null, gen_random_uuid());
select public.delete_record('receiving', pg_temp.parent('RE-C'), 'Entered twice');

-- 4-8: who may edit, and what is refused before anything changes.
select pg_temp.as_user(2);
select throws_ok($$ select pg_temp.edit('RE-A', '{"weight_kg":"1045"}') $$, '42501', null, 'without the Edit key the edit is refused');
select pg_temp.as_user(1);
select throws_ok($$ select public.edit_received_coil(pg_temp.parent('RE-A'), '{"weight_kg":"1045"}', '  ', gen_random_uuid()) $$,
  '22023', null, 'a reason is required');
select throws_ok($$ select pg_temp.edit('RE-A', '{"weight_kg":"1000.000","bilty_number":"BL-1"}') $$, '22023', 'Nothing changed.',
  'the same values are not an edit');
select throws_ok($$ select pg_temp.edit('RE-A', '{"thickness_mm":"2.1234"}') $$, '22023', null,
  'a size with more than 3 decimals is refused, as when receiving');
select throws_ok($$ select pg_temp.edit('RE-A', '{"created_by":"x"}') $$, '22023', null, 'only the receiving fields can be edited');

-- 9-15: Admin raises RE-A's weight 1000 → 1045 and fixes its bilty (acceptance 1).
select lives_ok($$ select pg_temp.edit('RE-A', '{"weight_kg":"1045","bilty_number":"BL-2"}', 'e9900000-0000-4000-8000-000000000001') $$,
  'Admin edits an Available coil with a reason');
select is((select (d.weight_kg, d.bilty_number, p.original_weight_kg)::text from public.receiving_drafts d
    join public.parent_coils p on p.source_receiving_draft_id = d.id where d.coil_id = 'RE-A'),
  '(1045.000,BL-2,1045.000)', 'the receiving entry and the parent coil both carry the new values');
select is(pg_temp.moves('RE-A', 'receipt_correction_in'), '45.000', 'stock rises by the difference (+45 kg)');
select is(pg_temp.day_kg(pg_temp.today(), 'RE-A'), 1045::numeric, 'the day report uses the new weight');
select is((select string_agg(field || ':' || coalesce(old_value, '-') || '>' || coalesce(new_value, '-') || ':' || reason, ' | ' order by field)
    from public.receiving_edit_log where edit_id = 'e9900000-0000-4000-8000-000000000001'),
  'bilty_number:BL-1>BL-2:Weighbridge slip | weight_kg:1000.000>1045.000:Weighbridge slip', 'one log row per changed field, with the reason');
select is((pg_temp.edit('RE-A', '{"weight_kg":"2000"}', 'e9900000-0000-4000-8000-000000000001')->>'diff_kg')::numeric, 45::numeric,
  'a replay of the same edit returns the first result …');
select is((select (count(*), max(d.weight_kg))::text from public.receiving_edit_log l join public.receiving_drafts d on d.id = l.receiving_draft_id
    where l.edit_id = 'e9900000-0000-4000-8000-000000000001'), '(2,1045.000)', '… and changes nothing');

-- 16-18: a user with only the Edit key lowers it again and moves the received date.
select pg_temp.as_user(3);
select lives_ok($$ select pg_temp.edit('RE-A', jsonb_build_object('weight_kg', '1000', 'entry_date', (pg_temp.today() - 1)::text)) $$,
  'a user with the Edit key edits too');
select is(pg_temp.moves('RE-A', 'receipt_correction_out'), '45.000', 'a lower weight takes the difference out of stock');
select pg_temp.as_user(1);
select ok(pg_temp.day_kg(pg_temp.today(), 'RE-A') is null and pg_temp.day_kg(pg_temp.today() - 1, 'RE-A') = 1000,
  'a date change moves the coil to that day in the report');

-- 19-22: RE-B is big slit (acceptance 2).
select throws_ok($$ select pg_temp.edit('RE-B', '{"weight_kg":"1100"}') $$, 'REC01', null, 'a big slit coil refuses a weight change');
select throws_ok($$ select pg_temp.edit('RE-B', '{"coil_id":"RE-B9"}') $$, 'REC01', null, '… and an ID change');
select throws_ok($$ select pg_temp.edit('RE-B', '{"width_mm":"1200","bilty_number":"BL-9"}') $$, 'REC01', null,
  '… and a size change, even with a reference change in the same edit');
select lives_ok($$ select pg_temp.edit('RE-B', '{"bilty_number":"BL-9"}') $$, 'a big slit coil still takes a reference change');

-- 23-26: the ID (acceptance 4).
select throws_ok($$ select pg_temp.edit('RE-A', '{"coil_id":"re-b"}') $$, '23505', 'Coil ID already exists', 'an ID in use is refused, any case');
select throws_ok($$ select pg_temp.edit('RE-A', '{"coil_id":"RE-C"}') $$, '23505', 'Coil ID already exists',
  'the ID of a coil deleted from Inventory is refused');
select lives_ok($$ select pg_temp.edit('RE-A', '{"coil_id":"RE-A2"}') $$, 'a free ID is taken');
select is((select (d.coil_id, d.coil_id_source, p.coil_code)::text from public.receiving_drafts d
    join public.parent_coils p on p.source_receiving_draft_id = d.id where p.id = pg_temp.parent('RE-A2')),
  '(RE-A2,user,RE-A2)', 'the new ID is on the receiving entry and the parent coil');

-- 27-30: history and Activity (read with a Receiving view); the write flag is off again.
select pg_temp.as_user(2);
select is((select (h->>'received_by', h->>'slit_on', jsonb_array_length(h->'edits'), h->'edits'->0->>'by', h->'edits'->0->'changes'->0->>'new')::text
    from public.receiving_coil_history(pg_temp.parent('RE-B')) h),
  format('("Kamran Test",%s,1,"Kamran Test",BL-9)', pg_temp.today()), 'the coil history names who received it, when it was slit and each edit');
select is((select jsonb_array_length(public.receiving_coil_history(pg_temp.parent('RE-A2'))->'edits')), 3,
  'RE-A2 shows its three edits, newest first …');
select is((select string_agg(code || ':' || jsonb_array_length(summary->'changes'), ',' order by code, jsonb_array_length(summary->'changes') desc)
    from public.process_activity('receiving') where action = 'edited'), 'RE-A:2,RE-A:2,RE-A2:1,RE-B:1',
  'Activity lists each edit under Changed, with the coil''s ID at the time and its fields');
select is(current_setting('factoryapp.receiving_edit', true), 'off', 'the edit write flag is off after the edit');

select * from finish();
rollback;
