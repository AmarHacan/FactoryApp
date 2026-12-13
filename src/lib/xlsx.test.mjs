import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { factoryDateTime } from './factory-time.ts';
import { XLSX_LOGO_BASE64 } from './xlsx-logo.ts';
import { buildWorkbook, colPx, downloadedText, fromBase64, headWidth, LOGO_MIN_PX, LOGO_SIZE, logoPlace, pngSize, XS, xNum, xText } from './xlsx.ts';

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
    assert.deepEqual(pngSize(png), LOGO_SIZE);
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
    assert.match(xml, /<row r="2" ht="15" customHeight="1"><c r="C2" s="9" t="s">/);
    assert.match(xml, /<row r="4"><c r="A4" s="10" t="s">/);
    assert.match(xml, /<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"\/>/);
    assert.match(xml, /<autoFilter ref="A4:B5"\/>/);
    assert.match(xml, /<row r="6"><\/row><row r="7"><c r="A7" s="1" t="s">/, 'an empty row, then the Total');
    assert.match(files['xl/workbook.xml'], /<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'By size'!\$A\$4:\$B\$5<\/definedName>/);
    assert.match(xml, /<col min="2" max="2" width="26" customWidth="1"\/>/, 'a column fits its bold name plus the filter arrow');
    assert.match(xml, /<drawing r:id="rId1"\/><\/worksheet>$/);
    assert.match(files['xl/styles.xml'], /<b\/><sz val="16"\/>/);
    assert.match(files['xl/styles.xml'], /<fgColor rgb="FF1C5228"\/>/);
  });

  it('the logo is anchored A1 → inside B3, keeping its shape', () => {
    const files = open(buildWorkbook([sheet], { at, by: null }));
    const drawing = files['xl/drawings/drawing1.xml'];
    assert.match(drawing, /<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>0<\/xdr:col>.*<xdr:row>0<\/xdr:row>/);
    const [, cx, cy] = drawing.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/).map(Number);
    assert.ok(Math.abs(cx / cy - 467 / 84) < 0.1, 'aspect kept');
    assert.match(files['[Content_Types].xml'], /<Default Extension="png" ContentType="image\/png"\/>/);
    assert.ok(files['xl/media/logo.png'] instanceof Uint8Array);
  });

  it('logo maths: fits A + B and rows 1–3; B widens to 180 px; never reaches C (fix round)', () => {
    const narrow = logoPlace([6, 22], LOGO_SIZE); // Pipe making: Sr 6
    assert.equal(narrow.to.col, 1);
    assert.ok(narrow.sizePx.width >= LOGO_MIN_PX && narrow.sizePx.width <= narrow.boxPx.width);
    const tiny = logoPlace([5, 5], LOGO_SIZE);
    assert.ok(tiny.widthB > 5 && tiny.sizePx.width >= LOGO_MIN_PX, 'B widened');
    assert.ok(4 + tiny.sizePx.width <= colPx(5) + colPx(tiny.widthB) - 4, 'ends inside B');
    const wide = logoPlace([40, 40], LOGO_SIZE);
    assert.equal(wide.sizePx.height, 72, 'height-bound on wide columns');
    assert.deepEqual([wide.to.row, wide.widthB], [2, 40]);
    assert.equal(headWidth('Count in'), 13);
    assert.equal(headWidth('序号'), 8, 'Chinese characters count double');
  });

  it('a sheet without a header keeps the old layout and no logo', () => {
    const files = open(buildWorkbook([{ name: 'Plain', rows: [[xText('a')], [xNum(1)]] }]));
    assert.match(files['xl/worksheets/sheet1.xml'], /<pane ySplit="1" topLeftCell="A2"/);
    assert.equal(files['xl/media/logo.png'], undefined);
    assert.doesNotMatch(files['xl/worksheets/sheet1.xml'], /<autoFilter|<drawing/);
  });
});

// Every sheet of the 4 files (fix round, owner's phone): the logo's anchor ends in A or B, inside A + B, at least 180 px.
describe('logo inside A1:B3 on every sheet of every file (fix round)', async () => {
  const { buildReportXlsx, REPORT_PROCESSES } = await import('../features/analytics/report-logic.ts');
  const { buildPeriodXlsx, parseProduction } = await import('../features/analytics/production-logic.ts');
  const { buildPipeStockXlsx, stockGauges } = await import('../features/analytics/pipe-stock-logic.ts');
  const { buildPriceListXlsx } = await import('../features/sales/price-excel.ts');
  const { buildPriceGrid } = await import('../features/sales/price-grid-logic.ts');
  const report = { day: '2026-12-05', receiving: [], big_slitting: [], washing: [], rolling: [], small_slitting: [], pipe_bundles: [],
    pipe_machines: [{ machine_id: 'm', machine: '01', scrap_kg: 0, operators: 'worker.a' }] };
  const download = { at, by: 'Admin user' };
  const range = { from: new Date(2026, 11, 1), to: new Date(2026, 11, 5) };
  const files = {
    day: buildReportXlsx(report, REPORT_PROCESSES, download),
    period: buildPeriodXlsx({ ...report, to: '2026-12-05' }, parseProduction({}), range, REPORT_PROCESSES, download),
    pipes: buildPipeStockXlsx([], null, stockGauges([], []), download),
    price: buildPriceListXlsx(buildPriceGrid([]), 'ft', download),
  };
  for (const [file, bytes] of Object.entries(files)) {
    it(file, () => {
      const parts = open(bytes);
      const sheets = Object.keys(parts).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name));
      assert.ok(sheets.length > 0);
      for (const name of sheets) {
        const n = name.match(/sheet(\d+)/)[1];
        const width = (col) => Number(parts[name].match(new RegExp(`<col min="${col}" max="${col}" width="([0-9.]+)"`))?.[1] ?? 8.43);
        const [a, b] = [colPx(width(1)), colPx(width(2))];
        const drawing = parts[`xl/drawings/drawing${n}.xml`];
        const to = drawing.match(/<xdr:to><xdr:col>(\d+)<\/xdr:col><xdr:colOff>(\d+)<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row><xdr:rowOff>(\d+)<\/xdr:rowOff>/).slice(1).map(Number);
        const cx = Number(drawing.match(/<a:ext cx="(\d+)"/)[1]) / 9525;
        assert.ok(to[0] <= 1, `${file} ${name}: ends in A or B`);
        assert.ok((to[0] === 0 ? 0 : a) + to[1] / 9525 <= a + b - 4, `${file} ${name}: never reaches C`);
        assert.ok(4 + cx <= a + b - 4, `${file} ${name}: width ${cx} fits A + B ${a + b}`);
        assert.ok(cx >= LOGO_MIN_PX, `${file} ${name}: at least ${LOGO_MIN_PX} px`);
        assert.ok(to[2] <= 2, `${file} ${name}: inside rows 1–3`);
      }
    });
  }
});

