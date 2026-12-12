begin;

-- ANL-008 (PROP-055, DEC-077; docs/42 FR-ANL-025-030, 033-035). Owner, 11 Dec 2026: "future inventory ... how many and
-- which sizes of pipes can be made by current strips inventory, by dividing strip size by corresponding pipe length
-- weight"; 12 Dec: Sales gets an Inventory icon with Live and Future. Two read-only functions, no table, grant on a
-- table, or policy change. Both answer everyone with the Analytics view or the Sales Orders view (FR-ANL-030, 033).

-- 1. Future inventory (FR-ANL-026-029). The strips used (FR-ANL-027):
--    * ready strips: small_slitting_outputs strips that are available (not on a machine), with their remaining_kg;
--    * strips on machines: strips of a waiting or running process (kg loaded − in bundles − waste), and strips still
--      loaded after their process ended (pipe_machine_carryover not picked up). Nothing left = not counted.
--    A ready strip fits every active mold whose strip width equals its width, with the active gauge of that mold whose
--    thickness range holds it. A strip on a machine fits only the mold and gauge set on that machine. Pipes per fit =
--    floor(kg ÷ the gauge's standard weight per pipe); left over = kg − pipes × weight. A strip with no fit gets one
--    reason: no_size (no active mold for the width, or the machine has none), no_gauge, or no_weight.
--    Returns {strips: [{id, code, thickness_mm, width_mm, kg, machine, fits: [{mold_id, gauge_id, pipes, left_kg}],
--    reason, mold_id, gauge_id}], molds: [...], gauges: [...]}; the app groups by size and gauge.
create function public.analytics_future_inventory()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not (private.require_access('analytics.view') or private.require_access('sales_orders.list')) then
    perform private.raise_no_access();
  end if;
  return (
    with stock_strips as (
      -- Ready strips.
      select o.id, o.code, o.thickness_mm, o.width_mm, o.remaining_kg as kg, null::uuid as machine_id
      from public.small_slitting_outputs o
      where o.output_type = 'strip' and o.status = 'available' and not o.is_deleted and o.remaining_kg > 0
      union all
      -- Strips in a waiting or running process.
      select o.id, o.code, o.thickness_mm, o.width_mm, rs.start_kg - rs.used_kg - rs.waste_kg, r.machine_id
      from public.pipe_runs r
      join public.pipe_run_strips rs on rs.run_id = r.id and rs.removed_at is null and rs.closed_at is null
      join public.small_slitting_outputs o on o.id = rs.strip_id
      where r.status in ('waiting', 'in_process') and rs.start_kg - rs.used_kg - rs.waste_kg > 0
      union all
      -- Strips still loaded after their process ended.
      select o.id, o.code, o.thickness_mm, o.width_mm, c.remaining_kg, c.machine_id
      from public.pipe_machine_carryover c
      join public.small_slitting_outputs o on o.id = c.strip_id
      where c.picked_up_run_id is null
        and not exists(select 1 from public.pipe_runs r join public.pipe_run_strips rs on rs.run_id = r.id
          and rs.removed_at is null and rs.closed_at is null
          where r.machine_id = c.machine_id and r.status in ('waiting', 'in_process') and rs.strip_id = c.strip_id)
    ),
    -- Every candidate mold × gauge per strip: the mold that takes it, and that mold's gauge for its thickness (if any).
    cand as (
      select s.id as strip_id, m.id as mold_id, g.id as gauge_id, g.std_weight_per_pipe_kg as std
      from stock_strips s
      join public.pipe_molds m on s.machine_id is null and m.is_active and m.strip_width_mm = s.width_mm
      left join public.pipe_gauges g on g.mold_id = m.id and g.is_active
        and s.thickness_mm between g.thickness_from_mm and g.thickness_to_mm
      union all
      select s.id, m.id, g.id, g.std_weight_per_pipe_kg
      from stock_strips s
      join public.pipe_machines pm on pm.id = s.machine_id
      join public.pipe_molds m on m.id = pm.mold_id and m.is_active
      left join public.pipe_gauges g on g.id = pm.gauge_id and g.is_active
    ),
    strip as (
      select s.*, pm.name as machine,
        (select coalesce(jsonb_agg(jsonb_build_object('mold_id', c.mold_id, 'gauge_id', c.gauge_id,
            'pipes', floor(s.kg / c.std)::integer, 'left_kg', s.kg - floor(s.kg / c.std) * c.std) order by c.mold_id, c.gauge_id), '[]'::jsonb)
          from cand c where c.strip_id = s.id and c.std is not null) as fits,
        -- Why a strip with no fit can't make a pipe: a gauge with no standard weight, else a mold with no gauge for it.
        (select c.mold_id from cand c where c.strip_id = s.id and c.gauge_id is not null and c.std is null
          order by c.mold_id, c.gauge_id limit 1) as weight_mold,
        (select c.gauge_id from cand c where c.strip_id = s.id and c.gauge_id is not null and c.std is null
          order by c.mold_id, c.gauge_id limit 1) as weight_gauge,
        (select c.mold_id from cand c where c.strip_id = s.id and c.gauge_id is null order by c.mold_id limit 1) as gauge_mold
      from stock_strips s left join public.pipe_machines pm on pm.id = s.machine_id
    )
    select jsonb_build_object(
      'strips', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'code', st.code, 'thickness_mm', st.thickness_mm,
          'width_mm', st.width_mm, 'kg', st.kg, 'machine', st.machine, 'fits', st.fits,
          'reason', case when jsonb_array_length(st.fits) > 0 then null
            when st.weight_gauge is not null then 'no_weight' when st.gauge_mold is not null then 'no_gauge' else 'no_size' end,
          'mold_id', case when jsonb_array_length(st.fits) = 0 then coalesce(st.weight_mold, st.gauge_mold) end,
          'gauge_id', case when jsonb_array_length(st.fits) = 0 then st.weight_gauge end)
        order by st.code, st.machine nulls first) from strip st), '[]'::jsonb),
      'molds', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'code', m.code, 'width_mm', m.width_mm, 'length_mm', m.length_mm,
          'strip_width_mm', m.strip_width_mm) order by m.code) from public.pipe_molds m where m.is_active), '[]'::jsonb),
      'gauges', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'mold_id', g.mold_id, 'name', g.name,
          'from_mm', g.thickness_from_mm, 'to_mm', g.thickness_to_mm, 'std_kg', g.std_weight_per_pipe_kg) order by g.name)
        from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id and m.is_active where g.is_active), '[]'::jsonb))
  );
