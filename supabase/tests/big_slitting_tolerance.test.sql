begin;

-- Big Slitting tolerance (PROP-009; FR-SLT-015, 025-029).
select plan(26);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('c1000000-0000-4000-8000-000000000001','authenticated','authenticated','slitting-tolerance-test@example.test','',now())
on conflict(id) do nothing;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000001',true);
set local role authenticated;

-- Parents: A (within 1% on save), B (exact boundary), C (just over the boundary, later completed by the button),
-- D (automatic waste ID skips a taken one). All 7,980 kg, so 1% = 79.8 kg.
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by) values
  ('c2000000-0000-4000-8000-00000000000a','TOL-A',2.5,1250,7980,date '2026-11-24',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000b','TOL-B',2.5,1250,7980,date '2026-11-24',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000c','TOL-C',2.5,1250,7980,date '2026-11-24',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000d','TOL-D',2.5,1250,7980,date '2026-11-24',auth.uid()),
  ('c2000000-0000-4000-8000-0000000000d1','TOL-D-W1',2.5,1250,100,date '2026-11-24',auth.uid());
do $$ begin
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000a');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000b');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000c');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000d');
end $$;

-- 1. The setting --------------------------------------------------------------------------------
select is((select tolerance_pct from public.big_slitting_settings), 1.000::numeric, 'the tolerance defaults to 1%');
select throws_ok($$ update public.big_slitting_settings set tolerance_pct = 5 $$, '42501', null, 'app users cannot change the tolerance');

-- 2. 90 kg left (1.13%) stays in progress -----------------------------------------------------------
select lives_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-A',
  (select id from public.parent_coils where coil_code='TOL-A'),
  '[{"child_type":"coil","child_code":"TOL-A-1","width_mm":620,"weight_kg":3950},
    {"child_type":"coil","child_code":"TOL-A-2","width_mm":620,"weight_kg":3940}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000a1') $$, 'a save leaving 90 kg is accepted');
select is((select status from public.big_slitting_operations where reference='TOL-OP-A'), 'in_progress', '90 kg left (more than 1%) stays in progress');
select throws_ok($$ select public.complete_big_slitting_operation((select id from public.big_slitting_operations where reference='TOL-OP-A')) $$,
  'P0001', null, 'Complete is refused while more than the tolerance is left');

-- 3. Waste IDs are unique (FR-SLT-028) -------------------------------------------------------------
select throws_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-A',
  (select id from public.parent_coils where coil_code='TOL-A'),
  '[{"child_type":"waste","child_code":"tol-a-1","width_mm":8,"weight_kg":5}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000a2') $$, 'P0001', 'Child ID already exists: tol-a-1', 'a waste ID equal to a saved ID is rejected, ignoring case');

-- 4. 65 kg left (0.81%) completes with Tolerance waste (FR-SLT-015, 025) -----------------------------
select lives_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-A',
  (select id from public.parent_coils where coil_code='TOL-A'),
  '[{"child_type":"waste","child_code":"TOL-A-W1","width_mm":8,"weight_kg":25}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000a3') $$, 'a save leaving 65 kg is accepted');
select is((select status from public.big_slitting_operations where reference='TOL-OP-A'), 'completed', '65 kg left (within 1%) completes the operation');
select is((select status from public.parent_coils where coil_code='TOL-A'), 'consumed', 'the parent is used up');
select results_eq(
  $$ select child_code::text, child_type, width_mm, weight_kg, is_tolerance_waste, status
     from public.big_slitting_children where operation_id=(select id from public.big_slitting_operations where reference='TOL-OP-A') and is_tolerance_waste $$,
  $$ values ('TOL-A-W2'::text, 'waste'::text, null::numeric, 65.000::numeric, true, 'recorded'::text) $$,
  'the rest is recorded as TOL-A-W2, Tolerance waste, 65 kg, no width');
