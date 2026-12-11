-- ANL-007 (PROP-048, DEC-074; docs/42 FR-ANL-019–024): Production report, period wise and date wise.
--  * public.analytics_production_days(p_from date, p_to date) returns jsonb: per factory day (Asia/Karachi) and per
--    process, and for the whole range, what each process made: entries, count in, count out, kg in, kg out, waste kg
--    and (pipe making) bundles. Both ends of the range are included. A function returns one value, so a 12-month range
--    is never cut at the API's 1000 rows (L-41). Needs analytics.view. Read only: no table, grant or policy change.
--    The rules are the daily Excel's (FR-ANL-014, 017) and the dashboard tiles' (ANL-006):
--      receiving       coils received (by received date): count out, kg out; no kg in, no waste
--      big_slitting    children saved that day: parents in, coil children out, kg in = all children, waste = waste children
--      washing         coils weighed out that day: kg before → kg after; no waste
--      rolling         coils finished that day: kg in (or the washed weight) → kg out (or in); waste = waste_kg
--      small_slitting  outputs saved that day: coils in, strips out, kg in = the coil's weight in (once, on the day of its
--                      first output), waste = waste outputs (tolerance waste included)
--      pipe_making     bundles saved that day: pipes, bundles, kg; scrap = waste_weight_kg of the processes finished that
--                      day; kg in = bundle kg + scrap
--    Deleted entries and opening stock are left out; corrections are not entries (bundles carry their corrected values;
--    receiving corrections only move stock).
--  * public.analytics_daily_report(p_day date, p_to date default null) replaces analytics_daily_report(date), same body:
--    with p_to it covers the days p_day–p_to (the Period Excel, FR-ANL-023). Apps before the OTA call it with p_day only,
--    which the default keeps working (L-42). Still needs analytics.export.
begin;

create function public.analytics_production_days(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  if not private.require_access('analytics.view') then perform private.raise_no_access(); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'Pick a range' using errcode = '22023';
  end if;
  v_from := (p_from::timestamp) at time zone 'Asia/Karachi';
  v_to := ((p_to + 1)::timestamp) at time zone 'Asia/Karachi';

  return (
    with ev(day, process, entry_key, in_key, out_n, kg_in, kg_out, waste, bundles) as (
      select d.entry_date, 'receiving', p.id, null::uuid, 1::numeric, null::numeric, p.original_weight_kg, null::numeric, 0
      from public.receiving_drafts d join public.parent_coils p on p.source_receiving_draft_id = d.id
      where d.entry_date between p_from and p_to and d.deleted_at is null and not p.is_deleted and not coalesce(p.is_opening, false)
      union all
      select (c.created_at at time zone 'Asia/Karachi')::date, 'big_slitting', o.parent_coil_id, o.parent_coil_id,
        case when c.child_type = 'coil' then 1 else 0 end, c.weight_kg,
        case when c.child_type = 'coil' then c.weight_kg else 0 end, case when c.child_type = 'waste' then c.weight_kg else 0 end, 0
      from public.big_slitting_children c join public.big_slitting_operations o on o.id = c.operation_id
      where c.created_at >= v_from and c.created_at < v_to and not c.is_deleted and not o.is_deleted and not coalesce(c.is_opening, false)
      union all
      select (wc.out_at at time zone 'Asia/Karachi')::date, 'washing', wc.id, wc.id, 1, wc.weight_before_kg, wc.weight_after_kg, null, 0
      from public.washing_run_coils wc join public.washing_runs w on w.id = wc.run_id
      where wc.out_at >= v_from and wc.out_at < v_to and wc.weight_after_kg is not null
        and not wc.is_deleted and not w.is_deleted and not coalesce(w.is_opening, false)
      union all
      select (r.finished_at at time zone 'Asia/Karachi')::date, 'rolling', r.id, r.id, 1, r.kg_in, coalesce(r.weight_out_kg, r.kg_in),
        coalesce(r.waste_kg, 0), 0
      from (select rr.id, rr.finished_at, rr.weight_out_kg, rr.waste_kg,
              coalesce(rr.weight_in_kg, (select wc.weight_after_kg from public.washing_run_coils wc
                where wc.child_id = rr.child_id and not wc.is_deleted order by wc.out_at desc nulls last limit 1), 0) as kg_in
            from public.rolling_runs rr
            where rr.status = 'finished' and rr.finished_at >= v_from and rr.finished_at < v_to
              and not rr.is_deleted and not coalesce(rr.is_opening, false)) r
      union all
      select (s.created_at at time zone 'Asia/Karachi')::date, 'small_slitting', o.id, o.id,
        case when s.output_type = 'strip' then 1 else 0 end,
        case when row_number() over (partition by o.id order by s.created_at, s.id) = 1 then o.weight_in_kg else 0 end,
        case when s.output_type = 'strip' then s.weight_kg else 0 end, case when s.output_type = 'waste' then s.weight_kg else 0 end, 0
      from public.small_slitting_outputs s join public.small_slitting_operations o on o.id = s.operation_id
      where s.created_at >= v_from and s.created_at < v_to and not s.is_deleted and not o.is_deleted and not coalesce(s.is_opening, false)
      union all
      select (b.created_at at time zone 'Asia/Karachi')::date, 'pipe_making', b.id, null, b.pipes_qty, b.weight_kg, b.weight_kg, 0, 1
      from public.pipe_bundles b
      where b.created_at >= v_from and b.created_at < v_to and not b.is_deleted and not b.is_opening
      union all
      select (r.finished_at at time zone 'Asia/Karachi')::date, 'pipe_making', null, null, 0, r.waste_weight_kg, 0, r.waste_weight_kg, 0
      from public.pipe_runs r
      where r.status = 'finished' and r.finished_at >= v_from and r.finished_at < v_to and coalesce(r.waste_weight_kg, 0) <> 0
    ),
    sums as (
      select grouping(day) = 1 as whole, day, process, count(distinct entry_key) as entries, count(distinct in_key) as in_count,
        sum(out_n) as out_count, sum(kg_in) as kg_in, coalesce(sum(kg_out), 0) as kg_out, sum(waste) as waste_kg, sum(bundles) as bundles
      from ev group by grouping sets ((day, process), (process))
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'days', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'process', process, 'entries', entries, 'in_count', in_count,
          'out_count', out_count, 'kg_in', kg_in, 'kg_out', kg_out, 'waste_kg', waste_kg, 'bundles', bundles) order by day desc, process)
        from sums where not whole), '[]'::jsonb),
      'totals', coalesce((select jsonb_agg(jsonb_build_object('process', process, 'entries', entries, 'in_count', in_count,
          'out_count', out_count, 'kg_in', kg_in, 'kg_out', kg_out, 'waste_kg', waste_kg, 'bundles', bundles) order by process)
        from sums where whole), '[]'::jsonb))
  );
