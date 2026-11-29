begin;

select plan(20);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('a1000000-0000-4000-8000-000000000001','authenticated','authenticated','washing-test@example.test','',now())
on conflict(id) do nothing;
-- Access (PROP-015): the test users are admins, so every save is allowed.
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Test', 'User', 't' || substr(md5(id::text), 1, 12) from auth.users u
where not exists(select 1 from public.app_users a where a.user_id = u.id);
insert into public.app_user_roles(user_id, role_id)
select a.user_id, r.id from public.app_users a join public.app_roles r on r.is_admin
where not exists(select 1 from public.app_user_roles x where x.user_id = a.user_id);
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
set local role authenticated;

-- Setup: receive a parent coil and slit it into two child coils and one waste record (one save finishes it, DEC-036).
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('a2000000-0000-4000-8000-000000000001','WASH-PARENT-001',2.5,1250,7980,date '2026-11-20',auth.uid());
do $$
begin
  perform public.post_receiving_draft('a2000000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children(
    date '2026-11-20','WASH-SLIT-001',
    (select id from public.parent_coils where source_receiving_draft_id='a2000000-0000-4000-8000-000000000001'),
    '[{"child_type":"coil","child_code":"WASH-C1","width_mm":600,"weight_kg":3950},
      {"child_type":"coil","child_code":"WASH-C2","width_mm":600,"weight_kg":3940},
      {"child_type":"waste","child_code":"WASH-W1","width_mm":10,"weight_kg":90}]'::jsonb,
    null,'a3000000-0000-4000-8000-000000000001'
  );
end
$$;

-- 1-4: start a wash with both coils.
select lives_ok(
  $$ select public.start_washing(
    array[(select id from public.big_slitting_children where child_code='WASH-C1'),
          (select id from public.big_slitting_children where child_code='WASH-C2')],
    now() - interval '2 hours','WSH-TEST-001',null,'a4000000-0000-4000-8000-000000000001') $$,
  'a wash can be started with several coils'
);
select is((select status from public.washing_runs where reference='WSH-TEST-001'),'in_washing','a started wash is in washing');
select is(
  (select array_agg(weight_before_kg order by weight_before_kg) from public.washing_run_coils
    where run_id=(select id from public.washing_runs where reference='WSH-TEST-001')),
  array[3940.000,3950.000]::numeric[],'weight before the first wash is the slitting weight'
);
select is(
  public.start_washing(
    array[(select id from public.big_slitting_children where child_code='WASH-C1'),
          (select id from public.big_slitting_children where child_code='WASH-C2')],
    now() - interval '2 hours','WSH-TEST-001',null,'a4000000-0000-4000-8000-000000000001'),
  (select id from public.washing_runs where reference='WSH-TEST-001'),
  'retrying a start with the same idempotency key returns the same wash'
);

-- 5-7: guards on starting.
select throws_ok(
  $$ select public.start_washing(array[(select id from public.big_slitting_children where child_code='WASH-C1')],
     now(),null,null,'a4000000-0000-4000-8000-000000000002') $$,
  'P0001',null,'a coil already in the tank cannot start another wash'
);
select throws_ok(
  $$ select public.start_washing(array[(select id from public.big_slitting_children where child_code='WASH-W1')],
     now(),null,null,'a4000000-0000-4000-8000-000000000003') $$,
  'P0001',null,'waste cannot be washed'
);
select throws_ok(
  $$ select public.start_washing(array[(select id from public.big_slitting_children where child_code='WASH-C1')],
     now() + interval '1 hour',null,null,'a4000000-0000-4000-8000-000000000004') $$,
  'P0001',null,'start time cannot be in the future'
);

