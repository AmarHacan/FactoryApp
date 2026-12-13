import { FACTORY_TIME_ZONE, factoryDateTime } from '../../lib/factory-time.ts';
import { buildWorkbook, XS, xNum, xText, type XCell, type XDownload, type XSheet } from '../../lib/xlsx.ts';
import { inYard, sizeKey, yardPart, type InventoryBundle } from '../pipe-making/pipe-logic.ts';
import { storedToMilli } from '../slitting/slitting-math.ts';
import type { Gauge } from '../gauges/gauges-logic.ts';
import type { Mold } from '../molds/molds-logic.ts';
import type { PipeLocks } from './pipe-filter.ts';
import { pipeSizes, yardStock, type PipeSize } from './stock-logic.ts';

/**
 * Pipe stock as Excel (ANL-010; analytics-frd FR-ANL-037–039; PROP-062, DEC-084): the pipes in the yard at the moment of
 * download, from the same bundles and grouping as Analytics › Pipe inventory (pipeSizes, yardPart), so the file always
 * matches the screen. Three sheets: Stock report, By size, Bundles. Sheet text is fixed English (like the production
 * report, DEC-061). No money and no customer names (X4): locked pipes are only a count.
 * Locks (lead, 13 Dec): Sales locks are per gauge, so each gauge's locked pipes go to its bundles oldest first, capped at
 * the pipes in the yard (Locked + Free = Pipes on every sheet). Without lock read access the Locked and Free cells stay
 * empty, never 0.
 * XLS-001 (FR-XLS-001–004): each sheet has the header block ("Pipe stock · <sheet>", "Data as of", who downloaded it),
 * column names in full with units, and the Bundles sheet's Made at with its time. XLS-001 addition (FR-XLS-007, E9–E13):
 * the first sheet is the owner's Stock report (every active gauge of every active size, even at zero), replacing Size × gauge.
 */

const SHEETS = ['Stock report', 'By size', 'Bundles'] as const;

