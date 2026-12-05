import { isCoilIdTaken } from '@/src/lib/coil-id-lookup';
import { withOpeningColumns } from '@/src/features/opening/repository';
import { withOptionalColumns } from '@/src/lib/not-applied';
import { supabase } from '@/src/lib/supabase';
import type { SaveSmallSlittingInput, SmallCandidate, SmallOperation, SmallOutput } from './models';

type Row = Record<string, unknown>;
const one = <T>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : value ?? undefined);
/** A to-many embed as a list; PostgREST returns an object (or null) for a one-to-one embed. */
const many = (value: unknown): Row[] => (Array.isArray(value) ? value as Row[] : value ? [value as Row] : []);
const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

function mapOutput(row: Row): SmallOutput {
  return {
    id: String(row.id), code: String(row.code), outputType: row.output_type as SmallOutput['outputType'],
    widthMm: text(row.width_mm), thicknessMm: String(row.thickness_mm), weightKg: String(row.weight_kg),
    isToleranceWaste: row.is_tolerance_waste === true, weightSource: (text(row.weight_source) as SmallOutput['weightSource']),
    status: row.status as SmallOutput['status'], remainingKg: text(row.remaining_kg), createdAt: String(row.created_at),
  };
}

/** Reads use RLS select grants; every write goes through add_small_slitting_outputs (docs/29). */
export class SmallSlittingRepository {
  /** Available coils (FR-SSL-002): finished rollings whose coil is available and not yet small slit, newest first. */
  async listCandidates(): Promise<SmallCandidate[]> {
    // Weight in = the weight after rolling once PROP-025 is applied (FR-ROL-008); the wash weight before that.
    const { data, error } = await withOptionalColumns((weights) => withOpeningColumns((opening) => supabase.from('rolling_runs')
      .select(`child_id,actual_thickness_mm,width_out_mm${weights},finished_at,`
        + `big_slitting_children(child_code,status,is_deleted${opening},small_slitting_operations(id),washing_run_coils(weight_after_kg,out_at))`)
      .eq('status', 'finished')), ',weight_out_kg');
    if (error) throw error;
    return (data ?? []).flatMap((raw) => {
      const row = raw as unknown as Row;
      const child = one(row.big_slitting_children as Row | Row[] | null);
      if (!child || child.is_deleted || child.status !== 'available' || many(child.small_slitting_operations).length > 0) return [];
      const wash = many(child.washing_run_coils).filter((item) => item.out_at !== null && item.out_at !== undefined)
        .sort((a, b) => String(b.out_at).localeCompare(String(a.out_at)))[0];
      if (!wash) return [];
      return [{
        childId: String(row.child_id), coilCode: String(child.child_code), isOpening: Boolean(child.is_opening), thicknessMm: String(row.actual_thickness_mm),
        widthMm: String(row.width_out_mm), weightKg: String(row.weight_out_kg ?? wash.weight_after_kg), rolledAt: String(row.finished_at),
      }];
    }).sort((a, b) => b.rolledAt.localeCompare(a.rolledAt));
  }

  /** Every operation with its strips and waste, newest first (History, Inventory, the operation screen). */
  async listOperations(): Promise<SmallOperation[]> {
    const { data, error } = await supabase.from('small_slitting_operations')
      .select('id,child_id,thickness_mm,width_mm,weight_in_kg,operation_date,reference,remarks,completed_at,completion_tolerance_pct,created_at,'
        + 'big_slitting_children(child_code),'
        // `*` rather than a column list: remaining_kg exists only once PROP-014 is applied, and naming it would fail
        // before that (DEC-046: the app works before and after).
        + 'small_slitting_outputs(*)')
      .order('operation_date', { ascending: false }).order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((raw) => {
      const row = raw as unknown as Row;
      return {
        id: String(row.id), childId: String(row.child_id), coilCode: String(one(row.big_slitting_children as Row | Row[] | null)?.child_code ?? '—'),
        thicknessMm: String(row.thickness_mm), widthMm: String(row.width_mm), weightInKg: String(row.weight_in_kg),
        operationDate: String(row.operation_date), reference: text(row.reference), remarks: text(row.remarks),
        completedAt: String(row.completed_at), completionTolerancePct: String(row.completion_tolerance_pct), createdAt: String(row.created_at),
        outputs: many(row.small_slitting_outputs).map(mapOutput)
          .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
      };
    });
  }

  /** The shared slitting tolerance % (FR-SSL-009 uses the Big Slitting setting). */
  async getTolerancePct(): Promise<string> {
    const { data, error } = await supabase.from('big_slitting_settings').select('tolerance_pct').maybeSingle();
    if (error) throw error;
    return data ? String((data as Row).tolerance_pct) : '0';
  }

  isCodeTaken(code: string): Promise<boolean> { return isCoilIdTaken(code); }

  async save(input: SaveSmallSlittingInput): Promise<string> {
    const { data, error } = await supabase.rpc('add_small_slitting_outputs', {
      p_operation_date: input.operationDate, p_reference: input.reference, p_child_id: input.childId,
      p_outputs: input.outputs.map((output) => ({
        output_type: output.outputType, code: output.code.trim(), width_mm: output.widthMm?.trim() ?? null,
        weight_kg: output.weightKg.trim(), weight_source: output.weightSource,
      })),
      p_remarks: input.remarks, p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw error;
    if (!data) throw new Error('The small slitting records were not saved.');
    return data as string;
  }
}
