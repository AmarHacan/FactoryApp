export type WashingRunStatus = 'in_washing' | 'finished';

/** Ready to wash (FR-WSH-003, 016): an available child coil (not waste) that has never been washed. */
export interface WashCandidate {
  childId: string;
  childCode: string;
  parentCode: string;
  /** Opening stock (docs/39 FR-OPN-011): no parent; shows the Opening tag in its place. */
  isOpening: boolean;
  /** From the parent coil. */
  thicknessMm: string;
  widthMm: string;
  /** The slitting weight (FR-WSH-004). */
  weightBeforeKg: string;
  createdAt: string;
}

export interface WashingRunCoil {
  id: string;
  childId: string;
  childCode: string;
  parentCode: string;
  /** Opening stock (docs/39 FR-OPN-011): no parent; shows the Opening tag in its place. */
  isOpening: boolean;
  /** From the parent coil. */
  thicknessMm: string;
  widthMm: string;
  /** Child coil status: `available` until a later stage (Cold rolling) uses it. */
  childStatus: string;
  /** Has a Cold rolling record (in rolling or rolled): no longer in Washing's Inventory (FR-WSH-020). */
  rolled: boolean;
  weightBeforeKg: string;
  weightAfterKg: string | null;
  outAt: string | null;
  /** When the weight after washing was saved (Home's today figure, FR-APP-004). */
  weighedAt: string | null;
}

export interface WashingRun {
  id: string;
  reference: string | null;
  remarks: string | null;
  status: WashingRunStatus;
  startedAt: string;
  finishedAt: string | null;
  coils: WashingRunCoil[];
}

export interface StartWashingInput {
  childIds: string[];
  startedAt: string;
  reference: string | null;
  remarks: string | null;
  idempotencyKey: string;
}

export interface SaveWashingWeightsInput {
  runId: string;
  coils: { childId: string; outAt: string; weightAfterKg: string }[];
  idempotencyKey: string;
}
