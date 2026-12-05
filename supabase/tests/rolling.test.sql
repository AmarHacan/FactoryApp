begin;

-- Cold rolling V2 (PROP-012, FR-ROL-002–016).
select plan(21);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at)
values ('d1000000-0000-4000-8000-000000000001','authenticated','authenticated','rolling-test@example.test','',now())
on conflict(id) do nothing;
-- Access (PROP-015): the test users are admins, so every save is allowed.
insert into public.app_users(user_id, first_name, last_name, username)
select id, 'Test', 'User', 't' || substr(md5(id::text), 1, 12) from auth.users u
where not exists(select 1 from public.app_users a where a.user_id = u.id);
insert into public.app_user_roles(user_id, role_id)
select a.user_id, r.id from public.app_users a join public.app_roles r on r.is_admin
where not exists(select 1 from public.app_user_roles x where x.user_id = a.user_id);
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
set local role authenticated;

-- Setup: a 2.5 mm parent slit into two coils and waste; ROL-C1 washed (3950 → 3931 kg), ROL-C2 in the tank.
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d2000000-0000-4000-8000-000000000001','ROL-PARENT',2.5,1250,7980,date '2026-11-27',auth.uid());
do $$
begin
  perform public.post_receiving_draft('d2000000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children(
    date '2026-11-27','ROL-SLIT',
    (select id from public.parent_coils where coil_code='ROL-PARENT'),
    '[{"child_type":"coil","child_code":"ROL-C1","width_mm":620,"weight_kg":3950},
      {"child_type":"coil","child_code":"ROL-C2","width_mm":620,"weight_kg":3940},
      {"child_type":"waste","child_code":"ROL-W1","width_mm":10,"weight_kg":90}]'::jsonb,
    null,'d3000000-0000-4000-8000-000000000001');
  perform public.start_washing(array[(select id from public.big_slitting_children where child_code='ROL-C1')],
    now() - interval '3 hours','WSH-ROL-1',null,'d4000000-0000-4000-8000-000000000001');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-ROL-1'),
    jsonb_build_array(jsonb_build_object('child_id',(select id from public.big_slitting_children where child_code='ROL-C1'),
      'out_at',now() - interval '2 hours','weight_after_kg','3931')),
    'd5000000-0000-4000-8000-000000000001');
  perform public.start_washing(array[(select id from public.big_slitting_children where child_code='ROL-C2')],
    now() - interval '1 hour','WSH-ROL-2',null,'d4000000-0000-4000-8000-000000000002');
end
$$;

-- 1-3: only washed coils can start.
select throws_ok(
  $$ select public.start_rolling((select id from public.big_slitting_children where child_code='ROL-C2'),
     now(),null,null,'d6000000-0000-4000-8000-000000000009') $$,
  'P0001','Coil ROL-C2 is still in washing','a coil in the tank cannot start rolling');
select throws_ok(
  $$ select public.start_rolling((select id from public.big_slitting_children where child_code='ROL-W1'),
     now(),null,null,'d6000000-0000-4000-8000-000000000008') $$,
  'P0001',null,'waste cannot be rolled');
select throws_ok(
  $$ select public.start_rolling((select id from public.big_slitting_children where child_code='ROL-C1'),
     now() + interval '1 hour',null,null,'d6000000-0000-4000-8000-000000000007') $$,
  'P0001',null,'start time cannot be in the future');

-- 4-7: start ROL-C1; measurements in are copied; a retry returns the same rolling; a second start is refused.
select lives_ok(
  $$ select public.start_rolling((select id from public.big_slitting_children where child_code='ROL-C1'),
     now() - interval '90 minutes','ROL-REF-1',null,'d6000000-0000-4000-8000-000000000001') $$,
  'a washed coil can start rolling with only a start time');
select results_eq(
  $$ select status, thickness_in_mm, width_in_mm from public.rolling_runs where reference='ROL-REF-1' $$,
  $$ values ('rolling'::text, 2.500::numeric, 620.000::numeric) $$,
  'thickness in is the parent thickness and width in the slitting width');
select is(
  public.start_rolling((select id from public.big_slitting_children where child_code='ROL-C1'),
    now() - interval '90 minutes','ROL-REF-1',null,'d6000000-0000-4000-8000-000000000001'),
  (select id from public.rolling_runs where reference='ROL-REF-1'),
  'retrying a start with the same key returns the same rolling');
