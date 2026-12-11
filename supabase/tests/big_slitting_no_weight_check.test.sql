begin;

-- Big slitting with no weight check (SLT-003, PROP-047, DEC-073; FR-SLT-032, 034, 036). Any total saves, over or under
-- the received weight; every save completes the operation; no new Tolerance waste rows; the difference is derived.
-- Replaces the tolerance tests (PROP-009). Small slitting keeps its tolerance (small_slitting.test.sql).
select plan(27);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('c1000000-0000-4000-8000-000000000001','authenticated','authenticated','slitting-no-check-test@example.test','',now())
on conflict(id) do nothing;
-- Access (PROP-015): the test users are admins, so every save is allowed.
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Test', 'User', 't' || substr(md5(id::text), 1, 12) from auth.users u
where not exists(select 1 from public.app_users a where a.user_id = u.id);
insert into public.app_user_roles(user_id, role_id)
select a.user_id, r.id from public.app_users a join public.app_roles r on r.is_admin
where not exists(select 1 from public.app_user_roles x where x.user_id = a.user_id);
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000001',true);
create function pg_temp.op(p_parent text) returns uuid language sql stable
as $$ select o.id from public.big_slitting_operations o join public.parent_coils p on p.id = o.parent_coil_id where p.coil_code = p_parent $$;
create function pg_temp.difference(p_parent text) returns numeric language sql stable
as $$ select coalesce(sum(c.weight_kg), 0) - max(p.original_weight_kg) from public.parent_coils p
      left join public.big_slitting_children c on c.operation_id = pg_temp.op(p_parent) and not c.is_deleted
      where p.coil_code = p_parent $$;
grant execute on function pg_temp.op(text), pg_temp.difference(text) to authenticated;
set local role authenticated;

-- CCC and EEE are the design's examples (steps 11-13); FSA_4961_063 is the owner's coil from 10 Dec.
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by) values
  ('c2000000-0000-4000-8000-00000000000a','NWC-CCC',2.5,1250,7980,date '2026-12-10',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000b','NWC-EEE',2.8,1210,8105,date '2026-12-10',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000c','NWC-FSA_4961_063',2.5,1250,21765,date '2026-12-10',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000d','NWC-DUP',2.5,1250,1000,date '2026-12-10',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000e','NWC-LEG-C',2.5,1250,7980,date '2026-11-20',auth.uid()),
  ('c2000000-0000-4000-8000-00000000000f','NWC-LEG-E',2.5,1250,7980,date '2026-11-20',auth.uid());
do $$ begin
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000a');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000b');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000c');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000d');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000e');
  perform public.post_receiving_draft('c2000000-0000-4000-8000-00000000000f');
end $$;
-- 1-2. The old setting stays as history (W6); app users still can't change it.
select is((select tolerance_pct from public.big_slitting_settings), 1.000::numeric, 'the tolerance setting is kept (history, Small slitting)');
select throws_ok($$ update public.big_slitting_settings set tolerance_pct = 5 $$, '42501', null, 'app users cannot change the tolerance');

