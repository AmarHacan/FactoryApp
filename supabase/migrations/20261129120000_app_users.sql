-- PROP-015 part 1 of 3 (DEC-047; docs/03 §3a FR-USR-001–017, FR-ACC-001–006): users, roles and access.
-- Part 2 (20261129123553_access_catalog.sql) is generated from src/features/access/catalog.ts. Part 3
-- (20261129130000_app_users_switch.sql) back-fills existing users and switches every save function to access keys.
-- Additions only: nothing existing changes in this file.
begin;

-- 1. Tables ---------------------------------------------------------------------------------------------------------
create table public.app_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null check (first_name = btrim(first_name) and char_length(first_name) between 1 and 40),
  last_name text not null check (last_name = btrim(last_name) and char_length(last_name) between 1 and 40),
  username text not null check (username ~ '^[a-z0-9._]{3,20}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create unique index app_users_username_key on public.app_users(lower(username));

create table public.app_access_catalog (
  key text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  process text not null,
  kind text not null check (kind in ('section', 'operation')),
  label text not null,
  needs_key text references public.app_access_catalog(key),
  default_on boolean not null default false,
  is_active boolean not null default true,
  sort integer not null,
  check ((kind = 'operation') = (needs_key is not null))
);

create table public.app_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 30),
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create unique index app_roles_name_key on public.app_roles(lower(name));
create unique index app_roles_one_admin on public.app_roles(is_admin) where is_admin;
-- FR-ACC-004: only Admin exists at the start; it is locked (everything, plus Users and Roles).
insert into public.app_roles(name, is_admin) values ('Admin', true);

create table public.app_role_access (
  role_id uuid not null references public.app_roles(id) on delete cascade,
  access_key text not null references public.app_access_catalog(key),
  primary key (role_id, access_key)
);

create table public.app_user_roles (
  user_id uuid not null references public.app_users(user_id) on delete cascade,
  role_id uuid not null references public.app_roles(id),
  primary key (user_id, role_id)
);
create index app_user_roles_role_idx on public.app_user_roles(role_id);

-- Extra access per user (owner 28 Nov, decision 11). Empty for an Admin-role user.
create table public.app_user_access (
  user_id uuid not null references public.app_users(user_id) on delete cascade,
  access_key text not null references public.app_access_catalog(key),
  primary key (user_id, access_key)
);

create table public.app_access_log (
  id bigint generated always as identity primary key,
  entity text not null check (entity in ('user', 'role')),
  entity_id uuid not null,
  action text not null,
  old jsonb,
  new jsonb,
  at timestamptz not null default now(),
  by uuid references auth.users(id) on delete set null
);
create index app_access_log_entity_idx on public.app_access_log(entity, entity_id, at desc);

-- 2. Access checks --------------------------------------------------------------------------------------------------
-- Active user with the Admin role.
create or replace function private.is_admin(p_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from public.app_users u
    join public.app_user_roles ur on ur.user_id = u.user_id
    join public.app_roles r on r.id = ur.role_id and r.is_admin
    where u.user_id = p_user and u.is_active)
$$;

-- FR-ACC-005: an active user has a key through the Admin role, any of their roles, or their extra access.
create or replace function private.user_has_key(p_user uuid, p_key text)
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

-- FR-USR-015 step 6, FR-USR-016: every save function calls this with its operation key.
create or replace function private.require_access(p_key text)
returns boolean language sql stable security definer set search_path=''
as $$ select auth.uid() is not null and private.user_has_key(auth.uid(), p_key) $$;

-- The refusal for a failed require_access: a disabled account is told so (FR-USR-008).
create or replace function private.raise_no_access()
returns void language plpgsql stable security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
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
    if exists(select 1 from public.app_users where user_id = auth.uid() and not is_active) then
      raise exception using message = 'This account is disabled. Ask your admin.', errcode = '42501';
    end if;
    raise exception using message = 'Only an admin can do this.', errcode = '42501';
  end if;
end;
$$;

-- Keys must exist and be active; an operation needs its view in p_keys or p_given (FR-ACC-002, FR-USR-005).
create or replace function private.check_access_keys(p_keys text[], p_given text[])
returns void language plpgsql stable security definer set search_path=''
as $$
declare v_key text; v_op record;
begin
  select k into v_key from unnest(p_keys) k
  where not exists(select 1 from public.app_access_catalog c where c.key = k and c.is_active) limit 1;
  if v_key is not null then raise exception 'Unknown access: %', v_key; end if;
  select op.label as op_label, s.label as view_label, op.process into v_op
  from public.app_access_catalog op join public.app_access_catalog s on s.key = op.needs_key
  where op.key = any(p_keys) and not (op.needs_key = any(p_keys) or op.needs_key = any(p_given))
  order by op.sort limit 1;
  if found then raise exception '% needs the % view', v_op.op_label, v_op.view_label; end if;
