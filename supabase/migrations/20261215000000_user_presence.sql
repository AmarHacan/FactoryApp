-- PROP-057 · USR-010 · Users: online status and last activity (users-frd FR-USR-024–028; users-flow steps 15–17, O1–O6;
-- DEC-079). Replaces / changes (DR-19): FR-USR-001 (Settings Users row), FR-USR-002 (Users list rows and filter),
-- FR-USR-006 (Activity card on the user screen).
--  1. app_user_presence: one row per user (last_seen_at, last_screen, platform), no history (FR-USR-024, O6). Closed to
--     direct reads and writes; only the functions below touch it.
--  2. save_presence(screen, platform): the app's heartbeat (open, back to the front, every 2 minutes in the front). The
--     caller writes only their own row; a disabled or unknown user writes nothing; a repeat of the same screen within 30
--     seconds writes nothing (no write storm). The screen is a route key with an optional record name, never field text.
--  3. user_presence(): every user's mark (deleted users, USR-009, are left out) for the Users list and the Settings row (FR-USR-025, 026). Status on server time:
--     active = a signal in the last 5 minutes; away = a signal earlier in the factory day (Asia/Karachi, from midnight);
--     none = before today, never, or disabled. Admin or the Users list view only (FR-USR-028).
--  4. user_activity(user): the Activity card (FR-USR-027): the mark, the screen while active, last sign-in, platform,
--     and the latest record the user saved in any process (from the names already on records), read only.
-- Version 20261215000000 (placeholder above #146 at 20261214900000; final number from the lead at merge, L-55).
begin;

-- 1. Presence ----------------------------------------------------------------------------------------------------------

create table public.app_user_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  last_screen text check (last_screen is null or (last_screen = btrim(last_screen) and char_length(last_screen) between 1 and 80)),
  platform text check (platform is null or platform in ('android', 'ios', 'web'))
);
comment on table public.app_user_presence is
  'USR-010 (FR-USR-024): each user''s last heartbeat, one row per user, no history. Written by save_presence; read by user_presence and user_activity.';

alter table public.app_user_presence enable row level security;
revoke all on table public.app_user_presence from public, anon, authenticated;

-- 2. Heartbeat ---------------------------------------------------------------------------------------------------------

create function public.save_presence(p_screen text default null, p_platform text default null)
returns void language plpgsql volatile security definer set search_path=''
as $$
declare
  v_screen text := nullif(left(btrim(coalesce(p_screen, '')), 80), '');
  v_platform text := case when p_platform in ('android', 'ios', 'web') then p_platform end;
begin
  -- The caller's own row only; a disabled account or a login without a user row writes nothing (FR-USR-024).
  if auth.uid() is null or not exists(select 1 from public.app_users where user_id = auth.uid() and is_active) then return; end if;
  insert into public.app_user_presence as p (user_id, last_seen_at, last_screen, platform)
  values (auth.uid(), now(), v_screen, v_platform)
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at, last_screen = excluded.last_screen,
    platform = coalesce(excluded.platform, p.platform)
  where p.last_seen_at < now() - interval '30 seconds'
    or p.last_screen is distinct from excluded.last_screen
    or (excluded.platform is not null and p.platform is distinct from excluded.platform);
end;
$$;

-- 3. Status and the Users list -----------------------------------------------------------------------------------------

-- The mark (FR-USR-025): active, away or none, on server time and the factory day.
create function private.presence_status(p_active boolean, p_seen timestamptz)
returns text language sql stable set search_path=''
as $$
  select case
    when not coalesce(p_active, false) or p_seen is null then 'none'
    when p_seen >= now() - interval '5 minutes' then 'active'
    when public.pipe_factory_date(p_seen) = public.pipe_factory_date(now()) then 'away'
    else 'none' end
$$;

-- Admin or anyone with the Users list view (FR-USR-028); workers can't see others.
create function private.presence_can_read()
returns boolean language sql stable security definer set search_path=''
as $$ select auth.uid() is not null and (private.is_admin(auth.uid()) or private.can_read(array['users.list'])) $$;

-- The day an account was last disabled, from the users audit (the time text "Disabled {date}").
create function private.user_disabled_at(p_user uuid)
returns timestamptz language sql stable security definer set search_path=''
as $$
  select max(l.at) from public.app_access_log l
  where l.entity = 'user' and l.entity_id = p_user and l.new->>'is_active' = 'false'
    and (l.old is null or l.old->>'is_active' is distinct from 'false')
$$;

create function public.user_presence()
returns table(user_id uuid, status text, last_seen_at timestamptz, disabled_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
#variable_conflict use_column
begin
  if not private.presence_can_read() then perform private.raise_no_access(); end if;
  return query
  select u.user_id, private.presence_status(u.is_active, p.last_seen_at), p.last_seen_at,
    case when not u.is_active then private.user_disabled_at(u.user_id) end
  from public.app_users u left join public.app_user_presence p on p.user_id = u.user_id
  where not u.is_deleted;
end;
$$;

-- 4. The Activity card -------------------------------------------------------------------------------------------------

-- The latest record a user saved, across the processes (FR-USR-027, O4): card, code, the id its screen opens, and when.
-- Deleted records are left out; receiving opens by its draft.
create function private.user_last_saved(p_user uuid)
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
    (select 'cold_rolling', ch.child_code, r.id, r.finished_at
      from public.rolling_runs r join public.big_slitting_children ch on ch.id = r.child_id
      where r.finished_by = p_user and not r.is_deleted order by r.finished_at desc limit 1)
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

create function public.user_activity(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_active boolean;
  v_status text;
  v_row public.app_user_presence;
begin
  if not private.presence_can_read() then perform private.raise_no_access(); end if;
  select u.is_active into v_active from public.app_users u where u.user_id = p_user_id and not u.is_deleted;
  if not found then raise exception using message = 'User not found.', errcode = '22023'; end if;
  select * into v_row from public.app_user_presence p where p.user_id = p_user_id;
  v_status := private.presence_status(v_active, v_row.last_seen_at);
  return jsonb_build_object(
    'status', v_status,
    -- The screen shows only while the person is active now (FR-USR-027).
    'screen', case when v_status = 'active' then v_row.last_screen end,
    'last_seen_at', v_row.last_seen_at,
    'platform', v_row.platform,
    'last_sign_in_at', (select a.last_sign_in_at from auth.users a where a.id = p_user_id),
    'disabled_at', case when not v_active then private.user_disabled_at(p_user_id) end,
    'last_saved', private.user_last_saved(p_user_id));
end;
$$;

revoke all on function private.presence_status(boolean, timestamptz), private.presence_can_read(),
  private.user_disabled_at(uuid), private.user_last_saved(uuid) from public, anon, authenticated;
revoke all on function public.save_presence(text, text), public.user_presence(), public.user_activity(uuid) from public, anon;
grant execute on function public.save_presence(text, text), public.user_presence(), public.user_activity(uuid) to authenticated;

commit;
