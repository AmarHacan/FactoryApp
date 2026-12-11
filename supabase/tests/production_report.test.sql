begin;

-- Production report (PROP-048, ANL-007; docs/42 FR-ANL-019–024): sums by factory day and process on the server, so a
-- range with more than 1000 entries is complete (L-41); the same rules as the daily Excel and the dashboard tiles.
select plan(16);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d9700000-0000-4000-8000-000000000001','authenticated','authenticated','pr-admin@example.test','',now(),'{}'),
  ('d9700000-0000-4000-8000-000000000002','authenticated','authenticated','pr-none@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d9700000-0000-4000-8000-000000000001','Pr','Admin','pr_admin'), ('d9700000-0000-4000-8000-000000000002','Pr','None','pr_none');
insert into public.app_user_roles(user_id, role_id) select 'd9700000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
select set_config('request.jwt.claim.sub','d9700000-0000-4000-8000-000000000001',true);

create temp table today_k as select (now() at time zone 'Asia/Karachi')::date as d;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.run(p_code text) returns uuid language sql
as $$ select id from public.rolling_runs where child_id = pg_temp.child(p_code) $$;
grant select on today_k to authenticated;
grant execute on function pg_temp.child(text), pg_temp.run(text) to authenticated;

-- 1001 bundles of 3 pipes and 10 kg from one pipe making process with 12 kg scrap, and one deleted bundle (left out).
select set_config('factoryapp.pipe_write', 'on', true);
insert into public.pipe_molds(id, code, strip_width_mm) values ('d9710000-0000-4000-8000-000000000001', 'PR-MOLD', 200);
insert into public.pipe_runs(id, machine_id, mold_id, mold_code, mold_strip_width_mm, status, started_by, started_at,
  finished_at, finished_by, waste_weight_kg)
select 'd9720000-0000-4000-8000-000000000001', id, 'd9710000-0000-4000-8000-000000000001', 'PR-MOLD', 200, 'finished',
  'd9700000-0000-4000-8000-000000000001', now() - interval '10 hours', now() - interval '1 hour',
  'd9700000-0000-4000-8000-000000000001', 12
from public.pipe_machines where name = 'M1';
insert into public.pipe_bundles(run_id, bundle_code, bundle_day, bundle_no, pipes_qty, weight_kg, created_at, created_by, idempotency_key)
select 'd9720000-0000-4000-8000-000000000001', 'PR-B' || n, (select d from today_k), 91000 + n, 3, 10, now() - interval '2 hours',
  'd9700000-0000-4000-8000-000000000001', gen_random_uuid()
from generate_series(1, 1001) n;
insert into public.pipe_bundles(run_id, bundle_code, bundle_day, bundle_no, pipes_qty, weight_kg, created_at, created_by, idempotency_key,
  is_deleted, deleted_at, deleted_by, delete_reason)
values ('d9720000-0000-4000-8000-000000000001', 'PR-GONE', (select d from today_k), 92000, 99, 500, now() - interval '2 hours',
  'd9700000-0000-4000-8000-000000000001', gen_random_uuid(), true, now(), 'd9700000-0000-4000-8000-000000000001', 'test');
select set_config('factoryapp.pipe_write', 'off', true);

set local role authenticated;

-- 4000 kg received, big slit to 3950 + 50 waste, washed to 3931, rolled to 3878, small slit into 3700 kg of strips + 150
-- waste (+ 28 tolerance waste, FR-SSL-009).
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9730000-0000-4000-8000-000000000001','PR-PARENT',2.5,1250,4000,(select d from today_k),auth.uid());
do $$
begin
  perform public.post_receiving_draft('d9730000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((select d from today_k),'PR-SLIT',
    (select id from public.parent_coils where coil_code='PR-PARENT'),
    '[{"child_type":"coil","child_code":"PR-C1","width_mm":620,"weight_kg":3950},
      {"child_type":"waste","child_code":"PR-W1","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9740000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('PR-C1')], now() - interval '4 hours','WSH-PR',null,
    'd9740000-0000-4000-8000-000000000002');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-PR'),
    jsonb_build_array(jsonb_build_object('child_id',pg_temp.child('PR-C1'),'out_at',now() - interval '3 hours','weight_after_kg','3931')),
    'd9740000-0000-4000-8000-000000000003');
  perform public.start_rolling(pg_temp.child('PR-C1'), now() - interval '2 hours','RW-PR',null,'d9740000-0000-4000-8000-000000000004');
  perform public.finish_rolling(pg_temp.run('PR-C1'), now() - interval '1 hour', 1.52, 620, 3878, 'd9740000-0000-4000-8000-000000000005');
  perform public.add_small_slitting_outputs((select d from today_k), null, pg_temp.child('PR-C1'),
    '[{"output_type":"strip","code":"PR-C1-1","width_mm":117,"weight_kg":1500,"weight_source":"typed"},
      {"output_type":"strip","code":"PR-C1-2","width_mm":117,"weight_kg":1500,"weight_source":"typed"},
      {"output_type":"strip","code":"PR-C1-3","width_mm":97,"weight_kg":700,"weight_source":"typed"},
      {"output_type":"waste","code":"PR-C1-W","weight_kg":150}]'::jsonb, null, 'd9740000-0000-4000-8000-000000000006');
