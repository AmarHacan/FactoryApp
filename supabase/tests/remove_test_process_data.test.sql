begin;

-- PROP-026 / DAT-001 / FR-ROL-019: remove all test process data, keep users, roles, access, molds, gauges and
-- machines. The migration has already run on this (empty) database before the tests, so tests 3-9 fill every stage
-- and run the migration's TRUNCATE again (same table list) to show what it removes and what it keeps.
select plan(9);

create temp table wipe_list(name text primary key) on commit drop;
insert into wipe_list values
  ('receiving_drafts'), ('receiving_draft_audit'), ('receiving_edit_requests'), ('parent_coils'),
  ('big_slitting_operations'), ('big_slitting_children'), ('washing_runs'), ('washing_run_coils'), ('rolling_runs'),
  ('small_slitting_operations'), ('small_slitting_outputs'),
  ('pipe_runs'), ('pipe_run_strips'), ('pipe_machine_carryover'), ('pipe_bundles'), ('pipe_bundle_allocations'),
  ('pipe_bundle_corrections'), ('pipe_bundle_day_counters'),
  ('pipe_machine_operators'), ('pipe_machine_operator_log'), ('pipe_machine_mold_log'),
  ('coil_movements'), ('opening_stock_items'), ('opening_stock_saves');
create temp table keep_list(name text primary key) on commit drop;
insert into keep_list values
  ('app_users'), ('app_roles'), ('app_user_roles'), ('app_role_access'), ('app_user_access'), ('app_access_catalog'),
  ('app_access_log'), ('pipe_molds'), ('pipe_gauges'), ('pipe_machines'), ('pipe_settings_log'), ('big_slitting_settings');
-- Tables created by migrations after DAT-001 ran (it never touched them): Sales part 1 (PROP-028, SAL-001).
create temp table later_list(name text primary key) on commit drop;
insert into later_list values
  ('customers'), ('pipe_prices'), ('sales_settings'), ('document_counters'), ('sales_settings_log'),
  ('sales_orders'), ('sales_order_lines'), ('short_orders'), ('stock_reservations'), ('sales_audit'),
  ('dispatches'), ('dispatch_lines'), ('dispatch_stock_moves'), ('dispatch_sizes'),
  ('notifications'), ('push_tokens'), ('notification_settings'),
  ('delete_log'), ('receiving_edit_log'), ('process_edit_log'), ('app_user_presence'),
  ('invoices'), ('invoice_lines');

create function pg_temp.row_count(p_table text) returns bigint language plpgsql
as $$ declare v bigint; begin execute format('select count(*) from public.%I', p_table) into v; return v; end $$;
create function pg_temp.non_empty() returns text[] language sql
as $$ select coalesce(array_agg(name order by name) filter (where pg_temp.row_count(name) > 0), '{}') from wipe_list $$;

-- 1: every public table is in exactly one list (a table created after DAT-001 goes in later_list on purpose).
select set_eq($$ select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r','p') $$,
  $$ select name from wipe_list union all select name from keep_list union all select name from later_list $$,
  'the 24 wiped and 12 kept tables, and the tables added after DAT-001, are all the public tables');

-- 2: after the migration, every wiped table is empty.
select is(pg_temp.non_empty(), '{}'::text[], 'after the migration every process table is empty');

