import { strToU8, zipSync } from 'fflate';
import { factoryDateTime } from './factory-time.ts';
import { XLSX_LOGO_BASE64 } from './xlsx-logo.ts';

/**
 * A small .xlsx writer (SpreadsheetML zipped with fflate, DEC-061) for workbooks of several sheets: text and number
 * cells, a few fixed styles, frozen rows, merged cells, an autofilter and the standard header block (XLS-001,
 * FR-XLS-001): the logo floating over A1:B3, row 1 the headline, row 2 the data time, row 3 who downloaded it and when,
 * then the sheet's own rows from row 4 (its column names, green). Used by all 4 Excel files (production day and period,
 * pipe stock, price list); unit-tested in src/lib/xlsx.test.mjs and each file's tests.
 */

/**
 * Cell styles (styles.xml cellXfs). The report styles are centred (owner, ANL-003): kg "#,##0" (no decimals), "0.00" for
 * mm and averages, "0.0" for %; red for out of range. head: column names, bold white on green. headline / muted: the
 * header block. money "#,##0.00", boldMid and note: the price list's rates, sizes and note (as before XLS-001).
 * greenKg / peachKg (and bold): the Stock report's free pipes and weight columns; yellowDec2: an average outside its range
 * (FR-XLS-007). countText: right-aligned text such as "0 coils", so it never reads into the number beside it (fix round).
 */
export const XS = {
  text: 0, bold: 1, kg: 2, dec2: 3, pct: 4, red: 5, boldKg: 6, title: 7, headline: 8, muted: 9, head: 10, money: 11, boldMid: 12, note: 13,
  greenKg: 14, peachKg: 15, yellowDec2: 16, boldGreenKg: 17, boldPeachKg: 18, countText: 19,
} as const;
export type XStyle = (typeof XS)[keyof typeof XS];

export type XCell = { t: 'text'; v: string; s?: XStyle } | { t: 'num'; v: number; s?: XStyle } | null;
export const xText = (v: string, s?: XStyle): XCell => ({ t: 'text', v, s });
export const xNum = (v: number, s?: XStyle): XCell => ({ t: 'num', v, s });

/** The header block's file-specific lines: row 1 `<file> · <sheet>` and row 2 the data time (FR-XLS-001, 002). */
export interface XHeader { title: string; dataTime: string }

export interface XSheet {
  name: string;
  /** The sheet's own rows; with a header they start at row 4, the first being the column names. */
  rows: XCell[][];
  widths?: number[];
  /** Merged ranges, counted in the sheet's own rows (moved down 3 under a header). */
  merges?: string[];
  /** Rows frozen at the top, counted on the finished sheet: default 4 with a header, else 1. */
  freezeRows?: number;
  header?: XHeader;
  /** With a header: an autofilter on the column names (default true). Off for sheets of blocks (Pipe making). */
  filter?: boolean;
  /** Rows at the end kept out of the filter (the Total row, a note), after one empty row, so sorting leaves them last. */
  tailRows?: number;
}

/** Who made the file and when: row 3 of the header block (FR-XLS-001). */
export interface XDownload { at: Date; by: string | null }

/** "Downloaded: 13-12-2026 18:42 by Admin user · FactoryApp"; without a name, only the time. */
export const downloadedText = (download: XDownload) =>
  `Downloaded: ${factoryDateTime(download.at)}${download.by ? ` by ${download.by}` : ''} · FactoryApp`;

/** 0 → "A", 26 → "AA". */
export function colLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const escapeXml = (text: string) => text
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A number as plain decimal text for <v> (no exponent, at most 6 decimals). */
const numText = (v: number) => (Number.isFinite(v) ? String(Number(v.toFixed(6))) : '0');

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const DML = 'http://schemas.openxmlformats.org/drawingml/2006/main';

/** The app's green (theme primary #1C5228), for the column names. */
const GREEN = 'FF1C5228';
const CENTER = '<alignment horizontal="center"/>';
const xf = (numFmt: number, font: number, fill: number, align: string) => `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0"`
  + `${numFmt ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}${align ? ` applyAlignment="1">${align}</xf>` : '/>'}`;

const solid = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;

