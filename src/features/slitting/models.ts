export interface InventoryCoil {
  id: string; coilId: string; thicknessMm: string; widthMm: string; weightKg: string; remainingWeightKg: string;
  status: 'available' | 'consumed'; sourceReceivingDraftId: string | null;
  parentCoilId: string | null; parentCoilCode: string | null; rootCoilId: string | null; receivedAt: string | null; createdAt: string;
}
export interface BigSlittingOutputInput { coilId: string; widthMm: string; weightKg: string; }
export interface CreateBigSlittingInput {
  operationDate: string; reference: string | null; parentCoilId: string;
  parentWeightBeforeKg: string; parentWeightAfterKg: string;
  outputs: BigSlittingOutputInput[]; trimWidthMm: string; trimWeightKg: string;
  remarks: string | null; idempotencyKey: string;
}
export interface SlittingBatch {
  id: string; batchNumber: number; parentWeightBeforeKg: string; parentWeightAfterKg: string;
  consumedWeightKg: string; childOutputWeightKg: string; trimWidthMm: string; trimWeightKg: string;
  varianceKg: string; remarks: string | null; createdAt: string;
  outputs: Array<{ id: string; coilId: string; widthMm: string; weightKg: string }>;
}
export interface BigSlittingOperation {
  id: string; operationDate: string; reference: string | null; parentCoilId: string;
  parentCoilCode: string; parentWidthMm: string; parentThicknessMm: string; originalWeightKg: string; remainingWeightKg: string;
  inputWeightKg: string; childOutputWeightKg: string; trimWidthMm: string;
  trimWeightKg: string; varianceKg: string; totalConsumedWeightKg: string;
  totalChildOutputWeightKg: string; totalTrimWeightKg: string; totalVarianceKg: string;
  status: 'in_progress' | 'completed'; completedAt: string | null; remarks: string | null; createdAt: string;
  outputs: Array<{ id: string; coilId: string; widthMm: string; weightKg: string; batchId: string | null }>;
  batches: SlittingBatch[];
}