import { strToU8, zipSync } from 'fflate';

/**
 * A small .xlsx writer (SpreadsheetML zipped with fflate, DEC-061) for workbooks of several sheets: text and number
 * cells, a few fixed styles, a frozen top row and merged cells. Used by the daily production report (docs/42 FR-ANL-014);
 * unit-tested in src/features/analytics/report.test.mjs.
 */

/** Cell styles (styles.xml cellXfs), every one centred (owner, ANL-003): kg "#,##0" (no decimals), "0.00" for mm and averages, "0.0" for %; red for out of range. */
export const XS = { text: 0, bold: 1, kg: 2, dec2: 3, pct: 4, red: 5, boldKg: 6, title: 7 } as const;
export type XStyle = (typeof XS)[keyof typeof XS];

export type XCell = { t: 'text'; v: string; s?: XStyle } | { t: 'num'; v: number; s?: XStyle } | null;
export const xText = (v: string, s?: XStyle): XCell => ({ t: 'text', v, s });
export const xNum = (v: number, s?: XStyle): XCell => ({ t: 'num', v, s });

export interface XSheet { name: string; rows: XCell[][]; widths?: number[]; merges?: string[]; freezeRows?: number }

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

const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}">`
  + '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts>'
  + '<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font>'
  + '<font><sz val="11"/><color rgb="FFC00000"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="8">'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center"/></xf>'
  + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
  + '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
  + '<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
  + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
  + '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
  + '<xf numFmtId="3" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
  + '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
  + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** Sheet names: at most 31 characters, none of : \ / ? * [ ]. */
const sheetName = (name: string) => name.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31);

/** The .xlsx bytes of a workbook. */
export function buildWorkbook(sheets: readonly XSheet[]): Uint8Array {
  const strings: string[] = [];
  const index = new Map<string, number>();
  const shared = (v: string) => {
    let i = index.get(v);
    if (i === undefined) { i = strings.length; strings.push(v); index.set(v, i); }
    return i;
  };

  const files: Record<string, Uint8Array> = {};
  sheets.forEach((sheet, n) => {
    const width = Math.max(1, ...sheet.rows.map((row) => row.length));
    const data = sheet.rows.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => {
      if (!cell) return '';
      const ref = `${colLetter(c)}${r + 1}`;
      const s = cell.s ?? XS.text;
      return cell.t === 'num' ? `<c r="${ref}" s="${s}"><v>${numText(cell.v)}</v></c>` : `<c r="${ref}" s="${s}" t="s"><v>${shared(cell.v)}</v></c>`;
    }).join('')}</row>`).join('');
    const freeze = sheet.freezeRows ?? 1;
    const top = `A${freeze + 1}`;
    const view = freeze > 0
      ? `<sheetViews><sheetView workbookViewId="0"${n === 0 ? ' tabSelected="1"' : ''}><pane ySplit="${freeze}" topLeftCell="${top}" activePane="bottomLeft" state="frozen"/>`
        + `<selection pane="bottomLeft" activeCell="${top}" sqref="${top}"/></sheetView></sheetViews>`
      : '';
    const cols = sheet.widths?.length
      ? `<cols>${sheet.widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const merges = sheet.merges?.length
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    files[`xl/worksheets/sheet${n + 1}.xml`] = strToU8(`${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}">`
      + `<dimension ref="A1:${colLetter(width - 1)}${Math.max(1, sheet.rows.length)}"/>${view}<sheetFormatPr defaultRowHeight="15"/>${cols}`
      + `<sheetData>${data}</sheetData>${merges}</worksheet>`);
  });

  const overrides = sheets.map((_, n) => `<Override PartName="/xl/worksheets/sheet${n + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  files['[Content_Types].xml'] = strToU8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + `${overrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
    + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
  files['_rels/.rels'] = strToU8(`${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  files['xl/workbook.xml'] = strToU8(`${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>`
    + sheets.map((sheet, n) => `<sheet name="${escapeXml(sheetName(sheet.name))}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`).join('') + '</sheets></workbook>');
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
