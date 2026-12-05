import { supabase } from '@/src/lib/supabase';
import type { BundleSetup, Line, LineField, OpeningMachine, StageId } from './opening-logic';

/** Count and kg per stage, from what has been entered so far (FR-OPN-002). */
export type OpeningSummary = Partial<Record<StageId, { count: number; kg: number }>>;

/** What has been entered, and the last applied database part (PROP-016). */
export interface OpeningState { items: OpeningSummary; part: number }

/** An entered item, as See lists it (FR-OPN-009). */
export interface OpeningItem {
  id: string;
  code: string;
  thicknessMm: string;
  widthMm: string;
  weightKg: string;
  machineId: string | null;
  machineName: string | null;
  /** Pipe bundles: pipes, and the mold and gauge it was entered with. */
  pipesQty: string;
  moldCode: string | null;
  gaugeName: string | null;
  createdAt: string;
  /** Normal work has used it: it can't be changed or deleted here. */
  inUse: boolean;
}

export type UpdateResult = { ok: true } | { ok: false; errors: { line: number; field: LineField; message: string }[] };

export type SaveResult = { ok: true; count: number } | { ok: false; errors: { line: number; field: LineField; message: string }[] };

/** PostgREST and Postgres codes for a table, column or function that isn't there yet (migration not applied). */
const MISSING = new Set(['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703', '42883']);
export const isNotApplied = (error: { code?: string } | null | undefined) => Boolean(error?.code && MISSING.has(error.code));

/**
 * Opening columns a process list reads: by default the slit-coil ones from PROP-016 part 2 (`big_slitting_children.is_opening`,
 * `thickness_mm`); strips pass `,is_opening` (part 3). Lists ask for them and ask again without them until that part is
 * applied, so they keep working before and after.
 */
export async function withOpeningColumns<T extends { error: { code?: string } | null }>(
  query: (openingColumns: string) => PromiseLike<T>,
  columns = ',is_opening,thickness_mm',
): Promise<T> {
  const result = await query(columns);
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
   * from the column it adds (part 4: bundle_id, part 3: strip_id, part 2: child_id), so a stage is offered only once the
   * database can save it.
   */
  async summary(): Promise<OpeningState | null> {
    const read = (columns: string) => supabase.from('opening_stock_items').select(columns).is('deleted_at', null);
    let part = 4;
    let result = await read('stage, weight_kg, bundle_id');
    if (isNotApplied(result.error)) { part = 3; result = await read('stage, weight_kg, strip_id'); }
    if (isNotApplied(result.error)) { part = 2; result = await read('stage, weight_kg, child_id'); }
    if (isNotApplied(result.error)) { part = 1; result = await read('stage, weight_kg'); }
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

  /** FR-OPN-006: machines a strip can be entered on: active, with a mold and gauge set; by name. */
  async machines(): Promise<OpeningMachine[]> {
    const { data, error } = await supabase.from('pipe_machines').select('id, name, is_active, '
      + 'mold:pipe_molds!pipe_machines_mold_id_fkey(code, strip_width_mm), '
      + 'gauge:pipe_gauges!pipe_machines_gauge_id_fkey(thickness_from_mm, thickness_to_mm)').eq('is_active', true);
    if (error) throw error;
    type Row = { id: string; name: string; mold: Record<string, unknown> | Record<string, unknown>[] | null;
      gauge: Record<string, unknown> | Record<string, unknown>[] | null };
    const one = <T>(value: T | T[] | null): T | null => (Array.isArray(value) ? value[0] ?? null : value);
    return ((data ?? []) as unknown as Row[]).flatMap((row) => {
      const mold = one(row.mold);
      const gauge = one(row.gauge);
      if (!mold || !gauge) return [];
      return [{ id: String(row.id), name: String(row.name), moldCode: String(mold.code), stripWidthMm: String(mold.strip_width_mm),
        fromMm: String(gauge.thickness_from_mm), toMm: String(gauge.thickness_to_mm) }];
    }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  /** FR-OPN-009: the stage's items, newest first; null while PROP-016 part 5 isn't applied (See is then hidden). */
  async items(stage: StageId): Promise<OpeningItem[] | null> {
    const { data, error } = await supabase.rpc('open_stock_items', { p_stage: stage });
    if (isNotApplied(error)) return null;
    if (error) throw error;
    const text = (value: unknown) => (value === null || value === undefined ? '' : String(value));
    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id), code: String(row.code), thicknessMm: text(row.thickness_mm), widthMm: text(row.width_mm),
      weightKg: text(row.weight_kg), machineId: row.machine_id ? String(row.machine_id) : null,
      machineName: row.machine_name ? String(row.machine_name) : null, pipesQty: text(row.pipes_qty),
      moldCode: row.mold_code ? String(row.mold_code) : null, gaugeName: row.gauge_name ? String(row.gauge_name) : null,
      createdAt: String(row.created_at), inUse: row.in_use === true,
    }));
  }

  /** FR-OPN-009: change one item; problems come back for its fields and nothing changes. A bundle sends its pipes. */
  async update(id: string, line: Pick<Line, 'code' | 'thicknessMm' | 'widthMm' | 'weightKg' | 'pipes'>, bundle: boolean): Promise<UpdateResult> {
    const { data, error } = await supabase.rpc('open_stock_update', {
      p_item_id: id,
      p_line: bundle
        ? { code: line.code.trim(), pipes_qty: line.pipes.trim(), weight_kg: line.weightKg.trim() }
        : { code: line.code.trim(), thickness_mm: line.thicknessMm.trim(), width_mm: line.widthMm.trim(), weight_kg: line.weightKg.trim() },
    });
    if (error) throw error;
    const result = data as { errors?: { line: number; field: LineField; message: string }[] };
    return result.errors ? { ok: false, errors: result.errors } : { ok: true };
  }

  async remove(id: string): Promise<void> {
    const { error } = await supabase.rpc('open_stock_delete', { p_item_id: id });
    if (error) throw error;
  }

  /** Pipe bundles (FR-OPN-007) send pipes and the shared mold and gauge on each line instead of a size. */
  async save(stage: StageId, lines: readonly Line[], idempotencyKey: string, setup?: BundleSetup): Promise<SaveResult> {
    const { data, error } = await supabase.rpc('open_stock_save', {
      p_stage: stage,
      p_lines: lines.map((line) => (stage === 'bundles'
        ? { code: line.code.trim(), pipes_qty: line.pipes.trim(), weight_kg: line.weightKg.trim(), mold_id: setup?.moldId ?? '',
          gauge_id: setup?.gaugeId ?? '' }
        : {
          code: line.code.trim(), thickness_mm: line.thicknessMm.trim(), width_mm: line.widthMm.trim(), weight_kg: line.weightKg.trim(),
          ...(stage === 'on_machine' ? { machine_id: line.machineId } : {}),
        })),
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw error;
    const result = data as { count?: number; errors?: { line: number; field: LineField; message: string }[] };
    if (result.errors) return { ok: false, errors: result.errors };
    return { ok: true, count: Number(result.count ?? 0) };
  }
}
