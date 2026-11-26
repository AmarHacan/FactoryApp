begin;

-- One-time reset of all factory data (DEC-039, product owner 2026-11-27: "NEED TO DELETE ALL DATA" "ON DATABASE";
-- scope "All factory records"; no backup). Deletes every receiving entry, parent coil, Big Slitting operation and
-- child record, washing record and movement-ledger entry. Keeps user accounts (auth schema), the Big Slitting
-- tolerance setting (big_slitting_settings), the schema, functions, policies and grants.
--
-- TRUNCATE does not fire the row-level immutability and audit triggers, which only guard UPDATE and DELETE.
-- Listing every table in one statement lets PostgreSQL truncate them together despite the foreign keys
-- between them; no CASCADE, so a table outside this list that referenced them would stop the reset instead
-- of being emptied silently. On a fresh database (CI, local reset) the tables are empty and this does nothing.

truncate table
  public.washing_run_coils,
  public.washing_runs,
  public.coil_movements,
  public.big_slitting_children,
  public.big_slitting_operations,
  public.parent_coils,
  public.receiving_edit_requests,
  public.receiving_draft_audit,
  public.receiving_drafts;

commit;
