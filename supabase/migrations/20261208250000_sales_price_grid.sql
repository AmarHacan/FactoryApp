-- PROP-031 · SAL-004 · Sales price grid and same-strip price save (docs/41 FR-SAL-026, FR-SAL-027).
--  * price_grid(): every active pipe size (mold) with its active gauges, the gauge's standard weight per length and the
--    active base price, for the Prices › Grid screen. Prices list key (prices.list), Admin always.
--  * save_pipe_price_set(): saves one base price for the tapped size × gauge and, with same strip on, for every other
--    active mold with the same strip_width_mm whose active gauge has the same name (ignoring case and spaces), in one
--    transaction. Each price closes the active one of its size × gauge from its start date, as save_pipe_price does.
--    A price starting after the chosen date blocks the tapped size and skips another size; the result lists both.
--    Add / edit prices key (prices.edit), Admin always.
-- New functions only; no table changes shape. save_pipe_price (Add price, SAL-001) is unchanged.

-- 1. The gauge name as the grid matches it: "18 G" = "18g" (FR-SAL-026). -------------------------------------------------
create function private.gauge_name_key(p_name text)
returns text language sql immutable set search_path=''
as $$ select lower(regexp_replace(coalesce(p_name, ''), '\s', '', 'g')) $$;

-- 2. The grid (FR-SAL-026): one row per active mold × active gauge; a mold with no active gauge comes once with no gauge.
create function public.price_grid()
returns table(mold_id uuid, mold_code text, mold_width_mm numeric, mold_length_mm numeric, strip_width_mm numeric,
  gauge_id uuid, gauge_name text, gauge_key text, thickness_from_mm numeric, std_weight_min_kg numeric, std_weight_max_kg numeric,
  price_id uuid, rate_per_length numeric, effective_from date)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('prices.list') then perform private.raise_no_access(); end if;
  return query
  select m.id, m.code, m.width_mm, m.length_mm, m.strip_width_mm, g.id, g.name, private.gauge_name_key(g.name), g.thickness_from_mm,
    g.std_weight_min_kg, g.std_weight_max_kg, p.id, p.rate_per_length, p.effective_from
  from public.pipe_molds m
  left join public.pipe_gauges g on g.mold_id = m.id and g.is_active
  left join public.pipe_prices p on p.gauge_id = g.id and p.is_active
  where m.is_active
  order by m.strip_width_mm, m.code, g.thickness_from_mm, g.name;
end;
$$;

-- 3. The sizes one save prices (FR-SAL-027): the tapped size × gauge, then (same strip on) each other active mold with the
--    same strip_width_mm that has an active gauge of the same name. A mold with two such gauges uses the thinnest.
create function private.price_set_targets(p_mold_id uuid, p_gauge_id uuid, p_same_strip boolean)
returns table(mold_id uuid, mold_code text, gauge_id uuid, gauge_name text, tapped boolean)
language sql stable set search_path=''
as $$
  select m.id, m.code, g.id, g.name, m.id = p_mold_id
  from public.pipe_gauges tg
  join public.pipe_molds tm on tm.id = tg.mold_id
  join public.pipe_molds m on m.id = tm.id or (coalesce(p_same_strip, false) and m.is_active and m.strip_width_mm = tm.strip_width_mm)
  cross join lateral (
    select g2.id, g2.name from public.pipe_gauges g2
    where g2.mold_id = m.id and g2.is_active and private.gauge_name_key(g2.name) = private.gauge_name_key(tg.name)
      and (m.id <> tm.id or g2.id = tg.id)
    order by g2.thickness_from_mm, g2.id limit 1
  ) g
  where tg.id = p_gauge_id and tm.id = p_mold_id
$$;

