begin;

-- ANL-009 (PROP-054, DEC-076; docs/42 FR-ANL-031, 032). Owner, 12 Dec 2026: "reports follow the edited date".
-- Every report counts an entry on the record's own date, which an edit can change, not on the time it was saved:
--   HR coil receiving  receiving_drafts.entry_date (already)
--   Big slitting       big_slitting_operations.operation_date (children and waste)
--   Acid washing       washing_run_coils.out_at (already)
--   Cold rolling       rolling_runs.finished_at (already)
--   Small slitting     small_slitting_operations.operation_date (strips and waste)
--   Pipe making        pipe_bundles.bundle_day (bundles and pipes). A process's scrap has no editable date, so it stays
--                      on pipe_runs.finished_at (FR-ANL-031: no editable date, save time). Machine use stays start to end.
-- Functions edited in place from their live definitions (signatures, defaults and grants unchanged, L-42):
--   analytics_daily_report(date, date), analytics_production_days(date, date), analytics_range_totals(timestamptz, timestamptz).
-- In the day report a row's time ('at') is the record's date at the saved clock time, so a Period file stamps and sorts
-- an edited entry on its new day. Each edit must match the stated number of times (P-26), in an order where every
-- step compiles. Read only: no table, grant or policy change.

-- A record date as a report time: that day, at the clock time it was saved (factory time).
create function private.report_at(p_day date, p_saved timestamptz)
returns timestamptz language sql stable set search_path=''
as $$ select (p_day + (p_saved at time zone 'Asia/Karachi')::time) at time zone 'Asia/Karachi' $$;
-- A record date is in the range [p_from, p_to) when its factory day starts inside it (the app sends whole days).
create function private.report_day_in(p_day date, p_from timestamptz, p_to timestamptz)
returns boolean language sql stable set search_path=''
as $$ select ((p_day::timestamp) at time zone 'Asia/Karachi') >= p_from and ((p_day::timestamp) at time zone 'Asia/Karachi') < p_to $$;
revoke all on function private.report_at(date, timestamptz) from public, anon, authenticated;
revoke all on function private.report_day_in(date, timestamptz, timestamptz) from public, anon, authenticated;

create function private.tmp_edit(p_fn regprocedure, p_old text, p_new text, p_count integer default 1)
returns void language plpgsql set search_path=''
as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
  v_old text := replace(p_old, chr(13), '');
  v_count integer;
begin
  v_count := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  if v_count <> p_count then raise exception 'Edit of %: expected % match(es) of "%", found %', p_fn, p_count, left(v_old, 60), v_count; end if;
  execute replace(v_def, v_old, replace(p_new, chr(13), ''));
end;
$$;

-- 1. Day report (FR-ANL-014, 023): Big slitting, Small slitting and bundles by their record date.
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$jsonb_build_object('at', d.created_at, 'code', p.coil_code,$o$,
  $n$jsonb_build_object('at', private.report_at(d.entry_date, d.created_at), 'code', p.coil_code,$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$order by d.created_at)$o$, $n$order by d.entry_date, d.created_at)$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$jsonb_build_object('at', c.created_at, 'parent', p.coil_code,$o$,
  $n$jsonb_build_object('at', private.report_at(o.operation_date, c.created_at), 'parent', p.coil_code,$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$order by c.created_at, c.child_code)$o$, $n$order by o.operation_date, c.created_at, c.child_code)$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$where c.created_at >= v_from and c.created_at < v_to and not c.is_deleted$o$,
  $n$where o.operation_date between p_day and coalesce(p_to, p_day) and not c.is_deleted$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$jsonb_build_object('at', s.created_at, 'operation', o.id,$o$,
  $n$jsonb_build_object('at', private.report_at(o.operation_date, s.created_at), 'operation', o.id,$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$order by s.created_at, o.id, s.code)$o$, $n$order by o.operation_date, s.created_at, o.id, s.code)$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$where s.created_at >= v_from and s.created_at < v_to and not coalesce(s.is_deleted, false)$o$,
  $n$where o.operation_date between p_day and coalesce(p_to, p_day) and not coalesce(s.is_deleted, false)$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$jsonb_build_object('at', b.created_at, 'machine_id', r.machine_id,$o$,
  $n$jsonb_build_object('at', private.report_at(b.bundle_day, b.created_at), 'machine_id', r.machine_id,$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$order by m.name, b.created_at)$o$, $n$order by m.name, b.bundle_day, b.created_at)$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$where b.created_at >= v_from and b.created_at < v_to and not coalesce(b.is_deleted, false)$o$,
  $n$where b.bundle_day between p_day and coalesce(p_to, p_day) and not coalesce(b.is_deleted, false)$n$);