const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}">`
  + '<numFmts count="2"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts>'
  + '<fonts count="8"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font>'
  + '<font><sz val="11"/><color rgb="FFC00000"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="16"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF5F6B64"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF555555"/><name val="Calibri"/></font></fonts>'
  + '<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + `${solid(GREEN)}${solid('FFC6EFCE')}${solid('FFFCE4D6')}${solid('FFFFFF00')}</fills>`
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="20">'
  + xf(0, 0, 0, CENTER) + xf(0, 1, 0, CENTER) + xf(3, 0, 0, CENTER) + xf(2, 0, 0, CENTER) + xf(164, 0, 0, CENTER) + xf(0, 2, 0, CENTER)
  + xf(3, 1, 0, CENTER) + xf(0, 3, 0, CENTER)
  + xf(0, 4, 0, '<alignment horizontal="left" vertical="center"/>') + xf(0, 5, 0, '<alignment horizontal="left"/>')
  + xf(0, 6, 2, '<alignment horizontal="center" vertical="center"/>')
  + xf(165, 0, 0, '') + xf(0, 1, 0, '<alignment vertical="center"/>') + xf(0, 7, 0, '<alignment horizontal="right"/>')
  + xf(3, 0, 3, CENTER) + xf(3, 0, 4, CENTER) + xf(2, 0, 5, CENTER) + xf(3, 1, 3, CENTER) + xf(3, 1, 4, CENTER)
  + xf(0, 0, 0, '<alignment horizontal="right"/>')
  + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** Sheet names: at most 31 characters, none of : \ / ? * [ ]. */
const sheetName = (name: string) => name.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31);

/** Rows the header block takes above the sheet's own rows. */
export const HEADER_ROWS = 3;
/** Row 1's height (points), for the 16 pt headline. */
const HEADLINE_PT = 30;
/** The embedded logo's size in pixels (assets/images/logo-header@3x.png; xlsx.test.mjs checks it). */
export const LOGO_SIZE = { width: 467, height: 84 };

/** Bytes of base64 text (no atob: not on every JavaScript engine the app runs on). */
export function fromBase64(text: string): Uint8Array {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const char of clean) {
    value = (value << 6) | abc.indexOf(char);
    bits += 6;
    if (bits >= 8) { bits -= 8; out[at++] = (value >> bits) & 0xff; }
  }
  return out.subarray(0, at);
}

/** A PNG's width and height in pixels (IHDR). */
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const word = (at: number) => (((png[at] ?? 0) << 24) | ((png[at + 1] ?? 0) << 16) | ((png[at + 2] ?? 0) << 8) | (png[at + 3] ?? 0)) >>> 0;
  return { width: word(16), height: word(20) };
}

/** A column's width in pixels, as Excel draws Calibri 11 (default width 8.43). */
export const colPx = (width: number | undefined) => Math.trunc((width ?? 8.43) * 7 + 5);
const EMU = 9525;
const PAD_PX = 4;
/** The logo is never narrower than this (fix round, owner's phone): column B widens to make room. */
export const LOGO_MIN_PX = 180;
/** Rows 1–3 in pixels: 30 pt, 15 pt, 15 pt, written as fixed heights so every viewer uses the same box. */
const ROW_PX = [40, 20, 20];

/** Where the logo goes on a sheet: its size and the cell it ends in, all inside A1:B3 (FR-XLS-001). */
export interface LogoPlace {
  /** Column B's width, widened when A + B is too narrow for LOGO_MIN_PX. */
  widthB: number;
  boxPx: { width: number; height: number };
  sizePx: { width: number; height: number };
  /** The bottom-right corner as a cell (0 = A / row 1) and a pixel offset into it. */
  to: { col: number; colOff: number; row: number; rowOff: number };
}

/** The largest logo that fits A1:B3 with 4 px padding, keeping its shape; column B widens to fit at least 180 px. */
export function logoPlace(widths: readonly number[], logo: { width: number; height: number }): LogoPlace {
  const a = colPx(widths[0]);
  let widthB = widths[1] ?? 8.43;
  const boxH = ROW_PX.reduce((n, px) => n + px, 0) - 2 * PAD_PX;
  const minW = Math.min(LOGO_MIN_PX, Math.floor((boxH * logo.width) / logo.height));
  if (a + colPx(widthB) - 2 * PAD_PX < minW) widthB = Math.ceil(((minW + 2 * PAD_PX - a - 5) / 7) * 100) / 100;
  const b = colPx(widthB);
  const boxW = a + b - 2 * PAD_PX;
  const scale = Math.min(boxW / logo.width, boxH / logo.height);
  const sizePx = { width: Math.floor(logo.width * scale), height: Math.floor(logo.height * scale) };
  const endX = PAD_PX + sizePx.width;
  const endY = PAD_PX + sizePx.height;
  const [col, colOff] = endX <= a ? [0, endX] : [1, endX - a];
  let row = 0;
  let top = 0;
  while (row < ROW_PX.length - 1 && endY > top + (ROW_PX[row] ?? 0)) { top += ROW_PX[row] ?? 0; row += 1; }
  return { widthB, boxPx: { width: boxW, height: boxH }, sizePx, to: { col, colOff, row, rowOff: endY - top } };
}

