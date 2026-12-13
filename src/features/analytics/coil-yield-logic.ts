/**
 * Coil yield (docs/42 FR-ANL-040–043; YC-ENTRY, YC-LIST, YC-COIL; ANL-011, PROP-064, DEC-086). The server traces every HR
 * coil received in the range and sums it (`analytics_coil_yield`, one answer, no row cap, L-41); these pure functions turn
 * the answer into what the screens show. It adds up (Y4): received = pipes + still in process + lost, and lost = the sum of
 * every step's kg in − kg out (waste + weight difference). Kg in milli-kg; read only.
 */
import { storedToMilli } from '../slitting/slitting-math.ts';
import { YIELD_PROCESSES, type YieldProcess } from './yield-logic.ts';

/** Where a coil's kg can still be, in the order the metal moves. */
export const HOLD_STAGES = ['hr', 'slit', 'washing', 'washed', 'rolling', 'rolled', 'strips', 'on_machine'] as const;
export type HoldStage = (typeof HOLD_STAGES)[number];

/** The step kg in each stage is at or waiting for ("at Cold rolling"). */
export const STAGE_STEP: Record<HoldStage, YieldProcess> = {
  hr: 'big_slitting', slit: 'washing', washing: 'washing', washed: 'cold_rolling', rolling: 'cold_rolling',
  rolled: 'small_slitting', strips: 'pipe_making', on_machine: 'pipe_making',
};

/** Red above 8% lost, amber above 7% (FR-ANL-041). */
export const RED_ABOVE = 0.08;
export const AMBER_ABOVE = 0.07;

/** The function's answer, as the API returns it. */
export interface RawCoilYield {
  opening_items?: unknown;
  coils?: {
    id: string; code: string; thickness_mm: unknown; width_mm: unknown; received_on: string; received_kg: unknown; started: boolean;
    slit_coils: unknown; strips: unknown;
    steps: { step: string; in_kg: unknown; out_kg: unknown; waste_kg: unknown }[];
    pipes: { mold_code: string | null; gauge_name: string | null; pipes: unknown; kg: unknown }[];
    in_process: { stage: string; machine: string | null; count: unknown; kg: unknown }[];
  }[];
}

/** One step of a coil: kg in → out, the waste it recorded (null: Washing records none), and in − out − waste. */
export interface CoilStep { step: YieldProcess; inMilli: number; outMilli: number; wasteMilli: number | null; lostMilli: number; diffMilli: number }
export interface CoilPipes { moldCode: string | null; gaugeName: string | null; pipes: number; kgMilli: number }
export interface CoilHold { stage: HoldStage; machine: string | null; count: number; kgMilli: number }
export type CoilState = 'finished' | 'in_progress' | 'not_started';

export interface CoilYield {
  id: string;
  code: string;
  thicknessMm: string;
  widthMm: string;
  receivedOn: string;
  receivedMilli: number;
  slitCoils: number;
  strips: number;
  steps: CoilStep[];
  pipes: CoilPipes[];
  hold: CoilHold[];
  pipesMilli: number;
  holdMilli: number;
  lostMilli: number;
  /** Lost ÷ received, or null for a coil not started ("—"). */
  lostPct: number | null;
  state: CoilState;
  /** The furthest step with kg still in it (In progress only). */
  at: YieldProcess | null;
}

const milli = (value: unknown) => (value === null || value === undefined ? 0 : storedToMilli(String(value)));
const isStage = (value: string): value is HoldStage => (HOLD_STAGES as readonly string[]).includes(value);
const sum = <T>(list: readonly T[], of: (item: T) => number) => list.reduce((n, item) => n + of(item), 0);

