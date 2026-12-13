/**
 * Production report, period wise and date wise (docs/42 FR-ANL-019–024; AN-PROD, AN-PROD-DAYS, AN-PROD-PROCESS; ANL-007).
 * The server sums each process by factory day and for the whole range in `analytics_production_days` (PROP-048), so a
 * 12-month range is never cut at the API's 1000 rows (L-41). These pure functions turn its answer into the screens'
 * rows and the Period Excel's Date wise sheet. Read only.
 */
import { buildWorkbook, XS, xNum, xText, type XCell, type XDownload, type XSheet } from '../../lib/xlsx.ts';
import { DAILY_MAX } from './range-logic.ts';
import { PROCESS_SHEET, REPORT_PROCESSES, reportDataTime, reportSheets, withReportHeader, type DailyReport, type ReportProcess } from './report-logic.ts';

type Num = number | string | null | undefined;

/** One process's sums for a day or for the range, as the function returns them. */
export interface RawProductionRow {
  day?: string; process: string; entries: Num; in_count: Num; out_count: Num; kg_in: Num; kg_out: Num; waste_kg: Num; bundles: Num;
}
export interface RawProduction { from?: string; to?: string; days?: RawProductionRow[]; totals?: RawProductionRow[] }

/** What a process made in a day, a month or the range. Waste is null where the process records none (FR-ANL-017). */
export interface Made {
  process: ReportProcess;
  entries: number; inCount: number; outCount: number; kgIn: number | null; kgOut: number; waste: number | null; bundles: number;
}

const num = (value: Num) => (value === null || value === undefined || value === '' ? 0 : Number(value));
const isProcess = (value: string): value is ReportProcess => (REPORT_PROCESSES as readonly string[]).includes(value);
const NO_WASTE: readonly ReportProcess[] = ['receiving', 'washing'];

function toMade(row: RawProductionRow & { process: ReportProcess }): Made {
  return {
    process: row.process, entries: num(row.entries), inCount: num(row.in_count), outCount: num(row.out_count),
    kgIn: row.kg_in === null || row.kg_in === undefined ? null : num(row.kg_in), kgOut: num(row.kg_out),
    waste: NO_WASTE.includes(row.process) ? null : num(row.waste_kg), bundles: num(row.bundles),
  };
}

const empty = (process: ReportProcess): Made => ({
  process, entries: 0, inCount: 0, outCount: 0, kgIn: null, kgOut: 0, waste: NO_WASTE.includes(process) ? null : 0, bundles: 0,
});

export interface Production {
  /** The range's total per process, in the order the metal moves (all six, even when nothing was made). */
  totals: Made[];
  /** Per factory day (YYYY-MM-DD): the processes that made something that day, in the order the metal moves. */
  days: Map<string, Made[]>;
}

export function parseProduction(raw: RawProduction | null | undefined): Production {
  const totals = new Map((raw?.totals ?? []).filter((row) => isProcess(row.process)).map((row) => [row.process, toMade(row as RawProductionRow & { process: ReportProcess })]));
  const days = new Map<string, Made[]>();
  for (const row of raw?.days ?? []) {
    if (!row.day || !isProcess(row.process)) continue;
    days.set(row.day, [...(days.get(row.day) ?? []), toMade(row as RawProductionRow & { process: ReportProcess })]);
  }
  for (const [day, rows] of days) days.set(day, sortMade(rows));
  return { totals: REPORT_PROCESSES.map((process) => totals.get(process) ?? empty(process)), days };
}

const sortMade = (rows: Made[]) => [...rows].sort((a, b) => REPORT_PROCESSES.indexOf(a.process) - REPORT_PROCESSES.indexOf(b.process));

/** Did the process make anything (a line on Date wise)? Pipe making scrap alone counts. */
export const madeSomething = (made: Made) => made.entries > 0 || made.outCount > 0 || made.kgOut > 0 || (made.waste ?? 0) > 0;

/** Adds rows of the same process (a month's days). Counts in are added day by day. */
export function addMade(process: ReportProcess, rows: readonly Made[]): Made {
  return rows.filter((row) => row.process === process).reduce<Made>((sum, row) => ({
    process, entries: sum.entries + row.entries, inCount: sum.inCount + row.inCount, outCount: sum.outCount + row.outCount,
    kgIn: row.kgIn === null ? sum.kgIn : (sum.kgIn ?? 0) + row.kgIn, kgOut: sum.kgOut + row.kgOut,
    waste: sum.waste === null && row.waste === null ? null : (sum.waste ?? 0) + (row.waste ?? 0), bundles: sum.bundles + row.bundles,
  }), empty(process));
}