/**
 * The logo's drawing: a twoCellAnchor from A1 to its end cell inside B3, so a viewer that measures columns its own way
 * (phone viewers do) still keeps it inside A1:B3; it moves with the cells but never resizes (filters and sorting are on
 * row 4 and below).
 */
function logoDrawing(place: LogoPlace): string {
  const pad = PAD_PX * EMU;
  const cx = place.sizePx.width * EMU;
  const cy = place.sizePx.height * EMU;
  const { to } = place;
  return `${HEAD}<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${DML}" xmlns:r="${REL}"><xdr:twoCellAnchor editAs="oneCell">`
    + `<xdr:from><xdr:col>0</xdr:col><xdr:colOff>${pad}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>${pad}</xdr:rowOff></xdr:from>`
    + `<xdr:to><xdr:col>${to.col}</xdr:col><xdr:colOff>${to.colOff * EMU}</xdr:colOff><xdr:row>${to.row}</xdr:row><xdr:rowOff>${to.rowOff * EMU}</xdr:rowOff></xdr:to>`
    + '<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo" descr="Forest Steel"/>'
    + '<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>'
    + '<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>'
    + `<xdr:spPr><a:xfrm><a:off x="${pad}" y="${pad}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>`
    + '</xdr:pic><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>';
}

/**
 * A column name's width in characters (fix round, item 18): bold text runs about 1.2 × a normal character, Chinese
 * characters are two wide, and 3 more leave room for the filter arrow.
 */
export const headWidth = (name: string) => Math.ceil([...name].reduce((n, ch) => n + (/[⺀-￿]/.test(ch) ? 2 : 1), 0) * 1.2) + 3;

/** A sheet as it is written: the header block on top, styled; column widths at least as wide as its column names. */
function finished(sheet: XSheet, download: XDownload | undefined) {
  if (!sheet.header) {
    return { rows: sheet.rows, merges: sheet.merges ?? [], freeze: sheet.freezeRows ?? 1, filter: null as string | null, widths: sheet.widths ?? [],
      place: null as LogoPlace | null };
  }
  const width = Math.max(1, ...sheet.rows.map((row) => row.length));
  const top: XCell[][] = [
    [null, null, xText(sheet.header.title, XS.headline)],
    [null, null, xText(sheet.header.dataTime, XS.muted)],
    [null, null, download ? xText(downloadedText(download), XS.muted) : null],
  ];
  // Excel stretches a filter over every row touching it, so a sort would carry the Total row along: one empty row
  // keeps the tail (Total, note) out of the filter and last.
  const filtered = sheet.filter !== false && sheet.rows.length > 0;
  const tail = filtered ? Math.min(sheet.tailRows ?? 0, Math.max(0, sheet.rows.length - 1)) : 0;
  const body = tail ? [...sheet.rows.slice(0, -tail), [], ...sheet.rows.slice(-tail)] : sheet.rows;
  const rows = [...top, ...body];
  const widths = Array.from({ length: Math.max(width, 2) }, (_, c) => Math.max(sheet.widths?.[c] ?? 8.43,
    ...sheet.rows.map((row) => { const cell = row[c]; return cell?.s === XS.head && cell.t === 'text' ? headWidth(cell.v) : 0; })));
  const place = logoPlace(widths, LOGO_SIZE);
  widths[1] = place.widthB;
  const firstTail = sheet.rows.length - tail + 1;
  const moved = (sheet.merges ?? []).map((m) => m.replace(/([A-Z]+)(\d+)/g, (_, col: string, row: string) =>
    `${col}${Number(row) + HEADER_ROWS + (tail && Number(row) >= firstTail ? 1 : 0)}`));
  const filter = filtered ? `A${HEADER_ROWS + 1}:${colLetter(width - 1)}${HEADER_ROWS + sheet.rows.length - tail}` : null;
  return { rows, merges: moved, freeze: sheet.freezeRows ?? HEADER_ROWS + 1, filter, widths, place };
}

