begin;

-- Sales price grid and same-strip price save (PROP-031, SAL-004; docs/41 FR-SAL-026, FR-SAL-027).
select plan(22);

-- Users: 1 has the Admin role; 2 has the Prices list only; 3 has no Sales key.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d8400000-0000-4000-8000-000000000001','authenticated','authenticated','grid-admin@example.test','',now(),'{}'),
  ('d8400000-0000-4000-8000-000000000002','authenticated','authenticated','grid-viewer@example.test','',now(),'{}'),
  ('d8400000-0000-4000-8000-000000000003','authenticated','authenticated','grid-none@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d8400000-0000-4000-8000-000000000001','Grid','Admin','grid_admin'),
  ('d8400000-0000-4000-8000-000000000002','Grid','Viewer','grid_viewer'),
  ('d8400000-0000-4000-8000-000000000003','Grid','None','grid_none');
insert into public.app_user_roles(user_id, role_id)
select 'd8400000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d8400000-0000-4000-8000-000000000002','prices.list'), ('d8400000-0000-4000-8000-000000000003','molds.list');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd8400000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.mold(p_code text) returns uuid language sql
as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_mold text, p_name text) returns uuid language sql
as $$ select g.id from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id where m.code = p_mold and g.name = p_name $$;
-- The active price of a size × gauge, as "rate from date".
create function pg_temp.active(p_mold text, p_name text) returns text language sql
as $$ select trim_scale(rate_per_length) || ' from ' || effective_from from public.list_pipe_prices()
  where gauge_id = pg_temp.gauge(p_mold, p_name) and is_active $$;
create function pg_temp.set_price(p_mold text, p_name text, p_rate numeric, p_from date, p_same boolean) returns jsonb language sql
as $$ select public.save_pipe_price_set(pg_temp.mold(p_mold), pg_temp.gauge(p_mold, p_name), p_rate, p_from, p_same) $$;
grant execute on function pg_temp.as_user(integer), pg_temp.mold(text), pg_temp.gauge(text, text), pg_temp.active(text, text),
  pg_temp.set_price(text, text, numeric, date, boolean) to authenticated;

set local role authenticated;

-- Setup: strip 80 mm: GR-A (18 G, 20 G), GR-B ("18g", 20 G), GR-C (18 G, mold made inactive), GR-D (18 G inactive);
-- strip 100 mm: GR-E (18 G); GR-F has no gauge.
select pg_temp.as_user(1);
select lives_ok($$
  select public.save_pipe_mold(null, 'GR-A', 19.05, 6096, 80, true);
  select public.save_pipe_mold(null, 'GR-B', 25.4, 6096, 80, true);
  select public.save_pipe_mold(null, 'GR-C', 12.7, 6096, 80, true);
  select public.save_pipe_mold(null, 'GR-D', 15.9, 6096, 80, true);
  select public.save_pipe_mold(null, 'GR-E', 31.75, 6096, 100, true);
  select public.save_pipe_mold(null, 'GR-F', 38.1, 6096, 120, true);
  select public.save_pipe_gauge(null, pg_temp.mold('GR-A'), '18 G', 1.2, 1.3, 20, 19, 21, true);
  select public.save_pipe_gauge(null, pg_temp.mold('GR-A'), '20 G', 0.9, 1.0, 15, 14.5, 15.5, true);
  select public.save_pipe_gauge(null, pg_temp.mold('GR-B'), '18g', 1.2, 1.3, null, null, null, true);
  select public.save_pipe_gauge(null, pg_temp.mold('GR-B'), '20 G', 0.9, 1.0, null, null, null, true);
  select public.save_pipe_gauge(null, pg_temp.mold('GR-C'), '18 G', 1.2, 1.3, null, null, null, true);
  select public.save_pipe_gauge(null, pg_temp.mold('GR-D'), '18 G', 1.2, 1.3, null, null, null, false);
  select public.save_pipe_gauge(null, pg_temp.mold('GR-E'), '18 G', 1.2, 1.3, null, null, null, true);
  select public.save_pipe_mold(pg_temp.mold('GR-C'), 'GR-C', 12.7, 6096, 80, false);
$$, 'setup: molds and gauges');

