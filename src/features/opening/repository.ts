import { supabase } from '@/src/lib/supabase';
import type { Line, LineField, StageId } from './opening-logic';

/** Count and kg per stage, from what has been entered so far (FR-OPN-002). */
export type OpeningSummary = Partial<Record<StageId, { count: number; kg: number }>>;

/** What has been entered, and the last applied database part (PROP-016). */
export interface OpeningState { items: OpeningSummary; part: number }

export type SaveResult = { ok: true; count: number } | { ok: false; errors: { line: number; field: LineField; message: string }[] };

/** PostgREST and Postgres codes for a table, column or function that isn't there yet (migration not applied). */
const MISSING = new Set(['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703', '42883']);
export const isNotApplied = (error: { code?: string } | null | undefined) => Boolean(error?.code && MISSING.has(error.code));

/**
 * Slit-coil columns added by PROP-016 part 2 (`big_slitting_children.is_opening`, `thickness_mm`). Process lists ask for
 * them and ask again without them until that part is applied, so they keep working before and after.
 */
export async function withOpeningColumns<T extends { error: { code?: string } | null }>(
  query: (openingColumns: string) => PromiseLike<T>,
): Promise<T> {
  const result = await query(',is_opening,thickness_mm');
  return isNotApplied(result.error) ? query('') : result;
}

/** A slit coil's thickness: its parent coil's, or its own for an opening coil (no parent; docs/39 Data). */
export function childThickness(parent: Record<string, unknown> | undefined, child: Record<string, unknown> | undefined): string {
  const value = parent?.thickness_mm ?? child?.thickness_mm;
  return value === null || value === undefined ? '0' : String(value);
}

/**
 * Data access for Opening stock (docs/39). Admin only: opening_stock_items is readable by admins (RLS) and every
 * write goes through open_stock_save.
 */
export class OpeningRepository {
  /**
   * null while PROP-016 part 1 isn't applied: Settings then hides Opening stock. `part` is the last applied part, found
   * from the column it adds (part 2: child_id), so a stage is offered only once the database can save it.
   */
  async summary(): Promise<OpeningState | null> {
    const read = (columns: string) => supabase.from('opening_stock_items').select(columns).is('deleted_at', null);
    let part = 2;
    let result = await read('stage, weight_kg, child_id');
    if (isNotApplied(result.error)) {
      part = 1;
      result = await read('stage, weight_kg');
    }
    const { data, error } = result;
    if (isNotApplied(error)) return null;
    if (error) throw error;
    const items: OpeningSummary = {};
    for (const row of (data ?? []) as unknown as { stage: StageId; weight_kg: unknown }[]) {
      const item = items[row.stage] ?? { count: 0, kg: 0 };
      item.count += 1;
      item.kg += Number(row.weight_kg);
      items[row.stage] = item;
    }
    return { items, part };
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
