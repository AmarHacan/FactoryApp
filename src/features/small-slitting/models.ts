/** Available coils (FR-SSL-002): a rolled coil, status available, not yet small slit. */
export interface SmallCandidate {
  childId: string;
  coilCode: string;
  /** Opening stock (docs/39 FR-OPN-011): no parent; shows the Opening tag in its place. */
  isOpening: boolean;
  /** Actual thickness after rolling. */
  thicknessMm: string;
  /** Width after rolling. */
  widthMm: string;
  /** Weight after washing (rolling doesn't weigh). */
  weightKg: string;
  rolledAt: string;
}

export interface SmallOutput {
  id: string;
  code: string;
  outputType: 'strip' | 'waste';
  /** Null for waste (FR-SSL-020). */
  widthMm: string | null;
  thicknessMm: string;
  weightKg: string;
  isToleranceWaste: boolean;
  weightSource: 'width' | 'typed' | null;
  /** `in_process`: loaded on a pipe machine, or still loaded from an earlier day (PROP-014, DEC-046). */
  status: 'available' | 'in_process' | 'consumed' | 'recorded';
  /** Weight left on a strip (PROP-014); null for waste, or before PROP-014 is applied. */
  remainingKg: string | null;
  createdAt: string;
}

export interface SmallOperation {
  id: string;
  childId: string;
  coilCode: string;
  thicknessMm: string;
  widthMm: string;
  weightInKg: string;
  operationDate: string;
  reference: string | null;
  remarks: string | null;
  completedAt: string;
  completionTolerancePct: string;
  createdAt: string;
  outputs: SmallOutput[];
}

export interface SmallOutputInput {
  outputType: 'strip' | 'waste';
  code: string;
  widthMm: string | null;
  weightKg: string;
  weightSource: 'width' | 'typed' | null;
}

export interface SaveSmallSlittingInput {
  operationDate: string;
  reference: string | null;
  childId: string;
  outputs: SmallOutputInput[];
  remarks: string | null;
  idempotencyKey: string;
}
