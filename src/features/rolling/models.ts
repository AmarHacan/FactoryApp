/** Ready to roll (FR-ROL-003): a washed child coil, not in an open wash, never rolled. */
export interface RollCandidate {
  childId: string;
  childCode: string;
  parentCode: string;
  /** Opening stock (docs/39 FR-OPN-011): no parent; shows the Opening tag in its place. */
  isOpening: boolean;
  /** From the parent coil. */
  thicknessMm: string;
  /** The slitting width. */
  widthMm: string;
  /** The weight after its wash (FR-ROL-013). */
  weightKg: string;
  /** When the wash finished (latest out time). */
  washedAt: string;
}

export interface RollingRun {
  id: string;
  childId: string;
  childCode: string;
  parentCode: string;
  /** Opening stock (docs/39 FR-OPN-011): no parent; shows the Opening tag in its place. */
  isOpening: boolean;
  /** Child coil status: `available` until Small slitting consumes it. */
  childStatus: string;
  thicknessInMm: string;
  widthInMm: string;
  actualThicknessMm: string | null;
  widthOutMm: string | null;
  /** The weight after washing (the weight in). */
  weightKg: string;
  /** Weight after rolling and rolling waste, set at finish (PROP-025); null while rolling or before PROP-025 is applied. */
  weightOutKg: string | null;
  wasteKg: string | null;
  status: 'rolling' | 'finished';
  startedAt: string;
  finishedAt: string | null;
  reference: string | null;
  remarks: string | null;
}

export interface StartRollingInput {
  childId: string;
  startedAt: string;
  reference: string | null;
  remarks: string | null;
  idempotencyKey: string;
}

export interface FinishRollingInput {
  runId: string;
  finishedAt: string;
  actualThicknessMm: string;
  widthMm: string;
  /** The actual weight; null when the database doesn't take it yet (PROP-025 not applied). */
  weightOutKg: string | null;
  idempotencyKey: string;
}
