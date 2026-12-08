/**
 * Analytics range totals (docs/42 FR-ANL-012, 013, 016, 017, 018; ANL-006, PROP-043). The server sums the range in
 * `analytics_range_totals`, so a long range is never cut by the API's 1000-row limit (L-41). These pure functions turn
 * its answer into what the screens show. Kg in milli-kg; read only.
 */
import { storedToMilli } from '../slitting/slitting-math.ts';
import { WASTE_PROCESSES, YIELD_PROCESSES, type ProcessYield, type WasteProcess, type YieldProcess } from './yield-logic.ts';

/** The function's answer, as the API returns it. */
export interface RawRangeTotals {
  yields?: { process: string; in_kg: unknown; out_kg: unknown; waste_kg: unknown; count?: unknown }[];
  pipes?: { count: unknown; kg: unknown };
  pipes_by_day?: { day: string; pipes: unknown }[];
  machines?: { machine_id: string; seconds: unknown }[];
}

export interface RangeTotals {
  /** The five processes in the order the metal moves (FR-ANL-012). */
  yields: ProcessYield[];
  /** Pipes made in the range, opening stock left out (FR-ANL-009). */
  pipes: { count: number; kgMilli: number };
  /** Coils finished in Cold rolling (FR-ANL-009 tile). */
  rolledCount: number;
  /** Pipes per factory day, for the per-day chart (FR-ANL-018). */
  pipesByDay: { day: string; pipes: number }[];
  /** Hours each pipe making machine ran in the range (FR-ANL-013), by machine id. */
  machineHours: Record<string, number>;
}

const milli = (value: unknown) => (value === null || value === undefined ? 0 : storedToMilli(String(value)));

export function parseRangeTotals(raw: RawRangeTotals | null | undefined): RangeTotals {
  const rows = new Map((raw?.yields ?? []).map((row) => [row.process, row]));
  return {
    yields: YIELD_PROCESSES.map((process: YieldProcess) => {
      const row = rows.get(process);
      return {
        process, inMilli: milli(row?.in_kg), outMilli: milli(row?.out_kg),
        wasteMilli: process === 'washing' ? null : milli(row?.waste_kg),
      };
    }),
    pipes: { count: Number(raw?.pipes?.count ?? 0), kgMilli: milli(raw?.pipes?.kg) },
    rolledCount: Number(rows.get('cold_rolling')?.count ?? 0),
    pipesByDay: (raw?.pipes_by_day ?? []).map((row) => ({ day: String(row.day), pipes: Number(row.pipes) })),
    machineHours: Object.fromEntries((raw?.machines ?? []).map((row) => [row.machine_id, Number(row.seconds) / 3600])),
  };
}

/** Waste per process that records it (FR-ANL-016, 017): the Yield screen's waste column, so the tile equals its sum. */
export function wasteOf(totals: RangeTotals): Record<WasteProcess, number> {
  const by = Object.fromEntries(totals.yields.map((row) => [row.process, row.wasteMilli ?? 0]));
  return Object.fromEntries(WASTE_PROCESSES.map((process) => [process, by[process] ?? 0])) as Record<WasteProcess, number>;
}

/** Cold rolling tile (FR-ANL-009): coils finished and their kg (weight out, or weight in before weights out were saved). */
export const rolledOf = (totals: RangeTotals) =>
  ({ count: totals.rolledCount, kgMilli: totals.yields.find((row) => row.process === 'cold_rolling')?.outMilli ?? 0 });

/**
 * The per-day pipes as one entry per factory day (midday, Pakistan time), for rangeColumns: the chart then puts each
 * day's pipes in its own column, the same as when it read every bundle.
 */
export const dayEntries = (days: readonly { day: string; pipes: number }[]) =>
  days.map(({ day, pipes }) => ({ createdAt: `${day}T12:00:00+05:00`, pipes, isOpening: false }));
