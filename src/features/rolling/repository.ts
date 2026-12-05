import { childThickness, withOpeningColumns } from '@/src/features/opening/repository';
import { isNotApplied, withOptionalColumns } from '@/src/lib/not-applied';
import { supabase } from '@/src/lib/supabase';
import type { FinishRollingInput, RollCandidate, RollingRun, StartRollingInput } from './models';

type Row = Record<string, unknown>;
const one = <T>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : value ?? undefined);
/** A to-many embed as a list; PostgREST returns an object for a one-to-one embed (unique `child_id`). */
const many = (value: unknown): Row[] => (Array.isArray(value) ? value as Row[] : value ? [value as Row] : []);

/** child → operation → parent coil (code and thickness). */
const parentEmbed = 'big_slitting_operations(parent_coils!big_slitting_operations_parent_coil_id_fkey(coil_code,thickness_mm))';
function parentOf(child: Row | undefined): Row | undefined {
  const operation = one(child?.big_slitting_operations as Row | Row[] | null);
  return one(operation?.parent_coils as Row | Row[] | null);
}
/** The latest finished wash of a coil (weight after washing and when it came out). */
function latestWash(child: Row | undefined): Row | undefined {
  return many(child?.washing_run_coils)
    .filter((wash) => wash.out_at !== null && wash.out_at !== undefined)
    .sort((a, b) => String(b.out_at).localeCompare(String(a.out_at)))[0];
}
const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

function mapRun(row: Row): RollingRun {
  const child = one(row.big_slitting_children as Row | Row[] | null);
  const wash = latestWash(child);
  return {
    id: String(row.id), childId: String(row.child_id), childCode: String(child?.child_code ?? '—'),
    parentCode: String(parentOf(child)?.coil_code ?? '—'), isOpening: Boolean(child?.is_opening), childStatus: String(child?.status ?? ''),
    thicknessInMm: String(row.thickness_in_mm), widthInMm: String(row.width_in_mm),
    actualThicknessMm: text(row.actual_thickness_mm), widthOutMm: text(row.width_out_mm),
    weightKg: String(row.weight_in_kg ?? wash?.weight_after_kg ?? '0'),
    weightOutKg: text(row.weight_out_kg), wasteKg: text(row.waste_kg),
    status: row.status as RollingRun['status'], startedAt: String(row.started_at), finishedAt: text(row.finished_at),
    reference: text(row.reference), remarks: text(row.remarks),
  };
}

/** Reads use RLS select grants; every write goes through start_rolling / finish_rolling (docs/28). */
export class RollingRepository {
  /** Ready to roll (FR-ROL-003, 016): available coils with a finished wash, no open wash and no rolling record. */
  async listCandidates(): Promise<RollCandidate[]> {
    const { data, error } = await withOpeningColumns((opening) => supabase.from('big_slitting_children')
      .select(`id,child_code,width_mm${opening},${parentEmbed},washing_run_coils(weight_after_kg,out_at),rolling_runs(id)`)
      .eq('child_type', 'coil').eq('status', 'available').eq('is_deleted', false));
    if (error) throw error;
    return (data ?? []).flatMap((raw) => {
      const row = raw as unknown as Row;
      const washes = many(row.washing_run_coils);
      if (washes.length === 0 || washes.some((wash) => wash.out_at === null)) return []; // not washed, or in the tank
      if (many(row.rolling_runs).length > 0) return []; // rolled once only
      const wash = latestWash(row);
      const parent = parentOf(row);
      return [{
        childId: String(row.id), childCode: String(row.child_code), parentCode: String(parent?.coil_code ?? '—'),
        isOpening: Boolean(row.is_opening), thicknessMm: childThickness(parent, row), widthMm: String(row.width_mm),
        weightKg: String(wash?.weight_after_kg ?? '0'), washedAt: String(wash?.out_at ?? ''),
      }];
    }).sort((a, b) => b.washedAt.localeCompare(a.washedAt) || a.childCode.localeCompare(b.childCode, undefined, { numeric: true }));
  }

  /** Every rolling with its coil; the screen splits it into In rolling and Inventory. */
  async listRuns(): Promise<RollingRun[]> {
    // The weights exist once PROP-025 is applied; the app works before and after.
    const { data, error } = await withOptionalColumns((weights) => withOpeningColumns((opening) => supabase.from('rolling_runs')
      .select(`id,child_id,thickness_in_mm,width_in_mm,actual_thickness_mm,width_out_mm${weights},status,started_at,finished_at,reference,remarks,`
        + `big_slitting_children(child_code,status${opening},${parentEmbed},washing_run_coils(weight_after_kg,out_at))`)
      .order('started_at', { ascending: false })), ',weight_in_kg,weight_out_kg,waste_kg');
    if (error) throw error;
    return (data ?? []).map((row) => mapRun(row as unknown as Row));
  }

  /** True once PROP-025 is applied: Finish then asks for the actual weight (FR-ROL-006); before that it can't be saved. */
  async weighs(): Promise<boolean> {
    const { error } = await supabase.from('rolling_runs').select('weight_out_kg').limit(0);
    if (isNotApplied(error)) return false;
    if (error) throw error;
    return true;
  }

  async startRolling(input: StartRollingInput): Promise<string> {
    const { data, error } = await supabase.rpc('start_rolling', {
      p_child_id: input.childId, p_started_at: input.startedAt,
      p_reference: input.reference, p_remarks: input.remarks, p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw error;
    if (!data) throw new Error('The rolling was not started.');
    return data as string;
  }

  async finishRolling(input: FinishRollingInput): Promise<string> {
    const { data, error } = await supabase.rpc('finish_rolling', {
      p_run_id: input.runId, p_finished_at: input.finishedAt,
      // Sent as text so PostgreSQL parses the exact decimal (no float rounding).
      p_actual_thickness_mm: input.actualThicknessMm.trim(), p_width_mm: input.widthMm.trim(),
      ...(input.weightOutKg === null ? {} : { p_weight_out_kg: input.weightOutKg.trim() }),
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw error;
    if (!data) throw new Error('The rolling was not finished.');
    return data as string;
  }
}
