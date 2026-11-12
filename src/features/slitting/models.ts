export interface InventoryCoil {
  id: string; coilId: string; thicknessMm: string; widthMm: string; weightKg: string;
  status: 'available' | 'consumed'; sourceReceivingDraftId: string | null;
  parentCoilId: string | null; rootCoilId: string | null; receivedAt: string | null; createdAt: string;
}
export interface BigSlittingOutputInput { coilId: string; widthMm: string; weightKg: string; }
export interface CreateBigSlittingInput {
  operationDate: string; reference: string | null; parentCoilId: string;
  outputs: BigSlittingOutputInput[]; trimWidthMm: string; trimWeightKg: string;
  remarks: string | null; idempotencyKey: string;
}
export interface BigSlittingOperation {
  id: string; operationDate: string; reference: string | null; parentCoilId: string;
  inputWeightKg: string; childOutputWeightKg: string; trimWidthMm: string;
  trimWeightKg: string; varianceKg: string; remarks: string | null; createdAt: string;
  outputs: Array<{ id: string; coilId: string; widthMm: string; weightKg: string }>;
}