-- Fixtures: an admin; a mold, gauge and machine with its mold, gauge and an operator; a received coil slit in Big
-- slitting; an opening stock coil; a bundle day counter.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data) values
  ('d7000000-0000-4000-8000-000000000001','authenticated','authenticated','wipe-admin@example.test','',now(),'{}'),
  ('d7000000-0000-4000-8000-000000000002','authenticated','authenticated','wipe-operator@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username) values
  ('d7000000-0000-4000-8000-000000000001','Wipe','Admin','wipe_admin'),
  ('d7000000-0000-4000-8000-000000000002','Wipe','Operator','wipe_operator');
insert into public.app_user_roles(user_id, role_id)
select 'd7000000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
insert into public.app_user_access(user_id, access_key) values ('d7000000-0000-4000-8000-000000000002','pipe_making.my_machines');
select set_config('request.jwt.claim.sub', 'd7000000-0000-4000-8000-000000000001', true);
set local role authenticated;

-- 3: fill the stages.
select lives_ok($$
  select public.save_pipe_mold(null,'WP-50',50,50,200,true);
  select public.save_pipe_gauge(null,(select id from public.pipe_molds where code = 'WP-50'),'16 G',1.45,1.65,null,null,null,true);
  select public.save_pipe_machine(null,'WP-M1',null,true);
  select public.set_machine_setup((select id from public.pipe_machines where name = 'WP-M1'),
    (select id from public.pipe_molds where code = 'WP-50'),
    (select g.id from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id where m.code = 'WP-50' and g.name = '16 G'));
  select public.assign_pipe_operator('d7000000-0000-4000-8000-000000000002', (select id from public.pipe_machines where name = 'WP-M1'));
  insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
  values('d7100000-0000-4000-8000-000000000001','WP-PARENT',2.5,1250,1000,date '2026-12-05',auth.uid());
  select public.post_receiving_draft('d7100000-0000-4000-8000-000000000001');
  select public.add_big_slitting_children(date '2026-12-05','WP-SLIT',
    (select id from public.parent_coils where coil_code = 'WP-PARENT'),
    '[{"child_type":"coil","child_code":"WP-PARENT-A","width_mm":700,"weight_kg":600},
      {"child_type":"waste","child_code":"WP-PARENT-W1","width_mm":10,"weight_kg":400}]'::jsonb,
    null,'d7100000-0000-4000-8000-000000000002');
  select public.open_stock_save('coils', '[{"code":"WP-OPEN","thickness_mm":"2.5","width_mm":"1250","weight_kg":"800"}]',
    'd7100000-0000-4000-8000-000000000003');
$$, 'every stage gets test data');
reset role;
select set_config('factoryapp.pipe_write', 'on', true);
insert into public.pipe_bundle_day_counters(day, last_no) values (date '2026-12-05', 7);
select set_config('factoryapp.pipe_write', 'off', true);

-- Kept tables' row counts before the wipe.
create temp table kept_before on commit drop as select name, pg_temp.row_count(name) as n from keep_list;

-- 4: the fixtures reached receiving, Big slitting, the ledger, opening stock, the counter and machine people.
select ok(array['big_slitting_children','big_slitting_operations','coil_movements','opening_stock_items','opening_stock_saves',
    'parent_coils','pipe_bundle_day_counters','pipe_machine_mold_log','pipe_machine_operator_log','pipe_machine_operators',
    'receiving_drafts'] <@ pg_temp.non_empty(), 'test data is in the process tables');

-- 5: the migration's TRUNCATE (same 24 tables, no CASCADE) runs. Dispatch (SAL-003) added dispatch_stock_moves, which
-- refers to pipe_bundles, so a wipe today must name it too.
select lives_ok($$
  truncate table
    public.dispatch_stock_moves,
    public.receiving_drafts, public.receiving_draft_audit, public.receiving_edit_requests, public.parent_coils,
    public.big_slitting_operations, public.big_slitting_children, public.washing_runs, public.washing_run_coils,
    public.rolling_runs, public.small_slitting_operations, public.small_slitting_outputs,
    public.pipe_runs, public.pipe_run_strips, public.pipe_machine_carryover, public.pipe_bundles,
    public.pipe_bundle_allocations, public.pipe_bundle_corrections, public.pipe_bundle_day_counters,
    public.pipe_machine_operators, public.pipe_machine_operator_log, public.pipe_machine_mold_log,
    public.coil_movements, public.opening_stock_items, public.opening_stock_saves
  restrict
$$, 'the wipe runs without CASCADE: no kept table refers to a wiped one');

-- 6: every process table is empty.
select is(pg_temp.non_empty(), '{}'::text[], 'every process table is empty afterwards');

-- 7: kept tables have the same row counts.
select is((select array_agg(k.name order by k.name) from kept_before k where pg_temp.row_count(k.name) <> k.n), null::text[],
  'users, roles, access, molds, gauges, machines and their settings keep every row');

-- 8: the machine keeps its mold and gauge; its operator is gone.
select is((select (m.code, g.name)::text from public.pipe_machines x join public.pipe_molds m on m.id = x.mold_id
  join public.pipe_gauges g on g.id = x.gauge_id where x.name = 'WP-M1'), '(WP-50,"16 G")',
  'the machine keeps its mold and gauge; operators are re-assigned afterwards');

-- 9: TRUNCATE without CASCADE refuses a list that leaves a referencing table out (the guard the migration relies on).
select throws_ok($$ truncate table public.parent_coils restrict $$, '0A000', null,
  'leaving out a table that refers to a wiped one stops the wipe');

select * from finish();
rollback;
