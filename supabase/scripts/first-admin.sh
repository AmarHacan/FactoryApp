#!/usr/bin/env bash
# USR-003: the owner's named first admin gets the Admin role (users-frd §3 Back-fill).
#   first-admin.sh check  [supabase db query flags]   fails if the login does not exist; read-only
#   first-admin.sh assign [supabase db query flags]   gives that login the Admin role, in one statement
# The sign-in email comes from the environment variable FIRST_ADMIN_EMAIL (the GitHub secret of the same name); it is
# never in the repo. The deploy job passes --remote; the validation job runs it against the local database.
set -euo pipefail

mode="${1:-}"; shift || true
email="${FIRST_ADMIN_EMAIL:-}"
# Also keeps the value safe inside the SQL string literal below (no quotes or backslashes can pass).
if [[ ! "$email" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
  echo "FIRST_ADMIN_EMAIL is missing or is not an email. Nothing changed." >&2
  exit 1
fi

case "$mode" in
  check)
    supabase db query "$@" --read-only "do \$\$ begin
      if not exists(select 1 from auth.users where lower(email) = lower('$email')) then
        raise exception 'The first admin''s login does not exist. Nothing changed.';
      end if; end \$\$"
    ;;
  assign)
    # Changes nothing when that login already has Admin (a re-run is safe); still gives Admin when someone else is
    # already an admin (e.g. from pipe_admins). An Admin has no other role or extra access (FR-USR-005), so the
    # back-filled extra access is removed first.
    supabase db query "$@" --yes "do \$\$
    declare v_user uuid; v_admin uuid; v_old jsonb;
    begin
      select id into v_user from auth.users where lower(email) = lower('$email');
      if v_user is null then raise exception 'The first admin''s login does not exist. Nothing changed.'; end if;
      select id into v_admin from public.app_roles where is_admin;
      if exists(select 1 from public.app_user_roles where user_id = v_user and role_id = v_admin) then
        raise notice 'The first admin already has Admin. Nothing changed.';
        return;
      end if;
      if not exists(select 1 from public.app_users where user_id = v_user and is_active) then
        raise exception 'The first admin has no active app user. Nothing changed.';
      end if;
      v_old := private.user_state(v_user);
      delete from public.app_user_access where user_id = v_user;
      delete from public.app_user_roles where user_id = v_user;
      insert into public.app_user_roles(user_id, role_id) values (v_user, v_admin);
      perform private.access_log('user', v_user, 'first_admin', v_old, private.user_state(v_user));
    end \$\$"
    ;;
  *)
    echo "Usage: first-admin.sh check|assign [supabase db query flags]" >&2
    exit 2
    ;;
esac
