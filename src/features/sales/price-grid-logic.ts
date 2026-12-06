import { english, type Translate } from '../../i18n/text.ts';
import { decimals } from '../gauges/gauges-logic.ts';
import { moldLabel, moldSize } from '../molds/molds-logic.ts';
import { groupRupees, perFtPaise, savedPaise } from './sales-logic.ts';

/**
 * Pure rules for Prices › Grid and setting a price from it (docs/41 FR-SAL-026, FR-SAL-027; unit-tested in
 * price-grid.test.mjs). price_grid returns one row per active mold × active gauge (a mold with no gauge comes once);
 * save_pipe_price_set picks the same-strip sizes again on the server, the same way sameStripSizes does here.
 */

/** One row of price_grid(). Numbers stay strings as the database returns them. */
export interface PriceGridRow {
  moldId: string;
  moldCode: string;
  moldWidthMm: string | null;
  moldLengthMm: string | null;
  stripWidthMm: string;
  gaugeId: string | null;
  gaugeName: string | null;
  /** The gauge name lower-cased without spaces: "18 G" and "18g" are one column. */
  gaugeKey: string | null;
  thicknessFromMm: string | null;
  stdWeightMinKg: string | null;
  stdWeightMaxKg: string | null;
  priceId: string | null;
  /** Rupees per 20 ft length ("4280.00"). */
  ratePerLength: string | null;
  /** yyyy-mm-dd */
  effectiveFrom: string | null;
}

export interface GridColumn { key: string; name: string }

export interface GridCell {
  gaugeId: string;
  gaugeName: string;
  stdWeightMinKg: string | null;
  stdWeightMaxKg: string | null;
  priceId: string | null;
  ratePerLength: string | null;
  effectiveFrom: string | null;
}

export interface GridSize {
  moldId: string;
  moldCode: string;
  moldWidthMm: string | null;
  moldLengthMm: string | null;
  stripWidthMm: string;
  /** 0 or 1, alternating per strip width: sizes on one strip share a band. */
  band: number;
  /** By column key; a missing key is "—" (the mold has no such gauge). */
  cells: Record<string, GridCell>;
}

export interface PriceGrid { columns: GridColumn[]; sizes: GridSize[] }

export type GridUnit = 'ft' | 'length';

const byCode = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
const thickness = (row: PriceGridRow) => Number(row.thicknessFromMm ?? Number.POSITIVE_INFINITY);

/**
 * FR-SAL-026: rows by strip width then code; columns by gauge name (ignoring case and spaces), thinnest first. A mold
 * with two gauges of one name shows the thinnest, as the same-strip save uses it.
 */
export function buildPriceGrid(rows: readonly PriceGridRow[]): PriceGrid {
  const sorted = [...rows].sort((a, b) => Number(a.stripWidthMm) - Number(b.stripWidthMm) || byCode(a.moldCode, b.moldCode)
    || thickness(a) - thickness(b) || byCode(a.gaugeName ?? '', b.gaugeName ?? ''));
  const columns = new Map<string, { name: string; thinnest: number }>();
  const sizes: GridSize[] = [];
  let band = -1;
  let strip: string | null = null;
  for (const row of sorted) {
    let size = sizes[sizes.length - 1];
    if (size?.moldId !== row.moldId) {
      if (Number(row.stripWidthMm) !== Number(strip)) { band += 1; strip = row.stripWidthMm; }
      size = { moldId: row.moldId, moldCode: row.moldCode, moldWidthMm: row.moldWidthMm, moldLengthMm: row.moldLengthMm,
        stripWidthMm: row.stripWidthMm, band: band % 2, cells: {} };
      sizes.push(size);
    }
    if (!row.gaugeId || !row.gaugeKey) continue;
    const column = columns.get(row.gaugeKey);
    if (!column || thickness(row) < column.thinnest) columns.set(row.gaugeKey, { name: (row.gaugeName ?? '').trim(), thinnest: thickness(row) });
    if (size.cells[row.gaugeKey]) continue;
    size.cells[row.gaugeKey] = {
      gaugeId: row.gaugeId, gaugeName: row.gaugeName ?? '', stdWeightMinKg: row.stdWeightMinKg, stdWeightMaxKg: row.stdWeightMaxKg,
      priceId: row.priceId, ratePerLength: row.ratePerLength, effectiveFrom: row.effectiveFrom,
    };
  }
  return {
    columns: [...columns].sort(([ka, a], [kb, b]) => a.thinnest - b.thinnest || byCode(ka, kb)).map(([key, { name }]) => ({ key, name })),
    sizes,
  };
}

