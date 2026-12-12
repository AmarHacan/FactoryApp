-- USR-010 fix (P1, owner screenshot; P-38): "Never signed in" for people who signed in and saved before the new app sent
-- a heartbeat. Last active is now the latest of the heartbeat, the sign-in time and the last saved record
-- (users-frd FR-USR-025, 027). The marks use it with the same rules (5 minutes; the factory day). "Never signed in" only
-- when there is no sign-in and no heartbeat. Same signatures, so the live app reads it as it is.
-- Version 20261215100000 (placeholder above 20261215000000; final number from the lead at merge, L-55).
begin;

-- The latest known activity of a user: heartbeat, sign-in, last saved record (null only when all three are empty).
create function private.user_last_active(p_user uuid)
returns timestamptz language sql stable security definer set search_path=''
as $$
  select greatest(
    (select p.last_seen_at from public.app_user_presence p where p.user_id = p_user),
    (select a.last_sign_in_at from auth.users a where a.id = p_user),
    (private.user_last_saved(p_user)->>'at')::timestamptz)
$$;

create or replace function public.user_presence()
returns table(user_id uuid, status text, last_seen_at timestamptz, disabled_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
#variable_conflict use_column
begin
  if not private.presence_can_read() then perform private.raise_no_access(); end if;
  return query
  select a.user_id, private.presence_status(a.is_active, a.last_active), a.last_active,
    case when not a.is_active then private.user_disabled_at(a.user_id) end
  from (select u.user_id, u.is_active, private.user_last_active(u.user_id) as last_active
        from public.app_users u where not u.is_deleted) a;
end;
$$;

create or replace function public.user_activity(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_active boolean;
  v_last timestamptz;
  v_status text;
  v_row public.app_user_presence;
begin
  if not private.presence_can_read() then perform private.raise_no_access(); end if;
  select u.is_active into v_active from public.app_users u where u.user_id = p_user_id and not u.is_deleted;
  if not found then raise exception using message = 'User not found.', errcode = '22023'; end if;
  select * into v_row from public.app_user_presence p where p.user_id = p_user_id;
  v_last := private.user_last_active(p_user_id);
  v_status := private.presence_status(v_active, v_last);
  return jsonb_build_object(
    'status', v_status,
    -- The screen only from a heartbeat in the last 5 minutes (a sign-in or a save says nothing about the screen).
    'screen', case when v_status = 'active' and v_row.last_seen_at >= now() - interval '5 minutes' then v_row.last_screen end,
    'last_seen_at', v_last,
    'platform', v_row.platform,
    'last_sign_in_at', (select a.last_sign_in_at from auth.users a where a.id = p_user_id),
    'disabled_at', case when not v_active then private.user_disabled_at(p_user_id) end,
    'last_saved', private.user_last_saved(p_user_id));
end;
$$;

revoke all on function private.user_last_active(uuid) from public, anon, authenticated;

commit;
