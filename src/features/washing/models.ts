export type WashingRunStatus = 'in_washing' | 'finished';

/** A child coil that can go into the tank: available, a coil (not waste), and not in an unfinished wash. */
export interface WashCandidate {
  childId: string;
  childCode: string;
  parentCode: string;
  widthMm: string;
  /** Slitting weight, or the weight after the coil's last wash (FR-WSH-004). */
  weightBeforeKg: string;
  washCount: number;
  lastWashedAt: string | null;
}

export interface WashingRunCoil {
  id: string;
  childId: string;
  childCode: string;
  parentCode: string;
  widthMm: string;
  weightBeforeKg: string;
  weightAfterKg: string | null;
  outAt: string | null;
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