const asMold = (size: Pick<GridSize, 'moldCode' | 'moldWidthMm' | 'moldLengthMm'>) =>
  ({ code: size.moldCode, widthMm: size.moldWidthMm, lengthMm: size.moldLengthMm });
/** "GR-A · 19.05 × 19.05 mm" (the picker). */
export const sizeLabel = (size: Pick<GridSize, 'moldCode' | 'moldWidthMm' | 'moldLengthMm'>) => moldLabel(asMold(size));
/** "19.05 × 19.05 mm" under the code in the grid, or null without a size. */
export const sizeText = (size: Pick<GridSize, 'moldCode' | 'moldWidthMm' | 'moldLengthMm'>) => moldSize(asMold(size));

/** Paise as rupees with 2 decimals, as on the paper list: 1492 → "14.92", 2300 → "23.00", 428000 → "4,280.00". */
export function fixedRupees(paise: number): string {
  const [whole = '0', fraction = ''] = groupRupees(paise).split('.');
  return `${whole}.${fraction.padEnd(2, '0')}`;
}

/** The cell's rate: per ft (÷ 20) or per length, always 2 decimals. Null with no price. */
export function cellRate(ratePerLength: string | null, unit: GridUnit): string | null {
  if (ratePerLength === null) return null;
  const paise = savedPaise(ratePerLength);
  return fixedRupees(unit === 'ft' ? perFtPaise(paise) : paise);
}

/** The gauge's standard weight per length: "1.30–1.45", one end alone when the other is blank, null with neither. */
export function kgRange(min: string | null, max: string | null): string | null {
  const ends = [min, max].filter((value): value is string => value !== null && value.trim() !== '').map((value) => decimals(value));
  return ends.length ? ends.join('–') : null;
}

/** FR-SAL-027: the other sizes one save also prices — the same strip width, with a gauge of the same name. */
export function sameStripSizes(grid: PriceGrid, moldId: string, gaugeKey: string): GridSize[] {
  const tapped = grid.sizes.find((size) => size.moldId === moldId);
  if (!tapped) return [];
  return grid.sizes.filter((size) => size.moldId !== moldId && Number(size.stripWidthMm) === Number(tapped.stripWidthMm)
    && size.cells[gaugeKey] !== undefined);
}

/** The cell's column key from its gauge id. */
export function cellKey(size: GridSize | undefined, gaugeId: string | null | undefined): string | null {
  if (!size || !gaugeId) return null;
  return Object.keys(size.cells).find((key) => size.cells[key]?.gaugeId === gaugeId) ?? null;
}

/** What save_pipe_price_set returns. */
export interface PriceSetResult {
  saved: { priceId: string; moldId: string; moldCode: string; gaugeName: string; tapped: boolean }[];
  skipped: { moldId: string; moldCode: string; gaugeName: string; effectiveFrom: string }[];
}

/**
 * The toast after a save (FR-SAL-027): "Saved for 2 sizes. Not changed: GR-B has a price from 10 Dec." With one size
 * saved: "Saved the price of GR-A · 18 G."
 */
export function priceSetNotice(result: PriceSetResult, shortDate: (iso: string) => string, t: Translate = english): string {
  const tapped = result.saved.find((item) => item.tapped) ?? result.saved[0];
  const saved = result.saved.length === 1 && tapped
    ? t('prices.saved', { name: `${tapped.moldCode} · ${tapped.gaugeName.trim()}` })
    : t('priceSet.savedFor', { n: result.saved.length });
  if (!result.skipped.length) return saved;
  const skipped = result.skipped.map((item) => t('priceSet.skippedOne', { size: item.moldCode, date: shortDate(item.effectiveFrom) }));
  return `${saved} ${t('priceSet.notChanged', { list: skipped.join('; ') })}`;
}

/** A later price on the tapped size blocks the save (FR-SAL-027): the start date must be on or after it. */
export const startsBeforeCurrent = (date: string, currentFrom: string | null) => currentFrom !== null && date < currentFrom;
