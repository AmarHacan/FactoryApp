/**
 * Analytics date range (docs/42 FR-ANL-018; AN-RANGE; ANL-004): the presets, the period before, the text and the chart
 * columns. Days are factory time (the phone's time zone, like monthToDate) and include both ends. Pure; read only.
 */
import type { Day } from '../home/process-counts.ts';

export const PRESETS = ['today', 'yesterday', 'last7', 'thisMonth', 'lastMonth', 'custom'] as const;
export type Preset = (typeof PRESETS)[number];

/** A picked range: its preset and the first and last day (both included). */
export interface DateRange { preset: Preset; from: Date; to: Date }

/** Over this many days the chart shows a column per month. */
export const DAILY_MAX = 62;
/** Custom can go back this many months. */
export const MONTHS_BACK = 12;

const day = (date: Date, add = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + add);
const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The days of a preset on `now`'s day (custom keeps the days given). */
export function presetRange(preset: Preset, now: Date, custom?: { from: Date; to: Date }): DateRange {
  const today = day(now);
  switch (preset) {
    case 'today': return { preset, from: today, to: today };
    case 'yesterday': return { preset, from: day(now, -1), to: day(now, -1) };
    case 'last7': return { preset, from: day(now, -6), to: today };
    case 'lastMonth': return { preset, from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 0) };
    case 'custom': if (custom) return { preset, from: day(custom.from), to: day(custom.to) }; return presetRange('thisMonth', now);
    default: return { preset: 'thisMonth', from: new Date(now.getFullYear(), now.getMonth(), 1), to: today };
  }
}

/** The range as a Day window: the start of `from` to the end of `to`. */
export const rangeWindow = (range: Pick<DateRange, 'from' | 'to'>): Day =>
  ({ date: iso(range.from), startMs: day(range.from).getTime(), endMs: day(range.to, 1).getTime() });

/** Days in the range, both ends included. */
export const dayCount = (range: Pick<DateRange, 'from' | 'to'>) =>
  Math.round((day(range.to, 1).getTime() - day(range.from).getTime()) / 86_400_000);

/** Day `n` of `date` shifted back for the comparison: This month uses the same day number last month (null past its end). */
function shiftBack(range: DateRange, date: Date): Date | null {
  if (range.preset === 'thisMonth') {
    const back = new Date(date.getFullYear(), date.getMonth() - 1, date.getDate());
    return back.getDate() === date.getDate() ? back : null;
  }
  return day(date, -dayCount(range));
}

/**
 * The period before, of the same length (FR-ANL-018). This month keeps last month's same days, as before ANL-004:
 * 1–31 Mar compares with 1–28 Feb.
 */
export function previousRange(range: DateRange): { from: Date; to: Date } {
  if (range.preset === 'thisMonth') {
    const from = new Date(range.from.getFullYear(), range.from.getMonth() - 1, 1);
    const lastDay = new Date(range.from.getFullYear(), range.from.getMonth(), 0).getDate();
    return { from, to: new Date(from.getFullYear(), from.getMonth(), Math.min(range.to.getDate(), lastDay)) };
  }
  const n = dayCount(range);
  return { from: day(range.from, -n), to: day(range.from, -1) };
}

/** Custom days: From ≤ To ≤ today, and From at most 12 months back. Returns the problem, or null. */
export function customProblem(from: Date | null, to: Date | null, now: Date): 'missing' | 'order' | 'future' | 'tooOld' | null {
  if (!from || !to) return 'missing';
  if (day(to).getTime() > day(now).getTime()) return 'future';
  if (day(from).getTime() > day(to).getTime()) return 'order';
  if (day(from).getTime() < earliestDay(now).getTime()) return 'tooOld';
  return null;
}

