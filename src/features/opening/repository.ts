import { supabase } from '@/src/lib/supabase';
import type { Line, LineField, StageId } from './opening-logic';

/** Count and kg per stage, from what has been entered so far (FR-OPN-002). */
export type OpeningSummary = Partial<Record<StageId, { count: number; kg: number }>>;

export type SaveResult = { ok: true; count: number } | { ok: false; errors: { line: number; field: LineField; message: string }[] };

/** PostgREST and Postgres codes for a table, column or function that isn't there yet (migration not applied). */
const MISSING = new Set(['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703', '42883']);
export const isNotApplied = (error: { code?: string } | null | undefined) => Boolean(error?.code && MISSING.has(error.code));

/**
 * Data access for Opening stock (docs/39). Admin only: opening_stock_items is readable by admins (RLS) and every
 * write goes through open_stock_save.
 */
export class OpeningRepository {
  /** null while PROP-016 part 1 isn't applied: Settings then hides Opening stock. */
  async summary(): Promise<OpeningSummary | null> {
    const { data, error } = await supabase.from('opening_stock_items').select('stage, weight_kg').is('deleted_at', null);
    if (isNotApplied(error)) return null;
    if (error) throw error;
    const summary: OpeningSummary = {};
    for (const row of (data ?? []) as { stage: StageId; weight_kg: unknown }[]) {
      const item = summary[row.stage] ?? { count: 0, kg: 0 };
      item.count += 1;
      item.kg += Number(row.weight_kg);
      summary[row.stage] = item;
    }
    return summary;
  }

  async save(stage: StageId, lines: readonly Line[], idempotencyKey: string): Promise<SaveResult> {
    const { data, error } = await supabase.rpc('open_stock_save', {
      p_stage: stage,
      p_lines: lines.map((line) => ({
        code: line.code.trim(), thickness_mm: line.thicknessMm.trim(), width_mm: line.widthMm.trim(), weight_kg: line.weightKg.trim(),
      })),
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw error;
    const result = data as { count?: number; errors?: { line: number; field: LineField; message: string }[] };
    if (result.errors) return { ok: false, errors: result.errors };
    return { ok: true, count: Number(result.count ?? 0) };
  }
}
