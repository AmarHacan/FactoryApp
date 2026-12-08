import { isCoilIdTaken } from '@/src/lib/coil-id-lookup';
import { withOptionalColumns } from '@/src/lib/not-applied';
import { supabase } from '@/src/lib/supabase';
import { coilStageOf, stageFromName } from './slitting-math';
import type { BigSlittingOperation, InventoryCoil, ParentCoil, SaveSlittingRecordsInput, SlittingContext } from './models';

type Row = Record<string, unknown>;
const one = <T>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : value ?? undefined);

const parentColumns = 'id,coil_code,thickness_mm,width_mm,original_weight_kg,status,created_at,receiving_drafts(entry_date)';
/** The coil's stage name (USR-004, PROP-044); until that is applied, the washing and rolling records. */
const STAGE = ',coil_stage';
const operationColumns = (stage: string) => 'id,operation_date,reference,remarks,parent_coil_id,created_at,status,completed_at,completion_tolerance_pct,'
  + 'parent:parent_coils!big_slitting_operations_parent_coil_id_fkey(coil_code,width_mm,thickness_mm,original_weight_kg),'
  + 'big_slitting_children(id,child_code,child_type,width_mm,weight_kg,status,created_at,is_deleted,is_tolerance_waste' + (stage || ',washing_run_coils(out_at),rolling_runs(status)') + ')';

function mapParent(row: Row): ParentCoil {
  const draft = one(row.receiving_drafts as Row | Row[] | null);
  return {
    id: String(row.id), coilId: String(row.coil_code), thicknessMm: String(row.thickness_mm), widthMm: String(row.width_mm),
    originalWeightKg: String(row.original_weight_kg), status: row.status as ParentCoil['status'],
    receivedDate: draft?.entry_date ? String(draft.entry_date) : String(row.created_at).slice(0, 10),
    createdAt: String(row.created_at),
  };
}

