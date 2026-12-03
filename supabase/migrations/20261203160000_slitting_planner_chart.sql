-- PROP-020 (SPL-001; docs/40 FR-SPL-013): the Slitting planner's size chart. Gauge thickness limits get 3 decimals
-- (1.098), on pipe_gauges and on the copies a process keeps (pipe_runs.gauge_from_mm / gauge_to_mm), and
-- save_pipe_gauge accepts 3 decimals (patched in place from its latest definition, 20261130150000_gauges_guard). Then the
-- owner's 63-row chart (DOC-20261010-WA0092.pdf: 9 strip widths, 7 gauges each) is loaded into Molds and Gauges:
-- an active mold with the same strip width is reused and only gets its missing gauges; nothing existing is changed or
-- deactivated; every skipped row raises a NOTICE with the reason. Weights are per 20 ft pipe (6.1 m, density 7.85).

begin;

-- 1. Three decimals ----------------------------------------------------------------------------------------------------
alter table public.pipe_gauges alter column thickness_from_mm type numeric(6,3), alter column thickness_to_mm type numeric(6,3);
alter table public.pipe_runs alter column gauge_from_mm type numeric(6,3), alter column gauge_to_mm type numeric(6,3);

do $$
declare
  v_def text := pg_get_functiondef('public.save_pipe_gauge(uuid,uuid,text,numeric,numeric,numeric,numeric,numeric,boolean)'::regprocedure);
  v_new text := replace(replace(v_def,
    'perform private.pipe_check_scale(p_thickness_from_mm, 2, ''Lower limit'');',
    'perform private.pipe_check_scale(p_thickness_from_mm, 3, ''Lower limit'');'),
    'perform private.pipe_check_scale(p_thickness_to_mm, 2, ''Upper limit'');',
    'perform private.pipe_check_scale(p_thickness_to_mm, 3, ''Upper limit'');');
begin
  if v_new = v_def or v_new like '%pipe_check_scale(p_thickness_%, 2,%' then
    raise exception 'save_pipe_gauge: thickness scale checks not found';
  end if;
  execute v_new;
end;
$$;

-- 2. The chart (FR-SPL-013) --------------------------------------------------------------------------------------------
-- Kept (not dropped) so pgTAP can prove a second run adds nothing; callable by no app user.
create or replace function private.load_slitting_chart()
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_row record;
  v_mold_id uuid;
  v_clash text;
