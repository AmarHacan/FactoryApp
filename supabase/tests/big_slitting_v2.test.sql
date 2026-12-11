begin;

-- Big Slitting V2 (FR-SLT-023): only weight is validated; child widths may total more than the parent.
-- Since 2026-11-25 (DEC-036, FR-SLT-030) each save records the whole parent; since SLT-003 (DEC-073) with no weight limit.
select plan(6);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('b1000000-0000-4000-8000-000000000001','authenticated','authenticated','slitting-v2-test@example.test','',now())
on conflict(id) do nothing;
-- Access (PROP-015): the test users are admins, so every save is allowed.
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Test', 'User', 't' || substr(md5(id::text), 1, 12) from auth.users u
where not exists(select 1 from public.app_users a where a.user_id = u.id);
insert into public.app_user_roles(user_id, role_id)
select a.user_id, r.id from public.app_users a join public.app_roles r on r.is_admin
where not exists(select 1 from public.app_user_roles x where x.user_id = a.user_id);
select set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-000000000001',true);
set local role authenticated;

insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('b2000000-0000-4000-8000-000000000001','V2-PARENT-001',2.5,1250,1000,date '2026-11-23',auth.uid());
do $$ begin perform public.post_receiving_draft('b2000000-0000-4000-8000-000000000001'); end $$;

select throws_ok(
  $$ select public.add_big_slitting_children(
    date '2026-11-23','V2-SLIT-001',
    (select id from public.parent_coils where source_receiving_draft_id='b2000000-0000-4000-8000-000000000001'),
    '[{"child_type":"coil","child_code":"V2-C1","width_mm":700,"weight_kg":500},
      {"child_type":"slit","child_code":"V2-W1","width_mm":10,"weight_kg":500}]'::jsonb,
    null,'b3000000-0000-4000-8000-000000000002') $$,
  'P0001','Child type must be coil or waste','a record type other than coil or waste is rejected'
);
select throws_ok(
  $$ select public.add_big_slitting_children(
    date '2026-11-23','V2-SLIT-001',
    (select id from public.parent_coils where source_receiving_draft_id='b2000000-0000-4000-8000-000000000001'),
    '[{"child_type":"coil","child_code":"V2-C1","width_mm":700,"weight_kg":800},
      {"child_type":"waste","child_code":"V2-W1","width_mm":0,"weight_kg":200}]'::jsonb,
    null,'b3000000-0000-4000-8000-000000000003') $$,
  'P0001',null,'every record still needs width above 0'
);
select lives_ok(
  $$ select public.add_big_slitting_children(
    date '2026-11-23','V2-SLIT-001',
    (select id from public.parent_coils where source_receiving_draft_id='b2000000-0000-4000-8000-000000000001'),
    '[{"child_type":"coil","child_code":"V2-C1","width_mm":700,"weight_kg":400},
      {"child_type":"coil","child_code":"V2-C2","width_mm":700,"weight_kg":400},
      {"child_type":"waste","child_code":"V2-W1","width_mm":10,"weight_kg":200}]'::jsonb,
    null,'b3000000-0000-4000-8000-000000000001') $$,
  'child widths totalling more than the parent width are accepted'
);
select is(
  (select sum(width_mm) from public.big_slitting_children where child_code in ('V2-C1','V2-C2')),
  1400.000::numeric,'widths are recorded as entered'
);
select is(
  (select sum(weight_kg) from public.big_slitting_children where child_code in ('V2-C1','V2-C2','V2-W1')),
  1000.000::numeric,'weights are recorded as entered'
);
select is(
  (select status from public.big_slitting_operations where reference='V2-SLIT-001'),
  'completed','the operation completes at exactly 0 kg regardless of total width'
);

select * from finish();
rollback;
