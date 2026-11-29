begin;

-- Big Slitting tolerance (PROP-009; FR-SLT-015, 025-029) and bookkeeping only (DEC-036, FR-SLT-030):
-- every save must finish the coil (0 kg or within the tolerance left).
select plan(27);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('c1000000-0000-4000-8000-000000000001','authenticated','authenticated','slitting-tolerance-test@example.test','',now())
on conflict(id) do nothing;
-- Access (PROP-015): the test users are admins, so every save is allowed.
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Test', 'User', 't' || substr(md5(id::text), 1, 12) from auth.users u
where not exists(select 1 from public.app_users a where a.user_id = u.id);
insert into public.app_user_roles(user_id, role_id)
select a.user_id, r.id from public.app_users a join public.app_roles r on r.is_admin
where not exists(select 1 from public.app_user_roles x where x.user_id = a.user_id);
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000001',true);
set local role authenticated;

-- Parents of 7,980 kg, so 1% = 79.8 kg. TOL-D-W1 is a receiving entry that the automatic waste ID must skip.
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by) values
  ('c2000000-0000-4000-8000-00000000000a','TOL-A',2.5,1250,7980,date '2026-11-24',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000b','TOL-B',2.5,1250,7980,date '2026-11-24',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000c','TOL-C',2.5,1250,7980,date '2026-11-24',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000d','TOL-D',2.5,1250,7980,date '2026-11-24',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000e','TOL-E',2.5,1250,7980,date '2026-11-24',auth.uid()),
  ('c2000000-0000-4000-8000-0000000000d1','TOL-D-W1',2.5,1250,100,date '2026-11-24',auth.uid());
do $$ begin
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000a');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000b');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000c');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000d');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000e');
end $$;

-- 1. The setting -------------------------------------------------------------------------------------
select is((select tolerance_pct from public.big_slitting_settings), 1.000::numeric, 'the tolerance defaults to 1%');
select throws_ok($$ update public.big_slitting_settings set tolerance_pct = 5 $$, '42501', null, 'app users cannot change the tolerance');

-- 2. A save that leaves more than the tolerance is refused (FR-SLT-030) ---------------------------------
select throws_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-A',
  (select id from public.parent_coils where coil_code='TOL-A'),
  '[{"child_type":"coil","child_code":"TOL-A-1","width_mm":620,"weight_kg":3950},
    {"child_type":"coil","child_code":"TOL-A-2","width_mm":620,"weight_kg":3940}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000a1') $$, 'P0001', null, 'a save leaving 90 kg (more than 1%) is refused');
select is((select count(*)::integer from public.big_slitting_operations where parent_coil_id=(select id from public.parent_coils where coil_code='TOL-A')),
  0, 'the refused save writes nothing');

-- 3. 65 kg left (0.81%) finishes with Tolerance waste (FR-SLT-015, 025) -----------------------------------
select lives_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-A',
  (select id from public.parent_coils where coil_code='TOL-A'),
  '[{"child_type":"coil","child_code":"TOL-A-1","width_mm":620,"weight_kg":3950},
    {"child_type":"coil","child_code":"TOL-A-2","width_mm":620,"weight_kg":3940},
    {"child_type":"waste","child_code":"TOL-A-W1","width_mm":8,"weight_kg":25}]'::jsonb,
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

-- 4. Waste IDs are unique (FR-SLT-028) --------------------------------------------------------------------
select throws_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-D',
  (select id from public.parent_coils where coil_code='TOL-D'),
  '[{"child_type":"coil","child_code":"TOL-D-1","width_mm":1250,"weight_kg":7975},
    {"child_type":"waste","child_code":"tol-a-1","width_mm":8,"weight_kg":5}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000d9') $$, 'P0001', 'Child ID already exists: tol-a-1', 'a waste ID equal to a saved ID is rejected, ignoring case');

-- 5. Exact boundary: 79.8 kg finishes, 79.801 kg is refused -------------------------------------------------
select lives_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-B',
  (select id from public.parent_coils where coil_code='TOL-B'),
  '[{"child_type":"coil","child_code":"TOL-B-1","width_mm":1250,"weight_kg":7900.2}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000b1') $$, 'a save leaving exactly 79.8 kg is accepted');