/** The first day Custom can pick: 12 months before today. */
export const earliestDay = (now: Date) => new Date(now.getFullYear(), now.getMonth() - MONTHS_BACK, now.getDate());

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "5 Dec", "1–5 Dec", "15 Nov–5 Dec", "15 Dec 2025–5 Dec 2026" (Chinese: "12月1日–5日", "11月15日–12月5日"). */
export function rangeText(range: Pick<DateRange, 'from' | 'to'>, language: 'en' | 'zh'): string {
  const { from, to } = range;
  const sameYear = from.getFullYear() === to.getFullYear();
  const sameMonth = sameYear && from.getMonth() === to.getMonth();
  if (language === 'zh') {
    const md = (date: Date) => `${date.getMonth() + 1}月${date.getDate()}日`;
    const full = (date: Date) => `${date.getFullYear()}年${md(date)}`;
    if (sameMonth && from.getDate() === to.getDate()) return md(from);
    if (sameMonth) return `${md(from)}–${to.getDate()}日`;
    return sameYear ? `${md(from)}–${md(to)}` : `${full(from)}–${full(to)}`;
  }
  const dm = (date: Date) => `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  const full = (date: Date) => `${dm(date)} ${date.getFullYear()}`;
  if (sameMonth && from.getDate() === to.getDate()) return dm(from);
  if (sameMonth) return `${from.getDate()}–${dm(to)}`;
  return sameYear ? `${dm(from)}–${dm(to)}` : `${full(from)}–${full(to)}`;
}

/** One chart column: a day (or a month over 62 days) of the range, and the same span of the period before. */
export interface Column { from: Date; to: Date; pipes: number; lastFrom: Date | null; lastTo: Date | null; lastPipes: number | null; today: boolean }

/**
 * Pipes made per day of the range, or per month when the range is over 62 days (FR-ANL-009, 018), each with the same
 * span of the period before as the dashed line. Opening bundles are stock entered, not made. Corrected values.
 */
export function rangeColumns(bundles: readonly { createdAt: string; pipes: number; isOpening: boolean }[], range: DateRange, now: Date): Column[] {
  const spans: { from: Date; to: Date }[] = [];
  if (dayCount(range) > DAILY_MAX) {
    for (let from = range.from; from.getTime() <= range.to.getTime(); from = new Date(from.getFullYear(), from.getMonth() + 1, 1)) {
      const end = new Date(from.getFullYear(), from.getMonth() + 1, 0);
      spans.push({ from, to: end.getTime() < range.to.getTime() ? end : range.to });
    }
  } else {
    for (let n = 0; n < dayCount(range); n += 1) spans.push({ from: day(range.from, n), to: day(range.from, n) });
  }
  const made = bundles.filter((bundle) => !bundle.isOpening).map((bundle) => ({ at: Date.parse(bundle.createdAt), pipes: bundle.pipes }));
  const pipesIn = (from: Date, to: Date) => {
    const start = day(from).getTime();
    const end = day(to, 1).getTime();
    return made.reduce((n, bundle) => (bundle.at >= start && bundle.at < end ? n + bundle.pipes : n), 0);
  };
  const today = day(now).getTime();
  return spans.map(({ from, to }) => {
    const lastFrom = shiftBack(range, from);
    const lastTo = shiftBack(range, to);
    return {
      from, to, pipes: pipesIn(from, to), lastFrom, lastTo,
      lastPipes: lastFrom && lastTo ? pipesIn(lastFrom, lastTo) : null,
      today: day(from).getTime() <= today && today <= day(to).getTime(),
    };
  });
}

/** The chart header: the range's pipes and the period before's. */
export const columnTotals = (columns: readonly Column[]) =>
  ({ pipes: columns.reduce((n, column) => n + column.pipes, 0), lastPipes: columns.reduce((n, column) => n + (column.lastPipes ?? 0), 0) });

/** Hours in the range up to now (24 a day, decision 6): Machine use % is out of these. */
export function rangeHours(range: Pick<DateRange, 'from' | 'to'>, now: Date): number {
  const window = rangeWindow(range);
  return Math.max(0, Math.min(window.endMs, now.getTime()) - window.startMs) / 3_600_000;
}

/** The earliest moment the dashboard needs pipe making processes from: the period before, or the 1st of last month. */
export function readFrom(range: DateRange, now: Date): Date {
  const before = previousRange(range).from;
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return before.getTime() < lastMonth.getTime() ? before : lastMonth;
}
