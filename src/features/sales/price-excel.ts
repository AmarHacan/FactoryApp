import { strToU8, zipSync } from 'fflate';
import { savedPaise, perFtPaise } from './sales-logic.ts';
import { kgRange, type GridUnit, type PriceGrid } from './price-grid-logic.ts';

/**
 * Price list Excel (docs/41 FR-SAL-028, DEC-061; unit-tested in price-excel.test.mjs). Builds a minimal .xlsx
 * (SpreadsheetML zipped with fflate) from the grid on screen. The sheet text is fixed English: it goes to customers.
 */

export const PRICE_LIST_COMPANY = 'Forest Steel Trade Private Limited';
export const PRICE_LIST_SHEET = 'Price list';
export const PRICE_LIST_NOTE = 'Weight = kg per 20 ft length (min–max). Rates are base rates before the order %.';
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const XLSX_UTI = 'org.openxmlformats.spreadsheetml.sheet';

/** "2026-12-08" → "Price_list_2026-12-08.xlsx" */
export const priceListFileName = (isoDate: string) => `Price_list_${isoDate}.xlsx`;

/** "2026-12-08" → "08-12-2026" */
export function dayMonthYear(isoDate: string): string {
  const [year = '', month = '', day = ''] = isoDate.split('-');
  return `${day}-${month}-${year}`;
}

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Paise as an exact decimal for a numeric cell: 1492 → "14.92", 428000 → "4280.00". */
export function paiseNumber(paise: number): string {
  const whole = Math.floor(paise / 100);
  return `${whole}.${String(paise - whole * 100).padStart(2, '0')}`;
}

const escapeXml = (text: string) => text
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Cell styles in styles.xml cellXfs. */
const STYLE = { plain: 0, bold: 1, rate: 2, size: 3, weight: 4 } as const;

type Cell = { kind: 'text'; text: string; style: number } | { kind: 'number'; value: string; style: number };

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

const CONTENT_TYPES = `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
  + '<Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
  + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
  + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
  + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
  + '</Types>';

const ROOT_RELS = `${XML_HEAD}<Relationships xmlns="${PKG_REL_NS}">`
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
  + '</Relationships>';

const WORKBOOK = `${XML_HEAD}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">`
  + `<sheets><sheet name="${PRICE_LIST_SHEET}" sheetId="1" r:id="rId1"/></sheets></workbook>`;

const WORKBOOK_RELS = `${XML_HEAD}<Relationships xmlns="${PKG_REL_NS}">`
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
  + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
  + '</Relationships>';

/** Format 164 "#,##0.00" for rates; fonts: 0 normal, 1 bold, 2 italic grey (weights and the note). */
const STYLES = `${XML_HEAD}<styleSheet xmlns="${MAIN_NS}">`
  + '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>'
  + '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font>'
  + '<font><i/><sz val="10"/><color rgb="FF555555"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="5">'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
  + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>'
  + '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right"/></xf>'
  + '</cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '</styleSheet>';

/** The sheet's rows as cells (null = blank), and its merged ranges. Exported for tests. */
export function priceListRows(grid: PriceGrid, unit: GridUnit, isoDate: string): { rows: (Cell | null)[][]; merges: string[] } {
  const width = 1 + grid.columns.length;
  const last = columnLetter(width - 1);
  const text = (value: string, style: number = STYLE.plain): Cell => ({ kind: 'text', text: value, style });
  const rows: (Cell | null)[][] = [];
  const merges: string[] = [];

  rows.push([text(`${PRICE_LIST_COMPANY} · Price list · ${dayMonthYear(isoDate)}`, STYLE.bold)]);
  if (width > 1) merges.push(`A1:${last}1`);
  rows.push([text('Pipe size', STYLE.bold),
    ...grid.columns.map((column) => text(`${column.name} ${unit === 'ft' ? 'Rate/ft' : 'Rate/length'}`, STYLE.bold))]);

  for (const size of grid.sizes) {
    const rateRow: (Cell | null)[] = [text(size.moldCode, STYLE.size)];
    const weightRow: (Cell | null)[] = [null];
    for (const column of grid.columns) {
      const cell = size.cells[column.key];
      if (!cell || cell.ratePerLength === null) { rateRow.push(null); weightRow.push(null); continue; }
      const paise = savedPaise(cell.ratePerLength);
      rateRow.push({ kind: 'number', value: paiseNumber(unit === 'ft' ? perFtPaise(paise) : paise), style: STYLE.rate });
      const kg = kgRange(cell.stdWeightMinKg, cell.stdWeightMaxKg);
      weightRow.push(kg === null ? null : text(kg, STYLE.weight));
    }
    const top = rows.length + 1;
    rows.push(rateRow, weightRow);
    merges.push(`A${top}:A${top + 1}`);
  }

  rows.push([text(PRICE_LIST_NOTE, STYLE.weight)]);
  if (width > 1) merges.push(`A${rows.length}:${last}${rows.length}`);
  return { rows, merges };
}

/** FR-SAL-028: the .xlsx bytes of the Price list sheet. */
export function buildPriceListXlsx(grid: PriceGrid, unit: GridUnit, isoDate: string): Uint8Array {
  const { rows, merges } = priceListRows(grid, unit, isoDate);
  const strings: string[] = [];
  const stringIndex = new Map<string, number>();
  const shared = (value: string) => {
    let index = stringIndex.get(value);
    if (index === undefined) { index = strings.length; strings.push(value); stringIndex.set(value, index); }
    return index;
  };

  const sheetRows = rows.map((cells, r) => {
    const ref = (c: number) => `${columnLetter(c)}${r + 1}`;
    const body = cells.map((cell, c) => {
      if (!cell) return '';
      if (cell.kind === 'number') return `<c r="${ref(c)}" s="${cell.style}"><v>${cell.value}</v></c>`;
      return `<c r="${ref(c)}" s="${cell.style}" t="s"><v>${shared(cell.text)}</v></c>`;
    }).join('');
    return `<row r="${r + 1}">${body}</row>`;
  }).join('');

  const width = 1 + Math.max(0, ...rows.map((cells) => cells.length - 1));
  const cols = `<cols><col min="1" max="1" width="16" customWidth="1"/>${
    width > 1 ? `<col min="2" max="${width}" width="18" customWidth="1"/>` : ''}</cols>`;
  const sheet = `${XML_HEAD}<worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">`
    + `<dimension ref="A1:${columnLetter(width - 1)}${rows.length}"/>`
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>'
    + '<selection pane="bottomLeft" activeCell="A3" sqref="A3"/></sheetView></sheetViews>'
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + cols
    + `<sheetData>${sheetRows}</sheetData>`
    + (merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '')
    + '</worksheet>';

  const sharedStrings = `${XML_HEAD}<sst xmlns="${MAIN_NS}" count="${strings.length}" uniqueCount="${strings.length}">`
    + strings.map((value) => `<si><t xml:space="preserve">${escapeXml(value)}</t></si>`).join('')
    + '</sst>';

  return zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(ROOT_RELS),
    'xl/workbook.xml': strToU8(WORKBOOK),
    'xl/_rels/workbook.xml.rels': strToU8(WORKBOOK_RELS),
    'xl/styles.xml': strToU8(STYLES),
    'xl/sharedStrings.xml': strToU8(sharedStrings),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  }, { level: 6 });
}