end;
$$;

-- 2. Sales › Inventory › Live (FR-ANL-034): the pipes in the yard now (Analytics Pipe inventory, FR-ANL-006: bundles with
--    pipes left, their pipes left and that kg), per size × gauge with Free = in stock − active order locks (the same
--    private.size_stock / size_locked that approval uses). Sales users can't read pipe_bundles, so the server lists them.
--    Returns {sizes: [{mold_id, mold_code, mold_width_mm, mold_length_mm, gauge_id, gauge_name, pipes, free, kg,
--    bundles: [{id, code, day, pipes, kg, is_opening}]}]}.
create function public.sales_inventory_live()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not (private.require_access('analytics.view') or private.require_access('sales_orders.list')) then
    perform private.raise_no_access();
  end if;
  return (
    with yard as (
      select b.id, b.bundle_code, b.bundle_day, coalesce(b.is_opening, false) as is_opening,
        coalesce(b.mold_id, r.mold_id) as mold_id, coalesce(b.gauge_id, r.gauge_id) as gauge_id,
        coalesce(b.pipes_left, b.pipes_qty) as pipes,
        case when coalesce(b.pipes_left, b.pipes_qty) < b.pipes_qty then round(b.per_pipe_kg * b.pipes_left, 3) else b.weight_kg end as kg
      from public.pipe_bundles b left join public.pipe_runs r on r.id = b.run_id
      where not b.is_deleted and coalesce(b.pipes_left, b.pipes_qty) > 0
    ),
    size as (
      select y.mold_id, y.gauge_id, sum(y.pipes)::integer as pipes, sum(y.kg) as kg,
        jsonb_agg(jsonb_build_object('id', y.id, 'code', y.bundle_code, 'day', y.bundle_day, 'pipes', y.pipes, 'kg', y.kg,
          'is_opening', y.is_opening) order by y.bundle_day desc nulls last, y.bundle_code desc) as bundles
      from yard y group by y.mold_id, y.gauge_id
    )
    select jsonb_build_object('sizes', coalesce(jsonb_agg(jsonb_build_object('mold_id', s.mold_id, 'mold_code', m.code,
        'mold_width_mm', m.width_mm, 'mold_length_mm', m.length_mm, 'gauge_id', s.gauge_id, 'gauge_name', g.name,
        'pipes', s.pipes, 'free', greatest(0, s.pipes - coalesce(l.locked_pipes, 0)), 'kg', s.kg, 'bundles', s.bundles)
      order by m.code, g.name), '[]'::jsonb))
    from size s
    left join public.pipe_molds m on m.id = s.mold_id
    left join public.pipe_gauges g on g.id = s.gauge_id
    left join private.size_locked() l on l.mold_id = s.mold_id and l.gauge_id = s.gauge_id
  );
end;
$$;

revoke all on function public.analytics_future_inventory(), public.sales_inventory_live() from public, anon;
grant execute on function public.analytics_future_inventory(), public.sales_inventory_live() to authenticated;

commit;
