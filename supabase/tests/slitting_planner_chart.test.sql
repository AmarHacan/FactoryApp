begin;

-- PROP-020 (SPL-001; docs/40 FR-SPL-013): gauge limits with 3 decimals and the owner's 63-row size chart.
select plan(8);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d6000000-0000-4000-8000-000000000001','authenticated','authenticated','spl-admin@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values ('d6000000-0000-4000-8000-000000000001','Spl','Admin','spl_admin');
insert into public.app_user_roles(user_id, role_id) select 'd6000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;

create function pg_temp.chart_molds() returns integer language sql
as $$ select count(*)::integer from public.pipe_molds where code in ('20x20','25x25') or code like 'Strip % mm' $$;
create function pg_temp.chart_gauges() returns integer language sql
as $$ select count(*)::integer from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id
      where m.code in ('20x20','25x25') or m.code like 'Strip % mm' $$;
create function pg_temp.mold(p_code text) returns uuid language sql as $$ select id from public.pipe_molds where code = p_code $$;
grant execute on function pg_temp.chart_molds(), pg_temp.chart_gauges(), pg_temp.mold(text) to authenticated;

-- 1-3: the migration loaded 9 molds and 63 gauges; limits keep 3 decimals.
select is(pg_temp.chart_molds(), 9, 'the chart loads 9 molds (one per strip width)');
select is(pg_temp.chart_gauges(), 63, 'and 63 gauges (7 per width)');
select is((select (thickness_from_mm, thickness_to_mm, std_weight_min_kg, std_weight_max_kg)::text from public.pipe_gauges
  where mold_id = pg_temp.mold('25x25') and name = '1.20'), '(1.098,1.141,5.100,5.300)', '25x25 · 1.20 keeps 1.098–1.141 mm and 5.1–5.3 kg');

-- 4: a second run adds nothing; the existing 77 mm mold and its 1.20 gauge are reused, not duplicated.
select private.load_slitting_chart();
select is((pg_temp.chart_molds(), pg_temp.chart_gauges(),
  (select count(*)::integer from public.pipe_gauges where mold_id = pg_temp.mold('20x20') and name = '1.20'))::text, '(9,63,1)',
  'a second run adds no mold and no gauge');

-- 5-6: the Gauges form takes 3 decimals and refuses 4 (save_pipe_gauge).
select set_config('request.jwt.claim.sub', 'd6000000-0000-4000-8000-000000000001', true);
set local role authenticated;
do $$ begin perform public.save_pipe_mold(null, 'SPL-T', null, null, 300, true); end $$;
select lives_ok($$ select public.save_pipe_gauge(null, pg_temp.mold('SPL-T'), '1.20', 1.098, 1.141, null, null, null, true) $$,
  'a gauge with 3-decimal limits (1.098–1.141) saves');
select throws_ok($$ select public.save_pipe_gauge(null, pg_temp.mold('SPL-T'), '2.50', 2.0015, 2.1, null, null, null, true) $$,
  'P0001', 'Lower limit allows at most 3 decimals', '4 decimals are refused');
select is((select thickness_from_mm from public.pipe_gauges where mold_id = pg_temp.mold('SPL-T') and name = '1.20'), 1.098::numeric,
  '1.098 is stored as typed');

-- 7: a process keeps the gauge's 3 decimals in its copy.
reset role;
select is((select numeric_scale::integer from information_schema.columns where table_schema = 'public' and table_name = 'pipe_runs'
  and column_name = 'gauge_from_mm'), 3, 'pipe_runs keeps the gauge copy with 3 decimals');

select * from finish();
rollback;
