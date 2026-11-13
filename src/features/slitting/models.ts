export type ParentCoilStatus = 'available' | 'reserved' | 'consumed';
export interface ParentCoil {
  id: string;
  coilId: string;
  thicknessMm: string;
  widthMm: string;
  originalWeightKg: string;
  remainingWeightKg: string;
  status: ParentCoilStatus;
  sourceReceivingDraftId: string | null;
  createdAt: string;
}
// Temporary type alias keeps existing screen imports source-compatible during this refactor.
export type InventoryCoil = ParentCoil;
export type BigSlittingChildType = 'coil' | 'waste';
export interface BigSlittingChildInput {
  childCode: string;
  childType: BigSlittingChildType;
  widthMm: string;
  weightKg: string;
}
export interface CreateBigSlittingInput {
  operationDate: string;
  reference: string | null;
  parentCoilId: string;
  children: BigSlittingChildInput[];
  remarks: string | null;
  idempotencyKey: string;
}
export interface BigSlittingChild {
  id: string;
  childCode: string;
  childType: BigSlittingChildType;
  widthMm: string;
  weightKg: string;
  status: 'available' | 'recorded' | 'consumed';
  createdAt: string;
}
export interface BigSlittingOperation {
  id: string;
  operationDate: string;
  reference: string | null;
  parentCoilId: string;
  parentCoilCode: string;
  parentWidthMm: string;
  parentThicknessMm: string;
  originalWeightKg: string;
  remainingWeightKg: string;
  totalChildWeightKg: string;
  status: 'in_progress' | 'completed';
  completedAt: string | null;
  remarks: string | null;
  createdAt: string;
  children: BigSlittingChild[];
  outputs: { id: string; coilId: string; widthMm: string; weightKg: string; childType: BigSlittingChildType }[];
}
