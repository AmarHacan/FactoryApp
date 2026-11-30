-- PROP-018 (PIP-029; docs/37 FR-SET-002): a gauge set on a machine can't be made inactive, and a saved gauge's mold
-- can't change. save_pipe_gauge is the version live since 20261129130000_app_users_switch (Add / edit gauges key),
-- with two changes:
-- 1. Saving is_active = false while any machine has the gauge set refuses with
--    "{name} is set on {M3}. Change the machine's gauge first." (machine names sorted, comma-separated).
-- 2. The existing mold-change refusal gets the approved wording: "A gauge's mold can't change. Add a new gauge instead."
-- Locks: the function locks the gauge's mold first (as before), and set_machine_setup reads that mold with a share lock
-- (PROP-017). So attaching a gauge and deactivating it can't cross: whichever comes second waits and then sees the other.
begin;

create or replace function public.save_pipe_gauge(
  p_gauge_id uuid, p_mold_id uuid, p_name text, p_thickness_from_mm numeric, p_thickness_to_mm numeric,
  p_std_weight_per_pipe_kg numeric, p_std_weight_min_kg numeric, p_std_weight_max_kg numeric, p_is_active boolean
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_name text := btrim(p_name);
  v_id uuid := p_gauge_id;
  v_mold public.pipe_molds%rowtype;
  v_clash record;
  v_data jsonb;
  v_saved_name text;
  v_machines text;
begin
  if not private.require_access('gauges.edit') then perform private.raise_no_access(); end if;
  select * into v_mold from public.pipe_molds where id = p_mold_id for update;
  if not found then raise exception 'Choose a mold'; end if;
  if v_id is not null and exists(select 1 from public.pipe_gauges where id = v_id and mold_id <> p_mold_id) then
    raise exception 'A gauge''s mold can''t change. Add a new gauge instead.';
  end if;
  if v_id is null and not v_mold.is_active then raise exception 'Mold % is inactive', v_mold.code; end if;
  if v_name is null or length(v_name) not between 1 and 10 then raise exception 'Name needs 1 to 10 characters'; end if;
  if p_thickness_from_mm is null or p_thickness_to_mm is null or p_thickness_from_mm <= 0 or p_thickness_to_mm <= 0 then
    raise exception 'Lower and upper limits must be above 0';
  end if;
  if p_thickness_from_mm > p_thickness_to_mm then raise exception 'The lower limit must not be above the upper limit'; end if;
  perform private.pipe_check_scale(p_thickness_from_mm, 2, 'Lower limit');
  perform private.pipe_check_scale(p_thickness_to_mm, 2, 'Upper limit');
  if p_std_weight_per_pipe_kg is null and (p_std_weight_min_kg is not null or p_std_weight_max_kg is not null) then
    raise exception 'A tolerance needs a standard weight';
  end if;
  if p_std_weight_per_pipe_kg is not null and p_std_weight_per_pipe_kg <= 0 then raise exception 'Standard weight must be above 0'; end if;
  if p_std_weight_min_kg is not null and p_std_weight_min_kg > p_std_weight_per_pipe_kg then
    raise exception 'Tolerance lower must not be above the standard weight';
  end if;
  if p_std_weight_max_kg is not null and p_std_weight_max_kg < p_std_weight_per_pipe_kg then
    raise exception 'Tolerance upper must not be below the standard weight';
  end if;
  perform private.pipe_check_scale(p_std_weight_per_pipe_kg, 3, 'Standard weight');
  perform private.pipe_check_scale(p_std_weight_min_kg, 3, 'Tolerance lower');
  perform private.pipe_check_scale(p_std_weight_max_kg, 3, 'Tolerance upper');
  if exists(select 1 from public.pipe_gauges where mold_id = p_mold_id and lower(btrim(name)) = lower(v_name) and id is distinct from v_id) then
    raise exception 'This name already exists.';
  end if;
  -- The mold row lock above serialises gauge saves for one mold, so this check cannot race.
  if coalesce(p_is_active, true) then
    select g.name, g.thickness_from_mm, g.thickness_to_mm into v_clash from public.pipe_gauges g
    where g.mold_id = p_mold_id and g.is_active and g.id is distinct from v_id
      and g.thickness_from_mm <= p_thickness_to_mm and p_thickness_from_mm <= g.thickness_to_mm
    order by g.thickness_from_mm limit 1;
    if found then
      raise exception 'Overlaps % · % (%–% mm).', v_mold.code, v_clash.name, trim_scale(v_clash.thickness_from_mm), trim_scale(v_clash.thickness_to_mm);
    end if;
  end if;
  v_data := jsonb_build_object('mold_id', p_mold_id, 'name', v_name, 'thickness_from_mm', p_thickness_from_mm,
    'thickness_to_mm', p_thickness_to_mm, 'std_weight_per_pipe_kg', p_std_weight_per_pipe_kg,
    'std_weight_min_kg', p_std_weight_min_kg, 'std_weight_max_kg', p_std_weight_max_kg, 'is_active', coalesce(p_is_active, true));
  perform private.pipe_write(true);
  if v_id is null then
    insert into public.pipe_gauges(mold_id, name, thickness_from_mm, thickness_to_mm, std_weight_per_pipe_kg, std_weight_min_kg,
      std_weight_max_kg, is_active, created_by, updated_by)
    values (p_mold_id, v_name, p_thickness_from_mm, p_thickness_to_mm, p_std_weight_per_pipe_kg, p_std_weight_min_kg,
      p_std_weight_max_kg, coalesce(p_is_active, true), auth.uid(), auth.uid()) returning id into v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by) values ('gauge', v_id, 'created', v_data, auth.uid());
  else
    select name into v_saved_name from public.pipe_gauges where id = v_id for update;
    if not found then raise exception 'Gauge not found'; end if;
    -- FR-SET-002: the mold is locked above and set_machine_setup takes a share lock on it, so this sees every machine
    -- that has the gauge, and no machine can take it until this save ends.
    if not coalesce(p_is_active, true) then
      select string_agg(name, ', ' order by name) into v_machines from public.pipe_machines where gauge_id = v_id;
      if v_machines is not null then
        raise exception '% is set on %. Change the machine''s gauge first.', v_saved_name, v_machines;
      end if;
    end if;
    update public.pipe_gauges set name = v_name, thickness_from_mm = p_thickness_from_mm, thickness_to_mm = p_thickness_to_mm,
      std_weight_per_pipe_kg = p_std_weight_per_pipe_kg, std_weight_min_kg = p_std_weight_min_kg, std_weight_max_kg = p_std_weight_max_kg,
      is_active = coalesce(p_is_active, true), updated_at = now(), updated_by = auth.uid() where id = v_id;
    insert into public.pipe_settings_log(entity, entity_id, action, data, by) values ('gauge', v_id, 'updated', v_data, auth.uid());
  end if;
  perform private.pipe_write(false);
  return v_id;
end;
$$;

commit;
