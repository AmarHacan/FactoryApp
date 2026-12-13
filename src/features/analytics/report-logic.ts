/**
 * Daily production report, Excel (docs/42 FR-ANL-014, 017; AN-EXPORT; ANL-003). Turns public.analytics_daily_report
 * (PROP-036) into the workbook's sheets: Summary, then one sheet per process; Pipe making follows the paper Daily Pipe
 * Production Report (a block per machine, a row per size × gauge). Sheet text is fixed English (like the price list,
 * DEC-061). kg have no decimals, thickness two; numbers are numbers; each process sheet ends with a bold Total row.
 * XLS-001 (FR-XLS-001–004): every sheet has the header block ("Production report · <sheet>", the day or period, who
 * downloaded it), column names in full with units, and each row's full factory date and time.
 */
import { FACTORY_TIME_ZONE, factoryDate, factoryDateTime } from '../../lib/factory-time.ts';
import { buildWorkbook, colLetter, XS, xNum, xText, type XCell, type XDownload, type XSheet } from '../../lib/xlsx.ts';

type Num = number | string | null;
type By = string | null;
export interface DailyReport {
  day: string;
  /** The last day, for a Period file (FR-ANL-023, PROP-048); absent or equal to `day` for one day. */
  to?: string;
  receiving: { at: string; code: string; width_mm: Num; thickness_mm: Num; kg: Num; by: By }[];
  big_slitting: { at: string; parent: string; parent_kg: Num; child: string; type: 'coil' | 'waste'; width_mm: Num; kg: Num; by: By }[];
  washing: { start: string; end: string; code: string; kg_in: Num; kg_out: Num; by: By }[];
  rolling: { start: string; end: string; code: string; thickness_in_mm: Num; thickness_out_mm: Num; kg_in: Num; kg_out: Num; waste_kg: Num; by: By }[];
  small_slitting: { at: string; operation: string; coil: string; parent_kg?: Num; type: 'strip' | 'waste'; width_mm: Num; kg: Num; by: By }[];
  pipe_bundles: { at: string; machine_id: string; machine: string; size: string | null; gauge: string | null; pipes: number; kg: Num;
    min_kg: Num; max_kg: Num; by: By }[];
  pipe_machines: { machine_id: string; machine: string; scrap_kg: Num; operators: string | null }[];
}

export const REPORT_PROCESSES = ['receiving', 'big_slitting', 'washing', 'rolling', 'small_slitting', 'pipe_making'] as const;
export type ReportProcess = (typeof REPORT_PROCESSES)[number];

export const PROCESS_SHEET: Record<ReportProcess, string> = {
  receiving: 'HR coil receiving', big_slitting: 'Big slitting', washing: 'Acid washing', rolling: 'Cold rolling',
  small_slitting: 'Small slitting', pipe_making: 'Pipe making',
};

const n = (value: Num | undefined) => (value === null || value === undefined || value === '' ? 0 : Number(value));
const sum = <T>(items: readonly T[], kg: (item: T) => Num) => items.reduce((total, item) => total + n(kg(item)), 0);
const distinct = (values: readonly string[]) => new Set(values).size;

/** "Production_2026-12-05.xlsx" */
export const reportFileName = (day: string) => `Production_${day}.xlsx`;

