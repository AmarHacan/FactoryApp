-- PROP-024 (LNG-001 part 1; language-frd FR-LNG-001, FR-LNG-003): each user's app language, set by an admin on
-- Add / Edit user. Language only: names, roles, access, rules and messages of every user function stay as they are.
-- - app_users.language: 'en' (default, every existing user) or 'zh' (Simplified Chinese).
-- - create_app_user and save_app_user take the language (create: default 'en'; save: null keeps it), with the same
--   admin check as today. The old signatures are dropped so a call is never ambiguous; the extra parameter has a
--   default, so the deployed admin-users function and the app keep working before and after their update.
-- - user_state adds the language, so a change is logged in app_access_log like any other user edit.
-- - my_access returns the language (the user's own read after sign-in).
begin;

-- 1. The column -----------------------------------------------------------------------------------------------------
alter table public.app_users add column language text not null default 'en' check (language in ('en', 'zh'));

-- 2. The audit state (as before, plus the language) ------------------------------------------------------------------
create or replace function private.user_state(p_user uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object(
    'first_name', u.first_name, 'last_name', u.last_name, 'username', u.username, 'is_active', u.is_active,
    'language', u.language,
    'roles', coalesce((select jsonb_agg(r.name order by lower(r.name)) from public.app_user_roles ur
      join public.app_roles r on r.id = ur.role_id where ur.user_id = u.user_id), '[]'),
    'extra_keys', coalesce((select jsonb_agg(ua.access_key order by ua.access_key) from public.app_user_access ua
      where ua.user_id = u.user_id), '[]'))
  from public.app_users u where u.user_id = p_user
$$;

-- 3. The user's own read (as before, plus the language) --------------------------------------------------------------
drop function public.my_access();
create function public.my_access()
returns table(is_admin boolean, roles text[], extra_keys text[], access_keys text[], is_active boolean,
  first_name text, last_name text, username text, language text)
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
    u.is_active, u.first_name, u.last_name, u.username, u.language
  from (select auth.uid() as id) me
  left join public.app_users u on u.user_id = me.id
  where me.id is not null
$$;

-- 4. Edit user: as before, plus the language (null keeps the saved one) ----------------------------------------------
drop function public.save_app_user(uuid, text, text, uuid[], text[]);
create function public.save_app_user(p_user_id uuid, p_first_name text, p_last_name text,
  p_role_ids uuid[], p_extra_keys text[], p_language text default null)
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
  if p_language is not null and p_language not in ('en', 'zh') then raise exception 'Choose English or Chinese.'; end if;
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

  update public.app_users set first_name = v_first, last_name = v_last, language = coalesce(p_language, language),
    updated_at = now(), updated_by = auth.uid()
  where user_id = p_user_id;
  delete from public.app_user_roles where user_id = p_user_id and not (role_id = any(v_roles));
  delete from public.app_user_access where user_id = p_user_id and not (access_key = any(v_extra));
  insert into public.app_user_roles(user_id, role_id) select p_user_id, r from unnest(v_roles) r on conflict do nothing;
  insert into public.app_user_access(user_id, access_key) select p_user_id, k from unnest(v_extra) k on conflict do nothing;
  perform private.access_log('user', p_user_id, 'update', v_old, private.user_state(p_user_id));
end;
$$;

-- 5. Add user: as before, plus the language (default English) --------------------------------------------------------
drop function public.create_app_user(uuid, text, text, text, uuid[], text[]);
create function public.create_app_user(p_user_id uuid, p_first_name text, p_last_name text, p_username text,
  p_role_ids uuid[], p_extra_keys text[], p_language text default 'en')
returns void language plpgsql security definer set search_path=''
as $$
begin
  perform private.require_admin();
  perform public.register_app_user(p_user_id, p_first_name, p_last_name, p_username);
  perform public.save_app_user(p_user_id, p_first_name, p_last_name, p_role_ids, p_extra_keys, coalesce(p_language, 'en'));
end;
$$;

-- 6. Grants: the same as before for the recreated functions ----------------------------------------------------------
revoke all on function public.my_access(), public.save_app_user(uuid, text, text, uuid[], text[], text),
  public.create_app_user(uuid, text, text, text, uuid[], text[], text) from public, anon;
grant execute on function public.my_access(), public.save_app_user(uuid, text, text, uuid[], text[], text),
  public.create_app_user(uuid, text, text, text, uuid[], text[], text) to authenticated;

commit;
