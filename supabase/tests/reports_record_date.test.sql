begin;

-- Reports follow the record's own date (ANL-009, PROP-054, DEC-076; docs/42 FR-ANL-031, 032). The HR coil, its Big
-- slitting and its Small slitting carry a date three days back (X), saved today; two bundles are on day X, saved today.
-- Washing and Cold rolling happen today (their own dates). Every report must count each entry on its record date.
select plan(16);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d9900000-0000-4000-8000-000000000001','authenticated','authenticated','rd-admin@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values ('d9900000-0000-4000-8000-000000000001','Rd','Admin','rd_admin');
insert into public.app_user_roles(user_id, role_id) select 'd9900000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
select set_config('request.jwt.claim.sub','d9900000-0000-4000-8000-000000000001',true);

create temp table days_k as select (now() at time zone 'Asia/Karachi')::date as today, (now() at time zone 'Asia/Karachi')::date - 3 as x;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.run(p_code text) returns uuid language sql
as $$ select id from public.rolling_runs where child_id = pg_temp.child(p_code) $$;
-- The range [day 00:00, day + n 00:00) in factory time, as the app sends it.
create function pg_temp.span(p_day date, p_days integer) returns jsonb language sql
as $$ select public.analytics_range_totals((p_day::timestamp) at time zone 'Asia/Karachi', ((p_day + p_days)::timestamp) at time zone 'Asia/Karachi') $$;
create function pg_temp.yield(p_totals jsonb, p_process text) returns text language sql
as $$ select concat_ws(' ', trim_scale((y->>'in_kg')::numeric), trim_scale((y->>'out_kg')::numeric), trim_scale((y->>'waste_kg')::numeric))
  from jsonb_array_elements(p_totals->'yields') y where y->>'process' = p_process $$;
grant select on days_k to authenticated;
grant execute on function pg_temp.child(text), pg_temp.run(text), pg_temp.span(date, integer), pg_temp.yield(jsonb, text) to authenticated;

-- Two bundles of 3 pipes and 10 kg on day X, saved two hours ago; the process finished now (so today) with 12 kg scrap.
select set_config('factoryapp.pipe_write', 'on', true);
insert into public.pipe_molds(id, code, strip_width_mm) values ('d9910000-0000-4000-8000-000000000001', 'RD-MOLD', 200);
insert into public.pipe_runs(id, machine_id, mold_id, mold_code, mold_strip_width_mm, status, started_by, started_at,
  finished_at, finished_by, waste_weight_kg)
select 'd9920000-0000-4000-8000-000000000001', id, 'd9910000-0000-4000-8000-000000000001', 'RD-MOLD', 200, 'finished',
  'd9900000-0000-4000-8000-000000000001', now() - interval '10 hours', now(),
  'd9900000-0000-4000-8000-000000000001', 12
from public.pipe_machines where name = 'M1';
insert into public.pipe_bundles(run_id, bundle_code, bundle_day, bundle_no, pipes_qty, weight_kg, created_at, created_by, idempotency_key)
select 'd9920000-0000-4000-8000-000000000001', 'RD-B' || n, (select x from days_k), 97000 + n, 3, 10, now() - interval '2 hours',
  'd9900000-0000-4000-8000-000000000001', gen_random_uuid()
from generate_series(1, 2) n;
select set_config('factoryapp.pipe_write', 'off', true);

set local role authenticated;

-- 4000 kg received on X, big slit on X to 3950 + 50 waste, washed today to 3931, rolled today to 3878, small slit on X
-- into 3700 kg of strips + 150 waste (+ 28 tolerance waste, FR-SSL-009).
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9930000-0000-4000-8000-000000000001','RD-PARENT',2.5,1250,4000,(select x from days_k),auth.uid());
do $$
begin
  perform public.post_receiving_draft('d9930000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((select x from days_k),'RD-SLIT',
    (select id from public.parent_coils where coil_code='RD-PARENT'),
    '[{"child_type":"coil","child_code":"RD-C1","width_mm":620,"weight_kg":3950},
      {"child_type":"waste","child_code":"RD-W1","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9940000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('RD-C1')], now() - interval '4 hours','WSH-RD',null,
    'd9940000-0000-4000-8000-000000000002');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-RD'),
    jsonb_build_array(jsonb_build_object('child_id',pg_temp.child('RD-C1'),'out_at',now() - interval '3 hours','weight_after_kg','3931')),
    'd9940000-0000-4000-8000-000000000003');
  perform public.start_rolling(pg_temp.child('RD-C1'), now() - interval '2 hours','RW-RD',null,'d9940000-0000-4000-8000-000000000004');
  perform public.finish_rolling(pg_temp.run('RD-C1'), now() - interval '1 hour', 1.52, 620, 3878, 'd9940000-0000-4000-8000-000000000005');
  perform public.add_small_slitting_outputs((select x from days_k), null, pg_temp.child('RD-C1'),
    '[{"output_type":"strip","code":"RD-C1-1","width_mm":117,"weight_kg":1500,"weight_source":"typed"},
      {"output_type":"strip","code":"RD-C1-2","width_mm":117,"weight_kg":1500,"weight_source":"typed"},
      {"output_type":"strip","code":"RD-C1-3","width_mm":97,"weight_kg":700,"weight_source":"typed"},
      {"output_type":"waste","code":"RD-C1-W","weight_kg":150}]'::jsonb, null, 'd9940000-0000-4000-8000-000000000006');
