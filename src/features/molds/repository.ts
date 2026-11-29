import { supabase } from '@/src/lib/supabase';
import type { Mold, MoldInput } from './molds-logic';

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

/**
 * Data access for Settings → Molds (docs/36). Every signed-in user can read molds, machines and strips (RLS select);
 * saving goes only through save_pipe_mold, which checks Add / edit molds and FR-SET-001.
 */
export class MoldsRepository {
  async listMolds(): Promise<Mold[]> {
    // The foreign keys are named: pipe_runs and pipe_machines also link molds to machines and gauges.
    const { data, error } = await supabase.from('pipe_molds')
      .select('id, code, width_mm, length_mm, strip_width_mm, is_active, pipe_machines!pipe_machines_mold_id_fkey(name), pipe_gauges!pipe_gauges_mold_id_fkey(count)');
    if (error) throw error;
    type Row = { id: string; code: string; width_mm: unknown; length_mm: unknown; strip_width_mm: unknown; is_active: boolean;
      pipe_machines: { name: string }[] | null; pipe_gauges: { count: number }[] | null };
    return ((data ?? []) as Row[]).map((row) => ({
      id: String(row.id), code: String(row.code), widthMm: text(row.width_mm), lengthMm: text(row.length_mm),
      stripWidthMm: String(row.strip_width_mm), isActive: Boolean(row.is_active),
      machines: (row.pipe_machines ?? []).map((machine) => String(machine.name)),
      gaugeCount: Number(row.pipe_gauges?.[0]?.count ?? 0),
    }));
  }

  /** FR-PIP-030: the width of every ready Small slitting strip, for the missing-width line. */
  async listReadyStripWidths(): Promise<string[]> {
    const { data, error } = await supabase.from('small_slitting_outputs').select('width_mm')
      .eq('output_type', 'strip').eq('status', 'available');
    if (error) throw error;
    return ((data ?? []) as { width_mm: unknown }[]).map((row) => String(row.width_mm));
  }

  async saveMold(input: MoldInput): Promise<string> {
    const { data, error } = await supabase.rpc('save_pipe_mold', {
      p_mold_id: input.id, p_code: input.code, p_width_mm: input.widthMm, p_length_mm: input.lengthMm,
      p_strip_width_mm: input.stripWidthMm, p_is_active: input.isActive,
    });
    if (error) throw error;
    return String(data);
  }
}