begin
  perform private.pipe_write(true);
  for v_row in
    select * from (values
    ('20x20', 77, '1.60', 1.437, 1.492, 5.4, 5.3, 5.5),
    ('20x20', 77, '1.20', 1.085, 1.139, 4.1, 4, 4.2),
    ('20x20', 77, '1.00', 0.895, 0.949, 3.4, 3.3, 3.5),
    ('20x20', 77, '0.90', 0.759, 0.814, 2.9, 2.8, 3),
    ('20x20', 77, '0.80', 0.692, 0.746, 2.65, 2.55, 2.75),
    ('20x20', 77, '0.70', 0.624, 0.678, 2.4, 2.3, 2.5),
    ('20x20', 77, '0.60', 0.502, 0.556, 1.95, 1.85, 2.05),
    ('25x25', 97, '1.60', 1.464, 1.507, 6.9, 6.8, 7),
    ('25x25', 97, '1.20', 1.098, 1.141, 5.2, 5.1, 5.3),
    ('25x25', 97, '1.00', 0.926, 0.969, 4.4, 4.3, 4.5),
    ('25x25', 97, '0.90', 0.818, 0.861, 3.9, 3.8, 4),
    ('25x25', 97, '0.80', 0.710, 0.754, 3.4, 3.3, 3.5),
    ('25x25', 97, '0.70', 0.614, 0.657, 2.95, 2.85, 3.05),
    ('25x25', 97, '0.60', 0.538, 0.581, 2.6, 2.5, 2.7),
    ('Strip 113 mm', 113, '1.60', 1.552, 1.589, 8.5, 8.4, 8.6),
    ('Strip 113 mm', 113, '1.20', 1.155, 1.192, 6.35, 6.25, 6.45),
    ('Strip 113 mm', 113, '1.00', 0.961, 0.998, 5.3, 5.2, 5.4),
    ('Strip 113 mm', 113, '0.90', 0.850, 0.887, 4.7, 4.6, 4.8),
    ('Strip 113 mm', 113, '0.80', 0.758, 0.795, 4.2, 4.1, 4.3),
    ('Strip 113 mm', 113, '0.70', 0.665, 0.702, 3.7, 3.6, 3.8),
    ('Strip 113 mm', 113, '0.60', 0.536, 0.573, 3, 2.9, 3.1),
    ('Strip 123 mm', 123, '1.60', 1.554, 1.587, 9.25, 9.15, 9.35),
    ('Strip 123 mm', 123, '1.20', 1.155, 1.188, 6.9, 6.8, 7),
    ('Strip 123 mm', 123, '1.00', 0.951, 0.985, 5.7, 5.6, 5.8),
    ('Strip 123 mm', 123, '0.90', 0.866, 0.900, 5.2, 5.1, 5.3),
    ('Strip 123 mm', 123, '0.80', 0.756, 0.789, 4.55, 4.45, 4.65),
    ('Strip 123 mm', 123, '0.70', 0.645, 0.679, 3.9, 3.8, 4),
    ('Strip 123 mm', 123, '0.60', 0.543, 0.577, 3.3, 3.2, 3.4),
    ('Strip 149 mm', 149, '1.60', 1.479, 1.514, 10.675, 10.55, 10.8),
    ('Strip 149 mm', 149, '1.20', 1.107, 1.142, 8.025, 7.9, 8.15),
    ('Strip 149 mm', 149, '1.00', 0.925, 0.960, 6.725, 6.6, 6.85),
    ('Strip 149 mm', 149, '0.90', 0.827, 0.862, 6.025, 5.9, 6.15),
    ('Strip 149 mm', 149, '0.80', 0.729, 0.764, 5.325, 5.2, 5.45),
    ('Strip 149 mm', 149, '0.70', 0.645, 0.680, 4.725, 4.6, 4.85),
    ('Strip 149 mm', 149, '0.60', 0.533, 0.568, 3.925, 3.8, 4.05),
    ('Strip 173 mm', 173, '1.60', 1.545, 1.575, 12.925, 12.8, 13.05),
    ('Strip 173 mm', 173, '1.20', 1.159, 1.189, 9.725, 9.6, 9.85),
    ('Strip 173 mm', 173, '1.00', 0.972, 1.002, 8.175, 8.05, 8.3),
    ('Strip 173 mm', 173, '0.90', 0.869, 0.899, 7.325, 7.2, 7.45),
    ('Strip 173 mm', 173, '0.80', 0.760, 0.791, 6.425, 6.3, 6.55),
    ('Strip 173 mm', 173, '0.70', 0.640, 0.670, 5.425, 5.3, 5.55),
    ('Strip 173 mm', 173, '0.60', 0.549, 0.579, 4.675, 4.55, 4.8),
    ('Strip 177 mm', 177, '1.60', 1.510, 1.540, 12.925, 12.8, 13.05),
    ('Strip 177 mm', 177, '1.20', 1.133, 1.162, 9.725, 9.6, 9.85),
    ('Strip 177 mm', 177, '1.00', 0.950, 0.979, 8.175, 8.05, 8.3),
    ('Strip 177 mm', 177, '0.90', 0.849, 0.879, 7.325, 7.2, 7.45),
    ('Strip 177 mm', 177, '0.80', 0.743, 0.773, 6.425, 6.3, 6.55),
    ('Strip 177 mm', 177, '0.70', 0.625, 0.655, 5.425, 5.3, 5.55),
    ('Strip 177 mm', 177, '0.60', 0.537, 0.566, 4.675, 4.55, 4.8),
    ('Strip 189 mm', 189, '1.60', 1.414, 1.442, 12.925, 12.8, 13.05),
    ('Strip 189 mm', 189, '1.20', 1.061, 1.088, 9.725, 9.6, 9.85),
    ('Strip 189 mm', 189, '1.00', 0.889, 0.917, 8.175, 8.05, 8.3),
    ('Strip 189 mm', 189, '0.90', 0.796, 0.823, 7.325, 7.2, 7.45),
    ('Strip 189 mm', 189, '0.80', 0.696, 0.724, 6.425, 6.3, 6.55),
    ('Strip 189 mm', 189, '0.70', 0.586, 0.613, 5.425, 5.3, 5.55),
    ('Strip 189 mm', 189, '0.60', 0.503, 0.530, 4.675, 4.55, 4.8),
    ('Strip 225 mm', 225, '1.60', 1.536, 1.564, 16.7, 16.55, 16.85),
    ('Strip 225 mm', 225, '1.20', 1.151, 1.179, 12.55, 12.4, 12.7),
    ('Strip 225 mm', 225, '1.00', 0.956, 0.984, 10.45, 10.3, 10.6),
    ('Strip 225 mm', 225, '0.90', 0.854, 0.882, 9.35, 9.2, 9.5),
    ('Strip 225 mm', 225, '0.80', 0.743, 0.770, 8.15, 8, 8.3),
    ('Strip 225 mm', 225, '0.70', 0.650, 0.678, 7.15, 7, 7.3),
    ('Strip 225 mm', 225, '0.60', 0.557, 0.585, 6.15, 6, 6.3)
    ) as chart(code, strip_mm, gauge, from_mm, to_mm, std_kg, min_kg, max_kg)
  loop
    select id into v_mold_id from public.pipe_molds where is_active and strip_width_mm = v_row.strip_mm order by created_at, id limit 1;
    if v_mold_id is null then
      if exists(select 1 from public.pipe_molds where lower(btrim(code)) = lower(v_row.code)) then
        raise notice 'Skipped % · %: mold code % is taken by another or inactive mold', v_row.code, v_row.gauge, v_row.code;
        continue;
      end if;
      insert into public.pipe_molds(code, strip_width_mm, is_active) values (v_row.code, v_row.strip_mm, true) returning id into v_mold_id;
    end if;
    if exists(select 1 from public.pipe_gauges where mold_id = v_mold_id and lower(btrim(name)) = lower(v_row.gauge)) then
      raise notice 'Skipped % mm · %: the mold already has this gauge', v_row.strip_mm, v_row.gauge;
      continue;
    end if;
    select g.name into v_clash from public.pipe_gauges g
    where g.mold_id = v_mold_id and g.is_active and g.thickness_from_mm <= v_row.to_mm and v_row.from_mm <= g.thickness_to_mm limit 1;
    if v_clash is not null then
      raise notice 'Skipped % mm · %: overlaps gauge %', v_row.strip_mm, v_row.gauge, v_clash;
      continue;
    end if;
    insert into public.pipe_gauges(mold_id, name, thickness_from_mm, thickness_to_mm, std_weight_per_pipe_kg, std_weight_min_kg,
      std_weight_max_kg, is_active)
    values (v_mold_id, v_row.gauge, v_row.from_mm, v_row.to_mm, v_row.std_kg, v_row.min_kg, v_row.max_kg, true);
  end loop;
  perform private.pipe_write(false);
end;
$$;
revoke all on function private.load_slitting_chart() from public, anon, authenticated;
select private.load_slitting_chart();

commit;
