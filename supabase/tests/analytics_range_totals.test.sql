begin;

-- Analytics range totals (PROP-043, ANL-006; docs/42 FR-ANL-012, 013, 016, 017, 018): the range figures are summed on the
-- server, so a range with more than 1000 rows gives the full total (the API cut the app's lists at 1000, L-41).
select plan(10);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d9500000-0000-4000-8000-000000000001','authenticated','authenticated','rt-admin@example.test','',now(),'{}'),
  ('d9500000-0000-4000-8000-000000000002','authenticated','authenticated','rt-none@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d9500000-0000-4000-8000-000000000001','Rt','Admin','rt_admin'), ('d9500000-0000-4000-8000-000000000002','Rt','None','rt_none');
insert into public.app_user_roles(user_id, role_id) select 'd9500000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
select set_config('request.jwt.claim.sub','d9500000-0000-4000-8000-000000000001',true);

create temp table today_k as select (now() at time zone 'Asia/Karachi')::date as d;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.run(p_code text) returns uuid language sql
as $$ select id from public.rolling_runs where child_id = pg_temp.child(p_code) $$;
grant select on today_k to authenticated;
grant execute on function pg_temp.child(text), pg_temp.run(text) to authenticated;

-- 1001 bundles of 3 pipes and 10 kg from one pipe making process on M1 that ran 9 hours (inserted directly: only the
-- rows matter here).
select set_config('factoryapp.pipe_write', 'on', true);
insert into public.pipe_molds(id, code, strip_width_mm) values ('d9510000-0000-4000-8000-000000000001', 'RT-MOLD', 200);
insert into public.pipe_runs(id, machine_id, mold_id, mold_code, mold_strip_width_mm, status, started_by, started_at,
  finished_at, finished_by, waste_weight_kg)
select 'd9520000-0000-4000-8000-000000000001', id, 'd9510000-0000-4000-8000-000000000001', 'RT-MOLD', 200, 'finished',
  'd9500000-0000-4000-8000-000000000001', now() - interval '10 hours', now() - interval '1 hour',
  'd9500000-0000-4000-8000-000000000001', 12
from public.pipe_machines where name = 'M1';
insert into public.pipe_bundles(run_id, bundle_code, bundle_day, bundle_no, pipes_qty, weight_kg, created_at, created_by, idempotency_key)
select 'd9520000-0000-4000-8000-000000000001', 'RT-B' || n, (select d from today_k), 90000 + n, 3, 10, now() - interval '2 hours',
  'd9500000-0000-4000-8000-000000000001', gen_random_uuid()
from generate_series(1, 1001) n;
select set_config('factoryapp.pipe_write', 'off', true);

set local role authenticated;

-- The other processes: 4000 kg received, big slit to 3950 + 50 waste, washed to 3931, rolled to 3878, small slit into
-- 3700 kg of strips + 150 waste (+ 28 tolerance waste, FR-SSL-009).
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9530000-0000-4000-8000-000000000001','RT-PARENT',2.5,1250,4000,(select d from today_k),auth.uid());
do $$
begin
  perform public.post_receiving_draft('d9530000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((select d from today_k),'RT-SLIT',
    (select id from public.parent_coils where coil_code='RT-PARENT'),
    '[{"child_type":"coil","child_code":"RT-C1","width_mm":620,"weight_kg":3950},
      {"child_type":"waste","child_code":"RT-W1","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9540000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('RT-C1')], now() - interval '4 hours','WSH-RT',null,
    'd9540000-0000-4000-8000-000000000002');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-RT'),
    jsonb_build_array(jsonb_build_object('child_id',pg_temp.child('RT-C1'),'out_at',now() - interval '3 hours','weight_after_kg','3931')),
    'd9540000-0000-4000-8000-000000000003');
  perform public.start_rolling(pg_temp.child('RT-C1'), now() - interval '2 hours','RW-RT',null,'d9540000-0000-4000-8000-000000000004');
  perform public.finish_rolling(pg_temp.run('RT-C1'), now() - interval '1 hour', 1.52, 620, 3878, 'd9540000-0000-4000-8000-000000000005');
  perform public.add_small_slitting_outputs((select d from today_k), null, pg_temp.child('RT-C1'),
    '[{"output_type":"strip","code":"RT-C1-1","width_mm":117,"weight_kg":1500,"weight_source":"typed"},
      {"output_type":"strip","code":"RT-C1-2","width_mm":117,"weight_kg":1500,"weight_source":"typed"},
      {"output_type":"strip","code":"RT-C1-3","width_mm":97,"weight_kg":700,"weight_source":"typed"},
      {"output_type":"waste","code":"RT-C1-W","weight_kg":150}]'::jsonb, null, 'd9540000-0000-4000-8000-000000000006');
end $$;

create temp table totals as select public.analytics_range_totals(now() - interval '1 day', now() + interval '1 day') as r;
create function pg_temp.yield(p_process text) returns text language sql
as $$ select concat_ws(' ', trim_scale((y->>'in_kg')::numeric), trim_scale((y->>'out_kg')::numeric), trim_scale((y->>'waste_kg')::numeric))
  from totals, jsonb_array_elements(r->'yields') y where y->>'process' = p_process $$;

select is((select (r->'pipes'->>'count')::integer from totals), 3003,
  'pipes made: all 1001 bundles are counted, not the first 1000 (L-41)');
select is((select (r->'pipes'->>'kg')::numeric from totals), 10010::numeric, 'pipes made kg: all 1001 bundles');
select is((select sum((e->>'pipes')::integer)::integer from totals, jsonb_array_elements(r->'pipes_by_day') e), 3003,
  'the per-day chart adds up to the same pipes');
select is(pg_temp.yield('pipe_making'), '0 10010 12', 'pipe making: bundle kg out of 1001 bundles, its waste');
select is((select (e->>'seconds')::numeric from totals, jsonb_array_elements(r->'machines') e
    where (e->>'machine_id')::uuid = (select id from public.pipe_machines where name = 'M1')), 32400::numeric,
  'machine use: M1 ran 9 hours in the range');
select is(array[pg_temp.yield('big_slitting'), pg_temp.yield('washing'), pg_temp.yield('cold_rolling'), pg_temp.yield('small_slitting')],
  array['4000 3950 50', '3950 3931', '3931 3878 53', '3878 3700 178'],
  'yields and waste per process (FR-ANL-012, 017), the same rules as the app');
select is((select (y->>'count')::integer from totals, jsonb_array_elements(r->'yields') y where y->>'process' = 'cold_rolling'), 1,
  'the Cold rolling tile counts the coils finished');
select is((select (r->'pipes'->>'count')::integer from (select public.analytics_range_totals(now() + interval '1 day', now() + interval '2 days') as r) x), 0,
  'nothing outside the range');

select set_config('request.jwt.claim.sub','d9500000-0000-4000-8000-000000000002',true);
select throws_ok($$ select public.analytics_range_totals(now() - interval '1 day', now()) $$, '42501', null,
  'refused without Analytics');
select set_config('request.jwt.claim.sub','d9500000-0000-4000-8000-000000000001',true);
select throws_ok($$ select public.analytics_range_totals(now(), now() - interval '1 day') $$, '22023', 'Pick a range',
  'a range that ends before it starts is refused');

select * from finish();
rollback;
