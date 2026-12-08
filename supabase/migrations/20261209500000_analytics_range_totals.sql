-- ANL-006 (PROP-043, DEC-069; docs/42 FR-ANL-012, 013, 016, 017, 018): Analytics range totals summed on the server.
--  * public.analytics_range_totals(p_from timestamptz, p_to timestamptz) returns jsonb: the figures the dashboard tiles,
--    Yield and waste, Machine use and the pipes chart need for one range [p_from, p_to). The app used to sum unpaged
--    process lists, which the API cuts at 1000 rows with no error (L-41); a function returns one value, so no cap.
--  * The rules are the ones the app used (FR-ANL-012, 017), over the rows the process screens can see (deleted rows
--    left out as their select policies do):
--      yields: big_slitting  operations completed in the range: parent weight → coil children; waste = waste children
--                            saved in the range (tolerance waste included)
--              washing       coils weighed out in the range: weight before → after; no waste record
--              cold_rolling  coils finished in the range: weight in (or the washed weight) → weight out (or in);
--                            waste = their waste_kg; count = the coils (the Cold rolling tile)
--              small_slitting operations completed in the range: weight in → strips; waste = waste outputs saved in
--                            the range (tolerance waste included)
--              pipe_making   processes finished in the range: strip kg used + waste → bundle kg; waste = waste_weight_kg
--      pipes:        bundles saved in the range (opening stock left out): pipes and kg
--      pipes_by_day: the same bundles' pipes per factory day (Asia/Karachi), for the per-day chart
--      machines:     seconds each pipe making machine ran in the range (start to end, or now), clipped to the range and now
--  * Needs analytics.view (the Analytics tab). Read only: no table, grant or policy change.

create function public.analytics_range_totals(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_to timestamptz := least(p_to, now());
begin
  if not private.require_access('analytics.view') then perform private.raise_no_access(); end if;
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'Pick a range' using errcode = '22023'; end if;

  return jsonb_build_object(
    'yields', jsonb_build_array(
      jsonb_build_object('process', 'big_slitting',
        'in_kg', (select coalesce(sum(p.original_weight_kg), 0)
          from public.big_slitting_operations o join public.parent_coils p on p.id = o.parent_coil_id
          where not o.is_deleted and o.status = 'completed' and o.completed_at >= p_from and o.completed_at < p_to),
        'out_kg', (select coalesce(sum(c.weight_kg), 0)
          from public.big_slitting_operations o join public.big_slitting_children c on c.operation_id = o.id
          where not o.is_deleted and not c.is_deleted and c.child_type = 'coil'
            and o.status = 'completed' and o.completed_at >= p_from and o.completed_at < p_to),
        'waste_kg', (select coalesce(sum(c.weight_kg), 0)
          from public.big_slitting_operations o join public.big_slitting_children c on c.operation_id = o.id
          where not o.is_deleted and not c.is_deleted and c.child_type = 'waste' and c.created_at >= p_from and c.created_at < p_to)),
      (select jsonb_build_object('process', 'washing',
          'in_kg', coalesce(sum(wc.weight_before_kg), 0), 'out_kg', coalesce(sum(wc.weight_after_kg), 0), 'waste_kg', null)
        from public.washing_run_coils wc join public.washing_runs w on w.id = wc.run_id
        where not w.is_deleted and not wc.is_deleted and wc.weight_after_kg is not null and wc.out_at >= p_from and wc.out_at < p_to),
      (select jsonb_build_object('process', 'cold_rolling',
          'in_kg', coalesce(sum(r.kg_in), 0), 'out_kg', coalesce(sum(coalesce(r.weight_out_kg, r.kg_in)), 0),
          'waste_kg', coalesce(sum(r.waste_kg), 0), 'count', count(*))
        from (select rr.weight_out_kg, rr.waste_kg,
                coalesce(rr.weight_in_kg, (select wc.weight_after_kg from public.washing_run_coils wc
                  where wc.child_id = rr.child_id and not wc.is_deleted order by wc.out_at desc nulls last limit 1), 0) as kg_in
              from public.rolling_runs rr
              where not rr.is_deleted and rr.status = 'finished' and rr.finished_at >= p_from and rr.finished_at < p_to) r),
      jsonb_build_object('process', 'small_slitting',
        'in_kg', (select coalesce(sum(o.weight_in_kg), 0) from public.small_slitting_operations o
          where not o.is_deleted and o.completed_at >= p_from and o.completed_at < p_to),
        'out_kg', (select coalesce(sum(s.weight_kg), 0)
          from public.small_slitting_operations o join public.small_slitting_outputs s on s.operation_id = o.id
          where not o.is_deleted and not s.is_deleted and s.output_type = 'strip' and o.completed_at >= p_from and o.completed_at < p_to),
        'waste_kg', (select coalesce(sum(s.weight_kg), 0)
          from public.small_slitting_operations o join public.small_slitting_outputs s on s.operation_id = o.id
          where not o.is_deleted and not s.is_deleted and s.output_type = 'waste' and s.created_at >= p_from and s.created_at < p_to)),
      jsonb_build_object('process', 'pipe_making',
        'in_kg', (select coalesce(sum(st.used_kg + st.waste_kg), 0)
          from public.pipe_runs r join public.pipe_run_strips st on st.run_id = r.id
          where r.status = 'finished' and r.finished_at >= p_from and r.finished_at < p_to),
        'out_kg', (select coalesce(sum(b.weight_kg), 0)
          from public.pipe_runs r join public.pipe_bundles b on b.run_id = r.id
          where not b.is_deleted and r.status = 'finished' and r.finished_at >= p_from and r.finished_at < p_to),
        'waste_kg', (select coalesce(sum(r.waste_weight_kg), 0) from public.pipe_runs r
          where r.status = 'finished' and r.finished_at >= p_from and r.finished_at < p_to))),
    'pipes', (select jsonb_build_object('count', coalesce(sum(b.pipes_qty), 0), 'kg', coalesce(sum(b.weight_kg), 0))
      from public.pipe_bundles b
      where not b.is_deleted and not b.is_opening and b.created_at >= p_from and b.created_at < p_to),
    'pipes_by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'pipes', d.pipes) order by d.day), '[]'::jsonb)
      from (select (b.created_at at time zone 'Asia/Karachi')::date as day, sum(b.pipes_qty) as pipes
            from public.pipe_bundles b
            where not b.is_deleted and not b.is_opening and b.created_at >= p_from and b.created_at < p_to
            group by 1) d),
    'machines', (select coalesce(jsonb_agg(jsonb_build_object('machine_id', m.machine_id, 'seconds', m.seconds)), '[]'::jsonb)
      from (select r.machine_id,
              sum(greatest(0, extract(epoch from least(coalesce(r.finished_at, v_to), v_to) - greatest(r.started_at, p_from)))) as seconds
            from public.pipe_runs r
            where r.status in ('in_process', 'finished') and r.started_at is not null
              and r.started_at < v_to and (r.finished_at is null or r.finished_at > p_from)
            group by r.machine_id) m));
end;
$$;

revoke all on function public.analytics_range_totals(timestamptz, timestamptz) from public, anon;
grant execute on function public.analytics_range_totals(timestamptz, timestamptz) to authenticated;