end;
$$;

create or replace function private.access_log(p_entity text, p_id uuid, p_action text, p_old jsonb, p_new jsonb)
returns void language sql security definer set search_path=''
as $$ insert into public.app_access_log(entity, entity_id, action, old, new, by) values (p_entity, p_id, p_action, p_old, p_new, auth.uid()) $$;

-- Sign a user out everywhere (FR-USR-007, 008): their refresh tokens stop working.
create or replace function private.end_user_sessions(p_user uuid)
returns void language sql security definer set search_path=''
as $$ delete from auth.sessions where user_id = p_user $$;

create or replace function private.user_state(p_user uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object(
    'first_name', u.first_name, 'last_name', u.last_name, 'username', u.username, 'is_active', u.is_active,
    'roles', coalesce((select jsonb_agg(r.name order by lower(r.name)) from public.app_user_roles ur
      join public.app_roles r on r.id = ur.role_id where ur.user_id = u.user_id), '[]'),
    'extra_keys', coalesce((select jsonb_agg(ua.access_key order by ua.access_key) from public.app_user_access ua
      where ua.user_id = u.user_id), '[]'))
  from public.app_users u where u.user_id = p_user
$$;

create or replace function private.role_state(p_role uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object('name', r.name, 'keys', coalesce((select jsonb_agg(ra.access_key order by ra.access_key)
    from public.app_role_access ra where ra.role_id = r.id), '[]'))
  from public.app_roles r where r.id = p_role
$$;

-- 3. Integrity triggers ---------------------------------------------------------------------------------------------
-- A role's operation row needs the role's section row (checked at commit, so a save can replace rows freely).
create or replace function private.app_role_access_check()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_role uuid := coalesce(new.role_id, old.role_id); v_label text;
begin
  select c.label into v_label from public.app_role_access ra
  join public.app_access_catalog c on c.key = ra.access_key
  where ra.role_id = v_role and c.needs_key is not null
    and not exists(select 1 from public.app_role_access s where s.role_id = v_role and s.access_key = c.needs_key)
  limit 1;
  if v_label is not null then raise exception '% needs its view', v_label; end if;
  if exists(select 1 from public.app_roles where id = v_role and is_admin)
     and exists(select 1 from public.app_role_access where role_id = v_role) then
    raise exception 'Admin can''t be changed.';
  end if;
  return null;
end;
$$;
create constraint trigger app_role_access_check after insert or update or delete on public.app_role_access
  deferrable initially deferred for each row execute function private.app_role_access_check();

-- An Admin-role user has no other role and no extra access (FR-USR-005).
create or replace function private.app_user_admin_alone_check()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_user uuid := coalesce(new.user_id, old.user_id);
begin
  if exists(select 1 from public.app_user_roles ur join public.app_roles r on r.id = ur.role_id and r.is_admin
            where ur.user_id = v_user)
     and (exists(select 1 from public.app_user_roles ur join public.app_roles r on r.id = ur.role_id and not r.is_admin
                 where ur.user_id = v_user)
          or exists(select 1 from public.app_user_access where user_id = v_user)) then
    raise exception 'Admin can''t be combined with other roles or extra access.';
  end if;
  return null;
end;
$$;
create constraint trigger app_user_roles_admin_alone after insert or update on public.app_user_roles
  deferrable initially deferred for each row execute function private.app_user_admin_alone_check();
create constraint trigger app_user_access_admin_alone after insert or update on public.app_user_access
  deferrable initially deferred for each row execute function private.app_user_admin_alone_check();

-- The Admin role can't be renamed or deleted (FR-ACC-003).
create or replace function private.app_roles_guard()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if tg_op = 'DELETE' and old.is_admin then raise exception 'Admin can''t be changed.'; end if;
  if tg_op = 'UPDATE' and (old.is_admin or new.is_admin) and (new.name <> old.name or new.is_admin <> old.is_admin) then
    raise exception 'Admin can''t be changed.';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger app_roles_guard before update or delete on public.app_roles
  for each row execute function private.app_roles_guard();

-- 4. Read functions -------------------------------------------------------------------------------------------------
-- FR-ACC-005, FR-USR-013: everything the app needs to show or hide, in one call after sign-in.
create or replace function public.my_access()
returns table(is_admin boolean, roles text[], extra_keys text[], access_keys text[], is_active boolean,
  first_name text, last_name text, username text)
language sql stable security definer set search_path=''
as $$
  select
    private.is_admin(u.user_id),
    coalesce((select array_agg(r.name order by r.is_admin desc, lower(r.name)) from public.app_user_roles ur
      join public.app_roles r on r.id = ur.role_id where ur.user_id = u.user_id), '{}'),
    coalesce((select array_agg(ua.access_key order by c.sort) from public.app_user_access ua
      join public.app_access_catalog c on c.key = ua.access_key and c.is_active where ua.user_id = u.user_id), '{}'),
    coalesce((select array_agg(c.key order by c.sort) from public.app_access_catalog c
      where u.is_active and private.user_has_key(u.user_id, c.key)), '{}'),
    u.is_active, u.first_name, u.last_name, u.username
  from (select auth.uid() as id) me
  left join public.app_users u on u.user_id = me.id
  where me.id is not null
$$;

-- 5. Admin functions ------------------------------------------------------------------------------------------------
-- FR-ACC-002: add (p_role_id null) or edit a role.
create or replace function public.save_app_role(p_role_id uuid, p_name text, p_access_keys text[])
returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_keys text[];
  v_role public.app_roles;
  v_old jsonb;
  v_id uuid := p_role_id;
begin
  perform private.require_admin();
  if v_name = '' then raise exception 'Enter a role name.'; end if;
  if char_length(v_name) > 30 then raise exception 'Use at most 30 characters.'; end if;
  select coalesce(array_agg(distinct k), '{}') into v_keys from unnest(coalesce(p_access_keys, '{}')) k;
  perform private.check_access_keys(v_keys, '{}');
  if not exists(select 1 from public.app_access_catalog c where c.key = any(v_keys) and c.kind = 'section') then
    raise exception 'Tick at least one view.';
  end if;
  if v_id is not null then
    select * into v_role from public.app_roles where id = v_id for update;
    if not found then raise exception 'Role not found'; end if;
    if v_role.is_admin then raise exception 'Admin can''t be changed.'; end if;
    v_old := private.role_state(v_id);
  end if;
  if exists(select 1 from public.app_roles where lower(name) = lower(v_name) and id is distinct from v_id) then
    raise exception '“%” is already a role.', v_name;
  end if;
  begin
    if v_id is null then
      insert into public.app_roles(name, created_by, updated_by) values (v_name, auth.uid(), auth.uid()) returning id into v_id;
    else
      update public.app_roles set name = v_name, updated_at = now(), updated_by = auth.uid() where id = v_id;
    end if;
  exception when unique_violation then
    raise exception '“%” is already a role.', v_name;
  end;
  delete from public.app_role_access where role_id = v_id and not (access_key = any(v_keys));
  insert into public.app_role_access(role_id, access_key) select v_id, k from unnest(v_keys) k on conflict do nothing;
  -- Extra keys a role now gives are dropped from its users (FR-USR-005: no duplicates between roles and extra).
  delete from public.app_user_access ua using public.app_user_roles ur
  where ur.role_id = v_id and ua.user_id = ur.user_id and ua.access_key = any(v_keys);
  perform private.access_log('role', v_id, case when v_old is null then 'create' else 'update' end, v_old, private.role_state(v_id));
  return v_id;
end;
$$;

-- FR-ACC-003: only an unused role, never Admin.
create or replace function public.delete_app_role(p_role_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_role public.app_roles; v_users integer; v_old jsonb;
begin
  perform private.require_admin();
  select * into v_role from public.app_roles where id = p_role_id for update;
  if not found then raise exception 'Role not found'; end if;
  if v_role.is_admin then raise exception 'Admin can''t be changed.'; end if;
  select count(*) into v_users from public.app_user_roles where role_id = p_role_id;
  if v_users > 0 then
    raise exception '% % this role. Change their roles first.', v_users, case when v_users = 1 then 'user has' else 'users have' end;
  end if;
  v_old := private.role_state(p_role_id);
  delete from public.app_roles where id = p_role_id;
  perform private.access_log('role', p_role_id, 'delete', v_old, null);
end;
$$;

-- Names and username rules (FR-USR-003).
create or replace function private.check_user_names(p_first text, p_last text)
returns void language plpgsql immutable set search_path=''
as $$
begin
  if p_first = '' then raise exception 'Enter a first name.'; end if;
  if p_last = '' then raise exception 'Enter a last name.'; end if;
  if char_length(p_first) > 40 or char_length(p_last) > 40 then raise exception 'Use at most 40 characters.'; end if;
end;
$$;

-- The auth account is made by the Edge Function admin-users; this adds its app_users row (FR-USR-003).
create or replace function public.register_app_user(p_user_id uuid, p_first_name text, p_last_name text, p_username text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_first text := btrim(coalesce(p_first_name, '')); v_last text := btrim(coalesce(p_last_name, ''));
  v_username text := btrim(coalesce(p_username, ''));
begin
  perform private.require_admin();
  perform private.check_user_names(v_first, v_last);
  if v_username !~ '^[a-z0-9._]{3,20}$' then raise exception 'Use 3–20 lowercase letters, numbers, dot or underscore.'; end if;
  if not exists(select 1 from auth.users where id = p_user_id) then raise exception 'User not found'; end if;
  if exists(select 1 from public.app_users where lower(username) = lower(v_username)) then
    raise exception '“%” is already used. Try another username.', v_username;
  end if;
  begin
    insert into public.app_users(user_id, first_name, last_name, username, created_by, updated_by)
    values (p_user_id, v_first, v_last, v_username, auth.uid(), auth.uid());
  exception when unique_violation then
    raise exception '“%” is already used. Try another username.', v_username;
  end;
  perform private.access_log('user', p_user_id, 'create', null, private.user_state(p_user_id));
end;
$$;

-- FR-USR-005, 009: names, roles and extra access of one user.
create or replace function public.save_app_user(p_user_id uuid, p_first_name text, p_last_name text,
  p_role_ids uuid[], p_extra_keys text[])
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_first text := btrim(coalesce(p_first_name, ''));
  v_last text := btrim(coalesce(p_last_name, ''));
  v_roles uuid[];
  v_extra text[];
  v_given text[];
  v_admin_id uuid;
  v_was_admin boolean;
  v_old jsonb;
begin
  perform private.require_admin();
  perform private.check_user_names(v_first, v_last);
  select id into v_admin_id from public.app_roles where is_admin;
  -- Lock the Admin holders first, then the user, so two saves can't remove the last two admins together.
  perform 1 from public.app_user_roles where role_id = v_admin_id order by user_id for update;
  perform 1 from public.app_users where user_id = p_user_id for update;
  if not found then raise exception 'User not found'; end if;
  v_old := private.user_state(p_user_id);

  select coalesce(array_agg(distinct r), '{}') into v_roles from unnest(coalesce(p_role_ids, '{}')) r;
  if exists(select 1 from unnest(v_roles) r where not exists(select 1 from public.app_roles x where x.id = r)) then
    raise exception 'Role not found';
  end if;
  if v_admin_id = any(v_roles) and cardinality(v_roles) > 1 then
    raise exception 'Admin can''t be combined with other roles.';
  end if;

  v_was_admin := exists(select 1 from public.app_user_roles where user_id = p_user_id and role_id = v_admin_id);
  if v_was_admin and not (v_admin_id = any(v_roles)) then
    if p_user_id = auth.uid() then raise exception 'You can''t remove your own Admin role.'; end if;
    if not exists(select 1 from public.app_user_roles ur join public.app_users u on u.user_id = ur.user_id
                  where ur.role_id = v_admin_id and u.is_active and ur.user_id <> p_user_id) then
      raise exception 'There must be at least one admin.';
    end if;
  end if;

  if v_admin_id = any(v_roles) then
    v_extra := '{}';  -- Admin can do everything: extra access is removed (FR-USR-005).
  else
    select coalesce(array_agg(distinct ra.access_key), '{}') into v_given
    from public.app_role_access ra where ra.role_id = any(v_roles);
    select coalesce(array_agg(distinct k), '{}') into v_extra from unnest(coalesce(p_extra_keys, '{}')) k;
    perform private.check_access_keys(v_extra, v_given);
    -- Extra keys a role already gives are dropped.
    select coalesce(array_agg(k), '{}') into v_extra from unnest(v_extra) k where not (k = any(v_given));
    if not exists(select 1 from public.app_access_catalog c where c.kind = 'section'
                  and (c.key = any(v_given) or c.key = any(v_extra))) then
      raise exception 'Give a role or tick at least one view.';
    end if;
  end if;

  update public.app_users set first_name = v_first, last_name = v_last, updated_at = now(), updated_by = auth.uid()
  where user_id = p_user_id;
  delete from public.app_user_roles where user_id = p_user_id and not (role_id = any(v_roles));
  delete from public.app_user_access where user_id = p_user_id and not (access_key = any(v_extra));
  insert into public.app_user_roles(user_id, role_id) select p_user_id, r from unnest(v_roles) r on conflict do nothing;
  insert into public.app_user_access(user_id, access_key) select p_user_id, k from unnest(v_extra) k on conflict do nothing;
  perform private.access_log('user', p_user_id, 'update', v_old, private.user_state(p_user_id));
end;
$$;

-- FR-USR-008, 009: Disable / Enable. The Edge Function then bans or unbans the auth account.
create or replace function public.set_app_user_active(p_user_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare v_admin_id uuid; v_user public.app_users;
begin
  perform private.require_admin();
  select id into v_admin_id from public.app_roles where is_admin;
  perform 1 from public.app_user_roles where role_id = v_admin_id order by user_id for update;
  select * into v_user from public.app_users where user_id = p_user_id for update;
  if not found then raise exception 'User not found'; end if;
  if v_user.is_active = p_active then return; end if;
  if not p_active then
    if p_user_id = auth.uid() then raise exception 'You can''t disable yourself.'; end if;
    if exists(select 1 from public.app_user_roles where user_id = p_user_id and role_id = v_admin_id)
       and not exists(select 1 from public.app_user_roles ur join public.app_users u on u.user_id = ur.user_id
                      where ur.role_id = v_admin_id and u.is_active and ur.user_id <> p_user_id) then
      raise exception 'There must be at least one admin.';
    end if;
  end if;
  update public.app_users set is_active = p_active, updated_at = now(), updated_by = auth.uid() where user_id = p_user_id;
  if not p_active then perform private.end_user_sessions(p_user_id); end if;
  perform private.access_log('user', p_user_id, case when p_active then 'enable' else 'disable' end,
    jsonb_build_object('is_active', v_user.is_active), jsonb_build_object('is_active', p_active));
end;
$$;

-- FR-USR-007, 011: after the Edge Function sets a new password: sign the user out everywhere and log it (no password).
create or replace function public.app_user_password_reset(p_user_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
  perform private.require_admin();
  if not exists(select 1 from public.app_users where user_id = p_user_id) then raise exception 'User not found'; end if;
  perform private.end_user_sessions(p_user_id);
  perform private.access_log('user', p_user_id, 'reset_password', null, null);
end;
$$;

-- 6. Row security and grants: read-only for the app; every write goes through the functions above -------------------
alter table public.app_users enable row level security;
alter table public.app_access_catalog enable row level security;
alter table public.app_roles enable row level security;
alter table public.app_role_access enable row level security;
alter table public.app_user_roles enable row level security;
alter table public.app_user_access enable row level security;
alter table public.app_access_log enable row level security;

create policy "Users see themselves; admins see everyone" on public.app_users for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin((select auth.uid())));
create policy "Authenticated users can view the access catalog" on public.app_access_catalog for select to authenticated using (true);
create policy "Authenticated users can view roles" on public.app_roles for select to authenticated using (true);
create policy "Authenticated users can view role access" on public.app_role_access for select to authenticated using (true);
create policy "Users see their roles; admins see all" on public.app_user_roles for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin((select auth.uid())));
create policy "Users see their extra access; admins see all" on public.app_user_access for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin((select auth.uid())));
create policy "Admins can view the access log" on public.app_access_log for select to authenticated
  using (private.is_admin((select auth.uid())));

revoke all on public.app_users, public.app_access_catalog, public.app_roles, public.app_role_access,
  public.app_user_roles, public.app_user_access, public.app_access_log from public, anon, authenticated;
grant select on public.app_users, public.app_access_catalog, public.app_roles, public.app_role_access,
  public.app_user_roles, public.app_user_access, public.app_access_log to authenticated;

revoke all on function private.is_admin(uuid), private.user_has_key(uuid, text), private.require_access(text),
  private.raise_no_access(), private.require_admin(), private.check_access_keys(text[], text[]),
  private.access_log(text, uuid, text, jsonb, jsonb), private.end_user_sessions(uuid), private.user_state(uuid),
  private.role_state(uuid), private.app_role_access_check(), private.app_user_admin_alone_check(),
  private.app_roles_guard(), private.check_user_names(text, text) from public, anon, authenticated;
-- The row policies above call is_admin as the reading user.
grant execute on function private.is_admin(uuid) to authenticated;

revoke all on function public.my_access(), public.save_app_role(uuid, text, text[]), public.delete_app_role(uuid),
  public.register_app_user(uuid, text, text, text), public.save_app_user(uuid, text, text, uuid[], text[]),
  public.set_app_user_active(uuid, boolean), public.app_user_password_reset(uuid) from public, anon;
grant execute on function public.my_access(), public.save_app_role(uuid, text, text[]), public.delete_app_role(uuid),
  public.register_app_user(uuid, text, text, text), public.save_app_user(uuid, text, text, uuid[], text[]),
  public.set_app_user_active(uuid, boolean), public.app_user_password_reset(uuid) to authenticated;

commit;
