import { isCoilIdTaken } from '@/src/lib/coil-id-lookup';
import { supabase } from '@/src/lib/supabase';
import type { BigSlittingOperation, ParentCoil, SaveSlittingRecordsInput, SlittingContext } from './models';

type Row = Record<string, unknown>;
const one = <T>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : value ?? undefined);

const parentColumns = 'id,coil_code,thickness_mm,width_mm,original_weight_kg,status,created_at,receiving_drafts(entry_date)';
const operationColumns = 'id,operation_date,reference,remarks,parent_coil_id,created_at,status,completed_at,'
  + 'parent:parent_coils!big_slitting_operations_parent_coil_id_fkey(coil_code,width_mm,thickness_mm,original_weight_kg),'
  + 'big_slitting_children(id,child_code,child_type,width_mm,weight_kg,status,created_at,is_deleted)';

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
      widthMm: String(child.width_mm), weightKg: String(child.weight_kg),
      status: child.status as 'available' | 'recorded' | 'consumed', createdAt: String(child.created_at),
    }));
  return {
    id: String(row.id), operationDate: String(row.operation_date), reference: (row.reference as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null, parentCoilId: String(row.parent_coil_id),
    parentCoilCode: String(parent.coil_code ?? '—'), parentWidthMm: String(parent.width_mm ?? '0'),
    parentThicknessMm: String(parent.thickness_mm ?? '0'), originalWeightKg: String(parent.original_weight_kg ?? '0'),
    status: row.status as 'in_progress' | 'completed', completedAt: (row.completed_at as string | null) ?? null,
    createdAt: String(row.created_at), children,
  };
}

/** Reads use RLS select grants; every write goes through the add_big_slitting_children RPC. */
export class SlittingRepository {
  async listOperations(): Promise<BigSlittingOperation[]> {
    const { data, error } = await supabase.from('big_slitting_operations').select(operationColumns)
      .eq('is_deleted', false).order('operation_date', { ascending: false }).order('created_at', { ascending: false });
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

  async getContext(parentCoilId: string): Promise<SlittingContext> {
    const [parentResult, operationResult] = await Promise.all([
      supabase.from('parent_coils').select(parentColumns).eq('id', parentCoilId).eq('is_deleted', false).maybeSingle(),
      supabase.from('big_slitting_operations').select(operationColumns).eq('parent_coil_id', parentCoilId).eq('is_deleted', false).maybeSingle(),
    ]);
    if (parentResult.error) throw parentResult.error;
    if (operationResult.error) throw operationResult.error;
    if (!parentResult.data) throw new Error('Parent coil not found.');
    return { parent: mapParent(parentResult.data as unknown as Row), operation: operationResult.data ? mapOperation(operationResult.data as unknown as Row) : null };
  }

  isCoilIdTaken(code: string): Promise<boolean> { return isCoilIdTaken(code); }

  /** Saves records in one transaction; the database completes the operation when 0 kg is left (FR-SLT-016). */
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