/** "08:40": a time in factory time. */
export function factoryTime(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: FACTORY_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('hour')}:${part('minute')}`;
}


/** One process's line on the Summary (and the export screen's "made that day"). */
export interface ProcessDay {
  process: ReportProcess;
  entries: number;
  inCount: number | null; inUnit: 'coils' | null;
  outCount: number; outUnit: 'coils' | 'strips' | 'pipes';
  kgIn: number | null; kgOut: number; waste: number | null;
}

/** Per process: entries, what went in and came out, kg and waste (FR-ANL-017). Pipe making waste is the machines' scrap. */
export function processDays(report: DailyReport): ProcessDay[] {
  const bigCoils = report.big_slitting.filter((row) => row.type === 'coil');
  const bigWaste = report.big_slitting.filter((row) => row.type === 'waste');
  const strips = report.small_slitting.filter((row) => row.type === 'strip');
  const smallWaste = report.small_slitting.filter((row) => row.type === 'waste');
  const pipeKg = sum(report.pipe_bundles, (row) => row.kg);
  const scrap = sum(report.pipe_machines, (row) => row.scrap_kg);
  return [
    { process: 'receiving', entries: report.receiving.length, inCount: null, inUnit: null, outCount: report.receiving.length, outUnit: 'coils',
      kgIn: null, kgOut: sum(report.receiving, (row) => row.kg), waste: null },
    { process: 'big_slitting', entries: distinct(report.big_slitting.map((row) => row.parent)), inCount: distinct(report.big_slitting.map((row) => row.parent)),
      inUnit: 'coils', outCount: bigCoils.length, outUnit: 'coils', kgIn: sum(report.big_slitting, (row) => row.kg),
      kgOut: sum(bigCoils, (row) => row.kg), waste: sum(bigWaste, (row) => row.kg) },
    { process: 'washing', entries: report.washing.length, inCount: report.washing.length, inUnit: 'coils', outCount: report.washing.length,
      outUnit: 'coils', kgIn: sum(report.washing, (row) => row.kg_in), kgOut: sum(report.washing, (row) => row.kg_out), waste: null },
    { process: 'rolling', entries: report.rolling.length, inCount: report.rolling.length, inUnit: 'coils', outCount: report.rolling.length,
      outUnit: 'coils', kgIn: sum(report.rolling, (row) => row.kg_in), kgOut: sum(report.rolling, (row) => row.kg_out),
      waste: sum(report.rolling, (row) => row.waste_kg) },
    { process: 'small_slitting', entries: distinct(report.small_slitting.map((row) => row.operation)),
      inCount: distinct(report.small_slitting.map((row) => row.operation)), inUnit: 'coils', outCount: strips.length, outUnit: 'strips',
      kgIn: smallParentKg(report), kgOut: sum(strips, (row) => row.kg), waste: sum(smallWaste, (row) => row.kg) },
    { process: 'pipe_making', entries: report.pipe_bundles.length, inCount: null, inUnit: null,
      outCount: report.pipe_bundles.reduce((total, row) => total + row.pipes, 0), outUnit: 'pipes', kgIn: pipeKg + scrap, kgOut: pipeKg, waste: scrap },
  ];
}

const head = (...names: string[]): XCell[] => names.map((name) => xText(name, XS.head));
const time = (iso: string) => xText(factoryDateTime(iso));
const kg = (value: Num) => xNum(Math.round(n(value)), XS.kg);
const dec2 = (value: Num) => (value === null || value === '' ? null : xNum(n(value), XS.dec2));
const by = (value: By) => (value ? xText(value) : null);
const boldKg = (value: number) => xNum(Math.round(value), XS.boldKg);
const bold = (text: string) => xText(text, XS.bold);

function summarySheet(report: DailyReport, picked: readonly ReportProcess[]): XSheet {
  const rows: XCell[][] = [head('Process', 'Entries', 'Count in', 'Count out', 'Weight in (kg)', 'Weight out (kg)', 'Weight lost (kg)', 'Waste (kg)', 'Yield (%)')];
  const days = processDays(report).filter((day) => picked.includes(day.process));
  for (const day of days) {
    const lost = day.kgIn === null ? null : day.kgIn - day.kgOut;
    rows.push([
      xText(PROCESS_SHEET[day.process]), xNum(day.entries),
      day.inCount === null ? null : xText(`${day.inCount} ${day.inUnit}`, XS.countText), xText(`${day.outCount} ${day.outUnit}`, XS.countText),
      day.kgIn === null ? null : kg(day.kgIn), kg(day.kgOut), lost === null ? null : kg(lost),
      day.waste === null ? null : kg(day.waste),
      day.kgIn ? xNum(Math.round((day.kgOut / day.kgIn) * 1000) / 10, XS.pct) : null,
    ]);
  }
  const lostTotal = days.reduce((total, day) => total + (day.kgIn === null ? 0 : day.kgIn - day.kgOut), 0);
  rows.push([bold('Total'), xNum(days.reduce((total, day) => total + day.entries, 0), XS.bold), null, null, null, null,
    boldKg(lostTotal), boldKg(days.reduce((total, day) => total + (day.waste ?? 0), 0)), null]);
  return { name: 'Summary', rows, widths: [20, 9, 11, 12, 11, 11, 10, 10, 9], tailRows: 1 };
}

function receivingSheet(report: DailyReport): XSheet {
  const rows: XCell[][] = [head('Date and time', 'Coil ID', 'Width (mm)', 'Thickness (mm)', 'Weight (kg)', 'Entered by')];
  for (const row of report.receiving) rows.push([time(row.at), xText(row.code), xNum(n(row.width_mm)), dec2(row.thickness_mm), kg(row.kg), by(row.by)]);
  rows.push([bold('Total'), bold(`${report.receiving.length} coils`), null, null, boldKg(sum(report.receiving, (row) => row.kg)), null]);
  return { name: PROCESS_SHEET.receiving, rows, widths: [17, 16, 10, 13, 10, 16], tailRows: 1 };
}

function bigSlittingSheet(report: DailyReport): XSheet {
  const rows: XCell[][] = [head('Date and time', 'Parent coil ID', 'Parent weight (kg)', 'Child coil ID', 'Width (mm)', 'Weight (kg)', 'Waste (kg)', 'Entered by')];
  for (const row of report.big_slitting) {
    const waste = row.type === 'waste';
    rows.push([time(row.at), xText(row.parent), kg(row.parent_kg), xText(waste ? `${row.child} (waste)` : row.child),
      xNum(n(row.width_mm)), waste ? null : kg(row.kg), waste ? kg(row.kg) : null, by(row.by)]);
  }
  const parents = new Map(report.big_slitting.map((row) => [row.parent, n(row.parent_kg)]));
  const coils = report.big_slitting.filter((row) => row.type === 'coil');
  rows.push([bold('Total'), bold(`${parents.size} parents`), boldKg([...parents.values()].reduce((a, b) => a + b, 0)), bold(`${coils.length} coils`), null,
    boldKg(sum(coils, (row) => row.kg)), boldKg(sum(report.big_slitting.filter((row) => row.type === 'waste'), (row) => row.kg)), null]);
  return { name: PROCESS_SHEET.big_slitting, rows, widths: [17, 16, 10, 20, 10, 10, 10, 16], tailRows: 1 };
}

function washingSheet(report: DailyReport): XSheet {
  const rows: XCell[][] = [head('Start date and time', 'End date and time', 'Coil ID', 'Weight in (kg)', 'Weight out (kg)', 'Weight lost (kg)', 'Entered by')];
  for (const row of report.washing) {
    rows.push([time(row.start), time(row.end), xText(row.code), kg(row.kg_in), kg(row.kg_out), kg(n(row.kg_in) - n(row.kg_out)), by(row.by)]);
  }
  const kgIn = sum(report.washing, (row) => row.kg_in);
  const kgOut = sum(report.washing, (row) => row.kg_out);
  rows.push([bold('Total'), null, bold(`${report.washing.length} coils`), boldKg(kgIn), boldKg(kgOut), boldKg(kgIn - kgOut), null]);
  return { name: PROCESS_SHEET.washing, rows, widths: [17, 17, 18, 10, 10, 10, 16], tailRows: 1 };
}

function rollingSheet(report: DailyReport): XSheet {
  const rows: XCell[][] = [head('Start date and time', 'End date and time', 'Coil ID', 'Thickness in (mm)', 'Thickness out (mm)', 'Weight in (kg)', 'Weight out (kg)', 'Waste (kg)', 'Entered by')];
  for (const row of report.rolling) {
    rows.push([time(row.start), time(row.end), xText(row.code), dec2(row.thickness_in_mm), dec2(row.thickness_out_mm),
      kg(row.kg_in), kg(row.kg_out), kg(row.waste_kg), by(row.by)]);
  }
  rows.push([bold('Total'), null, bold(`${report.rolling.length} coils`), null, null, boldKg(sum(report.rolling, (row) => row.kg_in)),
    boldKg(sum(report.rolling, (row) => row.kg_out)), boldKg(sum(report.rolling, (row) => row.waste_kg)), null]);
  return { name: PROCESS_SHEET.rolling, rows, widths: [17, 17, 18, 11, 12, 10, 10, 10, 16], tailRows: 1 };
}

/** Small slitting's kg in: each coil's parent kg once (PROP-041); strips + waste before PROP-041 is applied. */
function smallParentKg(report: DailyReport): number {
  const parents = new Map<string, number>();
  for (const row of report.small_slitting) {
    const kgIn = row.parent_kg === undefined ? (parents.get(row.operation) ?? 0) + n(row.kg) : n(row.parent_kg);
    parents.set(row.operation, kgIn);
  }
  return [...parents.values()].reduce((a, b) => a + b, 0);
}

/** "97 × 10, 117 × 2": a coil's strips per width, widths ascending. */
export function stripsText(strips: readonly { width_mm: Num }[]): string {
  const counts = new Map<number, number>();
  for (const strip of strips) counts.set(n(strip.width_mm), (counts.get(n(strip.width_mm)) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a - b).map(([width, count]) => `${width} × ${count}`).join(', ');
}

/** Small slitting: one row per small slitting (parent coil) in time order (ANL-005). */
function smallSlittingSheet(report: DailyReport): XSheet {
  const rows: XCell[][] = [head('Date and time', 'Parent coil ID', 'Parent weight (kg)', 'Strip widths (mm)', 'Strip count', 'Strip weight (kg)', 'Waste (kg)', 'Entered by')];
  const operations = [...new Set(report.small_slitting.map((row) => row.operation))];
  const totals = { parentKg: 0, strips: 0, stripKg: 0, wasteKg: 0 };
  for (const operation of operations) {
    const outputs = report.small_slitting.filter((row) => row.operation === operation);
    const first = outputs[0];
    if (!first) continue;
    const strips = outputs.filter((row) => row.type === 'strip');
    const stripKg = sum(strips, (row) => row.kg);
    const wasteKg = sum(outputs.filter((row) => row.type === 'waste'), (row) => row.kg);
    const parentKg = first.parent_kg === undefined ? null : n(first.parent_kg);
    totals.parentKg += parentKg ?? 0; totals.strips += strips.length; totals.stripKg += stripKg; totals.wasteKg += wasteKg;
    rows.push([time(first.at), xText(first.coil), parentKg === null ? null : kg(parentKg),
      strips.length ? xText(stripsText(strips)) : null, xNum(strips.length), kg(stripKg), kg(wasteKg), by(first.by)]);
  }
  rows.push([bold('Total'), bold(`${operations.length} coils`), boldKg(totals.parentKg), null, xNum(totals.strips, XS.bold),
    boldKg(totals.stripKg), boldKg(totals.wasteKg), null]);
  return { name: PROCESS_SHEET.small_slitting, rows, widths: [17, 18, 10, 24, 11, 10, 10, 16], tailRows: 1 };
}

/** "OK", "above" or "below": the average kg per length against the size × gauge's standard range. */
export function rangeState(avg: number, min: Num, max: Num): 'OK' | 'above' | 'below' | null {
  if (min === null || max === null) return null;
  if (avg > n(max)) return 'above';
  if (avg < n(min)) return 'below';
  return 'OK';
}

/** The Weight check words (FR-XLS-004): Within range, or Below / Above range (red). */
export const WEIGHT_CHECK = { OK: 'Within range', below: 'Below range', above: 'Above range' } as const;

const PIPE_HEAD = ['Sr', 'Pipe size', 'Gauge', 'Pipes', 'Avg kg per pipe', 'Standard range (kg per pipe)', 'Total weight (kg)', 'Weight check'];

/** Pipe making like the paper Daily Pipe Production Report: a block per machine, a row per size × gauge. */
function pipeMakingSheet(report: DailyReport, dayText: string): XSheet {
  const rows: XCell[][] = [];
  const merges: string[] = [];
  const machines = report.pipe_machines.length
    ? report.pipe_machines
    : [...new Map(report.pipe_bundles.map((row) => [row.machine_id, { machine_id: row.machine_id, machine: row.machine, scrap_kg: 0, operators: null }])).values()];
  for (const machine of machines) {
    if (rows.length) rows.push([]);
    rows.push([xText(`Machine ${machine.machine} · Operator: ${machine.operators ?? '—'} · ${dayText}`, XS.title)]);
    merges.push(`A${rows.length}:${colLetter(7)}${rows.length}`);
    rows.push(head(...PIPE_HEAD));
    const bundles = report.pipe_bundles.filter((row) => row.machine_id === machine.machine_id);
    const sizes = [...new Set(bundles.map((row) => `${row.size ?? ''}\u0000${row.gauge ?? ''}`))];
    let lengths = 0;
    let total = 0;
    sizes.forEach((key, index) => {
      const group = bundles.filter((row) => `${row.size ?? ''}\u0000${row.gauge ?? ''}` === key);
      const first = group[0];
      if (!first) return;
      const pipes = group.reduce((count, row) => count + row.pipes, 0);
      const kgTotal = sum(group, (row) => row.kg);
      const avg = pipes > 0 ? Math.round((kgTotal / pipes) * 100) / 100 : 0;
      const state = rangeState(avg, first.min_kg, first.max_kg);
      lengths += pipes;
      total += kgTotal;
      rows.push([xNum(index + 1), xText(first.size ?? '—'), xText(first.gauge ?? '—'), xNum(pipes), xNum(avg, XS.dec2),
        first.min_kg === null || first.max_kg === null ? null : xText(`${n(first.min_kg).toFixed(2)}–${n(first.max_kg).toFixed(2)}`),
        kg(kgTotal), state ? xText(WEIGHT_CHECK[state], state === 'OK' ? XS.text : XS.red) : null]);
    });
    rows.push([null, bold('Total'), null, xNum(lengths, XS.bold), null, null, boldKg(total), bold(`Scrap ${Math.round(n(machine.scrap_kg))} kg`)]);
  }
  if (!rows.length) rows.push(head(...PIPE_HEAD));
  // Blocks per machine under the header block: only rows 1–3 frozen and no filter (FR-XLS-001).
  return { name: PROCESS_SHEET.pipe_making, rows, merges, freezeRows: 3, filter: false, widths: [6, 22, 10, 10, 16, 15, 10, 16] };
}

/** "05-12-2026" */
export const dayText = (day: string) => day.split('-').reverse().join('-');

/** Is the report's day (or period) still running at the download? Then row 2 adds " · up to HH:mm" (FR-XLS-002). */
const upTo = (report: DailyReport, at: Date) => {
  const today = factoryDate(at);
  return report.day <= today && (report.to ?? report.day) >= today ? ` · up to ${factoryDateTime(at).slice(11)}` : '';
};

/** Row 2 of a production file: the day, or the period with its number of days (FR-XLS-002). */
export function reportDataTime(report: DailyReport, at: Date): string {
  const to = report.to ?? report.day;
  if (to === report.day) return `Data for: ${dayText(report.day)}, whole day (00:00–23:59, factory time)${upTo(report, at)}`;
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${report.day}T00:00:00Z`)) / 86_400_000) + 1;
  return `Period: ${dayText(report.day)} to ${dayText(to)} (${days} days, factory time)${upTo(report, at)}`;
}

