/**
 * Analytics charts (docs/42 FR-ANL-009, 010, 013; ANL-002): pipes made per day, how long HR coils wait, machine use.
 * Pure functions over the process screens' own lists; read only.
 */
import type { InventoryBundle, MachineDay } from '../pipe-making/pipe-logic.ts';
import { sinceDate, type StockItem } from './stock-logic.ts';
import type { MonthRun } from './yield-logic.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** One day of the month: pipes made this month, and on the same day number last month (null past its last day). */
export interface PerDay { day: number; pipes: number; lastPipes: number | null }

/**
 * Pipes in bundles made per day this month, up to today, with last month's figure on the same day number (FR-ANL-009).
 * Corrected values; opening bundles are stock entered, not made (as the Pipe production tile).
 */
export function pipesPerDay(bundles: readonly Pick<InventoryBundle, 'createdAt' | 'pipes' | 'isOpening'>[], now: Date): PerDay[] {
  const year = now.getFullYear();
  const month = now.getMonth();
  const lastDays = new Date(year, month, 0).getDate();
  const thisMonth = new Array<number>(now.getDate() + 1).fill(0);
  const lastMonth = new Array<number>(lastDays + 1).fill(0);
  for (const bundle of bundles) {
    if (bundle.isOpening) continue;
    const at = new Date(bundle.createdAt);
    if (at.getFullYear() === year && at.getMonth() === month && at.getDate() <= now.getDate()) thisMonth[at.getDate()] = (thisMonth[at.getDate()] ?? 0) + bundle.pipes;
    const last = new Date(year, month - 1, 1);
    if (at.getFullYear() === last.getFullYear() && at.getMonth() === last.getMonth()) lastMonth[at.getDate()] = (lastMonth[at.getDate()] ?? 0) + bundle.pipes;
  }
  return thisMonth.slice(1).map((pipes, index) => ({ day: index + 1, pipes, lastPipes: index + 1 <= lastDays ? lastMonth[index + 1] ?? 0 : null }));
}

/** The chart header: this month's pipes and last month's for the same days. */
export const perDayTotals = (days: readonly PerDay[]) =>
  ({ pipes: days.reduce((n, day) => n + day.pipes, 0), lastPipes: days.reduce((n, day) => n + (day.lastPipes ?? 0), 0) });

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
 * Hours each pipe making machine ran this month: each process from its start to its end (or now if running), clipped to
 * the 1st of the month (FR-ANL-013). Busiest first; mold and gauge are what is on the machine now.
 */
export function machineUse(machines: readonly MachineDay[], runs: readonly MonthRun[], now: Date): MachineUse[] {
  const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const to = now.getTime();
  return machines.map(({ machine }) => {
    const ms = runs.filter((run) => run.machineId === machine.id).reduce((total, run) => {
      const start = Math.max(from, Date.parse(run.startedAt));
      const end = Math.min(to, run.finishedAt ? Date.parse(run.finishedAt) : to);
      return total + Math.max(0, end - start);
    }, 0);
    return { id: machine.id, name: machine.name, mold: machine.mold?.code ?? null, gauge: machine.gauge?.name ?? null, hours: ms / HOUR };
  }).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
}

/** Hours since the 1st of the month (24 a day, decision 6). */
export const hoursSinceFirst = (now: Date) => (now.getTime() - new Date(now.getFullYear(), now.getMonth(), 1).getTime()) / HOUR;

/** % of `whole`, 0–100, rounded. */
export const runPct = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);