-- 3-12. Over weight: CCC 7,980 kg saved with 8,010 kg (acceptance a).
select lives_ok($$ select public.add_big_slitting_children(date '2026-12-10','NWC-OP-CCC',
  (select id from public.parent_coils where coil_code='NWC-CCC'),
  '[{"child_type":"coil","child_code":"NWC-CCC-A","width_mm":620,"weight_kg":3950},
    {"child_type":"coil","child_code":"NWC-CCC-B","width_mm":620,"weight_kg":4060}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000a1') $$, 'a save 30 kg over the received weight is accepted');
select is((select status from public.big_slitting_operations where id=pg_temp.op('NWC-CCC')), 'completed', 'the over-weight save completes the operation');
select is((select status from public.parent_coils where coil_code='NWC-CCC'), 'consumed', 'the parent is used up');
select ok((select completion_tolerance_pct is null from public.big_slitting_operations where id=pg_temp.op('NWC-CCC')),
  'no tolerance is stored for a completion without the weight check');
select is(pg_temp.difference('NWC-CCC'), 30.000::numeric, 'the difference is +30 kg');
select is((select count(*)::integer from public.big_slitting_children where operation_id=pg_temp.op('NWC-CCC') and child_type='waste'),
  0, 'no waste row is added');
select is((select (weight_kg, status)::text from public.big_slitting_children where child_code='NWC-CCC-B'), '(4060.000,available)',
  'the slit coil keeps its typed weight for the next process');
select is((select sum(quantity_kg) from public.coil_movements where movement_type='slitting_consumption' and operation_id=pg_temp.op('NWC-CCC')),
  8010.000::numeric, 'the ledger records the weights saved');
select is((select public.add_big_slitting_children(date '2026-12-10','NWC-OP-CCC',
  (select id from public.parent_coils where coil_code='NWC-CCC'),
  '[{"child_type":"coil","child_code":"NWC-CCC-A","width_mm":620,"weight_kg":3950}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000a1')), pg_temp.op('NWC-CCC'), 'retrying the save returns the same operation');
select is((select count(*)::integer from public.big_slitting_children where operation_id=pg_temp.op('NWC-CCC')), 2, 'the retry adds nothing');

-- 13-15. Under weight: EEE 8,105 kg saved with 8,015 kg (acceptance b).
select lives_ok($$ select public.add_big_slitting_children(date '2026-12-10','NWC-OP-EEE',
  (select id from public.parent_coils where coil_code='NWC-EEE'),
  '[{"child_type":"coil","child_code":"NWC-EEE-A","width_mm":605,"weight_kg":4010},
    {"child_type":"coil","child_code":"NWC-EEE-B","width_mm":605,"weight_kg":4005}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000b1') $$, 'a save 90 kg under the received weight is accepted');
select is((select (o.status, (select count(*) from public.big_slitting_children c where c.operation_id=o.id and c.child_type='waste'))::text
  from public.big_slitting_operations o where o.id=pg_temp.op('NWC-EEE')), '(completed,0)', 'it completes and adds no waste row');
select is(pg_temp.difference('NWC-EEE'), -90.000::numeric, 'the difference is -90 kg');

-- 16-17. The owner's coil: 21,862 kg of 21,765 kg (acceptance c).
select lives_ok($$ select public.add_big_slitting_children(date '2026-12-10','NWC-OP-FSA',
  (select id from public.parent_coils where coil_code='NWC-FSA_4961_063'),
  '[{"child_type":"coil","child_code":"NWC-FSA-A","width_mm":310,"weight_kg":5466},
    {"child_type":"coil","child_code":"NWC-FSA-B","width_mm":310,"weight_kg":5466},
    {"child_type":"coil","child_code":"NWC-FSA-C","width_mm":310,"weight_kg":5465},
    {"child_type":"coil","child_code":"NWC-FSA-D","width_mm":310,"weight_kg":5465}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000c1') $$, 'the owner''s case (97 kg over) saves');
select is(pg_temp.difference('NWC-FSA_4961_063'), 97.000::numeric, 'and keeps the 97 kg difference');

-- 18-19. What still blocks: a finished parent, a repeated ID.
select throws_ok($$ select public.add_big_slitting_children(date '2026-12-10','NWC-OP-CCC',
  (select id from public.parent_coils where coil_code='NWC-CCC'),
  '[{"child_type":"waste","child_code":"NWC-CCC-W1","width_mm":8,"weight_kg":5}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000a2') $$, 'P0001', 'Parent coil is fully consumed', 'a finished parent takes no more records');
select throws_ok($$ select public.add_big_slitting_children(date '2026-12-10','NWC-OP-DUP',
  (select id from public.parent_coils where coil_code='NWC-DUP'),
  '[{"child_type":"coil","child_code":"NWC-DUP-A","width_mm":1240,"weight_kg":990},
    {"child_type":"waste","child_code":"nwc-ccc-a","width_mm":8,"weight_kg":10}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000d1') $$, 'P0001', 'Child ID already exists: nwc-ccc-a', 'a waste ID equal to a saved ID is rejected, ignoring case');

-- 20-26. Operations left Not finished before 25 Nov (W5). Simulated directly: the save function never leaves one open.
reset role;
insert into public.big_slitting_operations(operation_date,reference,parent_coil_id,input_weight_kg,child_output_weight_kg,
  trim_width_mm,trim_weight_kg,remarks,idempotency_key,status,created_by)
select date '2026-11-20', r.ref, p.id, 7980, 5000, 0, 0, null, gen_random_uuid(), 'in_progress', auth.uid()
from (values ('NWC-LEG-C','NWC-OP-LEG-C'), ('NWC-LEG-E','NWC-OP-LEG-E')) r(code,ref)
join public.parent_coils p on p.coil_code = r.code;
insert into public.big_slitting_children(child_code,child_type,operation_id,created_by,status,width_mm,weight_kg)
select r.code || '-A', 'coil', o.id, auth.uid(), 'available', 1250, 5000
from (values ('NWC-LEG-C','NWC-OP-LEG-C'), ('NWC-LEG-E','NWC-OP-LEG-E')) r(code,ref)
join public.big_slitting_operations o on o.reference = r.ref;
update public.parent_coils set status = 'reserved' where coil_code in ('NWC-LEG-C','NWC-LEG-E');
set local role authenticated;

select lives_ok($$ select public.complete_big_slitting_operation(pg_temp.op('NWC-LEG-C')) $$,
  'Complete succeeds with 2,980 kg left (far more than 1%)');
select is((select (o.status, (select count(*) from public.big_slitting_children c where c.operation_id=o.id))::text
  from public.big_slitting_operations o where o.id=pg_temp.op('NWC-LEG-C')), '(completed,1)', 'it completes with no waste row added');
select ok((select completion_tolerance_pct is null from public.big_slitting_operations where id=pg_temp.op('NWC-LEG-C')),
  'no tolerance is stored');
select is((select status from public.parent_coils where coil_code='NWC-LEG-C'), 'consumed', 'the parent is used up');
select lives_ok($$ select public.complete_big_slitting_operation(pg_temp.op('NWC-LEG-C')) $$, 'Complete again does nothing');
select lives_ok($$ select public.add_big_slitting_children(date '2026-12-10','NWC-OP-LEG-E',
  (select id from public.parent_coils where coil_code='NWC-LEG-E'),
  '[{"child_type":"coil","child_code":"NWC-LEG-E-B","width_mm":1250,"weight_kg":1000}]'::jsonb,
  null,'c3000000-0000-4000-8000-0000000000e1') $$, 'a save on a Not finished coil that leaves 1,980 kg is accepted');
select is((select (o.status, (select count(*) from public.big_slitting_children c where c.operation_id=o.id),
  (select count(*) from public.big_slitting_children c where c.operation_id=o.id and c.child_type='waste'))::text
  from public.big_slitting_operations o where o.id=pg_temp.op('NWC-LEG-E')), '(completed,2,0)', 'and completes it with no waste row');

-- 27. Completion is still final (FR-SLT-029).
reset role;
select throws_ok($$ update public.big_slitting_operations set status='in_progress', completed_at=null where id=pg_temp.op('NWC-CCC') $$,
  'P0001', 'A completed Big Slitting operation cannot be reopened', 'a completed operation cannot be reopened, even directly');

select * from finish();
rollback;
