import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { factoryDateTime } from './factory-time.ts';
import { XLSX_LOGO_BASE64 } from './xlsx-logo.ts';
import { buildWorkbook, downloadedText, fromBase64, pngSize, XS, xNum, xText } from './xlsx.ts';

// XLS-001 (FR-XLS-001, 002): the header block every Excel file shares. Sample names only (P-41).
const at = new Date('2026-12-13T13:42:00Z'); // 18:42 factory time
const sheet = {
  name: 'By size', header: { title: 'Pipe stock · By size', dataTime: 'Data as of: 13-12-2026 18:42 (factory time)' }, tailRows: 1,
  widths: [14, 10], rows: [[xText('Pipe size', XS.head), xText('Width × length (mm)', XS.head)], [xText('SQ-A'), xNum(3)], [xText('Total', XS.bold), xNum(3)]],
};
const open = (bytes) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([name, data]) => [name, name.endsWith('.png') ? data : strFromU8(data)]));

describe('Excel header block (XLS-001)', () => {
  it('the embedded logo is assets/images/logo-header@3x.png', () => {
    const png = fromBase64(XLSX_LOGO_BASE64);
    assert.deepEqual(png, new Uint8Array(readFileSync(new URL('../../assets/images/logo-header@3x.png', import.meta.url))));
    assert.deepEqual(pngSize(png), { width: 467, height: 84 });
  });

  it('factory date and time, and the Downloaded line with or without a name', () => {
    assert.equal(factoryDateTime(at), '13-12-2026 18:42');
    assert.equal(factoryDateTime('2026-12-13T19:05:00Z'), '14-12-2026 00:05');
    assert.equal(downloadedText({ at, by: 'Admin user' }), 'Downloaded: 13-12-2026 18:42 by Admin user · FactoryApp');
    assert.equal(downloadedText({ at, by: null }), 'Downloaded: 13-12-2026 18:42 · FactoryApp');
  });

  it('rows 1–3 from column C, 16 pt headline row, column names on row 4, frozen, filtered without the Total', () => {
    const files = open(buildWorkbook([sheet], { at, by: 'Admin user' }));
    const xml = files['xl/worksheets/sheet1.xml'];
    assert.match(xml, /<row r="1" ht="30" customHeight="1"><c r="C1" s="8" t="s">/);
    assert.match(xml, /<row r="2"><c r="C2" s="9" t="s">/);
    assert.match(xml, /<row r="4"><c r="A4" s="10" t="s">/);
    assert.match(xml, /<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"\/>/);
    assert.match(xml, /<autoFilter ref="A4:B5"\/>/);
    assert.match(xml, /<row r="6"><\/row><row r="7"><c r="A7" s="1" t="s">/, 'an empty row, then the Total');
    assert.match(files['xl/workbook.xml'], /<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'By size'!\$A\$4:\$B\$5<\/definedName>/);
    assert.match(xml, /<col min="2" max="2" width="22" customWidth="1"\/>/, 'a column is at least as wide as its name');
    assert.match(xml, /<drawing r:id="rId1"\/><\/worksheet>$/);
    assert.match(files['xl/styles.xml'], /<b\/><sz val="16"\/>/);
    assert.match(files['xl/styles.xml'], /<fgColor rgb="FF1C5228"\/>/);
  });

  it('the logo floats at A1, inside A1:B3, keeping its shape', () => {
    const files = open(buildWorkbook([sheet], { at, by: null }));
    const drawing = files['xl/drawings/drawing1.xml'];
    assert.match(drawing, /<xdr:oneCellAnchor><xdr:from><xdr:col>0<\/xdr:col>.*<xdr:row>0<\/xdr:row>/);
    const [, cx, cy] = drawing.match(/<xdr:ext cx="(\d+)" cy="(\d+)"\/>/).map(Number);
    assert.ok(Math.abs(cx / cy - 467 / 84) < 0.1, 'aspect kept');
    assert.ok(cx / 9525 <= 103 + 159 && cy / 9525 <= 80, 'fits columns A–B and rows 1–3');
    assert.match(files['[Content_Types].xml'], /<Default Extension="png" ContentType="image\/png"\/>/);
    assert.match(files['[Content_Types].xml'], /\/xl\/drawings\/drawing1.xml/);
    assert.ok(files['xl/media/logo.png'] instanceof Uint8Array);
  });

  it('a sheet without a header keeps the old layout and no logo', () => {
    const files = open(buildWorkbook([{ name: 'Plain', rows: [[xText('a')], [xNum(1)]] }]));
    assert.match(files['xl/worksheets/sheet1.xml'], /<pane ySplit="1" topLeftCell="A2"/);
    assert.equal(files['xl/media/logo.png'], undefined);
    assert.doesNotMatch(files['xl/worksheets/sheet1.xml'], /<autoFilter|<drawing/);
  });
});
