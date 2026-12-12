begin;

-- Future inventory and Sales › Inventory Live (ANL-008, PROP-055, DEC-077; docs/42 FR-ANL-025-030, 033-035).
-- A rolled coil is small slit into five strips (1.5 mm): FI-S1 and FI-S2 117 mm, FI-S3 93 mm, FI-S4 60 mm, FI-S5 40 mm.
-- Molds: FI-A and FI-B take 117 mm (gauges 1.4-1.6 at 7 kg and 1.45-1.55 at 6 kg); FI-D also 117 mm but inactive;
-- FI-C 93 mm with a gauge that has no standard weight; FI-E 60 mm with a gauge for 2.0-2.5 mm only; nothing takes 40 mm.
-- FI-S2 is on machine FI-M (FI-A, 16 G) in a running process with a 20-pipe 140 kg bundle, so 160 kg is left on it.
select plan(14);

-- Users: 1 Admin; 2 Sales Orders view only; 3 Receiving's Available only (neither Analytics nor Sales).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9a00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'fi-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 3) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('d9a00000-0000-4000-8000-00000000000' || n)::uuid, (array['Fi','Sales','Recv'])[n], 'Test', 'fi_user_' || n
from generate_series(1, 3) n;
insert into public.app_user_roles(user_id, role_id) select 'd9a00000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9a00000-0000-4000-8000-000000000002', 'sales_orders.list'), ('d9a00000-0000-4000-8000-000000000003', 'receiving.available');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9a00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code and not is_deleted $$;
create function pg_temp.strip(p_code text) returns uuid language sql as $$ select id from public.small_slitting_outputs where code = p_code $$;
create function pg_temp.machine() returns uuid language sql as $$ select id from public.pipe_machines where name = 'FI-M' $$;
create function pg_temp.mold(p_code text) returns uuid language sql as $$ select id from public.pipe_molds where code = p_code $$;
create function pg_temp.gauge(p_name text) returns uuid language sql as $$ select id from public.pipe_gauges where name = p_name $$;
-- One strip of the answer: its machine, reason, and fits as "mold/gauge/pipes/left" sorted.
create function pg_temp.fi(p_code text) returns text language sql
as $$ select concat_ws(' ', coalesce(s->>'machine', '-'), coalesce(s->>'reason', '-'),
    (select string_agg(x, ',' order by x) from (select (select code from public.pipe_molds where id = (f->>'mold_id')::uuid) || '/'
      || (select name from public.pipe_gauges where id = (f->>'gauge_id')::uuid) || '/' || (f->>'pipes') || '/'
      || trim_scale((f->>'left_kg')::numeric) as x from jsonb_array_elements(s->'fits') f) fx),
    (select code from public.pipe_molds where id = (s->>'mold_id')::uuid), (select name from public.pipe_gauges where id = (s->>'gauge_id')::uuid))
  from jsonb_array_elements(public.analytics_future_inventory()->'strips') s where s->>'code' = p_code $$;
grant execute on function pg_temp.as_user(integer), pg_temp.child(text), pg_temp.strip(text), pg_temp.machine(), pg_temp.mold(text),
  pg_temp.gauge(text), pg_temp.fi(text) to authenticated;

set local role authenticated;
select pg_temp.as_user(1);

do $$
declare v_a uuid; v_b uuid; v_c uuid; v_d uuid; v_e uuid;
begin
  v_a := public.save_pipe_mold(null, 'FI-A', 25, 25, 117, true);
  perform public.save_pipe_gauge(null, v_a, 'FI 16 G', 1.4, 1.6, 7, null, null, true);
  v_b := public.save_pipe_mold(null, 'FI-B', 30, 30, 117, true);
  perform public.save_pipe_gauge(null, v_b, 'FI 15 G', 1.45, 1.55, 6, null, null, true);
  perform public.save_pipe_gauge(null, v_b, 'FI 20 G', 0.9, 1.1, 5, null, null, true);
  v_c := public.save_pipe_mold(null, 'FI-C', 20, 20, 93, true);
  perform public.save_pipe_gauge(null, v_c, 'FI C G', 1.4, 1.6, null, null, null, true);
  v_d := public.save_pipe_mold(null, 'FI-D', 19, 19, 117, true);
  perform public.save_pipe_gauge(null, v_d, 'FI D G', 1.4, 1.6, 1, null, null, true);
  perform public.save_pipe_mold(v_d, 'FI-D', 19, 19, 117, false);
  v_e := public.save_pipe_mold(null, 'FI-E', 15, 15, 60, true);
  perform public.save_pipe_gauge(null, v_e, 'FI E G', 2.0, 2.5, 9, null, null, true);
  perform public.save_pipe_machine(null, 'FI-M', null, true);
  perform public.set_machine_setup(pg_temp.machine(), v_a, pg_temp.gauge('FI 16 G'));

  -- 1000 kg received, big slit to 990 + 10, washed to 980, rolled to 970 at 1.5 mm, small slit into the five strips.
  insert into public.receiving_drafts(id, coil_id, thickness_mm, width_mm, weight_kg, entry_date, created_by)
  values ('d9a10000-0000-4000-8000-000000000001', 'FI-R1', 2.5, 1250, 1000, (now() at time zone 'Asia/Karachi')::date, auth.uid());
  perform public.post_receiving_draft('d9a10000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((now() at time zone 'Asia/Karachi')::date, 'FI-SLIT',
    (select id from public.parent_coils where coil_code = 'FI-R1'),
    '[{"child_type":"coil","child_code":"FI-C1","width_mm":1200,"weight_kg":990},
      {"child_type":"waste","child_code":"FI-W1","width_mm":50,"weight_kg":10}]'::jsonb, null, gen_random_uuid());
  perform public.start_washing(array[pg_temp.child('FI-C1')], now() - interval '3 hours', 'WSH-FI', null, gen_random_uuid());
  perform public.save_washing_weights((select id from public.washing_runs where reference = 'WSH-FI'),
    jsonb_build_array(jsonb_build_object('child_id', pg_temp.child('FI-C1'), 'out_at', now() - interval '2 hours', 'weight_after_kg', '980')),
    gen_random_uuid());
  perform public.start_rolling(pg_temp.child('FI-C1'), now() - interval '90 minutes', 'RW-FI', null, gen_random_uuid());
  perform public.finish_rolling((select id from public.rolling_runs where child_id = pg_temp.child('FI-C1')), now() - interval '1 hour',
    1.5, 1200, 970, gen_random_uuid());
  perform public.add_small_slitting_outputs((now() at time zone 'Asia/Karachi')::date, null, pg_temp.child('FI-C1'),
    '[{"output_type":"strip","code":"FI-S1","width_mm":117,"weight_kg":300,"weight_source":"typed"},
      {"output_type":"strip","code":"FI-S2","width_mm":117,"weight_kg":300,"weight_source":"typed"},
      {"output_type":"strip","code":"FI-S3","width_mm":93,"weight_kg":150,"weight_source":"typed"},
      {"output_type":"strip","code":"FI-S4","width_mm":60,"weight_kg":100,"weight_source":"typed"},
      {"output_type":"strip","code":"FI-S5","width_mm":40,"weight_kg":110,"weight_source":"typed"},
      {"output_type":"waste","code":"FI-SW","weight_kg":10}]'::jsonb, null, gen_random_uuid());
  perform public.load_pipe_strip(pg_temp.strip('FI-S2'), pg_temp.machine(), gen_random_uuid());
