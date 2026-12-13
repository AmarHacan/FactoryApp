import { factoryDate, factoryDateTime } from '../../lib/factory-time.ts';
import { buildWorkbook, colLetter, XS, xNum, xText, type XCell, type XDownload, type XSheet } from '../../lib/xlsx.ts';
import { savedPaise, perFtPaise } from './sales-logic.ts';
import { kgRange, type GridUnit, type PriceGrid } from './price-grid-logic.ts';

/**
 * Price list Excel (docs/41 FR-SAL-028, DEC-061; unit-tested in price-excel.test.mjs), built with the shared writer
 * (src/lib/xlsx.ts) from the grid on screen. The sheet text is fixed English: it goes to customers. XLS-001
 * (FR-XLS-001–005): the header block ("Price list", "Prices as of", who downloaded it), "rate per ft" column names, and
 * the file name carries the time, since prices can change during the day.
 */

export const PRICE_LIST_SHEET = 'Price list';
export const PRICE_LIST_NOTE = 'Weight = kg per 20 ft length (min–max). Rates are base rates before the order %.';
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const XLSX_UTI = 'org.openxmlformats.spreadsheetml.sheet';

/** "Price_list_2026-12-13_1842.xlsx": the download's factory day and time (FR-XLS-005). */
export const priceListFileName = (at: Date) => `Price_list_${factoryDate(at)}_${factoryDateTime(at).slice(11).replace(':', '')}.xlsx`;

/** 0 → "A", 25 → "Z", 26 → "AA". */
export const columnLetter = colLetter;

/** Paise as an exact decimal: 1492 → "14.92", 428000 → "4280.00". */
export function paiseNumber(paise: number): string {
  const whole = Math.floor(paise / 100);
  return `${whole}.${String(paise - whole * 100).padStart(2, '0')}`;
}

/**
 * The sheet's own rows (from row 4, under the header block): the column names, a rate row and a weight row per size (the
 * size cell spans both), then the note. Merges are counted in these rows. Exported for tests.
 */
export function priceListRows(grid: PriceGrid, unit: GridUnit): { rows: XCell[][]; merges: string[] } {
  const width = 1 + grid.columns.length;
  const last = colLetter(width - 1);
  const rows: XCell[][] = [];
  const merges: string[] = [];

  rows.push([xText('Pipe size', XS.head),
    ...grid.columns.map((column) => xText(`${column.name} ${unit === 'ft' ? 'rate per ft' : 'rate per length'}`, XS.head))]);

  for (const size of grid.sizes) {
    const rateRow: XCell[] = [xText(size.moldCode, XS.boldMid)];
    const weightRow: XCell[] = [null];
    for (const column of grid.columns) {
      const cell = size.cells[column.key];
      if (!cell || cell.ratePerLength === null) { rateRow.push(null); weightRow.push(null); continue; }
      const paise = savedPaise(cell.ratePerLength);
      rateRow.push(xNum(Number(paiseNumber(unit === 'ft' ? perFtPaise(paise) : paise)), XS.money));
      const kg = kgRange(cell.stdWeightMinKg, cell.stdWeightMaxKg);
      weightRow.push(kg === null ? null : xText(kg, XS.note));
    }
    const top = rows.length + 1;
    rows.push(rateRow, weightRow);
    merges.push(`A${top}:A${top + 1}`);
  }

  rows.push([xText(PRICE_LIST_NOTE, XS.note)]);
  if (width > 1) merges.push(`A${rows.length}:${last}${rows.length}`);
  return { rows, merges };
}

/** The one sheet with its header block: "Price list" and "Prices as of" the download (FR-XLS-002). */
export function priceListSheet(grid: PriceGrid, unit: GridUnit, at: Date): XSheet {
  const { rows, merges } = priceListRows(grid, unit);
  return {
    name: PRICE_LIST_SHEET, rows, merges, tailRows: 1, widths: [16, ...grid.columns.map(() => 18)],
    header: { title: PRICE_LIST_SHEET, dataTime: `Prices as of: ${factoryDateTime(at)} (factory time)` },
  };
}

/** FR-SAL-028: the .xlsx bytes of the Price list sheet, made at `download.at`. */
export const buildPriceListXlsx = (grid: PriceGrid, unit: GridUnit, download: XDownload): Uint8Array =>
  buildWorkbook([priceListSheet(grid, unit, download.at)], download);
