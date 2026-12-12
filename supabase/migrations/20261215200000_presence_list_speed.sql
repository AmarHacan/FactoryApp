-- USR-010 follow-up (review, 13 Dec): the Users list's marks read every user's last saved record in one pass per table,
-- not one lookup per user. The actor columns (created_by, weighed_by, started_by, updated_by) have no index, so the
-- 20261215100000 version scanned each process table once per user on every Admin Settings and Users open. Same
-- answer, same signature (users-frd FR-USR-025, 026; P-38). PM 13 Dec: last saved uses only times the server writes, so
-- cold rolling counts the run's start (created_at, started_by), not the typed finish time (users-frd FR-USR-027).
-- Version 20261215200000 (placeholder above 20261215100000; final number from the lead at merge, L-55).
begin;

-- The latest record a user saved, across the processes (FR-USR-027, O4): card, code, the id its screen opens, and when.
-- Deleted records are left out; receiving opens by its draft. Only times the server writes (PM 13 Dec): cold rolling
-- counts the run's start (created_at, started_by), never the typed finish time, which an edit by someone else can move.
create or replace function private.user_last_saved(p_user uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object('card', s.card, 'code', s.code, 'record_id', s.record_id, 'at', s.at)
  from (
    (select 'receiving'::text as card, c.coil_code::text as code, c.source_receiving_draft_id as record_id, c.created_at as at
      from public.parent_coils c where c.created_by = p_user and not c.is_deleted order by c.created_at desc limit 1)
    union all
    (select 'washing', ch.child_code, w.id, w.weighed_at
      from public.washing_run_coils w join public.big_slitting_children ch on ch.id = w.child_id
      where w.weighed_by = p_user and not w.is_deleted order by w.weighed_at desc limit 1)
    union all
    (select 'big_slitting', coalesce(o.reference, pc.coil_code), o.id, o.created_at
      from public.big_slitting_operations o left join public.parent_coils pc on pc.id = o.parent_coil_id
      where o.created_by = p_user and not o.is_deleted order by o.created_at desc limit 1)
    union all
    (select 'cold_rolling', ch.child_code, r.id, r.created_at
      from public.rolling_runs r join public.big_slitting_children ch on ch.id = r.child_id
      where r.started_by = p_user and not r.is_deleted order by r.created_at desc limit 1)
    union all
    (select 'small_slitting', ch.child_code, o.id, o.created_at
      from public.small_slitting_operations o join public.big_slitting_children ch on ch.id = o.child_id
      where o.created_by = p_user and not o.is_deleted order by o.created_at desc limit 1)
    union all
    (select 'pipe_making', b.bundle_code, b.id, b.created_at
      from public.pipe_bundles b where b.created_by = p_user and not b.is_deleted order by b.created_at desc limit 1)
    union all
    (select 'sales', o.code, o.id, o.updated_at
      from public.sales_orders o where o.updated_by = p_user order by o.updated_at desc limit 1)
    union all
    (select 'dispatch', d.code, d.id, d.updated_at
      from public.dispatches d where d.updated_by = p_user order by d.updated_at desc limit 1)
  ) s
  order by s.at desc nulls last limit 1
$$;

create or replace function public.user_presence()
returns table(user_id uuid, status text, last_seen_at timestamptz, disabled_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
#variable_conflict use_column
begin
  if not private.presence_can_read() then perform private.raise_no_access(); end if;
  -- Every user's latest saved time in one pass per table, not one lookup per user (the actor columns have no index).
  -- The same records as private.user_last_saved; keep the two in step.
  return query
  with saved as (
    select c.created_by as by_user, max(c.created_at) as at from public.parent_coils c where not c.is_deleted group by c.created_by
    union all select w.weighed_by, max(w.weighed_at) from public.washing_run_coils w where not w.is_deleted group by w.weighed_by
    union all select o.created_by, max(o.created_at) from public.big_slitting_operations o where not o.is_deleted group by o.created_by
    union all select r.started_by, max(r.created_at) from public.rolling_runs r where not r.is_deleted group by r.started_by
    union all select o.created_by, max(o.created_at) from public.small_slitting_operations o where not o.is_deleted group by o.created_by
    union all select b.created_by, max(b.created_at) from public.pipe_bundles b where not b.is_deleted group by b.created_by
    union all select o.updated_by, max(o.updated_at) from public.sales_orders o group by o.updated_by
    union all select d.updated_by, max(d.updated_at) from public.dispatches d group by d.updated_by
  ), last_saved as (select s.by_user, max(s.at) as at from saved s where s.by_user is not null group by s.by_user)
  select a.user_id, private.presence_status(a.is_active, a.last_active), a.last_active,
    case when not a.is_active then private.user_disabled_at(a.user_id) end
  from (select u.user_id, u.is_active, greatest(p.last_seen_at, au.last_sign_in_at, ls.at) as last_active
        from public.app_users u
        left join public.app_user_presence p on p.user_id = u.user_id
        left join auth.users au on au.id = u.user_id
        left join last_saved ls on ls.by_user = u.user_id
        where not u.is_deleted) a;
end;
$$;

commit;
