begin;

-- Small slitting V2 (PROP-013, FR-SSL-004–017, 020).
select plan(22);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('e1000000-0000-4000-8000-000000000001','authenticated','authenticated','small-slitting-test@example.test','',now())
on conflict(id) do nothing;
-- Access (PROP-015): the test users are admins, so every save is allowed.
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Test', 'User', 't' || substr(md5(id::text), 1, 12) from auth.users u
where not exists(select 1 from public.app_users a where a.user_id = u.id);
insert into public.app_user_roles(user_id, role_id)
select a.user_id, r.id from public.app_users a join public.app_roles r on r.is_admin
where not exists(select 1 from public.app_user_roles x where x.user_id = a.user_id);
select set_config('request.jwt.claim.sub','e1000000-0000-4000-8000-000000000001',true);
set local role authenticated;

-- Setup: a 2.5 mm parent slit into SS-C, SS-D, SS-E (2,660 kg each); all washed to 2,650 kg; SS-C and SS-D rolled
-- to 1.52 × 620 mm; SS-E not rolled.
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('e2000000-0000-4000-8000-000000000001','SS-PARENT',2.5,1250,7980,date '2026-11-27',auth.uid());
do $$
declare v_code text; v_n integer := 0;
begin
  perform public.post_receiving_draft('e2000000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children(date '2026-11-27','SS-SLIT',
    (select id from public.parent_coils where coil_code='SS-PARENT'),
    '[{"child_type":"coil","child_code":"SS-C","width_mm":620,"weight_kg":2660},
      {"child_type":"coil","child_code":"SS-D","width_mm":620,"weight_kg":2660},
      {"child_type":"coil","child_code":"SS-E","width_mm":10,"weight_kg":2660}]'::jsonb,
    null,'e3000000-0000-4000-8000-000000000001');
  foreach v_code in array array['SS-C','SS-D','SS-E'] loop
    v_n := v_n + 1;
    perform public.start_washing(array[(select id from public.big_slitting_children where child_code=v_code)],
      now() - interval '5 hours','WSH-'||v_code,null,('e4000000-0000-4000-8000-00000000000'||v_n)::uuid);
    perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-'||v_code),
      jsonb_build_array(jsonb_build_object('child_id',(select id from public.big_slitting_children where child_code=v_code),
        'out_at',now() - interval '4 hours','weight_after_kg','2650')),
      ('e5000000-0000-4000-8000-00000000000'||v_n)::uuid);
  end loop;
  foreach v_code in array array['SS-C','SS-D'] loop
    v_n := v_n + 1;
    perform public.start_rolling((select id from public.big_slitting_children where child_code=v_code),
      now() - interval '3 hours','ROL-'||v_code,null,('e6000000-0000-4000-8000-00000000000'||v_n)::uuid);
    perform public.finish_rolling((select id from public.rolling_runs where reference='ROL-'||v_code),
      now() - interval '2 hours',1.52,620,2650,('e7000000-0000-4000-8000-00000000000'||v_n)::uuid);
  end loop;
end
$$;

-- 1-7: refused saves.
select throws_ok($$ select public.add_small_slitting_outputs(date '2026-11-27',null,
  (select id from public.big_slitting_children where child_code='SS-E'),
  '[{"output_type":"strip","code":"SS-E-1","width_mm":10,"weight_kg":2650,"weight_source":"typed"}]'::jsonb,
  null,'e8000000-0000-4000-8000-000000000001') $$, 'P0001','Coil SS-E has not been rolled','a coil that is not rolled cannot be small slit');
select throws_ok($$ select public.add_small_slitting_outputs(date '2026-11-27',null,
  (select id from public.big_slitting_children where child_code='SS-C'),
  '[{"output_type":"strip","code":"SS-C-1","width_mm":300,"weight_kg":2000,"weight_source":"typed"},
    {"output_type":"strip","code":"SS-C-2","width_mm":300,"weight_kg":1000,"weight_source":"typed"}]'::jsonb,
  null,'e8000000-0000-4000-8000-000000000002') $$, 'P0001',null,'strips heavier than the coil are refused');
