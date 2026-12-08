begin;

-- Process access locks (PROP-044, USR-004; docs/03 FR-ACS-001 to 008): what each role reads from the process tables.
select plan(44);

-- 1 Admin; 2 Washing Ready; 3 Washing Ready + Inventory; 4 Receiving Available; 5 Receiving History; 6 Analytics only;
-- 7 disabled (had Admin); 8 no tick; 9 Small slitting Available; 10 Cold rolling Ready; 11 Pipe making Inventory.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
select ('d9600000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'acl-' || n || '@example.test', '', now(), '{}'
from generate_series(1, 11) n
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username, is_active)
select ('d9600000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Acl', 'User ' || n, 'acl_user_' || n, n <> 7
from generate_series(1, 11) n;
insert into public.app_user_roles(user_id, role_id)
select u, r.id from unnest(array['d9600000-0000-4000-8000-000000000001','d9600000-0000-4000-8000-000000000007']::uuid[]) u,
  public.app_roles r where r.is_admin;
insert into public.app_user_access(user_id, access_key) values
  ('d9600000-0000-4000-8000-000000000002','washing.ready'),
  ('d9600000-0000-4000-8000-000000000003','washing.ready'), ('d9600000-0000-4000-8000-000000000003','washing.inventory'),
  ('d9600000-0000-4000-8000-000000000004','receiving.available'),
  ('d9600000-0000-4000-8000-000000000005','receiving.available'), ('d9600000-0000-4000-8000-000000000005','receiving.history'),
  ('d9600000-0000-4000-8000-000000000006','analytics.view'),
  ('d9600000-0000-4000-8000-000000000009','small_slitting.available'),
  ('d9600000-0000-4000-8000-000000000010','cold_rolling.ready'),
  ('d9600000-0000-4000-8000-000000000011','pipe_making.inventory');

create function pg_temp.as_user(p_n integer) returns void language sql
as $$ select set_config('request.jwt.claim.sub', 'd9600000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'), true) $$;
create function pg_temp.n(p_table text) returns integer language plpgsql
as $$ declare v integer; begin execute format('select count(*) from public.%I', p_table) into v; return v; end $$;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.run(p_code text) returns uuid language sql
as $$ select id from public.rolling_runs where child_id = pg_temp.child(p_code) $$;
create function pg_temp.plan_text() returns text language plpgsql
as $$ declare r record; v text := ''; begin
  for r in execute 'explain select id from public.big_slitting_children' loop v := v || r."QUERY PLAN" || E'\n'; end loop;
  return v; end $$;
create temp table today_k as select (now() at time zone 'Asia/Karachi')::date as d;
grant select on today_k to authenticated;
grant execute on function pg_temp.as_user(integer), pg_temp.n(text), pg_temp.child(text), pg_temp.run(text), pg_temp.plan_text()
  to authenticated;

-- The chain, saved by the admin: AC-D0 received, not posted; AC-P2 posted and Available; AC-P1 slit into AC-C1, AC-C2,
-- AC-C3 and waste AC-W1. AC-C1 is washed, rolled and small slit (strips available); AC-C2 washed (waiting for rolling);
-- AC-C3 slit (waiting for washing).
select pg_temp.as_user(1);
set local role authenticated;
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by) values
  ('d9610000-0000-4000-8000-000000000000','AC-D0',2.5,1250,3000,(select d from today_k),auth.uid()),
  ('d9610000-0000-4000-8000-000000000001','AC-P1',2.5,1250,4000,(select d from today_k),auth.uid()),
  ('d9610000-0000-4000-8000-000000000002','AC-P2',2.5,1250,5000,(select d from today_k),auth.uid());
