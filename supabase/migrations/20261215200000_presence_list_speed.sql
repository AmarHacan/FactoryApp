-- USR-010 follow-up (review, 13 Dec): the Users list's marks read every user's last saved record in one pass per table,
-- not one lookup per user. The actor columns (created_by, weighed_by, finished_by, updated_by) have no index, so the
-- 20261215100000 version scanned each process table once per user on every Admin Settings and Users open. Same
-- answer, same signature (users-frd FR-USR-025, 026; P-38).
-- Version 20261215200000 (placeholder above 20261215100000; final number from the lead at merge, L-55).
begin;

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
    union all select r.finished_by, max(r.finished_at) from public.rolling_runs r where not r.is_deleted group by r.finished_by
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