select private.tmp_edit('public.analytics_daily_report(date,date)',
  $o$where b.run_id = r.id and b.created_at >= v_from and b.created_at < v_to$o$,
  $n$where b.run_id = r.id and b.bundle_day between p_day and coalesce(p_to, p_day)$n$);

-- 2. Production report (FR-ANL-019-024): the same three processes by their record date.
select private.tmp_edit('public.analytics_production_days(date,date)',
  $o$select (c.created_at at time zone 'Asia/Karachi')::date, 'big_slitting',$o$, $n$select o.operation_date, 'big_slitting',$n$);
select private.tmp_edit('public.analytics_production_days(date,date)',
  $o$where c.created_at >= v_from and c.created_at < v_to and not c.is_deleted$o$,
  $n$where o.operation_date between p_from and p_to and not c.is_deleted$n$);
select private.tmp_edit('public.analytics_production_days(date,date)',
  $o$select (s.created_at at time zone 'Asia/Karachi')::date, 'small_slitting',$o$, $n$select o.operation_date, 'small_slitting',$n$);
select private.tmp_edit('public.analytics_production_days(date,date)',
  $o$where s.created_at >= v_from and s.created_at < v_to and not s.is_deleted$o$,
  $n$where o.operation_date between p_from and p_to and not s.is_deleted$n$);
select private.tmp_edit('public.analytics_production_days(date,date)',
  $o$select (b.created_at at time zone 'Asia/Karachi')::date, 'pipe_making', b.id,$o$, $n$select b.bundle_day, 'pipe_making', b.id,$n$);
select private.tmp_edit('public.analytics_production_days(date,date)',
  $o$where b.created_at >= v_from and b.created_at < v_to and not b.is_deleted$o$,
  $n$where b.bundle_day between p_from and p_to and not b.is_deleted$n$);

-- 3. Range totals (dashboard tiles and chart, Yield and waste; FR-ANL-009, 012, 017, 018): Big and Small slitting by
--    operation_date (they completed on it: every save completes), their waste too; pipes and pipes per day by bundle_day.
select private.tmp_edit('public.analytics_range_totals(timestamptz,timestamptz)',
  $o$o.status = 'completed' and o.completed_at >= p_from and o.completed_at < p_to)$o$,
  $n$o.status = 'completed' and private.report_day_in(o.operation_date, p_from, p_to))$n$, 2);
select private.tmp_edit('public.analytics_range_totals(timestamptz,timestamptz)',
  $o$c.child_type = 'waste' and c.created_at >= p_from and c.created_at < p_to)$o$,
  $n$c.child_type = 'waste' and private.report_day_in(o.operation_date, p_from, p_to))$n$);
select private.tmp_edit('public.analytics_range_totals(timestamptz,timestamptz)',
  $o$o.completed_at >= p_from and o.completed_at < p_to)$o$,
  $n$private.report_day_in(o.operation_date, p_from, p_to))$n$, 2);
select private.tmp_edit('public.analytics_range_totals(timestamptz,timestamptz)',
  $o$s.output_type = 'waste' and s.created_at >= p_from and s.created_at < p_to)$o$,
  $n$s.output_type = 'waste' and private.report_day_in(o.operation_date, p_from, p_to))$n$);
select private.tmp_edit('public.analytics_range_totals(timestamptz,timestamptz)',
  $o$and b.created_at >= p_from and b.created_at < p_to$o$,
  $n$and private.report_day_in(b.bundle_day, p_from, p_to)$n$, 2);
select private.tmp_edit('public.analytics_range_totals(timestamptz,timestamptz)',
  $o$(b.created_at at time zone 'Asia/Karachi')::date as day$o$, $n$b.bundle_day as day$n$);

drop function private.tmp_edit(regprocedure, text, text, integer);

commit;
