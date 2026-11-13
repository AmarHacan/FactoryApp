begin;

select plan(14);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('f1000000-0000-4000-8000-000000000001','authenticated','authenticated','big-slitting-test@example.test','',now())
on conflict(id) do nothing;
select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000001',true);
set local role authenticated;

insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('f2000000-0000-4000-8000-000000000001','TEST-PARENT-001',1.2,1200,1000,date '2026-11-12',auth.uid());

select lives_ok(
 $$ select public.post_receiving_draft('f2000000-0000-4000-8000-000000000001') $$,
 'a receiving draft can be posted to inventory'
);
select is(
 (select status from public.inventory_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
 'available','posted parent coil is available'
);
select is(
 (select count(*)::integer from public.inventory_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
 1,'reposting a receipt does not duplicate inventory'
);

select lives_ok(
 $$ select public.add_big_slitting_batch(
  date '2026-11-12','TEST-SLIT-001',
  (select id from public.inventory_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
  1000,400,
  '[{"coil_id":"TEST-CHILD-001","width_mm":500,"weight_kg":250},{"coil_id":"TEST-CHILD-002","width_mm":600,"weight_kg":300}]'::jsonb,
  100,20,'First batch','f3000000-0000-4000-8000-000000000001'
 ) $$,'first batch creates one persistent operation and child coils'
);
select is(
 (select remaining_weight_kg from public.inventory_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
 400::numeric,'first batch updates the parent's remaining balance'
);
select is(
 (select status from public.big_slitting_operations where reference='TEST-SLIT-001'),
 'in_progress','operation remains open while parent material remains'
);

select lives_ok(
 $$ select public.add_big_slitting_batch(
  date '2026-11-13','TEST-SLIT-IGNORED',
  (select id from public.inventory_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
  400,0,
  '[{"coil_id":"TEST-CHILD-003","width_mm":1100,"weight_kg":350}]'::jsonb,
  100,20,'Second batch','f3000000-0000-4000-8000-000000000002'
 ) $$,'second batch appends to the same operation'
);
select is(
 (select count(*)::integer from public.big_slitting_operations where parent_coil_id=(select id from public.inventory_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001')),
 1,'a parent coil has only one operation'
);
select is(
 (select count(*)::integer from public.big_slitting_batches b join public.big_slitting_operations o on o.id=b.operation_id where o.reference='TEST-SLIT-001'),
 2,'both batches are retained in the timeline'
);
select is(
 (select status from public.inventory_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
 'consumed','parent becomes consumed only at zero remaining weight'
);
select is(
 (select status from public.big_slitting_operations where reference='TEST-SLIT-001'),
 'completed','operation auto-completes when the parent reaches zero'
);
select is(
 (select total_consumed_weight_kg from public.big_slitting_operations where reference='TEST-SLIT-001'),
 1000::numeric,'cumulative consumed weight sums all batches'
);
select is(
 (select count(*)::integer from public.big_slitting_outputs o join public.big_slitting_operations op on op.id=o.operation_id where op.reference='TEST-SLIT-001'),
 3,'all child outputs from both batches remain linked to the operation'
);

select is(
 (select count(*)::integer from public.inventory_coils where source_batch_id is not null and parent_coil_id=(select id from public.inventory_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001')),
 3,'each child inventory coil retains its source batch'
);
select is(
 (select count(*)::integer from public.inventory_movements where batch_id is not null and operation_id=(select id from public.big_slitting_operations where reference='TEST-SLIT-001')),
 5,'parent consumption and child output movements retain batch references'
);
select * from finish();
rollback;