function mapOperation(row: Row): BigSlittingOperation {
  const parent = one(row.parent as Row | Row[] | null) ?? {};
  const children = ((row.big_slitting_children ?? []) as Row[])
    .filter((child) => !child.is_deleted)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .map((child) => ({
      id: String(child.id), childCode: String(child.child_code), childType: child.child_type as 'coil' | 'waste',
      // Tolerance waste has no width (FR-SLT-025); "0" keeps width sums exact and is shown as "–".
      widthMm: child.width_mm === null || child.width_mm === undefined ? '0' : String(child.width_mm), weightKg: String(child.weight_kg),
      status: child.status as 'available' | 'recorded' | 'consumed', createdAt: String(child.created_at),
      isToleranceWaste: child.is_tolerance_waste === true,
      // Washing doesn't change the child status, so History reads the wash state from the washing records.
      // USR-004: the server's stage name, as a process may not read the next one's records.
      washState: typeof child.coil_stage === 'string' ? stageFromName(child.coil_stage) : coilStageOf(
        ((child.washing_run_coils ?? []) as Row[]).map((wash) => ({ outAt: (wash.out_at as string | null) ?? null })),
        // One-to-one embed (unique child_id): an object, a one-item list, or null.
        (Array.isArray(child.rolling_runs) ? child.rolling_runs as Row[] : child.rolling_runs ? [child.rolling_runs as Row] : [])
          .map((rolling) => ({ status: String(rolling.status) })),
      ),
    }));
  return {
    id: String(row.id), operationDate: String(row.operation_date), reference: (row.reference as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null, parentCoilId: String(row.parent_coil_id),
    parentCoilCode: String(parent.coil_code ?? '—'), parentWidthMm: String(parent.width_mm ?? '0'),
    parentThicknessMm: String(parent.thickness_mm ?? '0'), originalWeightKg: String(parent.original_weight_kg ?? '0'),
    status: row.status as 'in_progress' | 'completed', completedAt: (row.completed_at as string | null) ?? null,
    completionTolerancePct: row.completion_tolerance_pct === null || row.completion_tolerance_pct === undefined ? null : String(row.completion_tolerance_pct),
    createdAt: String(row.created_at), children,
  };
}

/** Reads use RLS select grants; every write goes through the add_big_slitting_children RPC. */
export class SlittingRepository {
  async listOperations(): Promise<BigSlittingOperation[]> {
    const { data, error } = await withOptionalColumns((stage) => supabase.from('big_slitting_operations').select(operationColumns(stage))
      .eq('is_deleted', false).order('operation_date', { ascending: false }).order('created_at', { ascending: false }), STAGE);
    if (error) throw error;
    return (data ?? []).map((row) => mapOperation(row as unknown as Row));
  }

  /** Parent coils that are Available and have no operation yet (FR-SLT-010), newest received first. */
  async listReadyParents(): Promise<ParentCoil[]> {
    const { data, error } = await supabase.from('parent_coils')
      .select(`${parentColumns},big_slitting_operations!big_slitting_operations_parent_coil_id_fkey(id)`)
      .eq('is_deleted', false).eq('status', 'available').order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? [])
      .filter((row) => ((row as Row).big_slitting_operations as unknown[] | null ?? []).length === 0)
      .map((row) => mapParent(row as Row))
      .sort((a, b) => b.receivedDate.localeCompare(a.receivedDate) || b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * Inventory (FR-SLT-031): slit child coils that aren't acid washed yet. Coil, Available, not deleted and with no
   * washing record at all (not in the tank, never washed). Waste never appears. Newest slit first.
   */
  async listInventory(): Promise<InventoryCoil[]> {
    const { data, error } = await withOptionalColumns((stage) => supabase.from('big_slitting_children')
      .select('id,child_code,width_mm,weight_kg,created_at,'
        + 'big_slitting_operations(operation_date,parent_coils!big_slitting_operations_parent_coil_id_fkey(coil_code,thickness_mm))'
        + (stage || ',washing_run_coils(id)'))
      .eq('child_type', 'coil').eq('status', 'available').eq('is_deleted', false), STAGE);
    if (error) throw error;
    return (data ?? []).flatMap((raw) => {
      const row = raw as unknown as Row;
      if (typeof row.coil_stage === 'string' ? row.coil_stage !== 'slit' : ((row.washing_run_coils ?? []) as Row[]).length > 0) return [];
      const operation = one(row.big_slitting_operations as Row | Row[] | null);
      const parent = one(operation?.parent_coils as Row | Row[] | null);
      return [{
        id: String(row.id), childCode: String(row.child_code), parentCode: String(parent?.coil_code ?? '—'),
        thicknessMm: String(parent?.thickness_mm ?? '0'), widthMm: String(row.width_mm), weightKg: String(row.weight_kg),
        slitDate: operation?.operation_date ? String(operation.operation_date) : String(row.created_at).slice(0, 10),
        createdAt: String(row.created_at),
      }];
    }).sort((a, b) => b.slitDate.localeCompare(a.slitDate) || b.createdAt.localeCompare(a.createdAt)
      || a.childCode.localeCompare(b.childCode, undefined, { numeric: true }));
  }

  async getContext(parentCoilId: string): Promise<SlittingContext> {
    const [parentResult, operationResult] = await Promise.all([
      supabase.from('parent_coils').select(parentColumns).eq('id', parentCoilId).eq('is_deleted', false).maybeSingle(),
      withOptionalColumns((stage) => supabase.from('big_slitting_operations').select(operationColumns(stage)).eq('parent_coil_id', parentCoilId)
        .eq('is_deleted', false).maybeSingle(), STAGE),
    ]);
    if (parentResult.error) throw parentResult.error;
    if (operationResult.error) throw operationResult.error;
    if (!parentResult.data) throw new Error('Parent coil not found.');
    return { parent: mapParent(parentResult.data as unknown as Row), operation: operationResult.data ? mapOperation(operationResult.data as unknown as Row) : null };
  }

  isCoilIdTaken(code: string): Promise<boolean> { return isCoilIdTaken(code); }

  /** Tolerance % of the parent weight (FR-SLT-026). Read-only for every app user; "0" if the row is missing. */
  async getTolerancePct(): Promise<string> {
    const { data, error } = await supabase.from('big_slitting_settings').select('tolerance_pct').maybeSingle();
    if (error) throw error;
    return data ? String((data as Row).tolerance_pct) : '0';
  }

  /**
   * Completes an operation already within the tolerance (FR-SLT-027). The database records the rest as
   * Tolerance waste in the same transaction, refuses more than the tolerance, and does nothing if already completed.
   */
  async completeWithinTolerance(operationId: string): Promise<void> {
    const { error } = await supabase.rpc('complete_big_slitting_operation', { p_operation_id: operationId });
    if (error) throw error;
  }

  /** Saves records in one transaction; the database completes the operation at 0 kg or within the tolerance (FR-SLT-015, 016). */
  async saveRecords(input: SaveSlittingRecordsInput): Promise<string> {
    const { data, error } = await supabase.rpc('add_big_slitting_children', {
      p_operation_date: input.operationDate,
      p_reference: input.reference,
      p_parent_coil_id: input.parentCoilId,
      p_children: input.children.map((child) => ({
        child_code: child.childCode.trim(), child_type: child.childType,
        width_mm: child.widthMm.trim(), weight_kg: child.weightKg.trim(),
      })),
      p_remarks: input.remarks,
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw error;
    if (!data) throw new Error('Big Slitting records were not saved.');
    return data as string;
  }
}