const pad = (n: number) => String(n).padStart(2, '0');
/** YYYY-MM-DD of a local day. */
export const isoDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const fromIso = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y ?? 0, (m ?? 1) - 1, d ?? 1); };

/** A line of Date wise or of one process: a day, or a month over 62 days (FR-ANL-021, P4); first and last day included. */
export interface Bucket { from: string; to: string; month: boolean }

/** The range's days (or months over 62 days), newest first. Months are clipped to the range. */
export function buckets(range: { from: Date; to: Date }): Bucket[] {
  const first = new Date(range.from.getFullYear(), range.from.getMonth(), range.from.getDate());
  const last = new Date(range.to.getFullYear(), range.to.getMonth(), range.to.getDate());
  const days = Math.round((last.getTime() - first.getTime()) / 86_400_000) + 1;
  const list: Bucket[] = [];
  if (days > DAILY_MAX) {
    for (let start = new Date(last.getFullYear(), last.getMonth(), 1); ; start = new Date(start.getFullYear(), start.getMonth() - 1, 1)) {
      const from = start < first ? first : start;
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
      list.push({ from: isoDay(from), to: isoDay(end > last ? last : end), month: true });
      if (start <= first) break;
    }
    return list;
  }
  for (let day = last; day >= first; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1)) {
    list.push({ from: isoDay(day), to: isoDay(day), month: false });
  }
  return list;
}

/** What each process made in a bucket: the processes with something, in the order the metal moves. */
export function bucketMade(production: Production, bucket: Bucket): Made[] {
  const rows = [...production.days].filter(([day]) => day >= bucket.from && day <= bucket.to).flatMap(([, made]) => made);
  return REPORT_PROCESSES.map((process) => addMade(process, rows)).filter(madeSomething);
}

/** A bucket as a range for the store: tapping a day (or month) sets the range to it. */
export const bucketRange = (bucket: Bucket) => ({ from: fromIso(bucket.from), to: fromIso(bucket.to) });

/** The bucket's first day, for its header. */
export const bucketDate = (bucket: Bucket) => fromIso(bucket.from);

/** "Production_2026-12-01_to_2026-12-05.xlsx" (FR-ANL-023). */
export const periodFileName = (from: string, to: string) => `Production_${from}_to_${to}.xlsx`;

/** The Date wise sheet: a row per day (oldest first), kg out per process, a bold Total row (FR-ANL-023). */
export function dateWiseSheet(production: Production, range: { from: Date; to: Date }, picked: readonly ReportProcess[]): XSheet {
  const processes = REPORT_PROCESSES.filter((process) => picked.includes(process));
  const rows: XCell[][] = [['Date', ...processes.map((process) => `${PROCESS_SHEET[process]} output (kg)`)].map((name) => xText(name, XS.head))];
  const totals = processes.map(() => 0);
  const days: string[] = [];
  for (let day = new Date(range.from.getFullYear(), range.from.getMonth(), range.from.getDate()); day <= range.to;
    day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) days.push(isoDay(day));
  for (const day of days) {
    const made = production.days.get(day) ?? [];
    rows.push([xText(day.split('-').reverse().join('-')), ...processes.map((process, index) => {
      const kg = Math.round(made.find((row) => row.process === process)?.kgOut ?? 0);
      totals[index] = (totals[index] ?? 0) + kg;
      return xNum(kg, XS.kg);
    })]);
  }
  rows.push([xText('Total', XS.bold), ...totals.map((kg) => xNum(kg, XS.boldKg))]);
  return { name: 'Date wise', rows, widths: [12, ...processes.map(() => 16)], tailRows: 1 };
}

/** The Period file: Summary, Date wise, then the process sheets for the whole range (FR-ANL-023), each with the header block. */
export function periodSheets(report: DailyReport, production: Production, range: { from: Date; to: Date }, picked: readonly ReportProcess[],
  at: Date): XSheet[] {
  const [summary, ...processes] = reportSheets(report, picked, at);
  const dateWise = withReportHeader(dateWiseSheet(production, range, picked), reportDataTime(report, at));
  return [...(summary ? [summary] : []), dateWise, ...processes];
}

export const buildPeriodXlsx = (report: DailyReport, production: Production, range: { from: Date; to: Date }, picked: readonly ReportProcess[],
  download: XDownload) => buildWorkbook(periodSheets(report, production, range, picked, download.at), download);
