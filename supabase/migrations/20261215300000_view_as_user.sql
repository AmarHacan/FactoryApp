-- PROP-058 · USR-011 · DEC-080: View as user, read only (view-as-user-frd FR-USR-029–034, decisions V1–V8).
-- Replaces / changes (DR-19): FR-USR-016 (the security boundary also refuses every write while a view is on),
-- FR-USR-027 (user_activity adds the last view), FR-USR-024 (the heartbeat label while viewing).
--  1. private.view_as_log: one row per view (admin, user, started, expires = +30 min, ended). It is the session and the
--     log: a view is on while ended_at is null and expires_at is still ahead (the server's clock, so the 30 minutes hold
--     even if the app never calls back). Private schema, no client access; no delete; the only change is closing a view
--     once. Plain uuids, no foreign keys (P-24).
--  2. The Admin never signs in as the user. Their own session stays; the server overlays the viewed user's access, and
--     the overlay can only narrow: private.is_admin and private.user_has_key for the caller are the caller's own answer
--     AND the viewed user's (FR-USR-030). Per-person reads (My machines, the process flags) read as the viewed user.
--  3. Every write is refused while a view is on (FR-USR-031, V3): a statement trigger on every public table raises VIW01
--     (VIEW01 in the FRD; a Postgres error code has five characters), whatever function or path writes. Storage writes
--     are refused by a restrictive policy. Exceptions: the Admin's own heartbeat (labelled "view-as › {username}"),
--     and closing the view.
--  4. start_view_as(user) (Admin only, active, not self; one view per Admin), end_view_as() (always works, also after
--     the expiry), view_as_state() (for the app and the admin-users edge function).
-- Version 20261215300000 (placeholder above 20261215200000; final number from the lead at merge, L-55).
begin;

-- 1. The view log -----------------------------------------------------------------------------------------------------

create table private.view_as_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null,
  user_id uuid not null,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  constraint view_as_log_not_self check (admin_id <> user_id),
  constraint view_as_log_times check (expires_at > started_at and (ended_at is null or ended_at >= started_at))
);
comment on table private.view_as_log is
  'USR-011 (FR-USR-030, 034): each View as session and its log. On while ended_at is null and expires_at > now(). No delete; closed once.';
create unique index view_as_log_one_open on private.view_as_log(admin_id) where ended_at is null;
create index view_as_log_user on private.view_as_log(user_id, started_at desc);
revoke all on table private.view_as_log from public, anon, authenticated;

-- The log keeps every view: no delete, and the only change is closing an open view once.
create function private.view_as_log_guard()
returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then raise exception 'The view log keeps every view.'; end if;
  if old.ended_at is not null or new.ended_at is null or (new.id, new.admin_id, new.user_id, new.started_at, new.expires_at)
      is distinct from (old.id, old.admin_id, old.user_id, old.started_at, old.expires_at) then
    raise exception 'A view can only be closed, once.';
  end if;
  return new;
end;
$$;
create trigger view_as_log_guard before update or delete on private.view_as_log
  for each row execute function private.view_as_log_guard();
create trigger view_as_log_no_truncate before truncate on private.view_as_log
  for each statement execute function private.view_as_log_guard();

-- 2. The overlay --------------------------------------------------------------------------------------------------------

-- The user the caller is viewing as, while a view is on (null otherwise).
create function private.view_target()
returns uuid language sql stable security definer set search_path=''
as $$
  select l.user_id from private.view_as_log l
  where l.admin_id = auth.uid() and l.ended_at is null and l.expires_at > now()
$$;

-- The role checks as they were (FR-ACC-005), without the overlay; used for the overlay itself and for my_access.
create function private.role_is_admin(p_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from public.app_users u
    join public.app_user_roles ur on ur.user_id = u.user_id
    join public.app_roles r on r.id = ur.role_id and r.is_admin
    where u.user_id = p_user and u.is_active)
$$;

create function private.role_has_key(p_user uuid, p_key text)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.app_users u where u.user_id = p_user and u.is_active)
    and exists(select 1 from public.app_access_catalog c where c.key = p_key and c.is_active)
    and (
      exists(select 1 from public.app_user_roles ur join public.app_roles r on r.id = ur.role_id and r.is_admin
        where ur.user_id = p_user)
      or exists(select 1 from public.app_user_roles ur join public.app_role_access ra on ra.role_id = ur.role_id
        where ur.user_id = p_user and ra.access_key = p_key)
      or exists(select 1 from public.app_user_access ua where ua.user_id = p_user and ua.access_key = p_key))
$$;

