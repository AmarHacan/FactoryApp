import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { NO_PIPE_FILTER, pipeView } from './pipe-filter.ts';
import {
  bundleLocks, buildPipeStockXlsx, pipeStockFileName, pipeStockSheets, pipeStockSummary, pipeStockTime, STOCK_REPORT_ZH, stockGauges, stockLines,
  stockReportSheet,
} from './pipe-stock-logic.ts';

// ANL-010 (analytics-frd FR-ANL-037–039). Sample bundles only (P-41).
const bundle = (id, createdAt, moldId, moldCode, gaugeId, gaugeName, pipes, weightKg, extra = {}) => ({
  id, code: id, createdAt, createdBy: 'u', pipes, pipesLeft: pipes, weightKg, perPipeKg: (Number(weightKg) / pipes).toFixed(3), tolerance: 'within',
  corrected: false, isOpening: false, runId: 'r', runStatus: 'finished', machine: 'M1', moldId, moldCode, moldWidthMm: '50.000', moldLengthMm: '50.000',
  gaugeId, gaugeName, standard: { stdKg: '5.000', minKg: '4.800', maxKg: '5.400' }, ...extra,
});

// SQ-A 16 G: A1 (oldest, 100), A2 (60, below), A3 part-dispatched (80 made, 40 in the yard). SQ-A 18 G: A4 opening (50).
// SQ-B 20 G: B1 (50), B2 (50, above), B3 sent out in full. Locks: 16 G 120 (more than A1), 20 G 130 (lock gap).
const bundles = [
  bundle('A3', '2026-12-03T05:00:00Z', 'a', 'SQ-A', 'g16', '16 G', 80, '400', { pipesLeft: 40, perPipeKg: '5.000' }),
  bundle('A1', '2026-12-01T05:00:00Z', 'a', 'SQ-A', 'g16', '16 G', 100, '500'),
  bundle('A2', '2026-12-02T05:00:00Z', 'a', 'SQ-A', 'g16', '16 G', 60, '282', { tolerance: 'below' }),
  bundle('A4', '2026-11-20T05:00:00Z', 'a', 'SQ-A', 'g18', '18 G', 50, '250', { isOpening: true, runId: null, machine: null }),
  bundle('B1', '2026-12-04T05:00:00Z', 'b', 'SQ-B', 'g20', '20 G', 50, '1000'),
  bundle('B2', '2026-12-05T05:00:00Z', 'b', 'SQ-B', 'g20', '20 G', 50, '1100', { tolerance: 'above' }),
  bundle('B3', '2026-11-25T05:00:00Z', 'b', 'SQ-B', 'g20', '20 G', 30, '600', { pipesLeft: 0 }),
];
const locks = new Map([['a:g16', 120], ['b:g20', 130]]);
const at = new Date('2026-12-13T10:40:00Z'); // 15:40 factory time

// Settings (FR-XLS-007): SQ-A has 3 active gauges (0.90 has no stock) and one inactive; SQ-B one; SQ-C is inactive.
const mold = (id, code, isActive = true) => ({ id, code, widthMm: '50.000', lengthMm: '50.000', stripWidthMm: '200', isActive, machines: [], gaugeCount: 0 });
const gauge = (id, moldId, name, fromMm, minKg, maxKg, extra = {}) => ({ id, moldId, moldCode: '', name, fromMm, toMm: fromMm, stdKg: null, minKg, maxKg,
  isActive: true, machines: [], ...extra });
const molds = [mold('b', 'SQ-B'), mold('a', 'SQ-A'), mold('c', 'SQ-C', false)];
const gauges = stockGauges(molds, [
  gauge('g20', 'b', '20 G', '0.900', '20.000', '22.000'), gauge('g18', 'a', '18 G', '1.200', '4.800', '5.200'),
  gauge('g16', 'a', '16 G', '1.600', '4.800', '5.400'), gauge('g21', 'a', '21 G', '0.900', '3.300', '3.500', { toMm: '1.000' }),
  gauge('gx', 'a', '24 G', '0.500', null, null, { isActive: false }), gauge('gc', 'c', '16 G', '1.600', null, null),
]);
const value = (c) => (c ? c.v : null);
const rows = (sheet) => sheet.rows.map((row) => row.map(value));
const total = (sheet) => rows(sheet).at(-1);
const col = (sheet, name) => rows(sheet)[0].indexOf(name);

describe('Pipe stock file name and time (FR-ANL-038)', () => {
  it('uses factory time', () => {
    assert.equal(pipeStockFileName(at), 'Pipe_stock_2026-12-13_1540.xlsx');
    assert.equal(pipeStockTime(at), '13 Dec 2026, 15:40');
  });
});

