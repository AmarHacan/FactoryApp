export type ParentCoilStatus = 'available' | 'reserved' | 'consumed';
export interface ParentCoil {
  id: string;
  coilId: string;
  thicknessMm: string;
  widthMm: string;
  originalWeightKg: string;
  status: ParentCoilStatus;
  /** Receiving entry date when known, otherwise the parent coil's creation date (YYYY-MM-DD). */
  receivedDate: string;
  createdAt: string;
}
export type BigSlittingChildType = 'coil' | 'waste';
export interface BigSlittingChildInput {
  childCode: string;
  childType: BigSlittingChildType;
  widthMm: string;
  weightKg: string;
}
export interface SaveSlittingRecordsInput {
  operationDate: string;
  reference: string | null;
  parentCoilId: string;
  children: BigSlittingChildInput[];
  remarks: string | null;
  /** One key per save attempt; retrying the same attempt reuses it (FR-SLT-021). */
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
  /** Automatic waste for the weight left within the tolerance (FR-SLT-025). It has no width; widthMm is "0". */
  isToleranceWaste: boolean;
  /** Where a slit coil is after slitting: washing, then Cold rolling (its status stays `available`). */
  washState: WashState;
}
export type WashState = 'none' | 'in_washing' | 'washed' | 'in_rolling' | 'rolled';
export interface BigSlittingOperation {
  id: string;
  operationDate: string;
  reference: string | null;
  remarks: string | null;
  parentCoilId: string;
  parentCoilCode: string;
  parentWidthMm: string;
  parentThicknessMm: string;
  originalWeightKg: string;
  status: 'in_progress' | 'completed';
  completedAt: string | null;
  /** Tolerance % the operation completed under (FR-SLT-029); null while in progress. */
  completionTolerancePct: string | null;
  createdAt: string;
  children: BigSlittingChild[];
}
/** A slit child coil not yet acid washed: the Inventory tab (FR-SLT-031). */
export interface InventoryCoil {
  id: string;
  childCode: string;
  parentCode: string;
  /** Thickness comes from the parent coil. */
  thicknessMm: string;
  widthMm: string;
  weightKg: string;
  /** Operation date (YYYY-MM-DD), shown as "Slit {date}". */
  slitDate: string;
  createdAt: string;
}
/** Everything the Record outputs screen needs for one parent coil. */
export interface SlittingContext { parent: ParentCoil; operation: BigSlittingOperation | null }
