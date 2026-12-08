-- USR-004 (PROP-044, DEC-070; docs/03 FR-ACS-001 to 008, FR-USR-016): process tables are read by process ticks.
--  * private.read_flags(): the caller's read flags, worked out once per query (policies call it as an initplan,
--    `(select private.read_flags())`): a process name for any tick in it, '<process>+' for its History (or Inventory)
--    tick, the Settings / Analytics keys that read here, 'sales' for any Sales or Dispatch key (the pipe sizes: molds and
--    gauges), and 'admin'. A disabled or unknown user has none.
--  * Any tick reads the process's current records and the items waiting for it from the step before (A1); past records
--    need the '+' flag (A4). Pipe making is read whole with any Pipe making tick. analytics.view reads current stock
--    rows only (A3, DEC-070 note): coils waiting at each stage, available and loaded strips, machines, bundles with pipes
--    left; never history, waste or done records. People's names stay locked (app_users policies unchanged).
--  * public.coil_stage(big_slitting_children): a computed column (PostgREST) with the coil's stage name only, so a
--    process can tell a coil moved on without reading the next process's records (FR-ACS-004, A2).
--  * Policies replaced; no table, column or grant change. Save functions are security definer and unchanged.

-- 1. Flags -------------------------------------------------------------------------------------------------------------
create function private.read_flags()
returns text[] language sql stable security definer set search_path=''
as $$
  with me as (select u.user_id from public.app_users u where u.user_id = auth.uid() and u.is_active),
  adm as (select exists(select 1 from me join public.app_user_roles ur on ur.user_id = me.user_id
    join public.app_roles r on r.id = ur.role_id and r.is_admin) as a),
  keys as (
    select c.key, c.process from public.app_access_catalog c
    where c.is_active and exists(select 1 from me) and ((select a from adm)
      or c.key in (select ra.access_key from me join public.app_user_roles ur on ur.user_id = me.user_id
        join public.app_role_access ra on ra.role_id = ur.role_id)
      or c.key in (select ua.access_key from me join public.app_user_access ua on ua.user_id = me.user_id)))
  select coalesce(array_agg(f), '{}'::text[]) from (
    select distinct k.process as f from keys k
      where k.process in ('receiving','big_slitting','washing','cold_rolling','small_slitting','pipe_making')
    union select k.process || '+' from keys k
      where k.key in ('receiving.history','big_slitting.history','washing.inventory','cold_rolling.inventory','small_slitting.history')
    union select k.key from keys k
      where k.key in ('molds.list','gauges.list','machines.list','operators.assign','opening_stock.list','analytics.view')
    union select 'sales' from keys k
      where k.process in ('sales_orders','approvals','customers','prices','short_orders','dispatch')
    union select 'admin' where exists(select 1 from me) and (select a from adm)) x
$$;

-- 2. Where a slit coil is now: slit (waiting for washing), washing, washed, rolling, rolled, small (small slit). -------
create function private.coil_stage(p_child uuid)
returns text language sql stable security definer set search_path=''
as $$
  select case
    when exists(select 1 from public.small_slitting_operations s where s.child_id = p_child and not s.is_deleted) then 'small'
    when exists(select 1 from public.rolling_runs r where r.child_id = p_child and not r.is_deleted and r.status = 'finished') then 'rolled'
    when exists(select 1 from public.rolling_runs r where r.child_id = p_child and not r.is_deleted) then 'rolling'
    when exists(select 1 from public.washing_run_coils w where w.child_id = p_child and not w.is_deleted and w.out_at is null) then 'washing'
    when exists(select 1 from public.washing_run_coils w where w.child_id = p_child and not w.is_deleted) then 'washed'
    else 'slit' end
$$;

-- The stage name only, as a column of big_slitting_children (null for waste).
create function public.coil_stage(p_child public.big_slitting_children)
returns text language sql stable security definer set search_path=''
as $$ select case when p_child.child_type = 'coil' then private.coil_stage(p_child.id) end $$;

