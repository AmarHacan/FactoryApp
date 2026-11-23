begin;

select plan(17);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('f1000000-0000-4000-8000-000000000001','authenticated','authenticated','big-slitting-test@example.test','',now())
on conflict(id) do nothing;
select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000001',true);
set local role authenticated;

insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('f2000000-0000-4000-8000-000000000001','TEST-PARENT-001',1.2,1200,1000,date '2026-11-12',auth.uid());

select lives_ok(
 $$ select public.post_receiving_draft('f2000000-0000-4000-8000-000000000001') $$,
 'a receiving draft can be posted to a parent coil'
);
select is(
 (select status from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
 'available','posted parent coil is available'
);
select is(
 (select count(*)::integer from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
 1,'reposting a receipt does not duplicate the parent coil'
);
select is(
 (select count(*)::integer from public.coil_movements where movement_type='receipt' and parent_coil_id=(select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001')),
 1,'receipt movement is created'
);

select lives_ok(
 $$ select public.add_big_slitting_children(
  date '2026-11-12','TEST-SLIT-001',
  (select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
  '[{"child_type":"coil","child_code":"TEST-CHILD-001","width_mm":500,"weight_kg":250},{"child_type":"coil","child_code":"TEST-CHILD-002","width_mm":600,"weight_kg":250}]'::jsonb,
  'First posting','f3000000-0000-4000-8000-000000000001'
 ) $$,'first child posting creates an operation and usable child coils'
);
select is(
 (select count(*)::integer from public.big_slitting_operations where parent_coil_id=(select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001')),
 1,'one parent coil has one operation'
);
select is(
 (select count(*)::integer from public.big_slitting_children where child_code in ('TEST-CHILD-001','TEST-CHILD-002')),
 2,'first posting creates two child ledger rows'
);
select is(
 (select status from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
 'reserved','parent is reserved while derived remaining weight is positive'
);
select is(
 ((select original_weight_kg from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001') - (select coalesce(sum(ch.weight_kg),0) from public.big_slitting_operations op join public.big_slitting_children ch on ch.operation_id=op.id where op.parent_coil_id=(select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'))),
 500::numeric,'remaining weight is original weight minus child and waste weight'
);
select throws_ok(
 $$ select public.complete_big_slitting_operation((select id from public.big_slitting_operations where reference='TEST-SLIT-001')) $$,
 'P0001',null,'operation cannot complete while parent weight remains'
);

select throws_ok(
 $$ select public.add_big_slitting_children(
  date '2026-11-13','TEST-SLIT-OVERWEIGHT',
  (select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
  '[{"child_type":"coil","child_code":"TEST-CHILD-OVERWEIGHT","width_mm":50,"weight_kg":600}]'::jsonb,
  'Must reject cumulative weight overflow','f3000000-0000-4000-8000-000000000003'
 ) $$,
 'P0001',null,'cumulative child weight cannot exceed original parent weight'
);

select lives_ok(
 $$ select public.add_big_slitting_children(
  date '2026-11-13','TEST-SLIT-APPEND',
  (select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
  '[{"child_type":"waste","child_code":"TEST-WASTE-001","width_mm":100,"weight_kg":500}]'::jsonb,
  'Append waste','f3000000-0000-4000-8000-000000000002'
 ) $$,'additional waste appends to the existing parent operation'
);
select is(
 (select count(*)::integer from public.big_slitting_operations where parent_coil_id=(select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001')),
 1,'appending does not create a second operation'
);
select is(
 (select count(*)::integer from public.big_slitting_children where operation_id=(select id from public.big_slitting_operations where reference='TEST-SLIT-001') and child_type='waste'),
 1,'waste is stored in the same child ledger'
);
select is(
 (select status from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
 'consumed','parent becomes consumed at zero remaining weight'
);
select is(
 (select status from public.big_slitting_operations where reference='TEST-SLIT-001'),
 'completed','operation completes when calculated remaining weight reaches zero'
);
select is(
 (select count(*)::integer from public.coil_movements where operation_id=(select id from public.big_slitting_operations where reference='TEST-SLIT-001')),
 4,'both usable coil outputs and both posting consumption movements are retained'
);

select * from finish();
rollback;