-- For the caller while viewing: their own answer AND the viewed user's (only narrows). Other users: unchanged.
create or replace function private.is_admin(p_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select private.role_is_admin(p_user)
    and (p_user is distinct from auth.uid() or private.view_target() is null or private.role_is_admin(private.view_target()))
$$;

create or replace function private.user_has_key(p_user uuid, p_key text)
returns boolean language sql stable security definer set search_path=''
as $$
  select private.role_has_key(p_user, p_key)
    and (p_user is distinct from auth.uid() or private.view_target() is null or private.role_has_key(private.view_target(), p_key))
$$;

-- Whose per-person lists to read: the viewed user while an Admin views, else the caller (FR-USR-032, V4). Only a
-- caller who is an Admin in their own right gets the viewed user, so a view can never widen anyone's reads.
create function private.acting_uid()
returns uuid language sql stable security definer set search_path=''
as $$ select coalesce(case when private.role_is_admin(auth.uid()) then private.view_target() end, auth.uid()) $$;

-- my_access is the caller's own access, always (the app overlays the view itself; the admin-users function checks it).
create or replace function public.my_access()
returns table(is_admin boolean, roles text[], extra_keys text[], access_keys text[], is_active boolean,
  first_name text, last_name text, username text, language text)
language sql stable security definer set search_path=''
as $$
  select
    private.role_is_admin(u.user_id),
    coalesce((select array_agg(r.name order by r.is_admin desc, lower(r.name)) from public.app_user_roles ur
      join public.app_roles r on r.id = ur.role_id where ur.user_id = u.user_id), '{}'),
    coalesce((select array_agg(ua.access_key order by c.sort) from public.app_user_access ua
      join public.app_access_catalog c on c.key = ua.access_key and c.is_active where ua.user_id = u.user_id), '{}'),
    coalesce((select array_agg(c.key order by c.sort) from public.app_access_catalog c
      where u.is_active and private.role_has_key(u.user_id, c.key)), '{}'),
    u.is_active, u.first_name, u.last_name, u.username, u.language
  from (select auth.uid() as id) me
  left join public.app_users u on u.user_id = me.id
  where me.id is not null
$$;

-- Per-person reads as the viewed user (V4): My machines and the process flags the row rules read.
create or replace function public.my_pipe_access()
returns table(role text, machine_ids uuid[])
language sql stable security definer set search_path=''
as $$
  select
    case
      when private.require_access('machines.edit') or private.require_access('molds.edit') or private.require_access('gauges.edit') then 'admin'
      when private.require_access('machines.set_mold_gauge') or private.require_access('operators.assign') then 'dgm'
      when private.require_access('pipe_making.load_strip')
        and exists(select 1 from public.pipe_machine_operators where user_id = private.acting_uid()) then 'operator'
      when private.require_access('pipe_making.my_machines') or private.require_access('pipe_making.on_machine')
        or private.require_access('pipe_making.inventory') then 'viewer'
      else 'none' end,
    coalesce((select array_agg(o.machine_id order by m.name) from public.pipe_machine_operators o
      join public.pipe_machines m on m.id = o.machine_id where o.user_id = private.acting_uid()), '{}')
  where auth.uid() is not null
$$;

create or replace function private.read_flags()
returns text[] language sql stable security definer set search_path=''
as $$
  with me as (select u.user_id from public.app_users u where u.user_id = private.acting_uid() and u.is_active),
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

-- 3. Read only while viewing ------------------------------------------------------------------------------------------

-- Every write to a public table, whatever path it takes (V3, FR-USR-031). Requests without a user (cron, the service
-- role) are not views and pass.
create function private.view_as_guard()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is not null and private.view_target() is not null then
    raise exception using message = 'Read only while viewing as another user.', errcode = 'VIW01';
  end if;
  return null;
end;
$$;

-- A refused check while viewing says so (VIW01), whether the viewed user lacks the key or the write would be refused
-- anyway; otherwise as before (FR-USR-008).
create or replace function private.raise_no_access()
returns void language plpgsql stable security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if private.view_target() is not null then
    raise exception using message = 'Read only while viewing as another user.', errcode = 'VIW01';
  end if;
  if exists(select 1 from public.app_users where user_id = auth.uid() and not is_active) then
    raise exception using message = 'This account is disabled. Ask your admin.', errcode = '42501';
  end if;
  raise exception using message = 'You don''t have access to do this.', errcode = '42501';
end;
$$;

create or replace function private.require_admin()
returns void language plpgsql stable security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not private.is_admin(auth.uid()) then
    if private.view_target() is not null then
      raise exception using message = 'Read only while viewing as another user.', errcode = 'VIW01';
    end if;
    if exists(select 1 from public.app_users where user_id = auth.uid() and not is_active) then
      raise exception using message = 'This account is disabled. Ask your admin.', errcode = '42501';
    end if;
    raise exception using message = 'Only an admin can do this.', errcode = '42501';
  end if;
end;
$$;

-- On every public table but the Admin's own heartbeat. A new table needs it too (pgTAP view_as_user checks).
do $$
declare r record;
begin
  for r in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition and c.relname <> 'app_user_presence'
  loop
    execute format('create trigger view_as_read_only before insert or update or delete or truncate on public.%I '
      'for each statement execute function private.view_as_guard()', r.relname);
  end loop;
end;
$$;

-- For the app, the storage rule and the admin-users function: is a view on, and of whom.
create function public.view_as_state()
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object('user_id', l.user_id, 'started_at', l.started_at, 'expires_at', l.expires_at)
  from private.view_as_log l where l.admin_id = auth.uid() and l.ended_at is null and l.expires_at > now()
$$;

-- Storage (dispatch photos): no upload, change or delete while viewing.
create policy "No file changes while viewing as another user" on storage.objects as restrictive for insert to authenticated
  with check (public.view_as_state() is null);
create policy "No file updates while viewing as another user" on storage.objects as restrictive for update to authenticated
  using (public.view_as_state() is null) with check (public.view_as_state() is null);
create policy "No file deletes while viewing as another user" on storage.objects as restrictive for delete to authenticated
  using (public.view_as_state() is null);

-- The heartbeat stays the Admin's, labelled with the view (FR-USR-031): "view-as › {username} › {screen}".
create or replace function public.save_presence(p_screen text default null, p_platform text default null)
returns void language plpgsql volatile security definer set search_path=''
as $$
declare
  v_screen text := nullif(left(btrim(coalesce(p_screen, '')), 80), '');
  v_platform text := case when p_platform in ('android', 'ios', 'web') then p_platform end;
  v_viewed text;
begin
  -- The caller's own row only; a disabled account or a login without a user row writes nothing (FR-USR-024).
  if auth.uid() is null or not exists(select 1 from public.app_users where user_id = auth.uid() and is_active) then return; end if;
  select u.username into v_viewed from public.app_users u where u.user_id = private.view_target();
  if v_viewed is not null then v_screen := left('view-as › ' || v_viewed || coalesce(' › ' || v_screen, ''), 80); end if;
  insert into public.app_user_presence as p (user_id, last_seen_at, last_screen, platform)
  values (auth.uid(), now(), v_screen, v_platform)
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at, last_screen = excluded.last_screen,
    platform = coalesce(excluded.platform, p.platform)
  where p.last_seen_at < now() - interval '30 seconds'
    or p.last_screen is distinct from excluded.last_screen
    or (excluded.platform is not null and p.platform is distinct from excluded.platform);
end;
$$;

-- 4. Start, end and the Activity card ---------------------------------------------------------------------------------

-- FR-USR-030: Admin only, an active user who is not you; one view per Admin (a new one closes the old). Returns the
-- viewed user's access, in my_access's shape, and when the view ends.
create function public.start_view_as(p_user_id uuid)
returns table(is_admin boolean, roles text[], extra_keys text[], access_keys text[], is_active boolean,
  first_name text, last_name text, username text, expires_at timestamptz)
language plpgsql volatile security definer set search_path=''
as $$
#variable_conflict use_column
declare v_expires timestamptz := now() + interval '30 minutes';
begin
  perform private.require_admin();
  if p_user_id = auth.uid() then raise exception using message = 'You can''t view the app as yourself.', errcode = '22023'; end if;
  if not exists(select 1 from public.app_users u where u.user_id = p_user_id and u.is_active and not u.is_deleted) then
    raise exception using message = 'Only an active user can be viewed.', errcode = '22023';
  end if;
  update private.view_as_log set ended_at = least(now(), expires_at) where admin_id = auth.uid() and ended_at is null;
  insert into private.view_as_log(admin_id, user_id, expires_at) values (auth.uid(), p_user_id, v_expires);
  return query
  select
    private.role_is_admin(u.user_id),
    coalesce((select array_agg(r.name order by r.is_admin desc, lower(r.name)) from public.app_user_roles ur
      join public.app_roles r on r.id = ur.role_id where ur.user_id = u.user_id), '{}'),
    coalesce((select array_agg(ua.access_key order by c.sort) from public.app_user_access ua
      join public.app_access_catalog c on c.key = ua.access_key and c.is_active where ua.user_id = u.user_id), '{}'),
    coalesce((select array_agg(c.key order by c.sort) from public.app_access_catalog c
      where private.role_has_key(u.user_id, c.key)), '{}'),
    u.is_active, u.first_name, u.last_name, u.username, v_expires
  from public.app_users u where u.user_id = p_user_id;
end;
$$;

-- FR-USR-033: closes the caller's view. Always works (also after the expiry, or for someone no longer an Admin), so
-- Exit never fails; an expired view is closed at its expiry time.
create function public.end_view_as()
returns void language sql volatile security definer set search_path=''
as $$
  update private.view_as_log set ended_at = least(now(), expires_at) where admin_id = auth.uid() and ended_at is null
$$;

-- FR-USR-027 + FR-USR-034: the Activity card adds the last view of this user ("Last viewed as: {admin} · {time}").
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
    'last_saved', private.user_last_saved(p_user_id),
    'last_viewed', (select jsonb_build_object('admin', btrim(coalesce(a.first_name, '') || ' ' || coalesce(a.last_name, '')),
        'at', l.started_at)
      from private.view_as_log l left join public.app_users a on a.user_id = l.admin_id
      where l.user_id = p_user_id order by l.started_at desc limit 1));
end;
$$;

revoke all on function private.view_target(), private.role_is_admin(uuid), private.role_has_key(uuid, text),
  private.acting_uid(), private.view_as_guard(), private.view_as_log_guard() from public, anon, authenticated;
revoke all on function public.view_as_state(), public.start_view_as(uuid), public.end_view_as() from public, anon;
grant execute on function public.view_as_state(), public.start_view_as(uuid), public.end_view_as() to authenticated;

commit;