-- Small slitting operation still current: a strip of it is still available.
create function private.small_op_open(p_operation uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.small_slitting_outputs o where o.operation_id = p_operation and not o.is_deleted
  and o.output_type = 'strip' and o.status = 'available') $$;

-- 3. Row checks (security definer, so one table's policy never runs another's) ----------------------------------------
create function private.child_readable(p_child uuid, f text[])
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare v_type text; v_operation uuid; v_stage text; v_small uuid;
begin
  if 'admin' = any(f) or 'big_slitting+' = any(f) then return true; end if;
  if not f && array['big_slitting','washing','washing+','cold_rolling','cold_rolling+','small_slitting','small_slitting+','analytics.view'] then
    return false;
  end if;
  select c.child_type, c.operation_id into v_type, v_operation from public.big_slitting_children c where c.id = p_child;
  if not found then return false; end if;
  if 'big_slitting' = any(f) and v_operation is not null
    and exists(select 1 from public.big_slitting_operations o where o.id = v_operation and o.status <> 'completed') then
    return true;
  end if;
  if v_type <> 'coil' then return false; end if;
  v_stage := private.coil_stage(p_child);
  if v_stage = 'small' and 'small_slitting' = any(f) and not 'small_slitting+' = any(f) then
    select s.id into v_small from public.small_slitting_operations s where s.child_id = p_child and not s.is_deleted;
  end if;
  return ('big_slitting' = any(f) and v_stage = 'slit')
    or ('washing' = any(f) and v_stage in ('slit','washing','washed'))
    or ('washing+' = any(f) and v_stage <> 'slit')
    or ('cold_rolling' = any(f) and v_stage in ('washed','rolling','rolled'))
    or ('cold_rolling+' = any(f) and v_stage in ('rolling','rolled','small'))
    or ('small_slitting' = any(f) and (v_stage = 'rolled' or (v_small is not null and private.small_op_open(v_small))))
    or ('small_slitting+' = any(f) and v_stage = 'small')
    or ('analytics.view' = any(f) and v_stage in ('slit','washed','rolled'));
end;
$$;

-- A slitting operation: Big slitting reads its current ones; any reader of one of its coils reads it (the parent code).
create function private.operation_readable(p_operation uuid, p_status text, f text[])
returns boolean language sql stable security definer set search_path=''
as $$
  select 'admin' = any(f) or 'big_slitting+' = any(f) or ('big_slitting' = any(f) and p_status <> 'completed')
    or exists(select 1 from public.big_slitting_children c where c.operation_id = p_operation and private.child_readable(c.id, f))
$$;

create function private.parent_readable(p_parent uuid, p_status text, f text[])
returns boolean language sql stable security definer set search_path=''
as $$
  select 'admin' = any(f) or 'receiving+' = any(f)
    or (p_status = 'available' and f && array['receiving','big_slitting','analytics.view'])
    or (f && array['big_slitting','washing','washing+','cold_rolling','cold_rolling+','small_slitting','small_slitting+','analytics.view']
      and exists(select 1 from public.big_slitting_operations o where o.parent_coil_id = p_parent and not o.is_deleted
        and private.operation_readable(o.id, o.status, f)))
$$;

create function private.draft_readable(p_draft uuid, f text[])
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare v_parent uuid; v_status text;
begin
  if 'admin' = any(f) or 'receiving+' = any(f) then return true; end if;
  if not f && array['receiving','big_slitting','analytics.view'] then return false; end if;
  select p.id, p.status into v_parent, v_status from public.parent_coils p where p.source_receiving_draft_id = p_draft and not p.is_deleted
  limit 1;
  if v_parent is null then return 'receiving' = any(f); end if;
  -- An Available coil's draft for Receiving, Big slitting (to slit) and Analytics (stock); after that only Big slitting
  -- for the operations it reads (the received date).
  if v_status = 'available' then return true; end if;
  return 'big_slitting' = any(f) and private.parent_readable(v_parent, v_status, f);
