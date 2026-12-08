import { childThickness, withOpeningColumns } from '@/src/features/opening/repository';
import { withOptionalColumns } from '@/src/lib/not-applied';
import { supabase } from '@/src/lib/supabase';
import type { SaveWashingWeightsInput, StartWashingInput, WashCandidate, WashingRun } from './models';

type Row = Record<string, unknown>;
const one = <T>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : value ?? undefined);

/** child → operation → parent coil (code and thickness), as embedded by PostgREST; `opening`: the opening columns. */
/** The coil's stage name (USR-004, PROP-044): Washing may not read Cold rolling; until applied, the rolling record. */
const STAGE = ',coil_stage';
const childEmbed = (opening: string, stage: string) => `child_code,width_mm,status,created_at${opening}${stage || ',rolling_runs(id)'},big_slitting_operations(parent_coils!big_slitting_operations_parent_coil_id_fkey(coil_code,thickness_mm))`;
function parentOf(child: Row | undefined): Row | undefined {
  const operation = one(child?.big_slitting_operations as Row | Row[] | null);
  return one(operation?.parent_coils as Row | Row[] | null);
}
function parentCodeOf(child: Row | undefined): string {
  const parent = parentOf(child);
  return parent?.coil_code ? String(parent.coil_code) : '—';
}
const thicknessOf = (child: Row | undefined): string => childThickness(parentOf(child), child);

function mapRun(row: Row): WashingRun {
  const coils = ((row.washing_run_coils ?? []) as Row[]).map((coil) => {
    const child = one(coil.big_slitting_children as Row | Row[] | null);
    return {
      id: String(coil.id), childId: String(coil.child_id), childCode: String(child?.child_code ?? '—'),
      parentCode: parentCodeOf(child), isOpening: Boolean(child?.is_opening), thicknessMm: thicknessOf(child), widthMm: String(child?.width_mm ?? '0'),
      childStatus: String(child?.status ?? ''),
      // One-to-one embed (unique child_id): an object, a one-item list, or null.
      rolled: typeof child?.coil_stage === 'string' ? ['rolling', 'rolled', 'small'].includes(child.coil_stage) : Array.isArray(child?.rolling_runs) ? (child.rolling_runs as unknown[]).length > 0 : Boolean(child?.rolling_runs),
      weightBeforeKg: String(coil.weight_before_kg),
      weightAfterKg: coil.weight_after_kg === null || coil.weight_after_kg === undefined ? null : String(coil.weight_after_kg),
      outAt: (coil.out_at as string | null) ?? null,
      weighedAt: (coil.weighed_at as string | null) ?? null,
    };
  }).sort((a, b) => a.childCode.localeCompare(b.childCode, undefined, { numeric: true }));
  return {
    id: String(row.id), reference: (row.reference as string | null) ?? null, remarks: (row.remarks as string | null) ?? null,
    status: row.status as WashingRun['status'], startedAt: String(row.started_at),
    finishedAt: (row.finished_at as string | null) ?? null, coils,
  };
}

/** Reads use RLS select grants; every write goes through start_washing / save_washing_weights. */
export class WashingRepository {
  async listRuns(): Promise<WashingRun[]> {
    const { data, error } = await withOpeningColumns((opening) => withOptionalColumns((stage) => supabase.from('washing_runs')
      .select(`id,reference,remarks,status,started_at,finished_at,washing_run_coils(id,child_id,weight_before_kg,weight_after_kg,out_at,weighed_at,big_slitting_children(${childEmbed(opening, stage)}))`)
      .order('started_at', { ascending: false }), STAGE));
    if (error) throw error;
    return (data ?? []).map((row) => mapRun(row as unknown as Row));
  }

  /** Ready to wash (FR-WSH-003, 016): available child coils with no washing record at all, newest first. */
  async listCandidates(): Promise<WashCandidate[]> {
    const { data, error } = await withOpeningColumns((opening) => supabase.from('big_slitting_children')
      .select(`id,weight_kg,${childEmbed(opening, '')},washing_run_coils(id)`)
      .eq('child_type', 'coil').eq('status', 'available').eq('is_deleted', false)
      .order('created_at', { ascending: false }));
    if (error) throw error;
    return (data ?? []).flatMap((raw) => {
      const row = raw as unknown as Row;
      if (((row.washing_run_coils ?? []) as Row[]).length > 0) return []; // in the tank or washed: washed once only
      return [{
        childId: String(row.id), childCode: String(row.child_code), parentCode: parentCodeOf(row), isOpening: Boolean(row.is_opening),
        thicknessMm: thicknessOf(row),
        widthMm: String(row.width_mm), weightBeforeKg: String(row.weight_kg), createdAt: String(row.created_at),
      }];
    });
  }

  async startWashing(input: StartWashingInput): Promise<string> {
    const { data, error } = await supabase.rpc('start_washing', {
      p_child_ids: input.childIds, p_started_at: input.startedAt,
      p_reference: input.reference, p_remarks: input.remarks, p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw error;
    if (!data) throw new Error('The wash was not started.');
    return data as string;
  }

  async saveWeights(input: SaveWashingWeightsInput): Promise<string> {
    const { data, error } = await supabase.rpc('save_washing_weights', {
      p_run_id: input.runId,
      p_coils: input.coils.map((coil) => ({ child_id: coil.childId, out_at: coil.outAt, weight_after_kg: coil.weightAfterKg.trim() })),
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw error;
    if (!data) throw new Error('The weights were not saved.');
    return data as string;
  }
}
