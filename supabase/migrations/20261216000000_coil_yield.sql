-- ANL-011 (PROP-064, DEC-086; docs/42 FR-ANL-040-043): Coil yield, each HR coil from receipt to pipe.
-- Owner 13 Dec 2026: "Yield report: kg in vs kg out at each step and the waste for every coil." Approved 13 Dec ("approve").
--  * public.analytics_coil_yield(p_from date, p_to date) returns jsonb: every HR coil (parent_coils with a receiving entry,
--    not opening stock, not deleted) received in the range (receiving_drafts.entry_date, both ends included, FR-ANL-031),
--    traced over the existing genealogy as far as it has gone: big slitting children -> washing -> cold rolling -> small
--    slitting strips -> pipe_run_strips -> pipe_bundle_allocations. A function returns one value, so no 1000-row cap (L-41).
--  * It adds up exactly (FR-ANL-043, Y4): each step's kg in is the kg out of the step before for the coils that went on,
--    so received = pipes + still in process + lost, and lost = the sum over the steps of (in - out) = waste + difference.
--      big_slitting   in = received (a Not finished pre-25 Nov operation: the children saved so far, the rest still in the
--                     HR coil); out = slit coils; waste = waste children (tolerance waste included)
--      washing        slit coils weighed out of washing: in = slit coil kg, out = latest weight after washing; no waste
--      cold_rolling   rolled coils: in = weight after washing, out = weight out; waste = rolling_runs.waste_kg
--      small_slitting small slit coils: in = weight after rolling, out = strips; waste = waste outputs
--      pipe_making    strip kg used so far (weight - weight left); out = the coil's share of each bundle; waste = scrap
--                     (pipe_run_strips.waste_kg). A bundle made from strips of more than one coil is split by its
--                     allocation kg (Y3), pipes and kg rounded per bundle and coil (whole pipes, 3 decimals). The bundle's
--                     current weight is used, so bundle corrections count as in Yield and waste.
--    Still in process, by stage: hr (not slit), slit (waiting to wash), washing (in the tank), washed (waiting to roll),
--    rolling (on the mill), rolled (waiting to small slit), strips (ready for pipe making), on_machine (per machine).
--  * Deleted entries are left out everywhere, as in every report (FR-ANL-022): the stock is back one step.
--  * opening_items: opening stock items not deleted; they have no HR coil, so they are not traced (FR-ANL-041 note).
--  * Needs analytics.view. Read only (stable): no table, grant or policy change.
-- Version 20261216000000 (placeholder; final number from the lead at merge, L-55).
begin;