end;
$$;

create function private.washing_coil_readable(p_child uuid, f text[])
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare v_stage text;
begin
  if 'admin' = any(f) or 'washing+' = any(f) then return true; end if;
  if not f && array['washing','cold_rolling','cold_rolling+','small_slitting','analytics.view'] then return false; end if;
  v_stage := private.coil_stage(p_child);
  return ('washing' = any(f) and v_stage in ('washing','washed'))
    or ('cold_rolling' = any(f) and v_stage in ('washed','rolling','rolled'))
    or ('cold_rolling+' = any(f) and v_stage in ('rolling','rolled','small'))
    or ('small_slitting' = any(f) and v_stage = 'rolled')
    or ('analytics.view' = any(f) and v_stage in ('washed','rolled'));
end;
$$;

create function private.washing_run_readable(p_run uuid, f text[])
returns boolean language sql stable security definer set search_path=''
as $$
  select 'admin' = any(f) or 'washing+' = any(f)
    or ('washing' = any(f) and exists(select 1 from public.washing_run_coils w where w.run_id = p_run and not w.is_deleted
      and private.coil_stage(w.child_id) in ('washing','washed')))
$$;

create function private.rolling_readable(p_child uuid, p_status text, f text[])
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare v_stage text;
begin
  if 'admin' = any(f) or 'cold_rolling+' = any(f) then return true; end if;
  if not f && array['cold_rolling','small_slitting','analytics.view'] then return false; end if;
  if 'cold_rolling' = any(f) and p_status <> 'finished' then return true; end if;
  v_stage := private.coil_stage(p_child);
  return v_stage = 'rolled' and f && array['cold_rolling','small_slitting','analytics.view'];
end;
$$;

create function private.small_operation_readable(p_operation uuid, f text[])
returns boolean language sql stable security definer set search_path=''
as $$
  select 'admin' = any(f) or 'small_slitting+' = any(f)
    or (f && array['small_slitting','pipe_making','analytics.view'] and private.small_op_open(p_operation))
$$;

-- Pipe making runs: any Pipe making tick; Manage machines sees which machines run; Analytics the open runs and the
-- runs of bundles still in the yard.
create function private.pipe_run_readable(p_run uuid, p_status text, f text[])
returns boolean language sql stable security definer set search_path=''
as $$
  select 'admin' = any(f) or 'pipe_making' = any(f)
    or ('machines.list' = any(f) and p_status = 'in_process')
    or ('analytics.view' = any(f) and (p_status in ('waiting','in_process')
      or exists(select 1 from public.pipe_bundles b where b.run_id = p_run and not b.is_deleted and coalesce(b.pipes_left, 1) > 0)))
$$;

revoke all on function private.read_flags(), private.coil_stage(uuid), private.small_op_open(uuid),
  private.child_readable(uuid, text[]), private.operation_readable(uuid, text, text[]), private.parent_readable(uuid, text, text[]),
  private.draft_readable(uuid, text[]), private.washing_coil_readable(uuid, text[]), private.washing_run_readable(uuid, text[]),
  private.rolling_readable(uuid, text, text[]), private.small_operation_readable(uuid, text[]),
  private.pipe_run_readable(uuid, text, text[]) from public, anon, authenticated;
grant execute on function private.read_flags(), private.coil_stage(uuid), private.small_op_open(uuid),
  private.child_readable(uuid, text[]), private.operation_readable(uuid, text, text[]), private.parent_readable(uuid, text, text[]),
  private.draft_readable(uuid, text[]), private.washing_coil_readable(uuid, text[]), private.washing_run_readable(uuid, text[]),
  private.rolling_readable(uuid, text, text[]), private.small_operation_readable(uuid, text[]),
  private.pipe_run_readable(uuid, text, text[]) to authenticated;
revoke all on function public.coil_stage(public.big_slitting_children) from public, anon;
grant execute on function public.coil_stage(public.big_slitting_children) to authenticated;