select throws_ok($$ select public.add_small_slitting_outputs(date '2026-11-27',null,
  (select id from public.big_slitting_children where child_code='SS-C'),
  '[{"output_type":"strip","code":"SS-C-1","width_mm":300,"weight_kg":1000,"weight_source":"width"},
    {"output_type":"strip","code":"SS-C-2","width_mm":300,"weight_kg":1000,"weight_source":"width"},
    {"output_type":"waste","code":"SS-C-W1","weight_kg":520}]'::jsonb,
  null,'e8000000-0000-4000-8000-000000000003') $$, 'P0001',null,'a save leaving 130 kg (more than 1%) is refused');
select throws_ok($$ select public.add_small_slitting_outputs(date '2026-11-27',null,
  (select id from public.big_slitting_children where child_code='SS-C'),
  '[{"output_type":"strip","code":"SS-C-1","width_mm":300,"weight_kg":2000,"weight_source":"typed"},
    {"output_type":"waste","code":"SS-C-W1","width_mm":5,"weight_kg":650}]'::jsonb,
  null,'e8000000-0000-4000-8000-000000000004') $$, 'P0001','Waste has no width','waste with a width is refused');
select throws_ok($$ select public.add_small_slitting_outputs(date '2026-11-27',null,
  (select id from public.big_slitting_children where child_code='SS-C'),
  '[{"output_type":"strip","code":"SS-C-1","width_mm":300,"weight_kg":1000,"weight_source":"typed"},
    {"output_type":"strip","code":"ss-c-1","width_mm":300,"weight_kg":1000,"weight_source":"typed"},
    {"output_type":"waste","code":"SS-C-W1","weight_kg":650}]'::jsonb,
  null,'e8000000-0000-4000-8000-000000000005') $$, 'P0001','Strip ID already exists: ss-c-1','a repeated code in one save is refused, ignoring case');
select throws_ok($$ select public.add_small_slitting_outputs(date '2026-11-27',null,
  (select id from public.big_slitting_children where child_code='SS-C'),
  '[{"output_type":"strip","code":"ss-d","width_mm":300,"weight_kg":2000,"weight_source":"typed"},
    {"output_type":"waste","code":"SS-C-W1","weight_kg":650}]'::jsonb,
  null,'e8000000-0000-4000-8000-000000000006') $$, 'P0001','Strip ID already exists: ss-d','a code used by a Big Slitting coil is refused');
select is((select count(*)::integer from public.small_slitting_operations), 0, 'refused saves write nothing');

-- 8-16: a save that records the whole coil completes it.
select lives_ok($$ select public.add_small_slitting_outputs(date '2026-11-27','SSL-REF-1',
  (select id from public.big_slitting_children where child_code='SS-C'),
  '[{"output_type":"waste","code":"SS-C-W1","weight_kg":650},
    {"output_type":"strip","code":"SS-C-1","width_mm":200,"weight_kg":1000,"weight_source":"width"},
    {"output_type":"strip","code":"SS-C-2","width_mm":200,"weight_kg":1000,"weight_source":"typed"}]'::jsonb,
  null,'e8000000-0000-4000-8000-000000000010') $$, 'strips and waste that add up to the coil weight are saved');
select results_eq($$ select status, thickness_mm, width_mm, weight_in_kg, completion_tolerance_pct from public.small_slitting_operations where reference='SSL-REF-1' $$,
  $$ values ('completed'::text, 1.520::numeric, 620.000::numeric, 2650.000::numeric, 1.000::numeric) $$,
  'the operation completes with the rolled size, the washed weight and the tolerance used');
select results_eq($$ select code, output_type, width_mm, thickness_mm, weight_source, status from public.small_slitting_outputs order by code $$,
  $$ values ('SS-C-1'::text,'strip'::text,200.000::numeric,1.520::numeric,'width'::text,'available'::text),
            ('SS-C-2','strip',200.000,1.520,'typed','available'),
            ('SS-C-W1','waste',null,1.520,null,'recorded') $$,
  'strips carry the rolled thickness and weight source; waste has no width');