/** Factory-time parts of a moment. */
function parts(at: Date) {
  const list = new Intl.DateTimeFormat('en-GB', { timeZone: FACTORY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const part = (type: string) => list.find((item) => item.type === type)?.value ?? '';
  return { y: part('year'), m: part('month'), d: part('day'), hh: part('hour'), mm: part('minute') };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (p: ReturnType<typeof parts>) => `${Number(p.d)} ${MONTHS[Number(p.m) - 1]} ${p.y}`;

/** "Pipe_stock_2026-12-13_1540.xlsx" (factory time). */
export function pipeStockFileName(at: Date): string {
  const p = parts(at);
  return `Pipe_stock_${p.y}-${p.m}-${p.d}_${p.hh}${p.mm}.xlsx`;
}

/** "13 Dec 2026, 15:40" (factory time). */
export function pipeStockTime(at: Date): string {
  const p = parts(at);
  return `${dayText(p)}, ${p.hh}:${p.mm}`;
}

/** Locked pipes per bundle id: each gauge's locks given to its bundles oldest first, at most each bundle's yard pipes. */
export function bundleLocks(bundles: readonly InventoryBundle[], locks: PipeLocks): Map<string, number> | null {
  if (!locks) return null;
  const left = new Map(locks);
  const out = new Map<string, number>();
  for (const bundle of oldestFirst(inYard(bundles))) {
    const key = sizeKey(bundle);
    const take = Math.max(0, Math.min(left.get(key) ?? 0, yardPart(bundle).pipes));
    out.set(bundle.id, take);
    if (take > 0) left.set(key, (left.get(key) ?? 0) - take);
  }
  return out;
}

const oldestFirst = (bundles: readonly InventoryBundle[]) => [...bundles].sort((a, b) =>
  a.createdAt.localeCompare(b.createdAt) || a.code.localeCompare(b.code, undefined, { numeric: true }));

const kgOf = (bundle: InventoryBundle) => storedToMilli(yardPart(bundle).weightKg);
const decimal = (stored: string | null) => (stored ? storedToMilli(stored) / 1000 : null);
const range = (min: string | null, max: string | null) => {
  const [lo, hi] = [decimal(min), decimal(max)];
  if (lo === null && hi === null) return '';
  return `${lo === null ? '' : lo.toFixed(2)}–${hi === null ? '' : hi.toFixed(2)}`;
};

/** One row's figures, before cells. */
interface Figures { bundles: number; pipes: number; kgMilli: number; locked: number | null; below: number; above: number }

function figures(list: readonly InventoryBundle[], locked: Map<string, number> | null): Figures {
  return {
    bundles: list.length,
    pipes: list.reduce((n, b) => n + yardPart(b).pipes, 0),
    kgMilli: list.reduce((n, b) => n + kgOf(b), 0),
    locked: locked ? list.reduce((n, b) => n + (locked.get(b.id) ?? 0), 0) : null,
    below: list.filter((b) => b.tolerance === 'below').length,
    above: list.filter((b) => b.tolerance === 'above').length,
  };
}

const bundlesOf = (size: PipeSize) => size.gauges.flatMap((gauge) => gauge.size.bundles);
const txt = (v: string) => (v ? xText(v) : null);
const cell = (v: number | null, s?: (typeof XS)[keyof typeof XS]) => (v === null ? null : xNum(v, s));
const head = (names: readonly string[]) => names.map((name) => xText(name, XS.head));
/** Row 2 (FR-XLS-002): a snapshot at the download. */
const dataAsOf = (at: Date, note?: string) => `Data as of: ${factoryDateTime(at)} (factory time)${note ? ` · ${note}` : ''}`;
export const LOCK_NOTE = 'Locked pipes are per gauge, given to its bundles oldest first';

/** One gauge of one pipe size: a Stock report row (FR-XLS-007). */
export interface StockGauge {
  moldId: string | null; moldCode: string | null; widthMm: string | null; lengthMm: string | null;
  gaugeId: string | null; gaugeName: string | null; fromMm: string | null; toMm: string | null; minKg: string | null; maxKg: string | null;
}

/** The active gauges of the active pipe sizes (Settings), from the molds and gauges lists. */
export function stockGauges(molds: readonly Mold[], gauges: readonly Gauge[]): StockGauge[] {
  const active = new Map(molds.filter((mold) => mold.isActive).map((mold) => [mold.id, mold]));
  return gauges.filter((gauge) => gauge.isActive && active.has(gauge.moldId)).map((gauge) => {
    const mold = active.get(gauge.moldId);
    return { moldId: gauge.moldId, moldCode: mold?.code ?? gauge.moldCode, widthMm: mold?.widthMm ?? null, lengthMm: mold?.lengthMm ?? null,
      gaugeId: gauge.id, gaugeName: gauge.name, fromMm: gauge.fromMm, toMm: gauge.toMm, minKg: gauge.minKg, maxKg: gauge.maxKg };
  });
}

/** A Stock report line: the gauge, and its yard pipes, kg and free pipes (yard − locked; all of them without lock access). */
export interface StockLine { gauge: StockGauge; pipes: number; kgMilli: number; free: number }

const two = (stored: string | null) => (stored === null ? '' : (storedToMilli(stored) / 1000).toFixed(2));

/**
 * The Stock report's lines: every active gauge of every active size, even at zero, plus any size × gauge with pipes in the
 * yard that is not in that list (inactive, or no gauge), so the totals always match the screen. By size code, then
 * thickness thickest first.
 */
export function stockLines(bundles: readonly InventoryBundle[], locks: PipeLocks, gauges: readonly StockGauge[]): StockLine[] {
  const yard = inYard(bundles);
  const locked = bundleLocks(yard, locks);
  const key = (moldId: string | null, gaugeId: string | null) => `${moldId ?? ''}:${gaugeId ?? ''}`;
  const lines = new Map<string, StockLine>(gauges.map((gauge) => [key(gauge.moldId, gauge.gaugeId), { gauge, pipes: 0, kgMilli: 0, free: 0 }]));
  for (const bundle of yard) {
    const k = sizeKey(bundle);
    let line = lines.get(k);
    if (!line) {
      line = { gauge: { moldId: bundle.moldId, moldCode: bundle.moldCode, widthMm: bundle.moldWidthMm, lengthMm: bundle.moldLengthMm,
        gaugeId: bundle.gaugeId, gaugeName: bundle.gaugeName, fromMm: null, toMm: null, minKg: bundle.standard.minKg, maxKg: bundle.standard.maxKg },
        pipes: 0, kgMilli: 0, free: 0 };
      lines.set(k, line);
    }
    const pipes = yardPart(bundle).pipes;
    line.pipes += pipes;
    line.kgMilli += kgOf(bundle);
    line.free += pipes - (locked?.get(bundle.id) ?? 0);
  }
  const thick = (line: StockLine) => (line.gauge.fromMm === null ? -1 : storedToMilli(line.gauge.fromMm));
  return [...lines.values()].sort((a, b) => (a.gauge.moldCode ?? '￿').localeCompare(b.gauge.moldCode ?? '￿', undefined, { numeric: true })
    || (a.gauge.moldId ?? '').localeCompare(b.gauge.moldId ?? '') || thick(b) - thick(a)
    || (a.gauge.gaugeName ?? '').localeCompare(b.gauge.gaugeName ?? '', undefined, { numeric: true }));
}

/** Row 5 of the Stock report: the column names in Chinese, as the owner's sheet (FR-XLS-007). */
export const STOCK_REPORT_ZH = ['序号', '厚度 (毫米)', '规格', '钢管尺寸 (毫米)', '可用根数 (扣除锁定)', '总重量 (公斤)', '平均每根重量', '标准重量范围'];

/** The Stock report sheet (FR-XLS-007): the size cell merged down; free pipes green, weight peach, an average outside its range yellow. */
export function stockReportSheet(lines: readonly StockLine[], at: Date, locksShown: boolean): XSheet {
  const rows: XCell[][] = [head(['Sr No.', 'Thickness (mm)', 'Gauge', 'Pipe size (mm)', 'Free pipes (after hold)', 'Total weight (kg)',
    'Avg kg per pipe', 'Standard range (kg per pipe)']), head(STOCK_REPORT_ZH)];
  const merges: string[] = [];
  const dash = (style: (typeof XS)[keyof typeof XS]) => xText('-', style);
  let start = 0;
  lines.forEach((line, index) => {
    const { gauge } = line;
    const first = index === 0 || lines[index - 1]?.gauge.moldId !== gauge.moldId || lines[index - 1]?.gauge.moldCode !== gauge.moldCode;
    if (first) start = rows.length + 1;
    const wl = gauge.widthMm && gauge.lengthMm ? ` (${Number(gauge.widthMm)}*${Number(gauge.lengthMm)})` : '';
    const thickness = gauge.fromMm === null ? '' : gauge.toMm !== null && two(gauge.toMm) !== two(gauge.fromMm) ? `${two(gauge.fromMm)}–${two(gauge.toMm)}` : two(gauge.fromMm);
    const avg = line.pipes > 0 ? Math.round((line.kgMilli / line.pipes / 1000) * 100) / 100 : null;
    const [lo, hi] = [decimal(gauge.minKg), decimal(gauge.maxKg)];
    const outside = avg !== null && ((lo !== null && avg < lo) || (hi !== null && avg > hi));
    rows.push([xNum(index + 1), txt(thickness), xText(gauge.gaugeName ?? 'No gauge'), first ? xText(`${gauge.moldCode ?? 'No pipe size'}${wl}`) : null,
      line.free > 0 ? xNum(line.free, XS.greenKg) : dash(XS.greenKg), line.pipes > 0 ? xNum(line.kgMilli / 1000, XS.peachKg) : dash(XS.peachKg),
      avg === null ? dash(XS.text) : xNum(avg, outside ? XS.yellowDec2 : XS.dec2), txt(range(gauge.minKg, gauge.maxKg))]);
    const next = lines[index + 1];
    const last = !next || next.gauge.moldId !== gauge.moldId || next.gauge.moldCode !== gauge.moldCode;
    if (last && rows.length > start) merges.push(`D${start}:D${rows.length}`);
  });
  rows.push([xText('Totals', XS.bold), null, null, null, xNum(lines.reduce((n, line) => n + line.free, 0), XS.boldGreenKg),
    xNum(lines.reduce((n, line) => n + line.kgMilli, 0) / 1000, XS.boldPeachKg), null, null]);
  return {
    name: SHEETS[0], rows, merges, freezeRows: 5, filter: false, widths: [8, 14, 10, 18, 22, 17, 15, 26],
    header: { title: `Pipe stock · ${SHEETS[0]} (unit: number of pipes)`, dataTime: dataAsOf(at, locksShown ? undefined : 'locks not shown') },
  };
}

/** What the export screen shows before the file is made (FR-ANL-038): the stock and each sheet's rows. */
export interface PipeStockSummary { bundles: number; pipes: number; kgMilli: number; sizes: number; rows: [number, number, number] }

export function pipeStockSummary(bundles: readonly InventoryBundle[], gauges: readonly StockGauge[] = []): PipeStockSummary {
  const sizes = pipeSizes(bundles);
  const total = yardStock(bundles);
  return { ...total, sizes: sizes.length, rows: [stockLines(bundles, null, gauges).length, sizes.length, total.bundles] };
}

/**
 * The three sheets (FR-ANL-039, FR-XLS-007): Stock report, By size, Bundles. The header block, the column names (row 4,
 * frozen, filter), last row a bold Total.
 */
export function pipeStockSheets(bundles: readonly InventoryBundle[], locks: PipeLocks, at: Date, gauges: readonly StockGauge[]): XSheet[] {
  const yard = inYard(bundles);
  const sizes = pipeSizes(yard);
  const locked = bundleLocks(yard, locks);
  const free = (f: Figures) => (f.locked === null ? null : f.pipes - f.locked);
  const all = figures(yard, locked);

  const bySize: XCell[][] = [head(['Pipe size', 'Width × length (mm)', 'Bundles', 'Pipes', 'Weight (kg)', 'Locked pipes', 'Free pipes',
    'Bundles below range', 'Bundles above range'])];
  for (const size of sizes) {
    const f = figures(bundlesOf(size), locked);
    const wl = size.widthMm && size.lengthMm ? `${Number(size.widthMm)}×${Number(size.lengthMm)}` : '';
    bySize.push([xText(size.code ?? 'No pipe size'), txt(wl), xNum(f.bundles), xNum(f.pipes), xNum(f.kgMilli / 1000, XS.kg),
      cell(f.locked), cell(free(f)), xNum(f.below), xNum(f.above)]);
  }
  bySize.push([xText('Total', XS.bold), null, xNum(all.bundles, XS.boldKg), xNum(all.pipes, XS.boldKg), xNum(all.kgMilli / 1000, XS.boldKg),
    cell(all.locked, XS.boldKg), cell(free(all), XS.boldKg), xNum(all.below, XS.boldKg), xNum(all.above, XS.boldKg)]);

  const byBundle: XCell[][] = [head(['Bundle ID', 'Made at (date and time)', 'Machine', 'Pipe size', 'Gauge', 'Pipes in yard', 'Weight (kg)',
    'Avg kg per pipe', 'Weight check', 'Locked pipes', 'Free pipes', 'Opening stock'])];
  for (const bundle of oldestFirst(yard)) {
    const pipes = yardPart(bundle).pipes;
    const lock = locked ? locked.get(bundle.id) ?? 0 : null;
    const weight = bundle.tolerance === 'below' ? 'Below range' : bundle.tolerance === 'above' ? 'Above range' : bundle.tolerance === 'within' ? 'Within range' : '';
    byBundle.push([xText(bundle.code), xText(factoryDateTime(bundle.createdAt)), xText(bundle.isOpening ? '—' : bundle.machine ?? '—'),
      xText(bundle.moldCode ?? 'No pipe size'), xText(bundle.gaugeName ?? 'No gauge'), xNum(pipes), xNum(kgOf(bundle) / 1000, XS.dec2),
      xNum(storedToMilli(bundle.perPipeKg) / 1000, XS.dec2), weight === 'Within range' || weight === '' ? txt(weight) : xText(weight, XS.red),
      cell(lock), cell(lock === null ? null : pipes - lock), txt(bundle.isOpening ? 'yes' : '')]);
  }
  byBundle.push([xText('Total', XS.bold), null, null, null, null, xNum(all.pipes, XS.boldKg), xNum(all.kgMilli / 1000, XS.boldKg), null, null,
    cell(all.locked, XS.boldKg), cell(free(all), XS.boldKg), null]);

  const header = (sheet: string, note?: string) => ({ title: `Pipe stock · ${sheet}`, dataTime: dataAsOf(at, note) });
  return [
    stockReportSheet(stockLines(bundles, locks, gauges), at, Boolean(locks)),
    { name: SHEETS[1], rows: bySize, header: header(SHEETS[1]), tailRows: 1, widths: [14, 10, 10, 10, 12, 13, 12, 8, 8] },
    { name: SHEETS[2], rows: byBundle, header: header(SHEETS[2], LOCK_NOTE), tailRows: 1, widths: [14, 17, 10, 12, 10, 13, 12, 15, 13, 10, 10, 10] },
  ];
}

/** The file, made at `download.at` (also the "Data as of" time and the file name's time). */
export const buildPipeStockXlsx = (bundles: readonly InventoryBundle[], locks: PipeLocks, gauges: readonly StockGauge[], download: XDownload) =>
  buildWorkbook(pipeStockSheets(bundles, locks, download.at, gauges), download);
