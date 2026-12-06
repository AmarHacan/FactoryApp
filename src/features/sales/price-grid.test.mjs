import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildPriceGrid, cellKey, cellRate, fixedRupees, kgRange, priceSetNotice, sameStripSizes, startsBeforeCurrent,
} from './price-grid-logic.ts';
import { priceErrorPlace } from './sales-logic.ts';

const row = (over = {}) => ({
  moldId: 'a', moldCode: 'GR-A', moldWidthMm: '19.05', moldLengthMm: '19.05', stripWidthMm: '80.00', gaugeId: 'a18', gaugeName: '18 G',
  gaugeKey: '18g', thicknessFromMm: '1.20', stdWeightMinKg: '19.00', stdWeightMaxKg: '21.00', priceId: null, ratePerLength: null,
  effectiveFrom: null, ...over,
});

// Strip 80: GR-A (18 G priced, 20 G), GR-10 ("18g"), GR-B (20 G only); strip 100: GR-E (18 G); GR-F has no gauge.
const rows = [
  row({ moldId: 'e', moldCode: 'GR-E', stripWidthMm: '100.00', gaugeId: 'e18' }),
  row({ priceId: 'p1', ratePerLength: '600.00', effectiveFrom: '2026-12-01' }),
  row({ gaugeId: 'a20', gaugeName: '20 G', gaugeKey: '20g', thicknessFromMm: '0.90', stdWeightMinKg: '14.50', stdWeightMaxKg: null }),
  row({ moldId: 'b', moldCode: 'GR-B', gaugeId: 'b20', gaugeName: '20 G', gaugeKey: '20g', thicknessFromMm: '0.90' }),
  row({ moldId: 'x', moldCode: 'GR-10', gaugeId: 'x18', gaugeName: '18g', thicknessFromMm: '1.25' }),
  row({ moldId: 'x', moldCode: 'GR-10', gaugeId: 'x18b', gaugeName: '18 G', thicknessFromMm: '1.30' }),
  row({ moldId: 'f', moldCode: 'GR-F', stripWidthMm: '120', gaugeId: null, gaugeName: null, gaugeKey: null, thicknessFromMm: null,
    stdWeightMinKg: null, stdWeightMaxKg: null }),
];

describe('price grid (FR-SAL-026)', () => {
  const grid = buildPriceGrid(rows);

  it('one row per size, by strip width then code (numbers in order); one band per strip', () => {
    assert.deepEqual(grid.sizes.map((size) => [size.moldCode, size.band]),
      [['GR-10', 0], ['GR-A', 0], ['GR-B', 0], ['GR-E', 1], ['GR-F', 0]]);
  });

  it('one column per gauge name ignoring case and spaces, thinnest first', () => {
    assert.deepEqual(grid.columns, [{ key: '20g', name: '20 G' }, { key: '18g', name: '18 G' }]);
  });

  it('a cell holds the gauge and its price; a missing gauge is no cell; two gauges of one name keep the thinnest', () => {
    const a = grid.sizes[1];
    assert.equal(a.cells['18g'].priceId, 'p1');
    assert.equal(grid.sizes[2].cells['18g'], undefined);
    assert.equal(grid.sizes[0].cells['18g'].gaugeId, 'x18');
    assert.deepEqual(grid.sizes[4].cells, {});
    assert.equal(cellKey(a, 'a20'), '20g');
    assert.equal(cellKey(a, 'zz'), null);
    assert.equal(cellKey(undefined, 'a20'), null);
  });

  it('rates show per ft (÷ 20, half up) or per length, with 2 decimals', () => {
    assert.equal(cellRate('600.00', 'ft'), '30.00');
    assert.equal(cellRate('298.30', 'ft'), '14.92');
    assert.equal(cellRate('4280.00', 'length'), '4,280.00');
    assert.equal(cellRate(null, 'ft'), null);
    assert.equal(fixedRupees(1492), '14.92');
    assert.equal(fixedRupees(2310), '23.10');
  });

  it('kg is the gauge min–max per length; one end alone; nothing with neither', () => {
    assert.equal(kgRange('1.3', '1.45'), '1.30–1.45');
    assert.equal(kgRange('14.50', null), '14.50');
    assert.equal(kgRange(null, ' '), null);
  });
});

describe('set a price from the grid (FR-SAL-027)', () => {
  const grid = buildPriceGrid(rows);

  it('same strip: the other sizes on the strip width with a gauge of that name', () => {
    assert.deepEqual(sameStripSizes(grid, 'a', '18g').map((size) => size.moldCode), ['GR-10']);
    assert.deepEqual(sameStripSizes(grid, 'a', '20g').map((size) => size.moldCode), ['GR-B']);
    assert.deepEqual(sameStripSizes(grid, 'e', '18g'), []);
    assert.deepEqual(sameStripSizes(grid, 'none', '18g'), []);
  });

  it('the toast names the sizes left alone', () => {
    const shortDate = (iso) => `d${iso.slice(8)}`;
    const saved = (moldCode, tapped) => ({ priceId: moldCode, moldId: moldCode, moldCode, gaugeName: '18 G ', tapped });
    assert.equal(priceSetNotice({ saved: [saved('GR-A', true)], skipped: [] }, shortDate), 'Saved the price of GR-A · 18 G.');
    assert.equal(priceSetNotice({
      saved: [saved('GR-A', true), saved('GR-10', false)],
      skipped: [{ moldId: 'b', moldCode: 'GR-B', gaugeName: '18 G', effectiveFrom: '2026-12-10' }],
    }, shortDate), 'Saved for 2 sizes. Not changed: GR-B has a price from d10.');
  });

  it('a later price on the tapped size blocks the date; the same date replaces it', () => {
    assert.equal(startsBeforeCurrent('2026-12-15', '2026-12-20'), true);
    assert.equal(startsBeforeCurrent('2026-12-20', '2026-12-20'), false);
    assert.equal(startsBeforeCurrent('2026-12-01', null), false);
    assert.equal(priceErrorPlace('This size has a price from 20 Dec 2026. Pick a date after it.'), 'date');
  });
});