-- 2-4: keys (FR-SAL-026, 027).
select pg_temp.as_user(3);
select throws_ok($$ select * from public.price_grid() $$, '42501', null, 'no Prices key: the grid is refused');
select pg_temp.as_user(2);
select lives_ok($$ select * from public.price_grid() $$, 'Prices list key: the grid opens');
select throws_ok($$ select pg_temp.set_price('GR-A', '18 G', 600, date '2026-12-01', true) $$, '42501', null,
  'without Add / edit prices nothing is saved from the grid');

-- 5-7: the grid: active molds only, gauge names matched ignoring case and spaces, a mold with no gauge comes once.
select pg_temp.as_user(1);
select is((select array_agg(distinct mold_code order by mold_code) from public.price_grid() where mold_code like 'GR-%'),
  array['GR-A','GR-B','GR-D','GR-E','GR-F'], 'the grid lists the active molds');
select is((select array_agg(gauge_key order by mold_code) from public.price_grid() where mold_code in ('GR-A','GR-B') and thickness_from_mm = 1.2),
  array['18g','18g'], '"18 G" and "18g" share one column key');
select is((select (count(*), max(gauge_id::text))::text from public.price_grid() where mold_code = 'GR-F'), '(1,)',
  'a mold with no active gauge comes once with no gauge');

-- 8-12: same strip on: one save prices GR-A and GR-B 18 G; inactive molds and gauges and other strips are left alone.
select is((select jsonb_array_length(r->'saved') || '/' || jsonb_array_length(r->'skipped')
  from pg_temp.set_price('GR-A', '18 G', 600, date '2026-12-01', true) r), '2/0', 'same strip: two sizes saved, none skipped');
select is(pg_temp.active('GR-B', '18g'), '600 from 2026-12-01', 'GR-B "18g" gets the same price');
select is(pg_temp.active('GR-C', '18 G'), null, 'an inactive mold is not priced');
select is(pg_temp.active('GR-D', '18 G'), null, 'an inactive gauge is not priced');
select is(pg_temp.active('GR-E', '18 G'), null, 'another strip width is not priced');

-- 13-14: same strip off prices only the tapped size; the grid shows the price and the weight range.
select is((select jsonb_array_length(r->'saved') from pg_temp.set_price('GR-A', '20 G', 450, date '2026-12-01', false) r), 1,
  'same strip off: only the tapped size is saved');
select is((select (trim_scale(rate_per_length), trim_scale(std_weight_min_kg), trim_scale(std_weight_max_kg))::text from public.price_grid()
  where mold_code = 'GR-A' and gauge_name = '20 G'), '(450,14.5,15.5)', 'the grid shows the price and the gauge''s min–max kg');

-- 15-18: a later price on another size skips it; the rest saves and the old price closes from the new date.
select lives_ok($$ select public.save_pipe_price(null, pg_temp.mold('GR-B'), pg_temp.gauge('GR-B','18g'), 640, date '2026-12-20', true) $$,
  'GR-B gets a price from 20 Dec');
select is((select (r->'saved'->0->>'mold_code') || ' / ' || (r->'skipped'->0->>'mold_code') || ' ' || (r->'skipped'->0->>'effective_from')
  from pg_temp.set_price('GR-A', '18 G', 620, date '2026-12-10', true) r), 'GR-A / GR-B 2026-12-20', 'the later-priced size is skipped and named');
select is(pg_temp.active('GR-A', '18 G'), '620 from 2026-12-10', 'the tapped size is saved');
select is((select replaced_from::text from public.list_pipe_prices() where gauge_id = pg_temp.gauge('GR-A','18 G') and effective_from = '2026-12-01'),
  '2026-12-10', 'the old price closes from the new date');

-- 19-21: a later price on the tapped size blocks the whole save.
select throws_ok($$ select pg_temp.set_price('GR-B', '18g', 700, date '2026-12-15', true) $$, 'P0001',
  'This size has a price from 20 Dec 2026. Pick a date after it.', 'a later price on the tapped size blocks the save');
select is(pg_temp.active('GR-A', '18 G'), '620 from 2026-12-10', 'nothing else was saved');
select is((select jsonb_array_length(r->'saved') from pg_temp.set_price('GR-B', '18g', 700, date '2026-12-20', true) r), 2,
  'the same start date replaces it, and same strip saves both sizes');

-- 22: an inactive gauge can't be priced from the grid.
select throws_ok($$ select pg_temp.set_price('GR-D', '18 G', 600, date '2026-12-01', true) $$, 'P0001', 'Gauge GR-D · 18 G is inactive',
  'an inactive gauge is refused');

select * from finish();
rollback;