export function parseCoilYield(raw: RawCoilYield | null | undefined): { coils: CoilYield[]; openingItems: number } {
  const coils = (raw?.coils ?? []).map((coil): CoilYield => {
    const byStep = new Map(coil.steps.map((step) => [step.step, step]));
    const steps = YIELD_PROCESSES.map((step): CoilStep => {
      const row = byStep.get(step);
      const inMilli = milli(row?.in_kg);
      const outMilli = milli(row?.out_kg);
      const wasteMilli = step === 'washing' ? null : milli(row?.waste_kg);
      return { step, inMilli, outMilli, wasteMilli, lostMilli: inMilli - outMilli, diffMilli: inMilli - outMilli - (wasteMilli ?? 0) };
    });
    const pipes = coil.pipes.map((p) => ({ moldCode: p.mold_code, gaugeName: p.gauge_name, pipes: Number(p.pipes), kgMilli: milli(p.kg) }));
    const hold = coil.in_process.filter((h) => isStage(h.stage))
      .map((h) => ({ stage: h.stage as HoldStage, machine: h.machine, count: Number(h.count), kgMilli: milli(h.kg) }));
    const receivedMilli = milli(coil.received_kg);
    const lostMilli = sum(steps, (step) => step.lostMilli);
    const state: CoilState = !coil.started ? 'not_started' : hold.length === 0 ? 'finished' : 'in_progress';
    const furthest = hold.reduce<HoldStage | null>((far, h) => (far === null || HOLD_STAGES.indexOf(h.stage) > HOLD_STAGES.indexOf(far) ? h.stage : far), null);
    return {
      id: coil.id, code: coil.code, thicknessMm: String(coil.thickness_mm), widthMm: String(coil.width_mm), receivedOn: coil.received_on,
      receivedMilli, slitCoils: Number(coil.slit_coils), strips: Number(coil.strips), steps, pipes, hold,
      pipesMilli: sum(pipes, (p) => p.kgMilli), holdMilli: sum(hold, (h) => h.kgMilli), lostMilli,
      lostPct: state === 'not_started' || receivedMilli <= 0 ? null : lostMilli / receivedMilli,
      state, at: state === 'in_progress' && furthest ? STAGE_STEP[furthest] : null,
    };
  });
  return { coils: sortCoils(coils), openingItems: Number(raw?.opening_items ?? 0) };
}

/** Highest % lost first; coils not started last; then by coil ID. */
export function sortCoils(coils: readonly CoilYield[]): CoilYield[] {
  return [...coils].sort((a, b) => (b.lostPct ?? -1) - (a.lostPct ?? -1) || a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/** Red above 8%, amber above 7%, otherwise none. */
export function lossLevel(pct: number | null): 'red' | 'amber' | null {
  if (pct === null) return null;
  if (pct > RED_ABOVE) return 'red';
  if (pct > AMBER_ABOVE) return 'amber';
  return null;
}

/** "2.50 × 1250": thickness × width, the Size chip's value. */
export const coilSize = (coil: Pick<CoilYield, 'thicknessMm' | 'widthMm'>) => `${Number(coil.thicknessMm).toFixed(2)} × ${Number(coil.widthMm)}`;

/** The sizes in the list, thinnest first. */
export function coilSizes(coils: readonly CoilYield[]): string[] {
  const seen = new Map<string, number>();
  for (const coil of coils) seen.set(coilSize(coil), Number(coil.thicknessMm) * 1e6 + Number(coil.widthMm));
  return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([size]) => size);
}

/** Chips (FR-ANL-041): Finished, In progress (every coil not finished, not started included), and one size. */
export interface CoilFilter { state: 'finished' | 'in_progress' | null; size: string | null }
export const NO_COIL_FILTER: CoilFilter = { state: null, size: null };

export function filterCoils(coils: readonly CoilYield[], filter: CoilFilter): CoilYield[] {
  return coils.filter((coil) => (filter.state === null || (filter.state === 'finished') === (coil.state === 'finished'))
    && (filter.size === null || coilSize(coil) === filter.size));
}

/** The sum bar: coils, kg received, kg of pipes and the overall % lost (of the coils started). */
export function coilTotals(coils: readonly CoilYield[]): { coils: number; receivedMilli: number; pipesMilli: number; lostPct: number | null } {
  const started = coils.filter((coil) => coil.state !== 'not_started');
  const startedMilli = sum(started, (coil) => coil.receivedMilli);
  return {
    coils: coils.length,
    receivedMilli: sum(coils, (coil) => coil.receivedMilli),
    pipesMilli: sum(coils, (coil) => coil.pipesMilli),
    lostPct: startedMilli > 0 ? sum(started, (coil) => coil.lostMilli) / startedMilli : null,
  };
}

/** The steps a coil has reached (kg in), and the largest step loss, which the bar scales to (amber). */
export function reachedSteps(coil: Pick<CoilYield, 'steps'>): { steps: CoilStep[]; maxLost: number } {
  const steps = coil.steps.filter((step) => step.inMilli !== 0 || step.outMilli !== 0);
  return { steps, maxLost: Math.max(0, ...steps.map((step) => step.lostMilli)) };
}
