import { supabase } from '@/src/lib/supabase';
import type { BigSlittingOperation, CreateBigSlittingInput, InventoryCoil, SlittingBatch } from './models';

type CoilRow = { id: string; coil_id: string; thickness_mm: number|string; width_mm: number|string; weight_kg: number|string; remaining_weight_kg?: number|string|null; status:'available'|'reserved'|'consumed'; source_receiving_draft_id:string|null; parent_coil_id:string|null; root_coil_id:string|null; received_at:string|null; created_at:string };
const mapCoil=(r:CoilRow):InventoryCoil=>({id:r.id,coilId:r.coil_id,thicknessMm:String(r.thickness_mm),widthMm:String(r.width_mm),weightKg:String(r.weight_kg),remainingWeightKg:String(r.remaining_weight_kg ?? (r.status==='consumed'?0:r.weight_kg)),status:r.status,sourceReceivingDraftId:r.source_receiving_draft_id,parentCoilId:r.parent_coil_id,parentCoilCode:null,rootCoilId:r.root_coil_id,receivedAt:r.received_at,createdAt:r.created_at});
export class SlittingRepository {
 async listAvailableCoils():Promise<InventoryCoil[]>{return this.listInventoryCoils(true);}
 async listInventoryCoils(availableOnly=false):Promise<InventoryCoil[]>{
  let q=supabase.from('inventory_coils').select('id,coil_id,thickness_mm,width_mm,weight_kg,remaining_weight_kg,status,source_receiving_draft_id,parent_coil_id,root_coil_id,received_at,created_at').order('received_at',{ascending:false}).order('created_at',{ascending:false});
  if(availableOnly)q=q.eq('status','available');
  const {data,error}=await q;if(error)throw error;const rows=(data??[]) as CoilRow[];const parentIds=[...new Set(rows.map(r=>r.parent_coil_id).filter((id):id is string=>Boolean(id)))];let parentCodes=new Map<string,string>();if(parentIds.length){const {data:parents,error:parentError}=await supabase.from('inventory_coils').select('id,coil_id').in('id',parentIds);if(parentError)throw parentError;parentCodes=new Map((parents??[]).map(p=>[String(p.id),String(p.coil_id)]));}return rows.map(r=>({...mapCoil(r),parentCoilCode:r.parent_coil_id?parentCodes.get(r.parent_coil_id)??null:null}));
 }
 async postReceivingDraft(id:string):Promise<string>{const {data,error}=await supabase.rpc('post_receiving_draft',{p_receiving_draft_id:id});if(error)throw error;if(!data)throw new Error('Inventory posting did not return a coil ID.');return data as string;}
 async createOperation(input:CreateBigSlittingInput):Promise<string>{
  const {data,error}=await supabase.rpc('add_big_slitting_batch',{
   p_operation_date:input.operationDate,p_reference:input.reference,p_parent_coil_id:input.parentCoilId,
   
   p_outputs:input.outputs.map(x=>({coil_id:x.coilId,width_mm:x.widthMm,weight_kg:x.weightKg})),
   p_trim_width_mm:input.trimWidthMm||'0',p_trim_weight_kg:input.trimWeightKg||'0',
   p_remarks:input.remarks,p_idempotency_key:input.idempotencyKey,
  });if(error)throw error;if(!data)throw new Error('Slitting batch was not saved.');return data as string;
 }
 async completeOperation(id:string):Promise<void>{const {error}=await supabase.rpc('complete_big_slitting_operation',{p_operation_id:id});if(error)throw error;}
 async listOperations():Promise<BigSlittingOperation[]>{
  const {data,error}=await supabase.from('big_slitting_operations').select('id,operation_date,reference,parent_coil_id,input_weight_kg,child_output_weight_kg,trim_width_mm,trim_weight_kg,variance_kg,remarks,created_at,status,completed_at,total_consumed_weight_kg,total_child_output_weight_kg,total_trim_weight_kg,total_variance_kg,parent:inventory_coils!big_slitting_operations_parent_coil_id_fkey(coil_id,width_mm,thickness_mm,weight_kg,remaining_weight_kg),big_slitting_outputs(id,coil_id,width_mm,weight_kg,batch_id),big_slitting_batches(id,batch_number,parent_weight_before_kg,parent_weight_after_kg,consumed_weight_kg,child_output_weight_kg,trim_width_mm,trim_weight_kg,variance_kg,remarks,created_at,big_slitting_outputs(id,coil_id,width_mm,weight_kg))').order('operation_date',{ascending:false}).order('created_at',{ascending:false});
  if(error)throw error;
  return(data??[]).map(raw=>{
   const r=raw as unknown as Record<string,any>;const parent=(Array.isArray(r.parent)?r.parent[0]:r.parent)??{};
   const outputs=(r.big_slitting_outputs??[]) as Record<string,any>[];
   const batches=(r.big_slitting_batches??[]) as Record<string,any>[];
   const mappedBatches:SlittingBatch[]=batches.sort((a,b)=>Number(a.batch_number)-Number(b.batch_number)).map(b=>({id:String(b.id),batchNumber:Number(b.batch_number),parentWeightBeforeKg:b.parent_weight_before_kg==null?null:String(b.parent_weight_before_kg),parentWeightAfterKg:b.parent_weight_after_kg==null?null:String(b.parent_weight_after_kg),consumedWeightKg:b.consumed_weight_kg==null?null:String(b.consumed_weight_kg),childOutputWeightKg:String(b.child_output_weight_kg),trimWidthMm:String(b.trim_width_mm),trimWeightKg:String(b.trim_weight_kg),varianceKg:b.variance_kg==null?null:String(b.variance_kg),remarks:b.remarks as string|null,createdAt:String(b.created_at),outputs:((b.big_slitting_outputs??[]) as Record<string,any>[]).map(o=>({id:String(o.id),coilId:String(o.coil_id),widthMm:String(o.width_mm),weightKg:String(o.weight_kg)}))}));
   return{id:String(r.id),operationDate:String(r.operation_date),reference:r.reference as string|null,parentCoilId:String(r.parent_coil_id),parentCoilCode:String(parent.coil_id??'—'),parentWidthMm:String(parent.width_mm??0),parentThicknessMm:String(parent.thickness_mm??0),originalWeightKg:String(parent.weight_kg??r.input_weight_kg),remainingWeightKg:String(parent.remaining_weight_kg??0),inputWeightKg:String(r.input_weight_kg),childOutputWeightKg:String(r.child_output_weight_kg),trimWidthMm:String(r.trim_width_mm),trimWeightKg:String(r.trim_weight_kg),varianceKg:String(r.variance_kg),totalConsumedWeightKg:String(r.total_consumed_weight_kg??r.input_weight_kg),totalChildOutputWeightKg:String(r.total_child_output_weight_kg??r.child_output_weight_kg),totalTrimWeightKg:String(r.total_trim_weight_kg??r.trim_weight_kg),totalVarianceKg:String(r.total_variance_kg??r.variance_kg),status:(r.status??'completed') as 'in_progress'|'completed',completedAt:r.completed_at as string|null,remarks:r.remarks as string|null,createdAt:String(r.created_at),outputs:outputs.map(o=>({id:String(o.id),coilId:String(o.coil_id),widthMm:String(o.width_mm),weightKg:String(o.weight_kg),batchId:o.batch_id as string|null})),batches:mappedBatches};
  });
 }
}