/**
 * Analytics › Yield and waste and the waste tile (docs/42 FR-ANL-012, 016, 017; ANL-002). Pure functions over the
 * process screens' own lists (Big slitting operations, washing runs, rolling runs, small slitting operations) and the
 * pipe making processes of the month, so the figures match those screens. Kg in milli-kg; read only.
 */
import { bigSlittingWaste, pipeMakingWaste, rollingWaste, smallSlittingWaste, type Day } from '../home/process-counts.ts';
import type { RollingRun } from '../rolling/models.ts';
import type { BigSlittingOperation } from '../slitting/models.ts';
import { storedToMilli } from '../slitting/slitting-math.ts';
import type { SmallOperation } from '../small-slitting/models.ts';
import type { WashingRun } from '../washing/models.ts';

/** A pipe making process with what it took in (strip kg used + waste) and made (bundle kg, corrected). */
export interface MonthRun {
  id: string;
  machineId: string;
  status: 'in_process' | 'finished';
  startedAt: string;
  finishedAt: string | null;
  wasteKg: string | null;
  stripKg: string[];
  bundleKg: string[];
}

export interface YieldInput {
  operations: readonly BigSlittingOperation[];
  washRuns: readonly WashingRun[];
  rollRuns: readonly RollingRun[];
  smallOperations: readonly SmallOperation[];
  pipeRuns: readonly MonthRun[];
}

export const YIELD_PROCESSES = ['big_slitting', 'washing', 'cold_rolling', 'small_slitting', 'pipe_making'] as const;
export type YieldProcess = (typeof YIELD_PROCESSES)[number];
/** The processes that record waste (FR-ANL-017), in the order the metal moves. */
export const WASTE_PROCESSES = ['big_slitting', 'cold_rolling', 'small_slitting', 'pipe_making'] as const;
export type WasteProcess = (typeof WASTE_PROCESSES)[number];

/** One process this month: kg in and out of what finished, and the waste saved (null: the process records none). */
export interface ProcessYield { process: YieldProcess; inMilli: number; outMilli: number; wasteMilli: number | null }

const milli = (value: string | null | undefined) => storedToMilli(value ?? '0');
const sum = (values: readonly (string | null | undefined)[]) => values.reduce((n, value) => n + milli(value), 0);
const within = (iso: string | null | undefined, day: Day) => {
  if (!iso) return false;
  const at = Date.parse(iso);
  return at >= day.startMs && at < day.endMs;
};

/** The calendar month before `now`'s, as a Day range (factory time = the phone's time zone, like monthToDate). */
export function lastMonth(now: Date): Day {
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), 1);
  const date = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
  return { date, startMs: start.getTime(), endMs: end.getTime() };
}

/** Waste saved in the range, per process that records it (FR-ANL-017; the same rule as Home's waste line). */
export function wasteByProcess(input: YieldInput, range: Day): Record<WasteProcess, number> {
  return {
    big_slitting: bigSlittingWaste(input.operations, range),
    cold_rolling: rollingWaste(input.rollRuns, range),
    small_slitting: smallSlittingWaste(input.smallOperations, range),
    pipe_making: pipeMakingWaste(input.pipeRuns.filter((run) => run.status === 'finished'), range),
  };
}

export const wasteTotal = (waste: Record<WasteProcess, number>) => WASTE_PROCESSES.reduce((n, process) => n + waste[process], 0);

/**
 * kg in and out of each process finished in the range (FR-ANL-012):
 * - Big slitting: operations completed (parent weight → coil children; waste children are the waste).
 * - Washing: coils weighed after washing, taken out in the range (weight before → after); no waste record.
 * - Cold rolling: coils finished (weight in → out; coils finished before weights out were recorded have out = in).
 * - Small slitting: operations completed (coil weight → strips).
 * - Pipe making: processes completed (strip kg used + waste → bundle kg, corrected).
 * The waste column is the waste saved in the range (FR-ANL-017), so the waste tile equals its sum.
 */
export function processYields(input: YieldInput, range: Day): ProcessYield[] {
  const waste = wasteByProcess(input, range);
  const big = input.operations.filter((operation) => operation.status === 'completed' && within(operation.completedAt, range));
  const washed = input.washRuns.flatMap((run) => run.coils).filter((coil) => coil.weightAfterKg !== null && within(coil.outAt, range));
  const rolled = input.rollRuns.filter((run) => run.status === 'finished' && within(run.finishedAt, range));
  const small = input.smallOperations.filter((operation) => within(operation.completedAt, range));
  const pipes = input.pipeRuns.filter((run) => run.status === 'finished' && within(run.finishedAt, range));
  return [
    { process: 'big_slitting', inMilli: sum(big.map((operation) => operation.originalWeightKg)),
      outMilli: sum(big.flatMap((operation) => operation.children.filter((child) => child.childType === 'coil').map((child) => child.weightKg))),
      wasteMilli: waste.big_slitting },
    { process: 'washing', inMilli: sum(washed.map((coil) => coil.weightBeforeKg)), outMilli: sum(washed.map((coil) => coil.weightAfterKg)), wasteMilli: null },
    { process: 'cold_rolling', inMilli: sum(rolled.map((run) => run.weightKg)), outMilli: sum(rolled.map((run) => run.weightOutKg ?? run.weightKg)),
      wasteMilli: waste.cold_rolling },
    { process: 'small_slitting', inMilli: sum(small.map((operation) => operation.weightInKg)),
      outMilli: sum(small.flatMap((operation) => operation.outputs.filter((output) => output.outputType === 'strip').map((output) => output.weightKg))),
      wasteMilli: waste.small_slitting },
    { process: 'pipe_making', inMilli: sum(pipes.flatMap((run) => run.stripKg)), outMilli: sum(pipes.flatMap((run) => run.bundleKg)),
      wasteMilli: waste.pipe_making },
  ];
}

/** kg lost = in − out (waste, scrap and weight difference). */
export const lostMilli = (row: ProcessYield) => row.inMilli - row.outMilli;

/** Yield as a fraction (out ÷ in), or null when nothing finished. */
export const yieldOf = (row: ProcessYield): number | null => (row.inMilli > 0 ? row.outMilli / row.inMilli : null);

/** Overall yield HR coil → pipe: the process yields multiplied; a process with nothing finished is left out; null if none. */
export function overallYield(rows: readonly ProcessYield[]): number | null {
  const yields = rows.map(yieldOf).filter((value): value is number => value !== null);
  return yields.length === 0 ? null : yields.reduce((product, value) => product * value, 1);
}

/** "99.2": a fraction as a percentage with one decimal. */
export const pctText = (fraction: number) => (Math.round(fraction * 1000) / 10).toFixed(1);
