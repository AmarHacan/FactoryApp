-- PROP-026 / DAT-001 / FR-ROL-019: remove all test process data, at every stage. Data only, no schema change.
--
-- IRREVERSIBLE, NO BACKUP. The owner chose no backup (5 Dec 2026). Once applied, the rows below are gone for good.
-- Applied only on the owner's explicit "apply" (never on "merge" alone).
--
-- Wiped (24 tables, emptied by one TRUNCATE without CASCADE):
--   Receiving       receiving_drafts, receiving_draft_audit, receiving_edit_requests, parent_coils
--   Big slitting    big_slitting_operations, big_slitting_children
--   Washing         washing_runs, washing_run_coils
--   Cold rolling    rolling_runs
--   Small slitting  small_slitting_operations, small_slitting_outputs
--   Pipe making     pipe_runs, pipe_run_strips, pipe_machine_carryover, pipe_bundles, pipe_bundle_allocations,
--                   pipe_bundle_corrections, pipe_bundle_day_counters (bundle numbers start again at 1)
--   Machine people  pipe_machine_operators, pipe_machine_operator_log, pipe_machine_mold_log (operators get
--                   re-assigned afterwards)
--   Ledger          coil_movements
--   Opening stock   opening_stock_items, opening_stock_saves
-- Kept unchanged (12 tables): app_users, app_roles, app_user_roles, app_role_access, app_user_access,
--   app_access_catalog, app_access_log, pipe_molds, pipe_gauges, pipe_machines (its current mold and gauge stay),
--   pipe_settings_log, big_slitting_settings. auth.users and the migration history are not touched.
--
-- Counters: no wiped table has a sequence or identity column. Child, strip and run numbers are max(existing) + 1,
-- so they start again with the rows gone; bundle numbers start again because pipe_bundle_day_counters is wiped.
--
-- Safety:
--   * Without CASCADE, TRUNCATE fails (and nothing changes) if any table not in the list has a foreign key to one
--     in it, so a kept table can't be reached.
--   * The check below stops the migration if the database has a public table that is in neither list, so a table
--     nobody reviewed is never silently kept or wiped.
--   * No table has a truncate trigger; row triggers (audit, immutability, pipe guard) don't run on TRUNCATE.

do $$
declare
  v_wipe text[] := array[
    'receiving_drafts', 'receiving_draft_audit', 'receiving_edit_requests', 'parent_coils',
    'big_slitting_operations', 'big_slitting_children', 'washing_runs', 'washing_run_coils', 'rolling_runs',
    'small_slitting_operations', 'small_slitting_outputs',
    'pipe_runs', 'pipe_run_strips', 'pipe_machine_carryover', 'pipe_bundles', 'pipe_bundle_allocations',
    'pipe_bundle_corrections', 'pipe_bundle_day_counters',
    'pipe_machine_operators', 'pipe_machine_operator_log', 'pipe_machine_mold_log',
    'coil_movements', 'opening_stock_items', 'opening_stock_saves'];
  v_keep text[] := array[
    'app_users', 'app_roles', 'app_user_roles', 'app_role_access', 'app_user_access', 'app_access_catalog',
    'app_access_log', 'pipe_molds', 'pipe_gauges', 'pipe_machines', 'pipe_settings_log', 'big_slitting_settings'];
  v_other text;
  v_missing text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v_other
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> all (v_wipe || v_keep);
  if v_other is not null then
    raise exception 'DAT-001: public tables in neither the wipe nor the keep list: %', v_other;
  end if;
  select string_agg(t, ', ') into v_missing from unnest(v_wipe || v_keep) t where to_regclass('public.' || t) is null;
  if v_missing is not null then
    raise exception 'DAT-001: listed tables not found: %', v_missing;
  end if;
end $$;

truncate table
  public.receiving_drafts, public.receiving_draft_audit, public.receiving_edit_requests, public.parent_coils,
  public.big_slitting_operations, public.big_slitting_children, public.washing_runs, public.washing_run_coils,
  public.rolling_runs, public.small_slitting_operations, public.small_slitting_outputs,
  public.pipe_runs, public.pipe_run_strips, public.pipe_machine_carryover, public.pipe_bundles,
  public.pipe_bundle_allocations, public.pipe_bundle_corrections, public.pipe_bundle_day_counters,
  public.pipe_machine_operators, public.pipe_machine_operator_log, public.pipe_machine_mold_log,
  public.coil_movements, public.opening_stock_items, public.opening_stock_saves
restrict;
