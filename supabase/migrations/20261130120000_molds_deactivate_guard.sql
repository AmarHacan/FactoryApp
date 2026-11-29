-- PROP-017 (PIP-028; docs/36 FR-SET-001): a mold attached to a machine can't be made inactive.
-- save_pipe_mold is the version live since 20261129130000_app_users_switch (Add / edit molds key), plus one check:
-- saving is_active = false while any machine has the mold refuses with "{code} is on {M1, M3}. Change their mold first."
-- Machine names are sorted and comma-separated. Reactivating, and every other edit, is unchanged.
-- set_machine_setup reads the mold with a share lock, so the two can't cross (see the end of this file).
begin;

create or replace function public.save_pipe_mold(
  p_mold_id uuid, p_code text, p_width_mm numeric, p_length_mm numeric, p_strip_width_mm numeric, p_is_active boolean
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_code text := btrim(p_code);
  v_id uuid := p_mold_id;
  v_data jsonb;
  v_saved_code text;
  v_machines text;
begin
  if not private.require_access('molds.edit') then perform private.raise_no_access(); end if;
  if v_code is null or length(v_code) not between 1 and 20 then raise exception 'Code needs 1 to 20 characters'; end if;
  if p_strip_width_mm is null or p_strip_width_mm <= 0 then raise exception 'Strip width must be above 0'; end if;
  if p_width_mm is not null and p_width_mm <= 0 then raise exception 'Width must be above 0'; end if;
  if p_length_mm is not null and p_length_mm <= 0 then raise exception 'Length must be above 0'; end if;
  if p_length_mm is not null and p_width_mm is null then raise exception 'Length needs a width'; end if;
  perform private.pipe_check_scale(p_strip_width_mm, 2, 'Strip width');
  perform private.pipe_check_scale(p_width_mm, 2, 'Width');
  perform private.pipe_check_scale(p_length_mm, 2, 'Length');
  perform pg_advisory_xact_lock(hashtextextended('pipe_mold:' || lower(v_code), 0));
  if exists(select 1 from public.pipe_molds where lower(btrim(code)) = lower(v_code) and id is distinct from v_id) then
    raise exception 'This code already exists.';
  end if;
  v_data := jsonb_build_object('code', v_code, 'width_mm', p_width_mm, 'length_mm', p_length_mm,
    'strip_width_mm', p_strip_width_mm, 'is_active', coalesce(p_is_active, true));
  perform private.pipe_write(true);
  if v_id is null then
    insert into public.pipe_molds(code, width_mm, length_mm, strip_width_mm, is_active, created_by, updated_by)
    values (v_code, p_width_mm, p_length_mm, p_strip_width_mm, coalesce(p_is_active, true), auth.uid(), auth.uid()) returning id into v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by) values ('mold', v_id, 'created', v_data, auth.uid());
  else
    select code into v_saved_code from public.pipe_molds where id = v_id for update;
    if not found then raise exception 'Mold not found'; end if;
    -- FR-SET-001. The mold row is locked above and set_machine_setup now takes a share lock on it (below), so a
    -- machine can't take this mold while it is being made inactive, and this read sees every machine that has it.
    if not coalesce(p_is_active, true) then
      select string_agg(name, ', ' order by name) into v_machines from public.pipe_machines where mold_id = v_id;
      if v_machines is not null then
        raise exception '% is on %. Change their mold first.', v_saved_code, v_machines;
      end if;
    end if;
    update public.pipe_molds set code = v_code, width_mm = p_width_mm, length_mm = p_length_mm, strip_width_mm = p_strip_width_mm,
      is_active = coalesce(p_is_active, true), updated_at = now(), updated_by = auth.uid() where id = v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by) values ('mold', v_id, 'updated', v_data, auth.uid());
  end if;
  perform private.pipe_write(false);
  return v_id;
end;
$$;

-- set_machine_setup reads the mold with a share lock: it waits for a deactivation in progress and then sees the mold
-- inactive ("Choose an active mold"), and a deactivation waits for a mold being attached and then sees the machine.
do $$
declare
  v_def text := pg_get_functiondef('public.set_machine_setup(uuid,uuid,uuid)'::regprocedure);
  v_new text := replace(v_def, 'select * into v_mold from public.pipe_molds where id = p_mold_id;',
    'select * into v_mold from public.pipe_molds where id = p_mold_id for share;');
begin
  if v_new = v_def then raise exception 'set_machine_setup: mold read not found'; end if;
  execute v_new;
end;
$$;

commit;
