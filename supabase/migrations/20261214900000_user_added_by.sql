begin;

-- USR-009 follow-up (FR-USR-022, FR-USR-006). The user screen's "Added 28 Nov by {name}" line read the creator's name
-- from the Users list, which hides deleted users (20261214800000), so the name went blank once the creator was deleted.
-- A read-only lookup returns the creator's name from the kept row, to callers who can see the user (themselves, an
-- admin, or Users list), as names on past work are read (private.analytics_name). No write; no rule change.
create function public.app_user_added_by(p_user_id uuid)
returns text language sql stable security definer set search_path=''
as $$
  select private.analytics_name(u.created_by)
  from public.app_users u
  where u.user_id = p_user_id and not u.is_deleted
    and (u.user_id = auth.uid() or private.is_admin(auth.uid()) or private.can_read(array['users.list']))
$$;
revoke all on function public.app_user_added_by(uuid) from public, anon;
grant execute on function public.app_user_added_by(uuid) to authenticated;

commit;
