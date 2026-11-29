-- USR-007 (review R-61-1, R-61-2 on PR #61): audit-log fixes for the Edge Function admin-users. No change for users.
-- R-61-1: create_app_user registers the user and saves their roles and extra access in one transaction, so a create
--         that fails leaves no "create" row in app_access_log. register_app_user is no longer callable by the app.
-- R-61-2: app_user_password_check checks the user before the auth password changes; app_user_password_reset (ends the
--         sessions and logs the reset) is now called only after the password has changed.
begin;

-- FR-USR-003, 005: one call adds the app user, their roles and extra access; any refusal rolls all of it back.
create or replace function public.create_app_user(p_user_id uuid, p_first_name text, p_last_name text, p_username text,
  p_role_ids uuid[], p_extra_keys text[])
returns void language plpgsql security definer set search_path=''
as $$
begin
  perform private.require_admin();
  perform public.register_app_user(p_user_id, p_first_name, p_last_name, p_username);
  perform public.save_app_user(p_user_id, p_first_name, p_last_name, p_role_ids, p_extra_keys);
end;
$$;

-- FR-USR-007: called before the Edge Function sets a new password; refuses a non-admin or an unknown user.
create or replace function public.app_user_password_check(p_user_id uuid)
returns void language plpgsql stable security definer set search_path=''
as $$
begin
  perform private.require_admin();
  if not exists(select 1 from public.app_users where user_id = p_user_id) then raise exception 'User not found'; end if;
end;
$$;

revoke all on function public.create_app_user(uuid, text, text, text, uuid[], text[]),
  public.app_user_password_check(uuid) from public, anon;
grant execute on function public.create_app_user(uuid, text, text, text, uuid[], text[]),
  public.app_user_password_check(uuid) to authenticated;
-- A user is only ever added together with their access (create_app_user runs it as the function owner).
revoke execute on function public.register_app_user(uuid, text, text, text) from authenticated;

commit;