create index if not exists parent_coils_source_draft_idx on public.parent_coils(source_receiving_draft_id);

-- 4. Policies ----------------------------------------------------------------------------------------------------------
-- Receiving
drop policy "Authenticated users can view all receiving drafts" on public.receiving_drafts;
create policy "Receiving drafts by process access" on public.receiving_drafts for select to authenticated
  using (private.draft_readable(id, (select private.read_flags())));
drop policy "Authenticated users can view receiving audit" on public.receiving_draft_audit;
create policy "Receiving audit with Receiving History" on public.receiving_draft_audit for select to authenticated
  using ((select private.read_flags()) && array['admin','receiving+']);
drop policy "Authenticated users can view receiving edit requests" on public.receiving_edit_requests;
create policy "Receiving edit requests with any Receiving tick" on public.receiving_edit_requests for select to authenticated
  using ((select private.read_flags()) && array['admin','receiving','receiving+']);
drop policy "Authenticated users can view parent coils" on public.parent_coils;
create policy "Parent coils by process access" on public.parent_coils for select to authenticated
  using (private.parent_readable(id, status, (select private.read_flags())));
drop policy "Authenticated users can view coil movements" on public.coil_movements;
create policy "Coil movements with Receiving" on public.coil_movements for select to authenticated
  using ((select private.read_flags()) && array['admin','receiving+']
    or ((select private.read_flags()) @> array['receiving'] and exists(select 1 from public.parent_coils p
      where p.id = parent_coil_id and p.status = 'available')));

-- Big slitting
drop policy "Authenticated users can view Big Slitting operations" on public.big_slitting_operations;
create policy "Big Slitting operations by process access" on public.big_slitting_operations for select to authenticated
  using (not is_deleted and private.operation_readable(id, status, (select private.read_flags())));
drop policy "Authenticated users can view Big Slitting children" on public.big_slitting_children;
create policy "Big Slitting children by process access" on public.big_slitting_children for select to authenticated
  using (private.child_readable(id, (select private.read_flags())));
drop policy "Authenticated users can view Big Slitting settings" on public.big_slitting_settings;
create policy "Slitting settings with Big or Small slitting" on public.big_slitting_settings for select to authenticated
  using ((select private.read_flags()) && array['admin','big_slitting','big_slitting+','small_slitting','small_slitting+']);

-- Washing
drop policy "Authenticated users can view washing runs" on public.washing_runs;
create policy "Washing runs by process access" on public.washing_runs for select to authenticated
  using (not is_deleted and private.washing_run_readable(id, (select private.read_flags())));
drop policy "Authenticated users can view washing coils" on public.washing_run_coils;
create policy "Washing coils by process access" on public.washing_run_coils for select to authenticated
  using (not is_deleted and private.washing_coil_readable(child_id, (select private.read_flags())));

-- Cold rolling
drop policy "Authenticated users can view rolling runs" on public.rolling_runs;
create policy "Rolling runs by process access" on public.rolling_runs for select to authenticated
  using (not is_deleted and private.rolling_readable(child_id, status, (select private.read_flags())));

-- Small slitting
drop policy "Authenticated users can view small slitting operations" on public.small_slitting_operations;
create policy "Small slitting operations by process access" on public.small_slitting_operations for select to authenticated
  using (not is_deleted and private.small_operation_readable(id, (select private.read_flags())));
drop policy "Authenticated users can view small slitting outputs" on public.small_slitting_outputs;
create policy "Small slitting outputs by process access" on public.small_slitting_outputs for select to authenticated
  using (not is_deleted and (
    (select private.read_flags()) && array['admin','small_slitting+']
    or ((select private.read_flags()) @> array['small_slitting'] and status = 'available')
    or ((select private.read_flags()) @> array['pipe_making'] and output_type = 'strip')
    or ((select private.read_flags()) && array['analytics.view','molds.list'] and output_type = 'strip' and status = 'available')
    or ((select private.read_flags()) @> array['analytics.view'] and output_type = 'strip' and status = 'in_process')));

