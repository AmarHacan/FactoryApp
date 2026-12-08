/**
 * Analytics charts (docs/42 FR-ANL-010, 013; ANL-002): how long HR coils wait, machine use. Pipes made per day is in
 * range-logic.ts (FR-ANL-018).
 * Pure functions over the process screens' own lists; read only.
 */
import type { MachineDay } from '../pipe-making/pipe-logic.ts';
import { sinceDate, type StockItem } from './stock-logic.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type WaitBand = 'week' | 'month' | 'older';
export interface WaitBar { band: WaitBand; count: number; kgMilli: number }

/** HR coils by days since receipt: 0–7, 8–30 and over 30 days (FR-ANL-010). */
export function hrWait(items: readonly StockItem[], now: Date): WaitBar[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const week: WaitBar = { band: 'week', count: 0, kgMilli: 0 };
  const month: WaitBar = { band: 'month', count: 0, kgMilli: 0 };
  const older: WaitBar = { band: 'older', count: 0, kgMilli: 0 };
  for (const item of items) {
    const since = sinceDate(item.since);
    const days = Math.round((today - new Date(since.getFullYear(), since.getMonth(), since.getDate()).getTime()) / DAY);
    const bar = days <= 7 ? week : days <= 30 ? month : older;
    bar.count += 1;
    bar.kgMilli += item.kgMilli;
  }
  return [week, month, older];
}

export interface MachineUse { id: string; name: string; mold: string | null; gauge: string | null; hours: number }

/**
 * Hours each pipe making machine ran in the range (this month by default), as the server summed them: each process
 * from its start to its end (or now if running), clipped to the range and to now (FR-ANL-013, 018; ANL-006). Busiest
 * first; mold and gauge are what is on the machine now.
 */
export function machineUse(machines: readonly MachineDay[], hoursById: Readonly<Record<string, number>>): MachineUse[] {
  return machines.map(({ machine }) => ({
    id: machine.id, name: machine.name, mold: machine.mold?.code ?? null, gauge: machine.gauge?.name ?? null, hours: hoursById[machine.id] ?? 0,
  })).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
}

/** % of `whole`, 0–100, rounded. */
export const runPct = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);
