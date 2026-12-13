import { FACTORY_TIME_ZONE, factoryDateTime } from '../../lib/factory-time.ts';
import { buildWorkbook, XS, xNum, xText, type XCell, type XDownload, type XSheet } from '../../lib/xlsx.ts';
import { inYard, sizeKey, yardPart, type InventoryBundle } from '../pipe-making/pipe-logic.ts';
import { storedToMilli } from '../slitting/slitting-math.ts';
import type { PipeLocks } from './pipe-filter.ts';
import { pipeSizes, yardStock, type PipeSize } from './stock-logic.ts';

/**
 * Pipe stock as Excel (ANL-010; analytics-frd FR-ANL-037–039; PROP-062, DEC-084): the pipes in the yard at the moment of
 * download, from the same bundles and grouping as Analytics › Pipe inventory (pipeSizes, yardPart), so the file always
 * matches the screen. Three sheets: By size, Size × gauge, Bundles. Sheet text is fixed English (like the production
 * report, DEC-061). No money and no customer names (X4): locked pipes are only a count.
 * Locks (lead, 13 Dec): Sales locks are per gauge, so each gauge's locked pipes go to its bundles oldest first, capped at
 * the pipes in the yard (Locked + Free = Pipes on every sheet). Without lock read access the Locked and Free cells stay
 * empty, never 0.
 * XLS-001 (FR-XLS-001–004): each sheet has the header block ("Pipe stock · <sheet>", "Data as of", who downloaded it),
 * column names in full with units, and the Bundles sheet's Made at with its time.
 */

const SHEETS = ['By size', 'Size × gauge', 'Bundles'] as const;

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

/** What the export screen shows before the file is made (FR-ANL-038). */
export interface PipeStockSummary { bundles: number; pipes: number; kgMilli: number; sizes: number; rows: [number, number, number] }

export function pipeStockSummary(bundles: readonly InventoryBundle[]): PipeStockSummary {
  const sizes = pipeSizes(bundles);
  const total = yardStock(bundles);
  return { ...total, sizes: sizes.length, rows: [sizes.length, sizes.reduce((n, size) => n + size.gauges.length, 0), total.bundles] };
}

/** The three sheets (FR-ANL-039): the header block, the column names (row 4, frozen, filter), last row a bold Total. */
export function pipeStockSheets(bundles: readonly InventoryBundle[], locks: PipeLocks, at: Date): XSheet[] {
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

  const byGauge: XCell[][] = [head(['Pipe size', 'Gauge', 'Bundles', 'Pipes', 'Weight (kg)', 'Avg kg per pipe', 'Standard range (kg per pipe)',
    'Locked pipes', 'Free pipes', 'Bundles below range', 'Bundles above range'])];
  for (const size of sizes) {
    for (const gauge of size.gauges) {
      const f = figures(gauge.size.bundles, locked);
      const { minKg, maxKg } = gauge.size.latest.standard;
      byGauge.push([xText(size.code ?? 'No pipe size'), xText(gauge.size.latest.gaugeName ?? 'No gauge'), xNum(f.bundles), xNum(f.pipes),
        xNum(f.kgMilli / 1000, XS.kg), f.pipes > 0 ? xNum(f.kgMilli / 1000 / f.pipes, XS.dec2) : null, txt(range(minKg, maxKg)),
        cell(f.locked), cell(free(f)), xNum(f.below), xNum(f.above)]);
    }
  }
  byGauge.push([xText('Total', XS.bold), null, xNum(all.bundles, XS.boldKg), xNum(all.pipes, XS.boldKg), xNum(all.kgMilli / 1000, XS.boldKg),
    null, null, cell(all.locked, XS.boldKg), cell(free(all), XS.boldKg), xNum(all.below, XS.boldKg), xNum(all.above, XS.boldKg)]);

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
    { name: SHEETS[0], rows: bySize, header: header(SHEETS[0]), tailRows: 1, widths: [14, 10, 10, 10, 12, 13, 12, 8, 8] },
    { name: SHEETS[1], rows: byGauge, header: header(SHEETS[1]), tailRows: 1, widths: [14, 10, 10, 10, 12, 15, 14, 10, 10, 8, 8] },
    { name: SHEETS[2], rows: byBundle, header: header(SHEETS[2], LOCK_NOTE), tailRows: 1, widths: [14, 17, 10, 12, 10, 13, 12, 15, 13, 10, 10, 10] },
  ];
}

/** The file, made at `download.at` (also the "Data as of" time and the file name's time). */
export const buildPipeStockXlsx = (bundles: readonly InventoryBundle[], locks: PipeLocks, download: XDownload) =>
  buildWorkbook(pipeStockSheets(bundles, locks, download.at), download);
