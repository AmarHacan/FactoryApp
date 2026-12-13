begin;

-- Coil yield (ANL-011, PROP-064, DEC-086; docs/42 FR-ANL-040-043). Sample codes only (P-41).
-- YC-A 1000 kg: big slit to YC-A1 985 + 10 waste (5 kg difference), washed to 975, rolled to 970 (5 waste), small slit to
--   strip YC-A1-S 960 + 10 waste; the strip all goes into bundle 1 -> finished, 40 kg lost.
-- YC-B 800 kg: big slit to YC-B1 795 (no waste), washed to 790, rolled to 785, small slit to YC-B1-S1 400, YC-B1-S2 375
--   + 10 waste. YC-B1-S1 gives 40 kg to bundle 1 and 300 kg to bundle 2, 20 kg scrap, 40 kg left on machine YC-M.
-- Bundle 1 (100 pipes, 1000 kg) is made from both coils' strips: split by kg, 960 / 40 (96 / 4 pipes).
-- YC-C 500 kg: not started. YC-D 600 kg: big slit to YC-D1 590 + 10 waste, in the washing tank.
-- YC-E: received the day before the range, so not listed.
select plan(14);

-- Users: 1 Admin; 2 Receiving's Available only (no Analytics).
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('e1a00000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'yc-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 2) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
select ('e1a00000-0000-4000-8000-00000000000' || n)::uuid, (array['Yc','Recv'])[n], 'Test', 'yc_user_' || n
from generate_series(1, 2) n;
insert into public.app_user_roles(user_id, role_id) select 'e1a00000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values ('e1a00000-0000-4000-8000-000000000002', 'receiving.available');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'e1a00000-0000-4000-8000-00000000000' || p_n, true) $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Karachi')::date $$;
create function pg_temp.parent(p_code text) returns uuid language sql as $$ select id from public.parent_coils where coil_code = p_code $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code and not is_deleted $$;
create function pg_temp.strip(p_code text) returns uuid language sql as $$ select id from public.small_slitting_outputs where code = p_code $$;
create function pg_temp.machine() returns uuid language sql as $$ select id from public.pipe_machines where name = 'YC-M' $$;
create function pg_temp.run() returns uuid language sql
as $$ select id from public.pipe_runs where machine_id = (select id from public.pipe_machines where name = 'YC-M') and status = 'in_process' $$;
-- One coil of the answer for today.
create function pg_temp.yc(p_code text) returns jsonb language sql
as $$ select c from jsonb_array_elements(public.analytics_coil_yield(pg_temp.today(), pg_temp.today())->'coils') c where c->>'code' = p_code $$;
create function pg_temp.n(p jsonb) returns text language sql as $$ select coalesce(trim_scale((p #>> '{}')::numeric)::text, '-') $$;
-- "step in out waste|..." in route order.
create function pg_temp.steps(p_code text) returns text language sql
as $$ select string_agg(concat_ws(' ', s->>'step', pg_temp.n(s->'in_kg'), pg_temp.n(s->'out_kg'), pg_temp.n(s->'waste_kg')), '|' order by i)
  from jsonb_array_elements(pg_temp.yc(p_code)->'steps') with ordinality x(s, i) $$;
create function pg_temp.pipes(p_code text) returns text language sql
as $$ select coalesce(string_agg(concat_ws(' ', p->>'mold_code', p->>'gauge_name', p->>'pipes', pg_temp.n(p->'kg')), '|'), '')
  from jsonb_array_elements(pg_temp.yc(p_code)->'pipes') p $$;
create function pg_temp.held(p_code text) returns text language sql
as $$ select coalesce(string_agg(concat_ws(' ', h->>'stage', coalesce(h->>'machine', '-'), h->>'count', pg_temp.n(h->'kg')), '|' order by i), '')
  from jsonb_array_elements(pg_temp.yc(p_code)->'in_process') with ordinality x(h, i) $$;
grant execute on function pg_temp.as_user(integer), pg_temp.today(), pg_temp.parent(text), pg_temp.child(text), pg_temp.strip(text),
  pg_temp.machine(), pg_temp.run(), pg_temp.yc(text), pg_temp.n(jsonb), pg_temp.steps(text), pg_temp.pipes(text), pg_temp.held(text)
  to authenticated;

set local role authenticated;
select pg_temp.as_user(1);

do $$
declare v_mold uuid; v_code text; v_kg numeric;
begin
  v_mold := public.save_pipe_mold(null, 'YC-SQ', 25, 25, 117, true);
  perform public.save_pipe_gauge(null, v_mold, 'YC 16 G', 1.4, 1.6, 10, null, null, true);
  perform public.save_pipe_machine(null, 'YC-M', null, true);
  perform public.set_machine_setup(pg_temp.machine(), v_mold, (select id from public.pipe_gauges where name = 'YC 16 G'));

  for v_code, v_kg in select * from (values ('YC-A', 1000::numeric), ('YC-B', 800), ('YC-C', 500), ('YC-D', 600), ('YC-E', 700)) v loop
    insert into public.receiving_drafts(id, coil_id, thickness_mm, width_mm, weight_kg, entry_date, created_by)
    values (gen_random_uuid(), v_code, 2.5, 1250, v_kg, pg_temp.today() - case when v_code = 'YC-E' then 1 else 0 end, auth.uid());
    perform public.post_receiving_draft((select id from public.receiving_drafts where coil_id = v_code));
  end loop;

  perform public.add_big_slitting_children(pg_temp.today(), 'YC-SLIT-A', pg_temp.parent('YC-A'),
    '[{"child_type":"coil","child_code":"YC-A1","width_mm":1200,"weight_kg":985},
      {"child_type":"waste","child_code":"YC-AW","width_mm":50,"weight_kg":10}]'::jsonb, null, gen_random_uuid());
  perform public.add_big_slitting_children(pg_temp.today(), 'YC-SLIT-B', pg_temp.parent('YC-B'),
    '[{"child_type":"coil","child_code":"YC-B1","width_mm":1200,"weight_kg":795}]'::jsonb, null, gen_random_uuid());
  perform public.add_big_slitting_children(pg_temp.today(), 'YC-SLIT-D', pg_temp.parent('YC-D'),
    '[{"child_type":"coil","child_code":"YC-D1","width_mm":1200,"weight_kg":590},
      {"child_type":"waste","child_code":"YC-DW","width_mm":50,"weight_kg":10}]'::jsonb, null, gen_random_uuid());

  perform public.start_washing(array[pg_temp.child('YC-A1'), pg_temp.child('YC-B1')], now() - interval '5 hours', 'WSH-YC', null, gen_random_uuid());
  perform public.save_washing_weights((select id from public.washing_runs where reference = 'WSH-YC'),
    jsonb_build_array(jsonb_build_object('child_id', pg_temp.child('YC-A1'), 'out_at', now() - interval '4 hours', 'weight_after_kg', '975'),
      jsonb_build_object('child_id', pg_temp.child('YC-B1'), 'out_at', now() - interval '4 hours', 'weight_after_kg', '790')),
    gen_random_uuid());
  perform public.start_washing(array[pg_temp.child('YC-D1')], now() - interval '1 hour', 'WSH-YC-D', null, gen_random_uuid());

  perform public.start_rolling(pg_temp.child('YC-A1'), now() - interval '3 hours', 'RW-YC-A', null, gen_random_uuid());
  perform public.finish_rolling((select id from public.rolling_runs where child_id = pg_temp.child('YC-A1')), now() - interval '2 hours',
    1.5, 1200, 970, gen_random_uuid());
  perform public.start_rolling(pg_temp.child('YC-B1'), now() - interval '3 hours', 'RW-YC-B', null, gen_random_uuid());
  perform public.finish_rolling((select id from public.rolling_runs where child_id = pg_temp.child('YC-B1')), now() - interval '2 hours',
    1.5, 1200, 785, gen_random_uuid());

  perform public.add_small_slitting_outputs(pg_temp.today(), null, pg_temp.child('YC-A1'),
    '[{"output_type":"strip","code":"YC-A1-S","width_mm":117,"weight_kg":960,"weight_source":"typed"},
      {"output_type":"waste","code":"YC-A1-W","weight_kg":10}]'::jsonb, null, gen_random_uuid());
  perform public.add_small_slitting_outputs(pg_temp.today(), null, pg_temp.child('YC-B1'),
    '[{"output_type":"strip","code":"YC-B1-S1","width_mm":117,"weight_kg":400,"weight_source":"typed"},
      {"output_type":"strip","code":"YC-B1-S2","width_mm":117,"weight_kg":375,"weight_source":"typed"},
      {"output_type":"waste","code":"YC-B1-W","weight_kg":10}]'::jsonb, null, gen_random_uuid());

  -- Load order YC-A1-S then YC-B1-S1: bundle 1 takes 960 + 40, bundle 2 takes 300, the scrap 20 comes from the latest strip.
  perform public.load_pipe_strip(pg_temp.strip('YC-A1-S'), pg_temp.machine(), gen_random_uuid());
  perform public.load_pipe_strip(pg_temp.strip('YC-B1-S1'), pg_temp.machine(), gen_random_uuid());
  perform public.start_pipe_run(pg_temp.machine(), gen_random_uuid());
  perform public.add_pipe_bundle(pg_temp.machine(), 100, 1000, gen_random_uuid());
  perform public.add_pipe_bundle(pg_temp.machine(), 30, 300, gen_random_uuid());
  perform public.finish_pipe_run(pg_temp.run(), 0, null, null, 20, null, null, gen_random_uuid());
end;
$$;

-- 1. The list: the coils received in the range (FR-ANL-041).
select is((select string_agg(c->>'code', ',' order by c->>'code')
    from jsonb_array_elements(public.analytics_coil_yield(pg_temp.today(), pg_temp.today())->'coils') c),
  'YC-A,YC-B,YC-C,YC-D', 'every HR coil received in the range, and only those');

-- 2-4. A coil through all steps (FR-ANL-042).
select is(pg_temp.steps('YC-A'),
  'big_slitting 1000 985 10|washing 985 975 -|cold_rolling 975 970 5|small_slitting 970 960 10|pipe_making 960 960 0',
  'a finished coil: kg in -> out and waste per step, each step''s in is the step before''s out; washing has no waste');
select is(pg_temp.pipes('YC-A') || ' / ' || pg_temp.held('YC-A'), 'YC-SQ YC 16 G 96 960 / ',
  '... its pipes by size and gauge (its share of bundle 1), and nothing still in process');
select is((select concat_ws(' ', c->>'slit_coils', c->>'strips', c->>'started') from (select pg_temp.yc('YC-A') c) x), '1 1 true',
  '... slit coils and strips counted');

-- 5-7. A bundle from two coils' strips is split by kg (Y3); an unfinished coil's still in process by stage.
select is(pg_temp.steps('YC-B'),
  'big_slitting 800 795 0|washing 795 790 -|cold_rolling 790 785 5|small_slitting 785 775 10|pipe_making 360 340 20',
  'pipe making counts the strip kg used so far (40 + 300 + 20 scrap) and the coil''s share of each bundle');
select is(pg_temp.pipes('YC-B'), 'YC-SQ YC 16 G 34 340', '... 4 pipes and 40 kg of bundle 1, all of bundle 2');
select is(pg_temp.held('YC-B'), 'strips - 1 375|on_machine YC-M 1 40', 'still in process: a ready strip, and a strip left on its machine');

-- 8. Split bundles add up to the bundles.
select is((select sum((p->>'pipes')::numeric)::text || ' ' || trim_scale(sum((p->>'kg')::numeric))
    from jsonb_array_elements(public.analytics_coil_yield(pg_temp.today(), pg_temp.today())->'coils') c, jsonb_array_elements(c->'pipes') p),
  '130 1300', 'the coils'' shares of the bundles add up to the bundles (130 pipes, 1300 kg)');

-- 9-10. A coil not started; a coil in the washing tank.
select is(pg_temp.held('YC-C') || ' / ' || (pg_temp.yc('YC-C')->>'started') || ' / ' || pg_temp.n(pg_temp.yc('YC-C')->'steps'->0->'in_kg'),
  'hr - 1 500 / false / 0', 'a coil not started: all its kg is still in the HR coil, no step has any kg');
select is(pg_temp.held('YC-D') || ' / ' || split_part(pg_temp.steps('YC-D'), '|', 2), 'washing - 1 590 / washing 0 0 -',
  'a coil in the tank: its slit coil''s kg is in washing, and washing has no kg out yet');

-- 11. It adds up (Y4): received = pipes + still in process + lost, lost = the sum of the steps' in - out.
select is((select string_agg(c->>'code' || ' ' || trim_scale((c->>'received_kg')::numeric) || '=' ||
      trim_scale((select coalesce(sum((p->>'kg')::numeric), 0) from jsonb_array_elements(c->'pipes') p)) || '+' ||
      trim_scale((select coalesce(sum((h->>'kg')::numeric), 0) from jsonb_array_elements(c->'in_process') h)) || '+' ||
      trim_scale((select sum((s->>'in_kg')::numeric - (s->>'out_kg')::numeric) from jsonb_array_elements(c->'steps') s)), ',' order by c->>'code')
    from jsonb_array_elements(public.analytics_coil_yield(pg_temp.today(), pg_temp.today())->'coils') c),
  'YC-A 1000=960+0+40,YC-B 800=340+415+45,YC-C 500=0+500+0,YC-D 600=0+590+10',
  'every coil: received = pipes + still in process + lost, exactly');

-- 12-14. Who and what range (FR-ANL-040): Analytics view only; a range is required.
select throws_ok($$ select public.analytics_coil_yield(pg_temp.today(), pg_temp.today() - 1) $$, '22023', null, 'a range ending before it starts is refused');
select pg_temp.as_user(2);
select throws_ok($$ select public.analytics_coil_yield(pg_temp.today(), pg_temp.today()) $$, '42501', null, 'without Analytics view it is refused');
select pg_temp.as_user(1);
select is((select provolatile from pg_proc where oid = 'public.analytics_coil_yield(date,date)'::regprocedure), 's'::"char",
  'read only: the function is stable');

select * from finish();
rollback;