-- 4. Set a price from the grid (FR-SAL-027). Returns {saved: [{price_id, mold_id, mold_code, gauge_name, tapped}],
--    skipped: [{mold_id, mold_code, gauge_name, effective_from}]}.
create function public.save_pipe_price_set(p_mold_id uuid, p_gauge_id uuid, p_rate_per_length numeric, p_effective_from date,
  p_same_strip boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_mold public.pipe_molds%rowtype;
  v_gauge public.pipe_gauges%rowtype;
  v_target record;
  v_current public.pipe_prices%rowtype;
  v_id uuid;
  v_saved jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
begin
  if not private.require_access('prices.edit') then perform private.raise_no_access(); end if;
  select * into v_mold from public.pipe_molds where id = p_mold_id;
  if not found then raise exception 'Choose the pipe size'; end if;
  select * into v_gauge from public.pipe_gauges where id = p_gauge_id;
  if not found or v_gauge.mold_id <> v_mold.id then raise exception 'Choose a gauge of %', v_mold.code; end if;
  if not v_mold.is_active then raise exception 'Mold % is inactive', v_mold.code; end if;
  if not v_gauge.is_active then raise exception 'Gauge % is inactive', v_mold.code || ' · ' || v_gauge.name; end if;
  if p_rate_per_length is null then raise exception 'Enter the rate'; end if;
  if p_rate_per_length <= 0 then raise exception 'Rate must be above 0'; end if;
  perform private.pipe_check_scale(p_rate_per_length, 2, 'Rate per length');
  if p_rate_per_length >= 10000000000 then raise exception 'Rate is too large'; end if;
  if p_effective_from is null then raise exception 'Enter the start date'; end if;

  -- One save at a time per size × gauge (the same lock as save_pipe_price), taken in one order so two saves can't deadlock.
  perform pg_advisory_xact_lock(hashtextextended('pipe_prices:' || t.gauge_id::text, 0))
  from (select gauge_id from private.price_set_targets(v_mold.id, v_gauge.id, p_same_strip) order by gauge_id) t;

  perform private.sales_write(true);
  for v_target in select * from private.price_set_targets(v_mold.id, v_gauge.id, p_same_strip) order by tapped desc, mold_code loop
    select * into v_current from public.pipe_prices where gauge_id = v_target.gauge_id and is_active for update;
    if found and v_current.effective_from > p_effective_from then
      if v_target.tapped then
        raise exception 'This size has a price from %. Pick a date after it.', to_char(v_current.effective_from, 'FMDD Mon YYYY');
      end if;
      v_skipped := v_skipped || jsonb_build_object('mold_id', v_target.mold_id, 'mold_code', v_target.mold_code,
        'gauge_name', v_target.gauge_name, 'effective_from', v_current.effective_from);
      continue;
    end if;
    if found then
      update public.pipe_prices set is_active = false, replaced_from = p_effective_from, updated_at = now(), updated_by = auth.uid()
      where id = v_current.id;
      insert into public.sales_settings_log(entity, entity_id, action, data, by)
      values ('price', v_current.id, 'replaced', jsonb_build_object('replaced_from', p_effective_from), auth.uid());
    end if;
    insert into public.pipe_prices(mold_id, gauge_id, rate_per_length, effective_from, is_active, created_by, updated_by)
    values (v_target.mold_id, v_target.gauge_id, p_rate_per_length, p_effective_from, true, auth.uid(), auth.uid()) returning id into v_id;
    insert into public.sales_settings_log(entity, entity_id, action, data, by)
    values ('price', v_id, 'created', jsonb_build_object('mold_id', v_target.mold_id, 'gauge_id', v_target.gauge_id,
      'rate_per_length', p_rate_per_length, 'effective_from', p_effective_from, 'is_active', true, 'same_strip_of',
      case when v_target.tapped then null else p_gauge_id end), auth.uid());
    v_saved := v_saved || jsonb_build_object('price_id', v_id, 'mold_id', v_target.mold_id, 'mold_code', v_target.mold_code,
      'gauge_name', v_target.gauge_name, 'tapped', v_target.tapped);
  end loop;
  perform private.sales_write(false);
  return jsonb_build_object('saved', v_saved, 'skipped', v_skipped);
end;
$$;

-- 5. Grants. ------------------------------------------------------------------------------------------------------------
revoke all on function private.gauge_name_key(text), private.price_set_targets(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.price_grid(), public.save_pipe_price_set(uuid, uuid, numeric, date, boolean) from public, anon;
grant execute on function public.price_grid(), public.save_pipe_price_set(uuid, uuid, numeric, date, boolean) to authenticated;