select is((select status from public.big_slitting_operations where reference='TOL-OP-B'), 'completed', 'exactly 1% left completes');
select throws_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-C',
  (select id from public.parent_coils where coil_code='TOL-C'),
  '[{"child_type":"coil","child_code":"TOL-C-1","width_mm":1250,"weight_kg":7900.199}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000c1') $$, 'P0001', null, 'a save leaving 79.801 kg (just over 1%) is refused');

-- 6. Operations left unfinished before the rule (legacy) can still be finished ---------------------------------
-- Simulated directly, because the save function no longer creates unfinished operations.
reset role;
insert into public.big_slitting_operations(operation_date,reference,parent_coil_id,input_weight_kg,child_output_weight_kg,
  trim_width_mm,trim_weight_kg,remarks,idempotency_key,status,created_by)
select date '2026-11-20', r.ref, p.id, 7980, r.done, 0, 0, null, gen_random_uuid(), 'in_progress', auth.uid()
from (values ('TOL-C','TOL-OP-C',7900.199::numeric), ('TOL-E','TOL-OP-E',5000::numeric)) r(code,ref,done)
join public.parent_coils p on p.coil_code = r.code;
insert into public.big_slitting_children(child_code,child_type,operation_id,created_by,status,width_mm,weight_kg)
select r.code || '-1', 'coil', o.id, auth.uid(), 'available', 1250, o.child_output_weight_kg
from (values ('TOL-C','TOL-OP-C'), ('TOL-E','TOL-OP-E')) r(code,ref)
join public.big_slitting_operations o on o.reference = r.ref;
update public.parent_coils set status = 'reserved' where coil_code in ('TOL-C','TOL-E');
set local role authenticated;

select throws_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-E',
  (select id from public.parent_coils where coil_code='TOL-E'),
  '[{"child_type":"coil","child_code":"TOL-E-2","width_mm":1250,"weight_kg":1000}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000e1') $$, 'P0001', null, 'an unfinished coil still cannot be left unfinished by a save');
select lives_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-E',
  (select id from public.parent_coils where coil_code='TOL-E'),
  '[{"child_type":"coil","child_code":"TOL-E-2","width_mm":1250,"weight_kg":2980}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000e2') $$, 'a save that finishes an unfinished coil is accepted');
select throws_ok($$ select public.complete_big_slitting_operation((select id from public.big_slitting_operations where reference='TOL-OP-C')) $$,
  'P0001', null, 'Complete is refused while more than the tolerance is left');

-- 7. Complete within tolerance after the % is raised (FR-SLT-027) ---------------------------------------------
reset role;
update public.big_slitting_settings set tolerance_pct = 2;
set local role authenticated;
select lives_ok($$ select public.complete_big_slitting_operation((select id from public.big_slitting_operations where reference='TOL-OP-C')) $$,
  'Complete succeeds once the coil is within the tolerance');
select is((select weight_kg from public.big_slitting_children where child_code='TOL-C-W1' and is_tolerance_waste), 79.801::numeric,
  'Complete records the rest as Tolerance waste without a manual record');
select is((select completion_tolerance_pct from public.big_slitting_operations where reference='TOL-OP-C'), 2.000::numeric, 'the operation keeps the 2% it completed under');

-- 8. Lowering the % never reopens a completed operation (FR-SLT-029) --------------------------------------------
reset role;
update public.big_slitting_settings set tolerance_pct = 0;
select is((select status from public.big_slitting_operations where reference='TOL-OP-C'), 'completed', 'changing the tolerance leaves completed operations alone');
select throws_ok($$ update public.big_slitting_operations set status='in_progress', completed_at=null where reference='TOL-OP-C' $$,
  'P0001', 'A completed Big Slitting operation cannot be reopened', 'a completed operation cannot be reopened, even directly');
update public.big_slitting_settings set tolerance_pct = 1;
set local role authenticated;

-- 9. The automatic waste ID skips an ID used elsewhere -----------------------------------------------------------
select lives_ok($$ select public.add_big_slitting_children(date '2026-11-24','TOL-OP-D',
  (select id from public.parent_coils where coil_code='TOL-D'),
  '[{"child_type":"coil","child_code":"TOL-D-1","width_mm":1250,"weight_kg":7930}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000d1') $$, 'a save leaving 50 kg is accepted');
select ok(exists(select 1 from public.big_slitting_children where child_code='TOL-D-W2' and is_tolerance_waste),
  'TOL-D-W1 is a receiving entry, so the Tolerance waste becomes TOL-D-W2');

select * from finish();
rollback;