describe('Pipe stock locks per bundle (lead 13 Dec)', () => {
  it('gives each gauge its locks oldest first, capped at the yard pipes', () => {
    const out = bundleLocks(bundles, locks);
    assert.deepEqual(Object.fromEntries(out), { A4: 0, A1: 100, A2: 20, A3: 0, B1: 50, B2: 50 });
    assert.equal(bundleLocks(bundles, null), null);
  });
});

describe('Pipe stock sheets (FR-ANL-039)', () => {
  const sheets = pipeStockSheets(bundles, locks, at, gauges);
  const [stock, bySize, byBundle] = sheets;
  const screen = pipeView(bundles, NO_PIPE_FILTER, locks).total;

  it('three sheets, Stock report first, header block (XLS-001), column names in full, Total last', () => {
    assert.deepEqual(sheets.map((s) => s.name), ['Stock report', 'By size', 'Bundles']);
    assert.deepEqual(sheets.map((s) => s.header.title), ['Pipe stock · Stock report (unit: number of pipes)', 'Pipe stock · By size', 'Pipe stock · Bundles']);
    for (const sheet of [bySize, byBundle]) {
      assert.match(sheet.header.dataTime, /^Data as of: 13-12-2026 15:40 \(factory time\)/);
      assert.equal(sheet.tailRows, 1);
      assert.equal(sheet.rows[0][0].s, 10, 'column names green');
      assert.equal(value(sheet.rows.at(-1)[0]), 'Total');
    }
    assert.equal(byBundle.header.dataTime, 'Data as of: 13-12-2026 15:40 (factory time) · Locked pipes are per gauge, given to its bundles oldest first');
    assert.deepEqual(rows(bySize)[0], ['Pipe size', 'Width × length (mm)', 'Bundles', 'Pipes', 'Weight (kg)', 'Locked pipes', 'Free pipes',
      'Bundles below range', 'Bundles above range']);
    assert.deepEqual(rows(byBundle)[0], ['Bundle ID', 'Made at (date and time)', 'Machine', 'Pipe size', 'Gauge', 'Pipes in yard', 'Weight (kg)',
      'Avg kg per pipe', 'Weight check', 'Locked pipes', 'Free pipes', 'Opening stock']);
  });

  it('every sheet total equals the Pipe inventory screen', () => {
    for (const sheet of [bySize, byBundle]) {
      const t = total(sheet);
      assert.equal(t[col(sheet, sheet === byBundle ? 'Pipes in yard' : 'Pipes')], screen.pipes);
      assert.equal(t[col(sheet, 'Weight (kg)')], screen.kgMilli / 1000);
    }
    assert.equal(total(bySize)[col(bySize, 'Bundles')], screen.bundles);
    assert.deepEqual(total(stock).slice(4, 6), [130, screen.kgMilli / 1000], 'Stock report: free and weight');
    assert.equal(byBundle.rows.length - 2, screen.bundles);
    assert.deepEqual(screen, { bundles: 6, pipes: 350, kgMilli: 3332000 });
  });

  it('By size: largest kg first, locked + free = pipes, below / above', () => {
    assert.deepEqual(rows(bySize).slice(1), [
      ['SQ-B', '50×50', 2, 100, 2.1e3, 100, 0, 0, 1],
      ['SQ-A', '50×50', 4, 250, 1232, 120, 130, 1, 0],
      ['Total', null, 6, 350, 3332, 220, 130, 1, 1],
    ]);
  });

  it('Stock report (FR-XLS-007): every active gauge, even at zero; size merged; free after hold; thickest first', () => {
    assert.deepEqual(rows(stock)[0], ['Sr No.', 'Thickness (mm)', 'Gauge', 'Pipe size (mm)', 'Free pipes (after hold)', 'Total weight (kg)',
      'Avg kg per pipe', 'Standard range (kg per pipe)']);
    assert.deepEqual(rows(stock)[1], STOCK_REPORT_ZH);
    assert.deepEqual(rows(stock).slice(2), [
      [1, '1.60', '16 G', 'SQ-A (50*50)', 80, 982, 4.91, '4.80–5.40'],
      [2, '1.20', '18 G', null, 50, 250, 5, '4.80–5.20'],
      [3, '0.90–1.00', '21 G', null, '-', '-', '-', '3.30–3.50'],
      [4, '0.90', '20 G', 'SQ-B (50*50)', '-', 2100, 21, '20.00–22.00'],
      ['Totals', null, null, null, 130, 3332, null, null],
    ]);
    assert.deepEqual(stock.merges, ['D3:D5']);
    assert.deepEqual([stock.freezeRows, stock.filter], [5, false]);
    assert.deepEqual([stock.rows[2][4].s, stock.rows[2][5].s, stock.rows[2][6].s], [14, 15, 3], 'green free, peach weight, plain average');
    assert.equal(stock.header.dataTime, 'Data as of: 13-12-2026 15:40 (factory time)');
  });

  it('Stock report check numbers (handoff 16): 8,452 ÷ 1,908 = 4.43; 9,054 ÷ 1,335 = 6.78 below 6.80, yellow', () => {
    const set = stockGauges([mold('m', '1x1')], [gauge('k16', 'm', '16', '1.600', '6.800', '7.000'), gauge('k19', 'm', '19', '1.000', '4.300', '4.500'),
      gauge('k20', 'm', '20', '0.900', '3.800', '4.000')]);
    const yard = [bundle('Y1', '2026-12-01T05:00:00Z', 'm', '1x1', 'k16', '16', 1335, '9054'), bundle('Y2', '2026-12-02T05:00:00Z', 'm', '1x1', 'k19', '19', 1908, '8452')];
    const sheet = stockReportSheet(stockLines(yard, new Map([['m:k16', 1335], ['m:k19', 1322]]), set), at, true);
    assert.deepEqual(rows(sheet).slice(2, 5).map((row) => row.slice(4, 7)), [['-', 9054, 6.78], [586, 8452, 4.43], ['-', '-', '-']]);
    assert.equal(sheet.rows[2][6].s, 16, 'yellow: outside the range');
    assert.equal(sheet.rows[3][6].s, 3);
  });

  it('a size × gauge with stock but no active gauge still gets a row, so totals match the screen', () => {
    const lines = stockLines(bundles, locks, gauges.filter((g) => g.gaugeId !== 'g20'));
    assert.deepEqual(lines.map((line) => [line.gauge.moldCode, line.gauge.gaugeName, line.pipes]).at(-1), ['SQ-B', '20 G', 100]);
    assert.equal(lines.reduce((n, line) => n + line.pipes, 0), 350);
  });

  it('Bundles: oldest first; opening bundle; part-dispatched counts the yard part', () => {
    const list = rows(byBundle).slice(1, -1);
    assert.deepEqual(list.map((row) => row[0]), ['A4', 'A1', 'A2', 'A3', 'B1', 'B2']);
    assert.deepEqual(list[0], ['A4', '20-11-2026 10:00', '—', 'SQ-A', '18 G', 50, 250, 5, 'Within range', 0, 50, 'yes']);
    assert.deepEqual(list[3].slice(5, 7), [40, 200]);
    assert.deepEqual(list.map((row) => row[8]), ['Within range', 'Within range', 'Below range', 'Within range', 'Within range', 'Above range']);
  });

  it('without lock read access, Locked and Free are empty, never 0', () => {
    const [s0, s1, s3] = pipeStockSheets(bundles, null, at, gauges);
    assert.deepEqual(total(s1).slice(5, 7), [null, null]);
    assert.deepEqual(total(s0).slice(4, 6), [350, 3332], 'Stock report: Free = the yard pipes');
    assert.equal(s0.header.dataTime, 'Data as of: 13-12-2026 15:40 (factory time) · locks not shown');
    assert.deepEqual(rows(s3)[1].slice(9, 11), [null, null]);
  });

  it('no money and no customer names in the file', () => {
    const files = unzipSync(buildPipeStockXlsx(bundles, locks, gauges, { at, by: 'Admin user' }));
    assert.ok(files['xl/worksheets/sheet3.xml']);
    const text = strFromU8(files['xl/sharedStrings.xml']);
    assert.doesNotMatch(text, /price|PKR|bRsb|customer|amount/i);
  });

  it('summary for the export screen', () => {
    assert.deepEqual(pipeStockSummary(bundles, gauges), { bundles: 6, pipes: 350, kgMilli: 3332000, sizes: 2, rows: [4, 2, 6] });
  });
});

describe('Pipe stock over 1000 bundles (P-46)', () => {
  it('counts every paged bundle, the oldest included', async () => {
    const { allPages } = await import('../../lib/paged.ts');
    const many = Array.from({ length: 1500 }, (_, i) =>
      bundle(`P${1500 - i}`, new Date(Date.UTC(2026, 0, 1) + (1500 - i) * 3600000).toISOString(), 'a', 'SQ-A', 'g16', '16 G', 10, '50'));
    const { data } = await allPages(async (from, to) => ({ data: many.slice(from, Math.min(to + 1, from + 1000)), error: null }));
    const [, bySize, byBundle] = pipeStockSheets(data, new Map([['a:g16', 25]]), at, []);
    assert.equal(total(bySize)[col(bySize, 'Pipes')], 15000);
    assert.equal(byBundle.rows.length - 2, 1500);
    assert.deepEqual(rows(byBundle).slice(1, 4).map((row) => [row[0], row[9]]), [['P1', 10], ['P2', 10], ['P3', 5]]);
  });
});