end $$;

create temp table prod as select public.analytics_production_days((select d from today_k) - 1, (select d from today_k)) as r;
-- "entries in→out kg_in→kg_out waste bundles" of one process's range total.
create function pg_temp.total(p_process text) returns text language sql
as $$ select concat_ws(' ', t->>'entries', (t->>'in_count') || '→' || trim_scale((t->>'out_count')::numeric),
    coalesce(trim_scale((t->>'kg_in')::numeric)::text, '-') || '→' || trim_scale((t->>'kg_out')::numeric),
    coalesce(trim_scale((t->>'waste_kg')::numeric)::text, '-'), t->>'bundles')
  from prod, jsonb_array_elements(r->'totals') t where t->>'process' = p_process $$;

select is(pg_temp.total('pipe_making'), '1001 0→3003 10022→10010 12 1001',
  'pipe making: all 1001 bundles (not the first 1000, L-41), pipes, kg, scrap; the deleted bundle is left out');
select is(pg_temp.total('receiving'), '1 0→1 -→4000 - 0', 'receiving: coils received and their kg, no waste');
select is(pg_temp.total('big_slitting'), '1 1→1 4000→3950 50 0', 'big slitting: parents in, coil children out, waste children');
select is(pg_temp.total('washing'), '1 1→1 3950→3931 - 0', 'washing: coils weighed out, no waste record');
select is(pg_temp.total('rolling'), '1 1→1 3931→3878 53 0', 'cold rolling: coils finished, weight in → out, waste');
select is(pg_temp.total('small_slitting'), '1 1→3 3878→3700 178 0',
  'small slitting: coil in (its weight once), strips out, waste with tolerance waste');

select is((select count(*)::integer from prod, jsonb_array_elements(r->'totals') t
    where exists (select 1 from jsonb_array_elements(r->'days') x
      where x->>'process' = t->>'process' and (x->>'day')::date not between (select d from today_k) - 1 and (select d from today_k))), 0,
  'every day row is inside the range');
select is((select array_agg(t->>'process' order by t->>'process') from prod, jsonb_array_elements(r->'totals') t
    where (t->>'kg_out')::numeric <> (select sum((x->>'kg_out')::numeric) from jsonb_array_elements(r->'days') x where x->>'process' = t->>'process')
       or (t->>'out_count')::numeric <> (select sum((x->>'out_count')::numeric) from jsonb_array_elements(r->'days') x where x->>'process' = t->>'process')),
  null, 'the days add up to the period totals (count and kg out per process)');

-- The dashboard tiles (ANL-006) give the same pipes, Cold rolling kg and waste.
create temp table tiles as select public.analytics_range_totals(((select d from today_k) - 1)::timestamp at time zone 'Asia/Karachi',
  ((select d from today_k) + 1)::timestamp at time zone 'Asia/Karachi') as r;
select is((select array[(r->'pipes'->>'count')::numeric, (r->'pipes'->>'kg')::numeric] from tiles),
  (select array[(t->>'out_count')::numeric, (t->>'kg_out')::numeric] from prod, jsonb_array_elements(r->'totals') t where t->>'process' = 'pipe_making'),
  'Pipe production tile = Pipe making pipes and kg');
select is((select sum(coalesce((y->>'waste_kg')::numeric, 0)) from tiles, jsonb_array_elements(r->'yields') y),
  (select sum(coalesce((t->>'waste_kg')::numeric, 0)) from prod, jsonb_array_elements(r->'totals') t), 'Waste tile = the waste of all processes');

select is((select jsonb_array_length(r->'days') from (select public.analytics_production_days((select d from today_k) + 1, (select d from today_k) + 2) as r) x), 0,
  'nothing outside the range');

-- The daily report covers a range for the Period Excel; the old one-day call still works (L-42).
select is((select array[r->>'to', jsonb_array_length(r->'receiving')::text, jsonb_array_length(r->'pipe_bundles')::text]
    from (select public.analytics_daily_report((select d from today_k) - 1, (select d from today_k)) as r) x),
  array[(select d from today_k)::text, '1', '1001'], 'the daily report with a last day covers the range');
select is((select r->>'to' from (select public.analytics_daily_report((select d from today_k)) as r) x), (select d from today_k)::text,
  'the daily report with one day still works');

select set_config('request.jwt.claim.sub','d9700000-0000-4000-8000-000000000002',true);
select throws_ok($$ select public.analytics_production_days(current_date - 1, current_date) $$, '42501', null, 'refused without Analytics');
select set_config('request.jwt.claim.sub','d9700000-0000-4000-8000-000000000001',true);
select throws_ok($$ select public.analytics_production_days(current_date, current_date - 1) $$, '22023', 'Pick a range',
  'a range that ends before it starts is refused');
select throws_ok($$ select public.analytics_daily_report(current_date - 500, current_date) $$, '22023', 'Pick a range',
  'a period file longer than 400 days is refused');

select * from finish();
rollback;
