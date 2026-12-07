-- PROP-041 · DEC-067 · ANL-005 · Excel Small slitting sheet, one row per parent coil (docs/42 FR-ANL-014).
--  * public.analytics_daily_report(date): each small_slitting row also carries parent_kg, the rolled coil's weight going
--    into small slitting (small_slitting_operations.weight_in_kg, the figure the Small slitting screen shows). The app
--    puts it in the sheet's Parent kg column; it is not computed as strips + waste.
--  * Only that one key is added: the function is patched in place (as 20261209100000), so its other parts and later
--    patches stay as they are. Read only: no table, grant or policy change.
begin;

do $$
declare
  v_def text := pg_get_functiondef('public.analytics_daily_report(date)'::regprocedure);
  v_old text := '''coil'', c\.child_code, ''type'', s\.output_type,';
  v_count integer;
begin
  select count(*) into v_count from regexp_matches(v_def, v_old, 'g');
  if v_count <> 1 then raise exception 'Patch of analytics_daily_report: expected 1 match, found %', v_count; end if;
  execute regexp_replace(v_def, v_old, '''coil'', c.child_code, ''parent_kg'', o.weight_in_kg, ''type'', s.output_type,');
end $$;

commit;