do $$
begin
  perform public.post_receiving_draft('d9610000-0000-4000-8000-000000000001');
  perform public.post_receiving_draft('d9610000-0000-4000-8000-000000000002');
  perform public.add_big_slitting_children((select d from today_k),'AC-SLIT',
    (select id from public.parent_coils where coil_code='AC-P1'),
    '[{"child_type":"coil","child_code":"AC-C1","width_mm":400,"weight_kg":1500},
      {"child_type":"coil","child_code":"AC-C2","width_mm":400,"weight_kg":1500},
      {"child_type":"coil","child_code":"AC-C3","width_mm":400,"weight_kg":950},
      {"child_type":"waste","child_code":"AC-W1","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9620000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('AC-C1'), pg_temp.child('AC-C2')], now() - interval '4 hours','WSH-AC',null,
    'd9620000-0000-4000-8000-000000000002');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-AC'),
    jsonb_build_array(
      jsonb_build_object('child_id',pg_temp.child('AC-C1'),'out_at',now() - interval '3 hours','weight_after_kg','1490'),
      jsonb_build_object('child_id',pg_temp.child('AC-C2'),'out_at',now() - interval '3 hours','weight_after_kg','1490')),
    'd9620000-0000-4000-8000-000000000003');
  perform public.start_rolling(pg_temp.child('AC-C1'), now() - interval '2 hours','RW-AC',null,'d9620000-0000-4000-8000-000000000004');
  perform public.finish_rolling(pg_temp.run('AC-C1'), now() - interval '1 hour', 1.52, 400, 1480, 'd9620000-0000-4000-8000-000000000005');
  perform public.add_small_slitting_outputs((select d from today_k), null, pg_temp.child('AC-C1'),
    '[{"output_type":"strip","code":"AC-C1-1","width_mm":117,"weight_kg":700,"weight_source":"typed"},
      {"output_type":"strip","code":"AC-C1-2","width_mm":117,"weight_kg":700,"weight_source":"typed"},
      {"output_type":"waste","code":"AC-C1-W","weight_kg":75}]'::jsonb, null, 'd9620000-0000-4000-8000-000000000006');
end $$;

-- 1-10: Washing Ready reads the slit coil waiting (AC-C3) and its own washed coil (AC-C2), with the parent code;
-- nothing from Receiving, Cold rolling, Small slitting or Pipe making, and not AC-C1 (already rolled and slit).
select pg_temp.as_user(2);
select is(pg_temp.n('big_slitting_children'), 2, 'Washing: the waiting slit coil and its washed coil only');
select is(pg_temp.n('receiving_drafts'), 0, 'Washing: no receiving drafts');
select is(pg_temp.n('parent_coils'), 1, 'Washing: the parent of its coils (code and size)');
select is(pg_temp.n('big_slitting_operations'), 1, 'Washing: the slitting of its coils (parent code)');
select is(pg_temp.n('washing_run_coils'), 1, 'Washing: its washed coil not yet rolled; the rolled one is history');
select is(pg_temp.n('rolling_runs'), 0, 'Washing: no rolling');
select is(pg_temp.n('small_slitting_outputs'), 0, 'Washing: no small slitting');
select is(pg_temp.n('small_slitting_operations'), 0, 'Washing: no small slitting operations');
select is(pg_temp.n('receiving_draft_audit'), 0, 'Washing: no receiving audit');
select is(pg_temp.n('pipe_machines'), 0, 'Washing: no pipe machines');
select is((select public.coil_stage(c) from public.big_slitting_children c where c.child_code = 'AC-C2'), 'washed',
  'the stage name of a coil it reads');

-- 12-13: Washing Inventory (its History) reads its past records too.
select pg_temp.as_user(3);
select is(pg_temp.n('big_slitting_children'), 3, 'Washing Inventory: also the coil washed earlier (moved on)');
select is(pg_temp.n('washing_run_coils'), 2, 'Washing Inventory: every washing record');