select throws_ok(
  $$ select public.start_rolling((select id from public.big_slitting_children where child_code='ROL-C1'),
     now(),null,null,'d6000000-0000-4000-8000-000000000002') $$,
  'P0001','Coil ROL-C1 is already in rolling','a coil in rolling cannot be started again');

-- 8-11: finish rules.
select throws_ok(
  $$ select public.finish_rolling((select id from public.rolling_runs where reference='ROL-REF-1'),
     now(), 2.5, 620, 3878, 'd7000000-0000-4000-8000-000000000009') $$,
  'P0001','Actual thickness must be thinner than 2.5 mm','actual thickness must be thinner than the thickness in');
select throws_ok(
  $$ select public.finish_rolling((select id from public.rolling_runs where reference='ROL-REF-1'),
     now() - interval '2 hours', 1.52, 620, 3878, 'd7000000-0000-4000-8000-000000000008') $$,
  'P0001','End time must be after the start time','end time must be after the start');
select throws_ok(
  $$ select public.finish_rolling((select id from public.rolling_runs where reference='ROL-REF-1'),
     now(), 1.5205, 620, 3878, 'd7000000-0000-4000-8000-000000000007') $$,
  'P0001',null,'more than 3 decimals is refused');
select throws_ok(
  $$ select public.finish_rolling((select id from public.rolling_runs where reference='ROL-REF-1'),
     now(), 1.52, 0, 3878, 'd7000000-0000-4000-8000-000000000006') $$,
  'P0001',null,'width must be above 0');

-- 12-16: finish; the rolling movement carries the weight after rolling (PROP-025).
select lives_ok(
  $$ select public.finish_rolling((select id from public.rolling_runs where reference='ROL-REF-1'),
     now() - interval '10 minutes', 1.52, 621.5, 3878, 'd7000000-0000-4000-8000-000000000001') $$,
  'a rolling can be finished with actual thickness, width and weight');
select results_eq(
  $$ select status, actual_thickness_mm, width_out_mm from public.rolling_runs where reference='ROL-REF-1' $$,
  $$ values ('finished'::text, 1.520::numeric, 621.500::numeric) $$,
  'the rolled values are recorded');
select is(
  (select quantity_kg from public.coil_movements where movement_type='rolling'
    and rolling_run_id=(select id from public.rolling_runs where reference='ROL-REF-1')),
  3878.000::numeric,'the rolling movement carries the weight after rolling');
select is(
  public.finish_rolling((select id from public.rolling_runs where reference='ROL-REF-1'),
    now() - interval '10 minutes', 1.52, 621.5, 3878, 'd7000000-0000-4000-8000-000000000001'),
  (select id from public.rolling_runs where reference='ROL-REF-1'),
  'retrying a finish with the same key is a no-op');
select is(
  (select count(*)::integer from public.coil_movements where movement_type='rolling'),
  1,'the retry adds no movement');

-- 17-18: finished is final; a coil is rolled once.
select throws_ok(
  $$ select public.finish_rolling((select id from public.rolling_runs where reference='ROL-REF-1'),
     now(), 1.4, 620, 3878, 'd7000000-0000-4000-8000-000000000002') $$,
  'P0001','This rolling is already finished','a finished rolling cannot be finished again');
select throws_ok(
  $$ select public.start_rolling((select id from public.big_slitting_children where child_code='ROL-C1'),
     now(),null,null,'d6000000-0000-4000-8000-000000000003') $$,
  'P0001','Coil ROL-C1 has already been rolled','a rolled coil cannot be rolled again');

-- 19: the coil keeps its ID and stays available for Small slitting.
select is((select status from public.big_slitting_children where child_code='ROL-C1'),'available','a rolled coil stays available');

-- 20-21: clients cannot write directly.
select throws_ok(
  $$ update public.rolling_runs set actual_thickness_mm = 1 where reference='ROL-REF-1' $$,
  '42501',null,'authenticated users cannot update rolling records directly');
select throws_ok(
  $$ insert into public.rolling_runs(child_id,thickness_in_mm,width_in_mm,started_at,started_by,idempotency_key)
     values((select id from public.big_slitting_children where child_code='ROL-C2'),2.5,620,now(),auth.uid(),'d6000000-0000-4000-8000-000000000099') $$,
  '42501',null,'authenticated users cannot insert rolling records directly');

select * from finish();
rollback;