select is((select status from public.big_slitting_children where child_code='SS-C'), 'consumed', 'the rolled coil is used up');
select is((select count(*)::integer from public.coil_movements where movement_type='small_slitting_output'), 2, 'each strip adds an output movement');
select is((select quantity_kg from public.coil_movements where movement_type='small_slitting_consumption'), 2650.000::numeric, 'the consumption movement is the coil weight');
select is(public.add_small_slitting_outputs(date '2026-11-27','SSL-REF-1',
  (select id from public.big_slitting_children where child_code='SS-C'),
  '[{"output_type":"waste","code":"SS-C-W1","weight_kg":650}]'::jsonb, null,'e8000000-0000-4000-8000-000000000010'),
  (select id from public.small_slitting_operations where reference='SSL-REF-1'), 'retrying the save with the same key returns the same operation');
select throws_ok($$ select public.add_small_slitting_outputs(date '2026-11-27',null,
  (select id from public.big_slitting_children where child_code='SS-C'),
  '[{"output_type":"waste","code":"SS-C-W9","weight_kg":1}]'::jsonb, null,'e8000000-0000-4000-8000-000000000011') $$,
  'P0001','Coil SS-C is already small slit','a coil is small slit once');
select is((select count(*)::integer from public.small_slitting_outputs), 3, 'the retry and the refused save add nothing');

-- 17-19: tolerance (1% of 2,650 kg = 26.5 kg).
select throws_ok($$ select public.add_small_slitting_outputs(date '2026-11-27',null,
  (select id from public.big_slitting_children where child_code='SS-D'),
  '[{"output_type":"strip","code":"SS-D-1","width_mm":300,"weight_kg":1300,"weight_source":"width"},
    {"output_type":"strip","code":"SS-D-2","width_mm":300,"weight_kg":1323.499,"weight_source":"width"}]'::jsonb,
  null,'e8000000-0000-4000-8000-000000000020') $$, 'P0001',null,'26.501 kg left (just over 1%) is refused');
select lives_ok($$ select public.add_small_slitting_outputs(date '2026-11-27','SSL-REF-2',
  (select id from public.big_slitting_children where child_code='SS-D'),
  '[{"output_type":"waste","code":"SS-D-W1","weight_kg":40},
    {"output_type":"strip","code":"SS-D-1","width_mm":300,"weight_kg":1300,"weight_source":"width"},
    {"output_type":"strip","code":"SS-D-2","width_mm":300,"weight_kg":1300,"weight_source":"width"}]'::jsonb,
  null,'e8000000-0000-4000-8000-000000000021') $$, 'a save leaving 10 kg (within 1%) is accepted');
select results_eq($$ select code, width_mm, weight_kg, is_tolerance_waste from public.small_slitting_outputs where is_tolerance_waste $$,
  $$ values ('SS-D-W2'::text, null::numeric, 10.000::numeric, true) $$, 'the rest is recorded as SS-D-W2 Tolerance waste, no width');

-- 20: a receiving entry cannot take a Small slitting code.
select throws_ok($$ insert into public.receiving_drafts(coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
  values('ss-c-1',2,1000,5000,date '2026-11-27',auth.uid()) $$, 'P0001','Coil ID already exists','a receiving entry cannot reuse a strip code');

-- 21-22: clients cannot write directly.
select throws_ok($$ update public.small_slitting_outputs set weight_kg = 1 where code='SS-C-1' $$, '42501', null, 'outputs cannot be updated directly');
select throws_ok($$ insert into public.small_slitting_operations(child_id,thickness_mm,width_mm,weight_in_kg,operation_date,completed_at,completion_tolerance_pct,idempotency_key,created_by)
  values((select id from public.big_slitting_children where child_code='SS-E'),1,1,1,current_date,now(),1,gen_random_uuid(),auth.uid()) $$,
  '42501', null, 'operations cannot be inserted directly');

select * from finish();
rollback;
