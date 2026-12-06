import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { buildPriceGrid } from './price-grid-logic.ts';
import {
  buildPriceListXlsx, columnLetter, dayMonthYear, paiseNumber, PRICE_LIST_NOTE, priceListFileName, priceListRows,
} from './price-excel.ts';

const row = (over = {}) => ({
  moldId: 'a', moldCode: '3/8 x 3/8', moldWidthMm: '9.52', moldLengthMm: '9.52', stripWidthMm: '40.00', gaugeId: 'a18', gaugeName: 'SWG 18',
  gaugeKey: 'swg18', thicknessFromMm: '1.20', stdWeightMinKg: '0.80', stdWeightMaxKg: '0.90', priceId: null, ratePerLength: null,
  effectiveFrom: null, ...over,
});

// 3/8 x 3/8: SWG 18 priced 298.40 / length, SWG 20 not priced; 1/2 x 1/2 & Co: SWG 20 priced, no SWG 18.
const grid = buildPriceGrid([
  row({ priceId: 'p1', ratePerLength: '298.40', effectiveFrom: '2026-12-01' }),
  row({ gaugeId: 'a20', gaugeName: 'SWG 20', gaugeKey: 'swg20', thicknessFromMm: '0.90', stdWeightMinKg: '0.60', stdWeightMaxKg: '0.70' }),
  row({ moldId: 'b', moldCode: '1/2 x 1/2 & Co', stripWidthMm: '50.00', gaugeId: 'b20', gaugeName: 'SWG 20', gaugeKey: 'swg20',
    thicknessFromMm: '0.90', stdWeightMinKg: '1.10', stdWeightMaxKg: '1.25', priceId: 'p2', ratePerLength: '4280.00' }),
]);

const open = (bytes) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([name, data]) => [name, strFromU8(data)]));
const sharedStrings = (files) => [...files['xl/sharedStrings.xml'].matchAll(/<t xml:space="preserve">(.*?)<\/t>/g)].map((m) => m[1]);
/** The sheet as { "A1": value } with shared strings resolved. */
function cells(files) {
  const strings = sharedStrings(files);
  const out = {};
  for (const m of files['xl/worksheets/sheet1.xml'].matchAll(/<c r="([A-Z]+\d+)" s="(\d+)"( t="s")?><v>(.*?)<\/v><\/c>/g)) {
    out[m[1]] = { value: m[3] ? strings[Number(m[4])] : Number(m[4]), style: Number(m[2]) };
  }
  return out;
}

describe('price list Excel (FR-SAL-028)', () => {
  it('names the file and formats the date', () => {
    assert.equal(priceListFileName('2026-12-08'), 'Price_list_2026-12-08.xlsx');
    assert.equal(dayMonthYear('2026-12-08'), '08-12-2026');
  });

  it('letters columns past Z and writes exact paise', () => {
    assert.deepEqual([0, 1, 25, 26, 27, 51, 52, 701, 702].map(columnLetter), ['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
    assert.equal(paiseNumber(1492), '14.92');
    assert.equal(paiseNumber(5), '0.05');
    assert.equal(paiseNumber(428000), '4280.00');
  });

  it('is a zip with the workbook parts', () => {
    const files = open(buildPriceListXlsx(grid, 'ft', '2026-12-08'));
    assert.deepEqual(Object.keys(files).sort(), [
      '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml', 'xl/styles.xml', 'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    assert.match(files['xl/workbook.xml'], /<sheet name="Price list" sheetId="1" r:id="rId1"\/>/);
    for (const [name, xml] of Object.entries(files)) assert.ok(xml.startsWith('<?xml version="1.0"'), name);
  });

  it('freezes rows 1–2, merges the title, each size cell and the note, and formats rates #,##0.00', () => {
    const files = open(buildPriceListXlsx(grid, 'ft', '2026-12-08'));
    const sheet = files['xl/worksheets/sheet1.xml'];
    assert.match(sheet, /<pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"\/>/);
    assert.match(sheet, /<mergeCells count="4"><mergeCell ref="A1:C1"\/><mergeCell ref="A3:A4"\/><mergeCell ref="A5:A6"\/><mergeCell ref="A7:C7"\/><\/mergeCells>/);
    assert.match(sheet, /<dimension ref="A1:C7"\/>/);
    assert.match(files['xl/styles.xml'], /<numFmt numFmtId="164" formatCode="#,##0.00"\/>/);
    assert.match(files['xl/styles.xml'], /<xf numFmtId="164" [^>]*applyNumberFormat="1"\/>/);
  });

  it('lays out the title, headers, rate and weight rows, blanks and the note (Rs / ft)', () => {
    const c = cells(open(buildPriceListXlsx(grid, 'ft', '2026-12-08')));
    assert.equal(c.A1.value, 'Forest Steel Trade Private Limited · Price list · 08-12-2026');
    assert.deepEqual([c.A2.value, c.B2.value, c.C2.value], ['Pipe size', 'SWG 20 Rate/ft', 'SWG 18 Rate/ft']);
    // 3/8 x 3/8: SWG 20 has no price → blank rate and weight; SWG 18 298.40 / 20 = 14.92.
    assert.equal(c.A3.value, '3/8 x 3/8');
    assert.equal(c.B3, undefined);
    assert.equal(c.B4, undefined);
    assert.deepEqual(c.C3, { value: 14.92, style: 2 });
    assert.equal(c.C4.value, '0.80–0.90');
    assert.equal(c.A4, undefined, 'the size cell spans both rows');
    // 1/2 x 1/2 & Co: no SWG 18 gauge → blank; the & is escaped in the XML and reads back as text.
    assert.equal(c.A5.value, '1/2 x 1/2 &amp; Co');
    assert.deepEqual(c.B5, { value: 214, style: 2 });
    assert.equal(c.B6.value, '1.10–1.25');
    assert.equal(c.C5, undefined);
    assert.equal(c.A7.value, PRICE_LIST_NOTE);
  });

  it('follows the Rs / length chip', () => {
    const c = cells(open(buildPriceListXlsx(grid, 'length', '2026-12-08')));
    assert.equal(c.B2.value, 'SWG 20 Rate/length');
    assert.deepEqual(c.C3, { value: 298.4, style: 2 });
    assert.deepEqual(c.B5, { value: 4280, style: 2 });
    assert.match(open(buildPriceListXlsx(grid, 'length', '2026-12-08'))['xl/worksheets/sheet1.xml'], /<v>4280.00<\/v>/);
  });

  it('builds a sheet with no gauges without one-cell merges', () => {
    const { rows, merges } = priceListRows(buildPriceGrid([row({ gaugeId: null, gaugeName: null, gaugeKey: null })]), 'ft', '2026-12-08');
    assert.equal(rows.length, 5);
    assert.deepEqual(merges, ['A3:A4']);
    assert.ok(buildPriceListXlsx({ columns: [], sizes: [] }, 'ft', '2026-12-08').length > 0);
  });
});