-- Pipe making and the Settings lists
drop policy "Authenticated users can view pipe_runs" on public.pipe_runs;
create policy "Pipe runs by process access" on public.pipe_runs for select to authenticated
  using (private.pipe_run_readable(id, status, (select private.read_flags())));
drop policy "Authenticated users can view pipe_bundles" on public.pipe_bundles;
create policy "Pipe bundles by process access" on public.pipe_bundles for select to authenticated
  using (not is_deleted and ((select private.read_flags()) && array['admin','pipe_making']
    or ((select private.read_flags()) @> array['analytics.view'] and coalesce(pipes_left, 1) > 0)));
drop policy "Authenticated users can view pipe_run_strips" on public.pipe_run_strips;
create policy "Pipe run strips by process access" on public.pipe_run_strips for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making']
    or ((select private.read_flags()) @> array['analytics.view'] and removed_at is null and closed_at is null));
drop policy "Authenticated users can view pipe_machine_carryover" on public.pipe_machine_carryover;
create policy "Pipe carryover by process access" on public.pipe_machine_carryover for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making']
    or ((select private.read_flags()) @> array['analytics.view'] and picked_up_run_id is null));
drop policy "Authenticated users can view pipe_bundle_day_counters" on public.pipe_bundle_day_counters;
create policy "Pipe bundle counters with Pipe making" on public.pipe_bundle_day_counters for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making']);
drop policy "Authenticated users can view pipe_bundle_allocations" on public.pipe_bundle_allocations;
create policy "Pipe bundle allocations with Pipe making" on public.pipe_bundle_allocations for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making']);
drop policy "Authenticated users can view pipe_bundle_corrections" on public.pipe_bundle_corrections;
create policy "Pipe bundle corrections with Pipe making" on public.pipe_bundle_corrections for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making']);
drop policy "Authenticated users can view pipe_machines" on public.pipe_machines;
create policy "Pipe machines with Pipe making or a Settings list" on public.pipe_machines for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making','molds.list','gauges.list','machines.list','operators.assign',
    'opening_stock.list','analytics.view']);
drop policy "Authenticated users can view pipe_molds" on public.pipe_molds;
create policy "Pipe molds with Pipe making or a Settings list" on public.pipe_molds for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making','molds.list','gauges.list','machines.list','operators.assign',
    'opening_stock.list','analytics.view','sales']);
drop policy "Authenticated users can view pipe_gauges" on public.pipe_gauges;
create policy "Pipe gauges with Pipe making or a Settings list" on public.pipe_gauges for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making','molds.list','gauges.list','machines.list','operators.assign',
    'opening_stock.list','analytics.view','sales']);
drop policy "Authenticated users can view pipe_machine_operators" on public.pipe_machine_operators;
create policy "Pipe operators with Pipe making or Manage machines" on public.pipe_machine_operators for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making','machines.list','operators.assign']);
drop policy "Authenticated users can view pipe_machine_mold_log" on public.pipe_machine_mold_log;
create policy "Pipe mold log with Pipe making or Manage machines" on public.pipe_machine_mold_log for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making','machines.list']);
drop policy "Authenticated users can view pipe_machine_operator_log" on public.pipe_machine_operator_log;
create policy "Pipe operator log with Pipe making or Manage machines" on public.pipe_machine_operator_log for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making','machines.list','operators.assign']);
drop policy "Authenticated users can view pipe_settings_log" on public.pipe_settings_log;
create policy "Pipe settings log with Pipe making or a Settings list" on public.pipe_settings_log for select to authenticated
  using ((select private.read_flags()) && array['admin','pipe_making','molds.list','gauges.list','machines.list']);

-- 5. The app's "ID already used" check (FR-SLT-005, 028, FR-SSL-014) reads every table, so it moves to this function: it
-- answers yes or no only. The save functions and the unique indexes stay the authority.
grant execute on function public.coil_code_in_use(text) to authenticated;