-- 8-10: weigh one coil; the wash stays open.
select throws_ok(
  $$ select public.save_washing_weights((select id from public.washing_runs where reference='WSH-TEST-001'),
     jsonb_build_array(jsonb_build_object('child_id',(select id from public.big_slitting_children where child_code='WASH-C1'),
       'out_at',now() - interval '3 hours','weight_after_kg','3931')),
     'a5000000-0000-4000-8000-000000000009') $$,
  'P0001',null,'out time cannot be before the start time'
);
select lives_ok(
  $$ select public.save_washing_weights((select id from public.washing_runs where reference='WSH-TEST-001'),
     jsonb_build_array(jsonb_build_object('child_id',(select id from public.big_slitting_children where child_code='WASH-C1'),
       'out_at',now() - interval '1 hour','weight_after_kg','3931')),
     'a5000000-0000-4000-8000-000000000001') $$,
  'one coil can be weighed while the other stays in the tank'
);
select is((select status from public.washing_runs where reference='WSH-TEST-001'),'in_washing','the wash stays open while a coil is unweighed');

-- 11-12: saved weights are final.
select throws_ok(
  $$ select public.save_washing_weights((select id from public.washing_runs where reference='WSH-TEST-001'),
     jsonb_build_array(jsonb_build_object('child_id',(select id from public.big_slitting_children where child_code='WASH-C1'),
       'out_at',now() - interval '30 minutes','weight_after_kg','3900')),
     'a5000000-0000-4000-8000-000000000002') $$,
  'P0001',null,'a coil cannot be weighed twice in the same wash'
);
select is(
  public.save_washing_weights((select id from public.washing_runs where reference='WSH-TEST-001'),
    jsonb_build_array(jsonb_build_object('child_id',(select id from public.big_slitting_children where child_code='WASH-C1'),
      'out_at',now() - interval '1 hour','weight_after_kg','3931')),
    'a5000000-0000-4000-8000-000000000001'),
  (select id from public.washing_runs where reference='WSH-TEST-001'),
  'retrying a save with the same idempotency key is a no-op'
);

-- 13-16: the last coil (heavier than before: allowed) finishes the wash automatically.
select lives_ok(
  $$ select public.save_washing_weights((select id from public.washing_runs where reference='WSH-TEST-001'),
     jsonb_build_array(jsonb_build_object('child_id',(select id from public.big_slitting_children where child_code='WASH-C2'),
       'out_at',now() - interval '20 minutes','weight_after_kg','3945.5')),
     'a5000000-0000-4000-8000-000000000003') $$,
  'a coil heavier after washing can be saved'
);
select is((select status from public.washing_runs where reference='WSH-TEST-001'),'finished','the wash finishes when the last coil is saved');
select is(
  (select finished_at from public.washing_runs where reference='WSH-TEST-001'),
  now() - interval '20 minutes','finished time is the last coil out time'
);
select is(
  (select count(*)::integer from public.coil_movements where movement_type='washing'
    and washing_run_id=(select id from public.washing_runs where reference='WSH-TEST-001')),
  2,'each weighed coil adds one washing movement'
);

-- 17-18: a coil is washed only once (FR-WSH-016, 20261126170000_washing_once.sql).
select throws_ok(
  $$ select public.start_washing(array[(select id from public.big_slitting_children where child_code='WASH-C1')],
     now(),'WSH-TEST-002',null,'a4000000-0000-4000-8000-000000000005') $$,
  'P0001','Coil WASH-C1 has already been washed','a washed coil cannot be washed again'
);
select is(
  (select count(*)::integer from public.washing_runs where reference='WSH-TEST-002'),
  0,'the refused start writes nothing'
);

-- 19-20: clients cannot write directly.
select throws_ok(
  $$ update public.washing_run_coils set weight_after_kg=1 where weight_after_kg is not null $$,
  '42501',null,'authenticated users cannot update washing records directly'
);
select throws_ok(
  $$ insert into public.washing_runs(status,started_at,started_by,idempotency_key)
     values('in_washing',now(),auth.uid(),'a4000000-0000-4000-8000-000000000099') $$,
  '42501',null,'authenticated users cannot insert washes directly'
);

select * from finish();
rollback;
