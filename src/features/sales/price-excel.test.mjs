import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { buildPriceGrid } from './price-grid-logic.ts';
import {
  buildPriceListXlsx, columnLetter, paiseNumber, PRICE_LIST_NOTE, priceListFileName, priceListRows,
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

const at = new Date('2026-12-13T13:42:00Z'); // 18:42 factory time
const download = { at, by: 'Admin user' };

describe('price list Excel (FR-SAL-028, XLS-001)', () => {
  it('names the file with the factory day and time (FR-XLS-005)', () => {
    assert.equal(priceListFileName(at), 'Price_list_2026-12-13_1842.xlsx');
    assert.equal(priceListFileName(new Date('2026-12-13T19:05:00Z')), 'Price_list_2026-12-14_0005.xlsx', 'after midnight PKT: next day');
  });

  it('letters columns past Z and writes exact paise', () => {
    assert.deepEqual([0, 1, 25, 26, 27, 51, 52, 701, 702].map(columnLetter), ['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
    assert.equal(paiseNumber(1492), '14.92');
    assert.equal(paiseNumber(5), '0.05');
    assert.equal(paiseNumber(428000), '4280.00');
  });

  it('is a zip with the workbook parts and the logo', () => {
    const files = open(buildPriceListXlsx(grid, 'ft', download));
    assert.deepEqual(Object.keys(files).sort(), [
      '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/drawings/_rels/drawing1.xml.rels', 'xl/drawings/drawing1.xml',
      'xl/media/logo.png', 'xl/sharedStrings.xml', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/_rels/sheet1.xml.rels', 'xl/worksheets/sheet1.xml',
    ]);
    assert.match(files['xl/workbook.xml'], /<sheet name="Price list" sheetId="1" r:id="rId1"\/>/);
  });

  it('freezes rows 1–4, filters the column names, merges each size cell and the note, rates #,##0.00', () => {
    const files = open(buildPriceListXlsx(grid, 'ft', download));
    const sheet = files['xl/worksheets/sheet1.xml'];
    assert.match(sheet, /<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"\/>/);
    assert.match(sheet, /<autoFilter ref="A4:C8"\/>/, 'the note row stays out of the filter');
    assert.match(sheet, /<mergeCells count="3"><mergeCell ref="A5:A6"\/><mergeCell ref="A7:A8"\/><mergeCell ref="A10:C10"\/><\/mergeCells>/);
    assert.match(sheet, /<dimension ref="A1:C10"\/>/);
    assert.match(files['xl/styles.xml'], /<numFmt numFmtId="165" formatCode="#,##0.00"\/>/);
  });

  it('lays out the header block, column names, rate and weight rows, blanks and the note (Rs / ft)', () => {
    const c = cells(open(buildPriceListXlsx(grid, 'ft', download)));
    assert.equal(c.A1, undefined, 'the logo sits over A1:B3; the text starts in column C');
    assert.deepEqual(c.C1, { value: 'Price list', style: 8 });
    assert.equal(c.C2.value, 'Prices as of: 13-12-2026 18:42 (factory time)');
    assert.equal(c.C3.value, 'Downloaded: 13-12-2026 18:42 by Admin user · FactoryApp');
    assert.deepEqual([c.A4.value, c.B4.value, c.C4.value], ['Pipe size', 'SWG 20 rate per ft', 'SWG 18 rate per ft']);
    assert.equal(c.A4.style, 10, 'column names green');
    // 3/8 x 3/8: SWG 20 has no price → blank rate and weight; SWG 18 298.40 / 20 = 14.92.
    assert.equal(c.A5.value, '3/8 x 3/8');
    assert.equal(c.B5, undefined);
    assert.equal(c.B6, undefined);
    assert.deepEqual(c.C5, { value: 14.92, style: 11 });
    assert.equal(c.C6.value, '0.80–0.90');
    assert.equal(c.A6, undefined, 'the size cell spans both rows');
    // 1/2 x 1/2 & Co: no SWG 18 gauge → blank; the & is escaped in the XML and reads back as text.
    assert.equal(c.A7.value, '1/2 x 1/2 &amp; Co');
    assert.deepEqual(c.B7, { value: 214, style: 11 });
    assert.equal(c.B8.value, '1.10–1.25');
    assert.equal(c.C7, undefined);
    assert.equal(c.A9, undefined, 'an empty row keeps the note out of the filter');
    assert.equal(c.A10.value, PRICE_LIST_NOTE);
  });

  it('follows the Rs / length chip', () => {
    const c = cells(open(buildPriceListXlsx(grid, 'length', download)));
    assert.equal(c.B4.value, 'SWG 20 rate per length');
    assert.deepEqual(c.C5, { value: 298.4, style: 11 });
    assert.deepEqual(c.B7, { value: 4280, style: 11 });
  });

  it('builds a sheet with no gauges without one-cell merges', () => {
    const { rows, merges } = priceListRows(buildPriceGrid([row({ gaugeId: null, gaugeName: null, gaugeKey: null })]), 'ft');
    assert.equal(rows.length, 4);
    assert.deepEqual(merges, ['A2:A3']);
    assert.ok(buildPriceListXlsx({ columns: [], sizes: [] }, 'ft', download).length > 0);
  });
});
