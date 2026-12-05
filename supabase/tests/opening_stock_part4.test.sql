begin;

-- Opening stock, part 4: pipe bundles (PROP-016 part 4; docs/39 FR-OPN-007, 011, Data; decision 5 Dec: Correct bundle on
-- an opening bundle changes only that bundle, booked to 'opening').
select plan(17);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d6000000-0000-4000-8000-000000000001','authenticated','authenticated','open4-admin@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d6000000-0000-4000-8000-000000000001','Open','Admin','open4_admin');
insert into public.app_user_roles(user_id, role_id)
select 'd6000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;

create function pg_temp.mold(p_code text) returns uuid language sql
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_name text) returns uuid language sql
as $$ select id from public.pipe_gauges where name = p_name $$;
create function pg_temp.line(p_code text, p_pipes text default '48', p_weight text default '480', p_gauge text default 'OP4 16 G')
returns jsonb language sql
as $$ select jsonb_build_object('code', p_code, 'pipes_qty', p_pipes, 'weight_kg', p_weight,
  'mold_id', pg_temp.mold('OP4-4060'), 'gauge_id', pg_temp.gauge(p_gauge)) $$;
-- An ID in the app's form for a factory day {p_days} from today.
create function pg_temp.app_code(p_days integer, p_no integer default 900) returns text language sql
as $$ select to_char(public.pipe_factory_date(now()) + p_days, 'DDMMYY') || '-' || p_no $$;
grant execute on function pg_temp.mold(text), pg_temp.gauge(text), pg_temp.line(text, text, text, text), pg_temp.app_code(integer, integer)
  to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd6000000-0000-4000-8000-000000000001', true);

-- Mold OP4-4060 (40 × 60 mm) with gauge OP4 16 G: standard 10 kg per pipe, tolerance 9.5–10.5; mold OP4-OTHER with its own gauge.
do $$
declare v_mold uuid; v_other uuid;
begin
  v_mold := public.save_pipe_mold(null, 'OP4-4060', 40, 60, 200, true);
  perform public.save_pipe_gauge(null, v_mold, 'OP4 16 G', 1.2, 1.6, 10, 9.5, 10.5, true);
  v_other := public.save_pipe_mold(null, 'OP4-OTHER', 30, 30, 150, true);
  perform public.save_pipe_gauge(null, v_other, 'OP4 18 G', 1.0, 1.2, null, null, null, true);
end;
$$;

-- 1-5: two lines, a typed ID and an empty one.
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.line('OP4-B1'), pg_temp.line('', '10', '120')), gen_random_uuid())->>'count',
  '2', 'bundles are saved together');
select is((select (is_opening, run_id is null, bundle_day is null, mold_code, mold_width_mm, gauge_name, std_weight_per_pipe_kg,
  tolerance_state)::text from public.pipe_bundles where bundle_code = 'OP4-B1'),
  '(t,t,t,OP4-4060,40.00,"OP4 16 G",10.000,within)', '… a typed ID: opening, no process, the mold and gauge copied, within tolerance');
select is((select (bundle_code = to_char(bundle_day, 'DDMMYY') || '-' || bundle_no, bundle_day = public.pipe_factory_date(now()), tolerance_state)::text
  from public.pipe_bundles where is_opening and weight_kg = 120), '(t,t,above)', '… an empty ID gets the next number of the factory day');
select is((select count(*)::integer from public.opening_stock_items i join public.pipe_bundles b on b.id = i.bundle_id
  where i.stage = 'bundles' and i.code = b.bundle_code and i.weight_kg = b.weight_kg and b.mold_code = 'OP4-4060'), 2,
  '… both in the register, under the bundle''s ID');
select is((select count(*)::integer from public.coil_movements m join public.pipe_bundles b on b.id = m.pipe_bundle_id where b.is_opening), 0,
  '… with no ledger row');

-- 6-9: the app's own ID form (FR-OPN-007, point 8).
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.line(pg_temp.app_code(0))), gen_random_uuid())->'errors',
  '[{"line": 1, "field": "code", "message": "IDs like 301126-4 are given by the app. Leave it empty to get one."}]'::jsonb,
  'an app-form ID dated today is refused');
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.line(pg_temp.app_code(1))), gen_random_uuid())->'errors'->0->>'field',
  'code', '… and one dated later');
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.line(pg_temp.app_code(-1))), gen_random_uuid())->>'count', '1',
  'an app-form ID with a past date is allowed (old tags)');
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.line('320126-1')), gen_random_uuid())->>'count', '1',
  'six digits that are no date make an ordinary ID');

-- 10-14: problems per line, nothing written.
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.line(' op4-b1 ')), gen_random_uuid())->'errors'->0->>'message',
  'Already used. Check the tag.', 'an ID already used is refused (case and spaces ignored)');
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.line('OP4-B2'), pg_temp.line('op4-b2')), gen_random_uuid())->'errors',
  '[{"line": 2, "field": "code", "message": "Already used. Check the tag."}]'::jsonb, 'the same ID on two lines is refused');
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.line('OP4-B3', '48.5', '0')), gen_random_uuid())->'errors',
  '[{"line": 1, "field": "pipes_qty", "message": "Enter the pipes (a whole number above 0)."},
    {"line": 1, "field": "weight_kg", "message": "Enter the weight in kg (above 0, at most 3 decimals)."}]'::jsonb,
  'pipes must be whole and weight above 0');
select is(public.open_stock_save('bundles', jsonb_build_array(pg_temp.line('OP4-B4', '48', '480', 'OP4 18 G')), gen_random_uuid())->'errors',
  '[{"line": 1, "field": "gauge_id", "message": "Choose a gauge of mold OP4-4060."}]'::jsonb, 'the gauge must belong to the mold');
select is((select count(*)::integer from public.pipe_bundles where bundle_code in ('OP4-B2','OP4-B3','OP4-B4')), 0, 'refused saves write nothing');

-- 15-17: Correct bundle on an opening bundle (decision 5 Dec).
select lives_ok($$ select public.correct_pipe_bundle((select id from public.pipe_bundles where bundle_code = 'OP4-B1'), 48, 520,
  'Reweighed', gen_random_uuid()) $$, 'Correct bundle works on an opening bundle');
select is((select (b.pipes_qty, b.weight_kg, b.corrected, b.tolerance_state, c.booked_to)::text from public.pipe_bundles b
  join public.pipe_bundle_corrections c on c.bundle_id = b.id where b.bundle_code = 'OP4-B1'), '(48,520.000,t,above,opening)',
  '… only the bundle changes, judged against its copied gauge, booked to opening');
select is((select count(*)::integer from public.coil_movements m join public.pipe_bundles b on b.id = m.pipe_bundle_id where b.is_opening), 0,
  '… with no ledger row');

select * from finish();
rollback;