-- 14-17: Receiving Available: the draft not posted and the Available coil; no history, no audit.
select pg_temp.as_user(4);
select is(pg_temp.n('receiving_drafts'), 2, 'Receiving Available: the open draft and the Available coil''s draft');
select is(pg_temp.n('parent_coils'), 1, 'Receiving Available: the Available coil only');
select is(pg_temp.n('big_slitting_children'), 0, 'Receiving: no slit coils');
select is(pg_temp.n('receiving_draft_audit'), 0, 'Receiving Available: no audit (History)');

-- 18-19: Receiving History reads all of Receiving.
select pg_temp.as_user(5);
select is(pg_temp.n('receiving_drafts'), 3, 'Receiving History: every draft');
select ok(pg_temp.n('receiving_draft_audit') > 0, 'Receiving History: the audit');

-- 20-28: Analytics only: current stock rows; no history, waste or done records.
select pg_temp.as_user(6);
select is(pg_temp.n('big_slitting_children'), 2, 'Analytics: coils waiting (slit, washed); not the slit-and-done coil or waste');
select is(pg_temp.n('parent_coils'), 2, 'Analytics: the Available coil and the parent of waiting coils');
select is(pg_temp.n('receiving_drafts'), 1, 'Analytics: the Available coil''s draft only');
select is(pg_temp.n('washing_run_coils'), 1, 'Analytics: the washed coil waiting');
select is(pg_temp.n('small_slitting_outputs'), 2, 'Analytics: available strips; no waste');
select is(pg_temp.n('rolling_runs'), 0, 'Analytics: no rolling of a coil already small slit');
select is(pg_temp.n('receiving_draft_audit'), 0, 'Analytics: no audit');
select is(pg_temp.n('pipe_machines'), 5, 'Analytics: the machines (On machines stock)');
select is(pg_temp.n('app_users'), 1, 'Analytics: people''s names stay locked (only itself)');

-- 29-31: the admin reads everything.
select pg_temp.as_user(1);
select is(pg_temp.n('big_slitting_children'), 4, 'Admin: every slit coil and the waste');
select is(pg_temp.n('receiving_drafts'), 3, 'Admin: every draft');
select is(pg_temp.n('small_slitting_outputs'), 4, 'Admin: strips, waste and tolerance waste');

-- 32-34: a disabled account (even with Admin) reads nothing.
select pg_temp.as_user(7);
select is(pg_temp.n('big_slitting_children'), 0, 'Disabled: no slit coils');
select is(pg_temp.n('receiving_drafts'), 0, 'Disabled: no drafts');
select is(pg_temp.n('pipe_machines'), 0, 'Disabled: no machines');

-- 35-36: no tick: nothing.
select pg_temp.as_user(8);
select is(pg_temp.n('big_slitting_children'), 0, 'No tick: no slit coils');
select is(pg_temp.n('parent_coils'), 0, 'No tick: no parent coils');

-- 37-38: Small slitting Available: its strips still available and their operation.
select pg_temp.as_user(9);
select is(pg_temp.n('small_slitting_outputs'), 2, 'Small slitting: available strips, not the waste (History)');
select is(pg_temp.n('small_slitting_operations'), 1, 'Small slitting: the operation with strips left');

-- 39-41: Cold rolling Ready: the washed coil waiting and its washing weight; not its history.
select pg_temp.as_user(10);
select is(pg_temp.n('big_slitting_children'), 1, 'Cold rolling: the washed coil waiting');
select is(pg_temp.n('washing_run_coils'), 1, 'Cold rolling: its washed weight');
select is(pg_temp.n('rolling_runs'), 0, 'Cold rolling Ready: a finished rolling already small slit is history');

-- 42-43: Pipe making: strips; no slit coils.
select pg_temp.as_user(11);
select is(pg_temp.n('small_slitting_outputs'), 2, 'Pipe making: the strips');
select is(pg_temp.n('big_slitting_children'), 0, 'Pipe making: no slit coils');

-- 44: the flags are worked out once per query (an InitPlan), not per row.
select ok(pg_temp.plan_text() like '%InitPlan%', 'read_flags runs once per query');

select * from finish();
rollback;
