import { supabase } from '@/src/lib/supabase';
import type { Gauge, GaugeInput } from './gauges-logic';

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

/**
 * Data access for Settings → Gauges (docs/37). Every signed-in user can read gauges, molds and machines (RLS select);
 * saving goes only through save_pipe_gauge, which checks Add / edit gauges, the overlap rule and FR-SET-002.
 */
export class GaugesRepository {
  async listGauges(): Promise<Gauge[]> {
    // The foreign keys are named: pipe_runs and pipe_machines also link gauges to molds and machines.
    const { data, error } = await supabase.from('pipe_gauges')
      .select('id, mold_id, name, thickness_from_mm, thickness_to_mm, std_weight_per_pipe_kg, std_weight_min_kg, std_weight_max_kg, is_active, '
        + 'pipe_molds!pipe_gauges_mold_id_fkey(code), pipe_machines!pipe_machines_gauge_id_fkey(name)');
    if (error) throw error;
    type Row = { id: string; mold_id: string; name: string; thickness_from_mm: unknown; thickness_to_mm: unknown;
      std_weight_per_pipe_kg: unknown; std_weight_min_kg: unknown; std_weight_max_kg: unknown; is_active: boolean;
      pipe_molds: { code: string } | null; pipe_machines: { name: string }[] | null };
    return ((data ?? []) as unknown as Row[]).map((row) => ({
      id: String(row.id), moldId: String(row.mold_id), moldCode: String(row.pipe_molds?.code ?? ''), name: String(row.name),
      fromMm: String(row.thickness_from_mm), toMm: String(row.thickness_to_mm), stdKg: text(row.std_weight_per_pipe_kg),
      minKg: text(row.std_weight_min_kg), maxKg: text(row.std_weight_max_kg), isActive: Boolean(row.is_active),
      machines: (row.pipe_machines ?? []).map((machine) => String(machine.name)),
    }));
  }

  async saveGauge(input: GaugeInput): Promise<string> {
    const { data, error } = await supabase.rpc('save_pipe_gauge', {
      p_gauge_id: input.id, p_mold_id: input.moldId, p_name: input.name, p_thickness_from_mm: input.fromMm,
      p_thickness_to_mm: input.toMm, p_std_weight_per_pipe_kg: input.stdKg, p_std_weight_min_kg: input.minKg,
      p_std_weight_max_kg: input.maxKg, p_is_active: input.isActive,
    });
    if (error) throw error;
    return String(data);
  }
}