end $$;

create temp table rep as select public.analytics_daily_report((select x from days_k)) as on_x,
  public.analytics_daily_report((select today from days_k)) as on_today;
create temp table prod as select public.analytics_production_days((select x from days_k), (select today from days_k)) as r;
create temp table tot as select pg_temp.span((select x from days_k), 1) as on_x, pg_temp.span((select today from days_k) - 1, 2) as on_today,
  pg_temp.span((select x from days_k), 4) as both_days;
create function pg_temp.prod_days(p_process text) returns text language sql
as $$ select string_agg((d->>'day') || ':' || trim_scale((d->>'kg_out')::numeric) || '/' || trim_scale((d->>'waste_kg')::numeric)
    || '/' || (d->>'bundles'), ' ' order by d->>'day')
  from prod, jsonb_array_elements(r->'days') d where d->>'process' = p_process $$;
grant execute on function pg_temp.prod_days(text) to authenticated;

-- 1-7. Day report (Excel, FR-ANL-014, 023).
select is((select jsonb_array_length(on_x->'big_slitting') from rep), 2, 'day report: Big slitting rows on the operation date (coil and waste)');
select is((select jsonb_array_length(on_today->'big_slitting') from rep), 0, '... and none on the day they were saved');
select is((select jsonb_array_length(on_x->'small_slitting') from rep), 5, 'day report: Small slitting outputs on the operation date');
select is((select jsonb_array_length(on_today->'small_slitting') from rep), 0, '... and none on the save day');
select is((select jsonb_array_length(on_x->'pipe_bundles') from rep), 2, 'day report: bundles on their bundle day');
select is((select jsonb_array_length(on_today->'pipe_bundles') from rep), 0, '... and none on the save day');
select is((select string_agg(distinct (((e->>'at')::timestamptz at time zone 'Asia/Karachi')::date)::text, ',') from rep, jsonb_array_elements(on_x->'big_slitting') e),
  (select x::text from days_k), 'a row''s time is on the record date (Period files stamp it there)');

-- 8-10. Production report (FR-ANL-019-024): kg out / waste / bundles per day.
select is(pg_temp.prod_days('big_slitting'), (select x::text || ':3950/50/0' from days_k), 'production report: Big slitting on the operation date');
select is(pg_temp.prod_days('small_slitting'), (select x::text || ':3700/178/0' from days_k), 'production report: Small slitting on the operation date');
select is(pg_temp.prod_days('pipe_making'), (select x::text || ':20/0/2 ' || today::text || ':0/12/0' from days_k),
  'production report: bundles on their bundle day; the scrap on the day the process finished (no editable date)');

-- 11-16. Range figures (dashboard, Yield and waste; FR-ANL-009, 012, 017, 018). The "save day" range is yesterday and
-- today, so the washing and rolling done a few hours ago are in it even just after midnight; day X is three days back.
select is((select pg_temp.yield(on_x, 'big_slitting') from tot), '4000 3950 50', 'range on day X: Big slitting yield and waste');
select is((select pg_temp.yield(on_today, 'big_slitting') from tot), '0 0 0', 'range on the save day: no Big slitting');
select is((select pg_temp.yield(on_x, 'small_slitting') from tot), '3878 3700 178', 'range on day X: Small slitting yield and waste');
select is((select (on_x->'pipes'->>'count')::integer || ' ' || (on_x->'pipes_by_day'->0->>'day') from tot), (select '6 ' || x::text from days_k),
  'range on day X: pipes made, and the per-day chart puts them on X');
select is((select pg_temp.yield(on_today, 'washing') || ' | ' || pg_temp.yield(on_today, 'cold_rolling') from tot), '3950 3931 | 3931 3878 53',
  'washing and rolling stay on their own dates (washed time, finished time)');
select is((select array[pg_temp.yield(both_days, 'big_slitting'), pg_temp.yield(both_days, 'small_slitting'), both_days->'pipes'->>'count'] from tot),
  array['4000 3950 50', '3878 3700 178', '6'], 'a range holding both days gives the same totals (FR-ANL-032)');

select * from finish();
rollback;