/** The .xlsx bytes of a workbook. Sheets with a header get rows 1–3 and the logo; `download` fills row 3. */
export function buildWorkbook(sheets: readonly XSheet[], download?: XDownload): Uint8Array {
  const strings: string[] = [];
  const index = new Map<string, number>();
  const shared = (v: string) => {
    let i = index.get(v);
    if (i === undefined) { i = strings.length; strings.push(v); index.set(v, i); }
    return i;
  };
  const logoPng = sheets.some((sheet) => sheet.header) ? fromBase64(XLSX_LOGO_BASE64) : null;
  const logo = logoPng ? pngSize(logoPng) : null;

  const files: Record<string, Uint8Array> = {};
  const drawings: number[] = [];
  const filters: string[] = [];
  sheets.forEach((sheet, n) => {
    const done = finished(sheet, download);
    const width = Math.max(1, ...done.rows.map((row) => row.length));
    const height = (r: number) => (!sheet.header || r >= HEADER_ROWS ? '' : ` ht="${r === 0 ? HEADLINE_PT : 15}" customHeight="1"`);
    const data = done.rows.map((row, r) => `<row r="${r + 1}"${height(r)}>${row.map((cell, c) => {
      if (!cell) return '';
      const ref = `${colLetter(c)}${r + 1}`;
      const s = cell.s ?? XS.text;
      return cell.t === 'num' ? `<c r="${ref}" s="${s}"><v>${numText(cell.v)}</v></c>` : `<c r="${ref}" s="${s}" t="s"><v>${shared(cell.v)}</v></c>`;
    }).join('')}</row>`).join('');
    const top = `A${done.freeze + 1}`;
    const view = `<sheetViews><sheetView workbookViewId="0"${n === 0 ? ' tabSelected="1"' : ''}>${done.freeze > 0
      ? `<pane ySplit="${done.freeze}" topLeftCell="${top}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="${top}" sqref="${top}"/>`
      : ''}</sheetView></sheetViews>`;
    const cols = done.widths.length
      ? `<cols>${done.widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const filter = done.filter ? `<autoFilter ref="${done.filter}"/>` : '';
    if (done.filter) filters.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${n}" hidden="1">'${escapeXml(sheetName(sheet.name).replace(/'/g, "''"))}'!${
      done.filter.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>`);
    const merges = done.merges.length
      ? `<mergeCells count="${done.merges.length}">${done.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    const drawing = sheet.header && logo ? '<drawing r:id="rId1"/>' : '';
    if (drawing && logo) {
      drawings.push(n + 1);
      files[`xl/drawings/drawing${n + 1}.xml`] = strToU8(logoDrawing(done.place ?? logoPlace(done.widths, logo)));
      files[`xl/drawings/_rels/drawing${n + 1}.xml.rels`] = strToU8(`${HEAD}<Relationships xmlns="${PKG}">`
        + `<Relationship Id="rId1" Type="${REL}/image" Target="../media/logo.png"/></Relationships>`);
      files[`xl/worksheets/_rels/sheet${n + 1}.xml.rels`] = strToU8(`${HEAD}<Relationships xmlns="${PKG}">`
        + `<Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing${n + 1}.xml"/></Relationships>`);
    }
    files[`xl/worksheets/sheet${n + 1}.xml`] = strToU8(`${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}">`
      + `<dimension ref="A1:${colLetter(width - 1)}${Math.max(1, done.rows.length)}"/>${view}<sheetFormatPr defaultRowHeight="15"/>${cols}`
      + `<sheetData>${data}</sheetData>${filter}${merges}${drawing}</worksheet>`);
  });
  if (logoPng && drawings.length) files['xl/media/logo.png'] = logoPng;

  const overrides = sheets.map((_, n) => `<Override PartName="/xl/worksheets/sheet${n + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + drawings.map((n) => `<Override PartName="/xl/drawings/drawing${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('');
  files['[Content_Types].xml'] = strToU8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    + (drawings.length ? '<Default Extension="png" ContentType="image/png"/>' : '')
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + `${overrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
    + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
  files['_rels/.rels'] = strToU8(`${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  files['xl/workbook.xml'] = strToU8(`${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>`
    + sheets.map((sheet, n) => `<sheet name="${escapeXml(sheetName(sheet.name))}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`).join('') + '</sheets>'
    + (filters.length ? `<definedNames>${filters.join('')}</definedNames>` : '') + '</workbook>');
  const k = sheets.length;
  files['xl/_rels/workbook.xml.rels'] = strToU8(`${HEAD}<Relationships xmlns="${PKG}">`
    + sheets.map((_, n) => `<Relationship Id="rId${n + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${n + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${k + 1}" Type="${REL}/styles" Target="styles.xml"/>`
    + `<Relationship Id="rId${k + 2}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`);
  files['xl/styles.xml'] = strToU8(STYLES);
  files['xl/sharedStrings.xml'] = strToU8(`${HEAD}<sst xmlns="${MAIN}" count="${strings.length}" uniqueCount="${strings.length}">`
    + strings.map((v) => `<si><t xml:space="preserve">${escapeXml(v)}</t></si>`).join('') + '</sst>');
  return zipSync(files, { level: 6 });
}
