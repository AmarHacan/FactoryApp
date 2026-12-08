/**
 * Analytics › Yield and waste and the waste tile (docs/42 FR-ANL-012, 016, 017; ANL-002). The server sums the range
 * (`analytics_range_totals`, ANL-006, see range-totals.ts); these are the shared names and the yield arithmetic. Kg in
 * milli-kg; read only.
 */
import type { Day } from '../home/process-counts.ts';

export const YIELD_PROCESSES = ['big_slitting', 'washing', 'cold_rolling', 'small_slitting', 'pipe_making'] as const;
export type YieldProcess = (typeof YIELD_PROCESSES)[number];
/** The processes that record waste (FR-ANL-017), in the order the metal moves. */
export const WASTE_PROCESSES = ['big_slitting', 'cold_rolling', 'small_slitting', 'pipe_making'] as const;
export type WasteProcess = (typeof WASTE_PROCESSES)[number];

/** One process this month: kg in and out of what finished, and the waste saved (null: the process records none). */
export interface ProcessYield { process: YieldProcess; inMilli: number; outMilli: number; wasteMilli: number | null }

/** The calendar month before `now`'s, as a Day range (factory time = the phone's time zone, like monthToDate). */
export function lastMonth(now: Date): Day {
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), 1);
  const date = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
  return { date, startMs: start.getTime(), endMs: end.getTime() };
}

export const wasteTotal = (waste: Record<WasteProcess, number>) => WASTE_PROCESSES.reduce((n, process) => n + waste[process], 0);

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