end;
$$;

-- 1-2. A strip loaded but not started is on the machine with all its kg.
select is(pg_temp.fi('FI-S2'), 'FI-M - FI-A/FI 16 G/42/6', 'a strip in a waiting process counts on its machine, with all its kg');
select is((select count(*)::integer from jsonb_array_elements(public.analytics_future_inventory()->'strips') s where s->>'code' = 'FI-S2'), 1,
  '... once, not also as a ready strip');

select public.start_pipe_run(pg_temp.machine(), gen_random_uuid());
select public.add_pipe_bundle(pg_temp.machine(), 20, 140, gen_random_uuid());

-- 3-8. The sum, the matches and the reasons (FR-ANL-027, 029).
select is(pg_temp.fi('FI-S1'), '- - FI-A/FI 16 G/42/6,FI-B/FI 15 G/50/0',
  'a ready strip fits every active mold of its width, with the gauge for its thickness: floor(kg / standard), and the rest');
select is(pg_temp.fi('FI-S2'), 'FI-M - FI-A/FI 16 G/22/6',
  'a strip in a running process: its kg left (300 - 140) and only the mold and gauge set on its machine');
select is(pg_temp.fi('FI-S3'), '- no_weight FI-C FI C G', 'a gauge with no standard weight: the reason names the mold and gauge');
select is(pg_temp.fi('FI-S4'), '- no_gauge FI-E', 'a mold with no gauge for the thickness: the reason names the mold');
select is(pg_temp.fi('FI-S5'), '- no_size', 'no active mold for the width');
select ok(not exists(select 1 from jsonb_array_elements(public.analytics_future_inventory()->'molds') m where m->>'code' = 'FI-D')
    and not exists(select 1 from jsonb_array_elements(public.analytics_future_inventory()->'gauges') g where g->>'name' = 'FI D G'),
  'an inactive mold and its gauges are left out (FR-ANL-030)');

-- 9-10. Live (FR-ANL-034): the bundle in the yard, with Free (no order locks it).
select is((select concat_ws(' ', s->>'gauge_name', s->>'pipes', s->>'free', trim_scale((s->>'kg')::numeric), jsonb_array_length(s->'bundles'))
    from jsonb_array_elements(public.sales_inventory_live()->'sizes') s where s->>'mold_code' = 'FI-A'),
  'FI 16 G 20 20 140 1', 'Live: pipes in stock, Free and the bundle per size and gauge');
select is((select (b->>'pipes') || ' ' || trim_scale((b->>'kg')::numeric)
    from jsonb_array_elements(public.sales_inventory_live()->'sizes') s, jsonb_array_elements(s->'bundles') b where s->>'mold_code' = 'FI-A'),
  '20 140', '... and the bundle''s pipes and kg left');

-- 11-14. Who (FR-ANL-030, 033): the Analytics view or the Sales Orders view; nobody else. Read only.
select pg_temp.as_user(2);
select lives_ok($$ select public.analytics_future_inventory() $$, 'the Sales Orders view reads the Future inventory');
select lives_ok($$ select public.sales_inventory_live() $$, '... and Live');
select pg_temp.as_user(3);
select throws_ok($$ select public.analytics_future_inventory() $$, '42501', null, 'without Analytics or Sales it is refused');
select throws_ok($$ select public.sales_inventory_live() $$, '42501', null, '... and Live too');

select * from finish();
rollback;