select is((select completion_tolerance_pct from public.big_slitting_operations where reference='TOL-OP-A'), 1.000::numeric, 'the operation keeps the 1% it completed under');
select is((select sum(quantity_kg) from public.coil_movements where movement_type='slitting_consumption'
  and parent_coil_id=(select id from public.parent_coils where coil_code='TOL-A')), 7980.000::numeric, 'consumption movements add up to the parent weight');
select is((select public.add_big_slitting_children(date '2026-11-24','TOL-OP-A',
  (select id from public.parent_coils where coil_code='TOL-A'),
  '[{"child_type":"waste","child_code":"TOL-A-W1","width_mm":8,"weight_kg":25}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000a3')),
  (select id from public.big_slitting_operations where reference='TOL-OP-A'), 'retrying the completing save returns the same operation');
select is((select count(*)::integer from public.big_slitting_children where operation_id=(select id from public.big_slitting_operations where reference='TOL-OP-A')),
  4, 'the retry adds nothing');
select lives_ok($$ select public.complete_big_slitting_operation((select id from public.big_slitting_operations where reference='TOL-OP-A')) $$,
  'Complete on a completed operation does nothing');

-- 5. Exact boundary: 79.8 kg completes, 79.801 kg doesn't ---------------------------------------------
select lives_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-B',
  (select id from public.parent_coils where coil_code='TOL-B'),
  '[{"child_type":"coil","child_code":"TOL-B-1","width_mm":1250,"weight_kg":7900.2}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000b1') $$, 'a save leaving exactly 79.8 kg is accepted');
select is((select status from public.big_slitting_operations where reference='TOL-OP-B'), 'completed', 'exactly 1% left completes');
select lives_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-C',
  (select id from public.parent_coils where coil_code='TOL-C'),
  '[{"child_type":"coil","child_code":"TOL-C-1","width_mm":1250,"weight_kg":7900.199}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000c1') $$, 'a save leaving 79.801 kg is accepted');
select is((select status from public.big_slitting_operations where reference='TOL-OP-C'), 'in_progress', '79.801 kg left (just over 1%) stays in progress');

-- 6. Complete within tolerance after the % is raised (FR-SLT-027) --------------------------------------
reset role;
update public.big_slitting_settings set tolerance_pct = 2;
set local role authenticated;
select lives_ok($$ select public.complete_big_slitting_operation((select id from public.big_slitting_operations where reference='TOL-OP-C')) $$,
  'Complete succeeds once the coil is within the tolerance');
select is((select weight_kg from public.big_slitting_children where child_code='TOL-C-W1' and is_tolerance_waste), 79.801::numeric,
  'Complete records the rest as Tolerance waste without a manual record');
select is((select completion_tolerance_pct from public.big_slitting_operations where reference='TOL-OP-C'), 2.000::numeric, 'the operation keeps the 2% it completed under');

-- 7. Lowering the % never reopens a completed operation (FR-SLT-029) -----------------------------------
reset role;
update public.big_slitting_settings set tolerance_pct = 0;
select is((select status from public.big_slitting_operations where reference='TOL-OP-C'), 'completed', 'changing the tolerance leaves completed operations alone');
select throws_ok($$ update public.big_slitting_operations set status='in_progress', completed_at=null where reference='TOL-OP-C' $$,
  'P0001', 'A completed Big Slitting operation cannot be reopened', 'a completed operation cannot be reopened, even directly');
update public.big_slitting_settings set tolerance_pct = 1;
set local role authenticated;

-- 8. The automatic waste ID skips an ID used elsewhere -----------------------------------------------
select lives_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-D',
  (select id from public.parent_coils where coil_code='TOL-D'),
  '[{"child_type":"coil","child_code":"TOL-D-1","width_mm":1250,"weight_kg":7930}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000d1') $$, 'a save leaving 50 kg is accepted');
select ok(exists(select 1 from public.big_slitting_children where child_code='TOL-D-W2' and is_tolerance_waste),
  'TOL-D-W1 is a receiving entry, so the Tolerance waste becomes TOL-D-W2');

select * from finish();
rollback;
