-- PROP-036 · ANL-003 · Daily production report, Excel (docs/42 FR-ANL-014, 015, 017).
--  * public.analytics_daily_report(p_day date) returns jsonb: every production entry of one factory day (Asia/Karachi),
--    per process, with the name of the app user who saved it and, for pipe making, the machine's operators (from
--    pipe_machine_operator_log) and scrap. The app builds the .xlsx from it. Read only: no table, grant or policy change.
--  * Refuses (42501) without analytics.export (Admin passes), like analytics_export_check(): the file leaves the app.
--  * Opening stock and deleted rows are left out; bundles carry their corrected values. Waste per FR-ANL-017: big
--    slitting waste children, rolling_runs.waste_kg, small slitting waste outputs, pipe_runs.waste_weight_kg of the
--    processes completed that day (counted once, as Home and Yield).
begin;

create function public.analytics_daily_report(p_day date)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_from timestamptz := (p_day::timestamp) at time zone 'Asia/Karachi';
  v_to timestamptz := ((p_day + 1)::timestamp) at time zone 'Asia/Karachi';
begin
  if not private.require_access('analytics.export') then perform private.raise_no_access(); end if;
  if p_day is null then raise exception 'Pick a day' using errcode = '22023'; end if;

  return jsonb_build_object(
    'day', p_day,
    'receiving', coalesce((
      select jsonb_agg(jsonb_build_object('at', d.created_at, 'code', p.coil_code, 'width_mm', p.width_mm,
        'thickness_mm', p.thickness_mm, 'kg', p.original_weight_kg, 'by', private.analytics_name(d.created_by)) order by d.created_at)
      from public.receiving_drafts d join public.parent_coils p on p.source_receiving_draft_id = d.id
      where d.entry_date = p_day and d.deleted_at is null and not p.is_deleted and not coalesce(p.is_opening, false)), '[]'::jsonb),
    'big_slitting', coalesce((
      select jsonb_agg(jsonb_build_object('at', c.created_at, 'parent', p.coil_code, 'parent_kg', p.original_weight_kg,
        'child', c.child_code, 'type', c.child_type, 'width_mm', c.width_mm, 'kg', c.weight_kg, 'by', private.analytics_name(c.created_by))
        order by c.created_at, c.child_code)
      from public.big_slitting_children c
      join public.big_slitting_operations o on o.id = c.operation_id
      join public.parent_coils p on p.id = o.parent_coil_id
      where c.created_at >= v_from and c.created_at < v_to and not c.is_deleted and not coalesce(c.is_opening, false)), '[]'::jsonb),
    'washing', coalesce((
      select jsonb_agg(jsonb_build_object('start', r.started_at, 'end', w.out_at, 'code', c.child_code, 'kg_in', w.weight_before_kg,
        'kg_out', w.weight_after_kg, 'by', private.analytics_name(coalesce(w.weighed_by, r.started_by))) order by w.out_at, c.child_code)
      from public.washing_run_coils w
      join public.washing_runs r on r.id = w.run_id
      join public.big_slitting_children c on c.id = w.child_id
      where w.out_at >= v_from and w.out_at < v_to and w.weight_after_kg is not null and not coalesce(r.is_opening, false)), '[]'::jsonb),
    'rolling', coalesce((
      select jsonb_agg(jsonb_build_object('start', r.started_at, 'end', r.finished_at, 'code', c.child_code,
        'thickness_in_mm', r.thickness_in_mm, 'thickness_out_mm', r.actual_thickness_mm, 'kg_in', r.weight_in_kg,
        'kg_out', coalesce(r.weight_out_kg, r.weight_in_kg), 'waste_kg', coalesce(r.waste_kg, 0),
        'by', private.analytics_name(coalesce(r.finished_by, r.started_by))) order by r.finished_at, c.child_code)
      from public.rolling_runs r join public.big_slitting_children c on c.id = r.child_id
      where r.status = 'finished' and r.finished_at >= v_from and r.finished_at < v_to and not coalesce(r.is_opening, false)), '[]'::jsonb),
    'small_slitting', coalesce((
      select jsonb_agg(jsonb_build_object('at', s.created_at, 'operation', o.id, 'coil', c.child_code, 'type', s.output_type,
        'width_mm', s.width_mm, 'kg', s.weight_kg, 'by', private.analytics_name(s.created_by)) order by s.created_at, o.id, s.code)
      from public.small_slitting_outputs s
      join public.small_slitting_operations o on o.id = s.operation_id
      join public.big_slitting_children c on c.id = o.child_id
      where s.created_at >= v_from and s.created_at < v_to and not coalesce(s.is_deleted, false) and not coalesce(s.is_opening, false)), '[]'::jsonb),
    'pipe_bundles', coalesce((
      select jsonb_agg(jsonb_build_object('at', b.created_at, 'machine_id', r.machine_id, 'machine', m.name,
        'size', coalesce(b.mold_code, r.mold_code), 'gauge', coalesce(b.gauge_name, r.gauge_name), 'pipes', b.pipes_qty, 'kg', b.weight_kg,
        'min_kg', coalesce(b.std_weight_min_kg, r.std_weight_min_kg), 'max_kg', coalesce(b.std_weight_max_kg, r.std_weight_max_kg),
        'by', private.analytics_name(b.created_by)) order by m.name, b.created_at)
      from public.pipe_bundles b
      join public.pipe_runs r on r.id = b.run_id
      join public.pipe_machines m on m.id = r.machine_id
      where b.created_at >= v_from and b.created_at < v_to and not coalesce(b.is_deleted, false) and not coalesce(b.is_opening, false)), '[]'::jsonb),
    'pipe_machines', coalesce((
      select jsonb_agg(jsonb_build_object('machine_id', m.id, 'machine', m.name,
        'scrap_kg', (select coalesce(sum(r.waste_weight_kg), 0) from public.pipe_runs r
          where r.machine_id = m.id and r.status = 'finished' and r.finished_at >= v_from and r.finished_at < v_to),
        'operators', (select string_agg(private.analytics_name(o.user_id), ', ' order by private.analytics_name(o.user_id))
          from (select distinct l.user_id from public.pipe_machine_operator_log l
                where l.to_machine_id = m.id and l.at < v_to
                  and not exists (select 1 from public.pipe_machine_operator_log x
                    where x.user_id = l.user_id and x.from_machine_id = m.id and x.at >= l.at and x.at < v_from)) o))
        order by m.name)
      from public.pipe_machines m
      where exists (select 1 from public.pipe_runs r where r.machine_id = m.id and (
        (r.status = 'finished' and r.finished_at >= v_from and r.finished_at < v_to)
        or exists (select 1 from public.pipe_bundles b where b.run_id = r.id and b.created_at >= v_from and b.created_at < v_to
          and not coalesce(b.is_deleted, false) and not coalesce(b.is_opening, false))))), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.analytics_daily_report(date) from public, anon;
grant execute on function public.analytics_daily_report(date) to authenticated;

-- "First Last" of an app user, or null. Private: only the report above uses it.
create function private.analytics_name(p_user_id uuid)
returns text language sql stable security definer set search_path=''
as $$
  select nullif(btrim(concat_ws(' ', a.first_name, a.last_name)), '') from public.app_users a where a.user_id = p_user_id
$$;
revoke all on function private.analytics_name(uuid) from public, anon, authenticated;

commit;
