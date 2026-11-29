begin;

-- Big Slitting base rules (FR-SLT-001-008). Since 2026-11-25 every save must finish the coil
-- (bookkeeping only, DEC-036, FR-SLT-030), so a parent is recorded in one save.
select plan(17);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('f1000000-0000-4000-8000-000000000001','authenticated','authenticated','big-slitting-test@example.test','',now())
on conflict(id) do nothing;
-- Access (PROP-015): the test users are admins, so every save is allowed.
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Test', 'User', 't' || substr(md5(id::text), 1, 12) from auth.users u
where not exists(select 1 from public.app_users a where a.user_id = u.id);
insert into public.app_user_roles(user_id, role_id)
select a.user_id, r.id from public.app_users a join public.app_roles r on r.is_admin
where not exists(select 1 from public.app_user_roles x where x.user_id = a.user_id);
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

select throws_ok(
 $$ select public.add_big_slitting_children(
  date '2026-11-12','TEST-SLIT-PART',
  (select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
  '[{"child_type":"coil","child_code":"TEST-CHILD-001","width_mm":500,"weight_kg":250},{"child_type":"coil","child_code":"TEST-CHILD-002","width_mm":600,"weight_kg":250}]'::jsonb,
  'Part of the coil','f3000000-0000-4000-8000-000000000009'
 ) $$,
 'P0001',null,'a save that leaves more than the tolerance is refused'
);
select is(
 (select count(*)::integer from public.big_slitting_operations where parent_coil_id=(select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001')),
 0,'a refused save writes nothing'
);

select throws_ok(
 $$ select public.add_big_slitting_children(
  date '2026-11-13','TEST-SLIT-OVERWEIGHT',
  (select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
  '[{"child_type":"coil","child_code":"TEST-CHILD-OVERWEIGHT","width_mm":50,"weight_kg":1001}]'::jsonb,
  'Must reject weight overflow','f3000000-0000-4000-8000-000000000003'
 ) $$,
 'P0001',null,'child weight cannot exceed original parent weight'
);

select lives_ok(
 $$ select public.add_big_slitting_children(
  date '2026-11-12','TEST-SLIT-001',
  (select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
  '[{"child_type":"coil","child_code":"TEST-CHILD-001","width_mm":500,"weight_kg":250},{"child_type":"coil","child_code":"TEST-CHILD-002","width_mm":600,"weight_kg":250},
    {"child_type":"waste","child_code":"TEST-WASTE-001","width_mm":100,"weight_kg":500}]'::jsonb,
  'Whole coil','f3000000-0000-4000-8000-000000000001'
 ) $$,'one save records the whole parent with child coils and waste'
);
select is(
 (select count(*)::integer from public.big_slitting_operations where parent_coil_id=(select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001')),
 1,'one parent coil has one operation'
);
select is(
 (select count(*)::integer from public.big_slitting_children where child_code in ('TEST-CHILD-001','TEST-CHILD-002')),
 2,'the save creates two child coil rows'
);
select is(
 (select count(*)::integer from public.big_slitting_children where operation_id=(select id from public.big_slitting_operations where reference='TEST-SLIT-001') and child_type='waste'),
 1,'waste is stored in the same child ledger'
);
select is(
 ((select original_weight_kg from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001') - (select coalesce(sum(ch.weight_kg),0) from public.big_slitting_operations op join public.big_slitting_children ch on ch.operation_id=op.id where op.parent_coil_id=(select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'))),
 0::numeric,'remaining weight is original weight minus child and waste weight'
);
select is(
 (select status from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
 'consumed','parent becomes consumed at zero remaining weight'
);
select is(
 (select status from public.big_slitting_operations where reference='TEST-SLIT-001'),
 'completed','operation completes when calculated remaining weight reaches zero'
);
select throws_ok(
 $$ select public.add_big_slitting_children(
  date '2026-11-13','TEST-SLIT-APPEND',
  (select id from public.parent_coils where source_receiving_draft_id='f2000000-0000-4000-8000-000000000001'),
  '[{"child_type":"waste","child_code":"TEST-WASTE-002","width_mm":100,"weight_kg":1}]'::jsonb,
  'Append waste','f3000000-0000-4000-8000-000000000002'
 ) $$,
 'P0001',null,'a finished parent takes no more records'
);
select lives_ok(
 $$ select public.complete_big_slitting_operation((select id from public.big_slitting_operations where reference='TEST-SLIT-001')) $$,
 'completing a finished operation again does nothing'
);
select is(
 (select count(*)::integer from public.coil_movements where operation_id=(select id from public.big_slitting_operations where reference='TEST-SLIT-001')),
 3,'both usable coil outputs and the consumption movement are recorded'
);

select * from finish();
rollback;