end;
$$;

revoke all on function public.analytics_production_days(date, date) from public, anon;
grant execute on function public.analytics_production_days(date, date) to authenticated;

-- The daily report gets an optional last day. The old one-argument function is dropped first, or a call with p_day only
-- would match both. Each patch must match exactly once.
create function private.tmp_period_report() returns void language plpgsql set search_path=''
as $$
declare
  v_def text := pg_get_functiondef('public.analytics_daily_report(date)'::regprocedure);
  v_patch text[][] := array[
    array['analytics_daily_report\(p_day date\)', 'analytics_daily_report(p_day date, p_to date DEFAULT NULL::date)'],
    array['\(\(p_day \+ 1\)::timestamp\)', '((coalesce(p_to, p_day) + 1)::timestamp)'],
    array['if p_day is null then raise exception ''Pick a day'' using errcode = ''22023''; end if;',
      'if p_day is null then raise exception ''Pick a day'' using errcode = ''22023''; end if;
  if p_to is not null and (p_to < p_day or p_to - p_day > 400) then raise exception ''Pick a range'' using errcode = ''22023''; end if;'],
    array['''day'', p_day,', '''day'', p_day, ''to'', coalesce(p_to, p_day),'],
    array['where d\.entry_date = p_day and', 'where d.entry_date between p_day and coalesce(p_to, p_day) and']];
  v_count integer;
begin
  for i in 1 .. array_length(v_patch, 1) loop
    select count(*) into v_count from regexp_matches(v_def, v_patch[i][1], 'g');
    if v_count <> 1 then raise exception 'Patch % of analytics_daily_report: expected 1 match, found %', i, v_count; end if;
    v_def := regexp_replace(v_def, v_patch[i][1], v_patch[i][2]);
  end loop;
  drop function public.analytics_daily_report(date);
  execute v_def;
end;
$$;
select private.tmp_period_report();
drop function private.tmp_period_report();

revoke all on function public.analytics_daily_report(date, date) from public, anon;
grant execute on function public.analytics_daily_report(date, date) to authenticated;

commit;
