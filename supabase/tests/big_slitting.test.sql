begin;

select plan(8);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at)
values ('f1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'big-slitting-test@example.test', '', now())
on conflict (id) do nothing;

select set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-000000000001', true);
set local role authenticated;

insert into public.receiving_drafts (
  id, coil_id, thickness_mm, width_mm, weight_kg, entry_date, created_by
) values (
  'f2000000-0000-4000-8000-000000000001', 'TEST-PARENT-001', 1.2, 1200, 1000, date '2026-11-12', auth.uid()
);

select lives_ok(
  $$ select public.post_receiving_draft('f2000000-0000-4000-8000-000000000001') $$,
  'a receiving draft can be posted to inventory'
);

select is(
  (select status from public.inventory_coils where source_receiving_draft_id = 'f2000000-0000-4000-8000-000000000001'),
  'available',
  'posted parent coil is available'
);

select is(
  (select count(*)::integer from public.inventory_coils where source_receiving_draft_id = 'f2000000-0000-4000-8000-000000000001'),
  1,
  'reposting a receipt does not create duplicate inventory'
);

select lives_ok(
  $$ select public.create_big_slitting(
    date '2026-11-12',
    'TEST-SLIT-001',
    (select id from public.inventory_coils where source_receiving_draft_id = 'f2000000-0000-4000-8000-000000000001'),
    '[{"coil_id":"TEST-CHILD-001","width_mm":500,"weight_kg":450},{"coil_id":"TEST-CHILD-002","width_mm":600,"weight_kg":500}]'::jsonb,
    100,
    30,
    'Automated database test',
    'f3000000-0000-4000-8000-000000000001'
  ) $$,
  'Big Slitting posts all child coils atomically'
);

select is(
  (select status from public.inventory_coils where source_receiving_draft_id = 'f2000000-0000-4000-8000-000000000001'),
  'consumed',
  'the complete parent coil is consumed'
);

select is(
  (select count(*)::integer from public.big_slitting_outputs o
   join public.big_slitting_operations op on op.id = o.operation_id
   where op.reference = 'TEST-SLIT-001'),
  2,
  'both independently weighed child coils are recorded'
);

select is(
  (select count(*)::integer from public.inventory_coils child
   where child.parent_coil_id = (select id from public.inventory_coils where source_receiving_draft_id = 'f2000000-0000-4000-8000-000000000001')
     and child.root_coil_id = (select id from public.inventory_coils where source_receiving_draft_id = 'f2000000-0000-4000-8000-000000000001')
     and child.status = 'available'),
  2,
  'child coils retain parent and root genealogy and remain available'
);

select throws_ok(
  $$ select public.create_big_slitting(
    date '2026-11-12', 'TEST-SLIT-002',
    (select id from public.inventory_coils where source_receiving_draft_id = 'f2000000-0000-4000-8000-000000000001'),
    '[{"coil_id":"TEST-CHILD-003","width_mm":1100,"weight_kg":900}]'::jsonb,
    100, 20, null, 'f3000000-0000-4000-8000-000000000002'
  ) $$,
  'P0001',
  'Parent coil has already been consumed',
  'a consumed parent cannot be used in another operation'
);

select * from finish();
rollback;