/** Puts the header block on a production sheet: "Production report · <sheet>" and the data time. */
export const withReportHeader = (sheet: XSheet, dataTime: string): XSheet => ({ ...sheet, header: { title: `Production report · ${sheet.name}`, dataTime } });

/** The workbook's sheets: Summary, then the picked processes in the order the metal moves, each with the header block. */
export function reportSheets(report: DailyReport, picked: readonly ReportProcess[], at: Date): XSheet[] {
  const sheets: XSheet[] = [summarySheet(report, picked)];
  const period = report.to !== undefined && report.to !== report.day;
  const when = period ? `${dayText(report.day)} to ${dayText(report.to ?? report.day)}` : dayText(report.day);
  const builders: Record<ReportProcess, () => XSheet> = {
    receiving: () => receivingSheet(report), big_slitting: () => bigSlittingSheet(report), washing: () => washingSheet(report),
    rolling: () => rollingSheet(report), small_slitting: () => smallSlittingSheet(report), pipe_making: () => pipeMakingSheet(report, when),
  };
  for (const process of REPORT_PROCESSES) if (picked.includes(process)) sheets.push(builders[process]());
  const dataTime = reportDataTime(report, at);
  return sheets.map((sheet) => withReportHeader(sheet, dataTime));
}

/** FR-ANL-014: the .xlsx bytes. */
export const buildReportXlsx = (report: DailyReport, picked: readonly ReportProcess[], download: XDownload) =>
  buildWorkbook(reportSheets(report, picked, download.at), download);
