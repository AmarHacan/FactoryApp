import { supabase } from '@/src/lib/supabase';
import type { SaveWashingWeightsInput, StartWashingInput, WashCandidate, WashingRun } from './models';

type Row = Record<string, unknown>;
const one = <T>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : value ?? undefined);

/** child → operation → parent coil code, as embedded by PostgREST. */
const childEmbed = 'child_code,width_mm,big_slitting_operations(parent_coils!big_slitting_operations_parent_coil_id_fkey(coil_code))';
function parentCodeOf(child: Row | undefined): string {
  const operation = one(child?.big_slitting_operations as Row | Row[] | null);
  const parent = one(operation?.parent_coils as Row | Row[] | null);
  return parent?.coil_code ? String(parent.coil_code) : '—';
}

function mapRun(row: Row): WashingRun {
  const coils = ((row.washing_run_coils ?? []) as Row[]).map((coil) => {
    const child = one(coil.big_slitting_children as Row | Row[] | null);
    return {
      id: String(coil.id), childId: String(coil.child_id), childCode: String(child?.child_code ?? '—'),
      parentCode: parentCodeOf(child), widthMm: String(child?.width_mm ?? '0'),
      weightBeforeKg: String(coil.weight_before_kg),
      weightAfterKg: coil.weight_after_kg === null || coil.weight_after_kg === undefined ? null : String(coil.weight_after_kg),
      outAt: (coil.out_at as string | null) ?? null,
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
    const { data, error } = await supabase.from('washing_runs')
      .select(`id,reference,remarks,status,started_at,finished_at,washing_run_coils(id,child_id,weight_before_kg,weight_after_kg,out_at,big_slitting_children(${childEmbed}))`)
      .order('started_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((row) => mapRun(row as unknown as Row));
  }

  async listCandidates(): Promise<WashCandidate[]> {
    const { data, error } = await supabase.from('big_slitting_children')
      .select(`id,weight_kg,${childEmbed},washing_run_coils(weight_after_kg,out_at)`)
      .eq('child_type', 'coil').eq('status', 'available').eq('is_deleted', false)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).flatMap((raw) => {
      const row = raw as unknown as Row;
      const washes = (row.washing_run_coils ?? []) as Row[];
      if (washes.some((wash) => wash.out_at === null)) return []; // in the tank now (FR-WSH-002)
      const done = washes.filter((wash) => wash.out_at !== null)
        .sort((a, b) => String(b.out_at).localeCompare(String(a.out_at)));
      const last = done[0];
      return [{
        childId: String(row.id), childCode: String(row.child_code), parentCode: parentCodeOf(row),
        widthMm: String(row.width_mm), weightBeforeKg: String(last ? last.weight_after_kg : row.weight_kg),
        washCount: done.length, lastWashedAt: last ? String(last.out_at) : null,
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