create function public.analytics_coil_yield(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('analytics.view') then perform private.raise_no_access(); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'Pick a range' using errcode = '22023';
  end if;

  return (
    with coil as (
      select p.id, p.coil_code, p.thickness_mm, p.width_mm, p.original_weight_kg as kg, d.entry_date
      from public.receiving_drafts d join public.parent_coils p on p.source_receiving_draft_id = d.id
      where d.entry_date between p_from and p_to and d.deleted_at is null and not p.is_deleted and not coalesce(p.is_opening, false)
    ),
    op as (
      select c.id as coil_id, o.id as op_id, o.status
      from coil c join public.big_slitting_operations o on o.parent_coil_id = c.id and not o.is_deleted
    ),
    kid as (
      select op.coil_id, k.id, k.child_type, k.weight_kg
      from op join public.big_slitting_children k on k.operation_id = op.op_id and not k.is_deleted
    ),
    coil_fig as (
      select c.*, op.op_id,
        coalesce(k.coil_kg, 0) as bs_out, coalesce(k.waste_kg, 0) as bs_waste, coalesce(k.n, 0) as slit_n,
        case when op.op_id is null then 0 when op.status = 'completed' then c.kg else coalesce(k.all_kg, 0) end as bs_in
      from coil c
      left join op on op.coil_id = c.id
      left join (select coil_id, sum(weight_kg) filter (where child_type = 'coil') as coil_kg,
                   sum(weight_kg) filter (where child_type = 'waste') as waste_kg, sum(weight_kg) as all_kg,
                   count(*) filter (where child_type = 'coil') as n
                 from kid group by coil_id) k on k.coil_id = c.id
    ),
    child as (
      select k.coil_id, k.id, k.weight_kg as kg, w.weight_after_kg as washed_kg, r.status as roll_status,
        r.weight_out_kg, r.waste_kg as roll_waste, ss.id as ss_id,
        exists (select 1 from public.washing_run_coils wc join public.washing_runs wr on wr.id = wc.run_id
          where wc.child_id = k.id and wc.out_at is null and not wc.is_deleted and not wr.is_deleted) as in_tank
      from kid k
      left join lateral (select wc.weight_after_kg from public.washing_run_coils wc join public.washing_runs wr on wr.id = wc.run_id
          where wc.child_id = k.id and wc.out_at is not null and not wc.is_deleted and not wr.is_deleted
          order by wc.out_at desc, wc.weighed_at desc limit 1) w on true
      left join public.rolling_runs r on r.child_id = k.id and not r.is_deleted
      left join public.small_slitting_operations ss on ss.child_id = k.id and not ss.is_deleted
      where k.child_type = 'coil'
    ),
    child_state as (
      select ch.*,
        case when ch.ss_id is not null then 'small' when ch.roll_status = 'finished' then 'rolled'
          when ch.roll_status = 'rolling' then 'rolling' when ch.in_tank then 'washing'
          when ch.washed_kg is not null then 'washed' else 'slit' end as state,
        coalesce(ch.washed_kg, ch.kg) as wk,
        coalesce(ch.weight_out_kg, ch.washed_kg, ch.kg) as rk
      from child ch
    ),
    child_fig as (
      select cs.coil_id, cs.state, cs.ss_id,
        case when cs.state in ('slit', 'washing') then 0 else cs.kg end as wash_in,
        case when cs.state in ('slit', 'washing') then 0 else cs.wk end as wash_out,
        case when cs.state in ('rolled', 'small') then cs.wk else 0 end as roll_in,
        case when cs.state in ('rolled', 'small') then cs.rk else 0 end as roll_out,
        case when cs.state in ('rolled', 'small') then coalesce(cs.roll_waste, 0) else 0 end as roll_waste,
        case when cs.state = 'small' then cs.rk else 0 end as ss_in,
        case cs.state when 'slit' then cs.kg when 'washing' then cs.kg when 'washed' then cs.wk when 'rolling' then cs.wk
          when 'rolled' then cs.rk else 0 end as hold_kg
      from child_state cs
    ),
    output as (
      select cf.coil_id, s.id, s.output_type, s.weight_kg, s.remaining_kg, s.status
      from child_fig cf join public.small_slitting_outputs s on s.operation_id = cf.ss_id and not s.is_deleted
    ),
    strip as (
      select o.coil_id, o.id, o.weight_kg, o.remaining_kg, o.status,
        coalesce((select sum(rs.waste_kg) from public.pipe_run_strips rs where rs.strip_id = o.id and rs.removed_at is null), 0) as scrap,
        case when o.status = 'in_process' then coalesce(
          (select m.name from public.pipe_run_strips rs join public.pipe_runs r on r.id = rs.run_id join public.pipe_machines m on m.id = r.machine_id
            where rs.strip_id = o.id and rs.closed_at is null and rs.removed_at is null order by rs.loaded_at desc limit 1),
          (select m.name from public.pipe_machine_carryover co join public.pipe_machines m on m.id = co.machine_id
            where co.strip_id = o.id and co.picked_up_at is null order by co.created_at desc limit 1)) end as machine
      from output o where o.output_type = 'strip'
    ),
    share as (
      select st.coil_id, a.bundle_id, sum(a.kg) as kg
      from strip st join public.pipe_run_strips rs on rs.strip_id = st.id join public.pipe_bundle_allocations a on a.run_strip_id = rs.id
      group by st.coil_id, a.bundle_id
    ),
    pipe as (
      select sh.coil_id, coalesce(b.mold_code, r.mold_code) as mold_code, coalesce(b.gauge_name, r.gauge_name) as gauge_name,
        round(b.pipes_qty * sh.kg / t.kg) as pipes, round(b.weight_kg * sh.kg / t.kg, 3) as kg
      from share sh
      join public.pipe_bundles b on b.id = sh.bundle_id and not b.is_deleted
      left join public.pipe_runs r on r.id = b.run_id
      cross join lateral (select sum(a.kg) as kg from public.pipe_bundle_allocations a where a.bundle_id = b.id) t
    ),
    hold as (
      select cf.id as coil_id, 'hr' as stage, null::text as machine, 1::bigint as n, cf.kg - cf.bs_in as kg
      from coil_fig cf where cf.kg - cf.bs_in <> 0
      union all
      select coil_id, state, null, count(*), sum(hold_kg) from child_fig where state <> 'small' group by coil_id, state
      union all
      select coil_id, case when status = 'in_process' then 'on_machine' else 'strips' end, machine, count(*), sum(remaining_kg)
      from strip where remaining_kg > 0 group by coil_id, 2, machine
    )
    select jsonb_build_object(
      'opening_items', (select count(*) from public.opening_stock_items i where i.deleted_at is null),
      'coils', coalesce(jsonb_agg(jsonb_build_object(
        'id', cf.id, 'code', cf.coil_code, 'thickness_mm', cf.thickness_mm, 'width_mm', cf.width_mm,
        'received_on', cf.entry_date, 'received_kg', cf.kg, 'started', cf.op_id is not null,
        'slit_coils', cf.slit_n, 'strips', (select count(*) from strip st where st.coil_id = cf.id),
        'steps', jsonb_build_array(
          jsonb_build_object('step', 'big_slitting', 'in_kg', cf.bs_in, 'out_kg', cf.bs_out, 'waste_kg', cf.bs_waste),
          (select jsonb_build_object('step', 'washing', 'in_kg', coalesce(sum(x.wash_in), 0), 'out_kg', coalesce(sum(x.wash_out), 0),
              'waste_kg', null) from child_fig x where x.coil_id = cf.id),
          (select jsonb_build_object('step', 'cold_rolling', 'in_kg', coalesce(sum(x.roll_in), 0), 'out_kg', coalesce(sum(x.roll_out), 0),
              'waste_kg', coalesce(sum(x.roll_waste), 0)) from child_fig x where x.coil_id = cf.id),
          jsonb_build_object('step', 'small_slitting',
            'in_kg', (select coalesce(sum(x.ss_in), 0) from child_fig x where x.coil_id = cf.id),
            'out_kg', (select coalesce(sum(o.weight_kg), 0) from output o where o.coil_id = cf.id and o.output_type = 'strip'),
            'waste_kg', (select coalesce(sum(o.weight_kg), 0) from output o where o.coil_id = cf.id and o.output_type = 'waste')),
          jsonb_build_object('step', 'pipe_making',
            'in_kg', (select coalesce(sum(st.weight_kg - st.remaining_kg), 0) from strip st where st.coil_id = cf.id),
            'out_kg', (select coalesce(sum(pp.kg), 0) from pipe pp where pp.coil_id = cf.id),
            'waste_kg', (select coalesce(sum(st.scrap), 0) from strip st where st.coil_id = cf.id))),
        'pipes', (select coalesce(jsonb_agg(jsonb_build_object('mold_code', g.mold_code, 'gauge_name', g.gauge_name,
              'pipes', g.pipes, 'kg', g.kg) order by g.kg desc, g.mold_code, g.gauge_name), '[]'::jsonb)
          from (select pp.mold_code, pp.gauge_name, sum(pp.pipes) as pipes, sum(pp.kg) as kg
                from pipe pp where pp.coil_id = cf.id group by pp.mold_code, pp.gauge_name) g),
        'in_process', (select coalesce(jsonb_agg(jsonb_build_object('stage', h.stage, 'machine', h.machine, 'count', h.n, 'kg', h.kg)
              order by array_position(array['hr','slit','washing','washed','rolling','rolled','strips','on_machine'], h.stage), h.machine), '[]'::jsonb)
          from hold h where h.coil_id = cf.id)
      ) order by cf.entry_date, cf.coil_code), '[]'::jsonb))
    from coil_fig cf
  );
end;
$$;

revoke all on function public.analytics_coil_yield(date, date) from public, anon;
grant execute on function public.analytics_coil_yield(date, date) to authenticated;

commit;
