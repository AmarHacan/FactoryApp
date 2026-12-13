import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { NO_PIPE_FILTER, pipeView } from './pipe-filter.ts';
import { bundleLocks, buildPipeStockXlsx, pipeStockFileName, pipeStockSheets, pipeStockSummary, pipeStockTime } from './pipe-stock-logic.ts';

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

const value = (c) => (c ? c.v : null);
const rows = (sheet) => sheet.rows.map((row) => row.map(value));
const total = (sheet) => rows(sheet).at(-1);
const col = (sheet, name) => rows(sheet)[1].indexOf(name);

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
  const sheets = pipeStockSheets(bundles, locks, at);
  const [bySize, byGauge, byBundle] = sheets;
  const screen = pipeView(bundles, NO_PIPE_FILTER, locks).total;

  it('three sheets, time on top, frozen header', () => {
    assert.deepEqual(sheets.map((s) => s.name), ['By size', 'Size × gauge', 'Bundles']);
    for (const sheet of sheets) {
      assert.match(String(value(sheet.rows[0][0])), /^Pipe stock at 13 Dec 2026, 15:40/);
      assert.equal(sheet.freezeRows, 2);
      assert.equal(value(sheet.rows.at(-1)[0]), 'Total');
    }
    assert.match(String(value(byBundle.rows[0][0])), /per gauge, given to its bundles oldest first/);
  });

  it('every sheet total equals the Pipe inventory screen', () => {
    for (const sheet of sheets) {
      const t = total(sheet);
      assert.equal(t[col(sheet, sheet === byBundle ? 'Pipes in yard' : 'Pipes')], screen.pipes);
      assert.equal(t[col(sheet, 'kg')], screen.kgMilli / 1000);
    }
    assert.equal(total(bySize)[col(bySize, 'Bundles')], screen.bundles);
    assert.equal(total(byGauge)[col(byGauge, 'Bundles')], screen.bundles);
    assert.equal(byBundle.rows.length - 3, screen.bundles);
    assert.deepEqual(screen, { bundles: 6, pipes: 350, kgMilli: 3332000 });
  });

  it('By size: largest kg first, locked + free = pipes, below / above', () => {
    assert.deepEqual(rows(bySize).slice(2), [
      ['SQ-B', '50×50', 2, 100, 2.1e3, 100, 0, 0, 1],
      ['SQ-A', '50×50', 4, 250, 1232, 120, 130, 1, 0],
      ['Total', null, 6, 350, 3332, 220, 130, 1, 1],
    ]);
  });

  it('Size × gauge: average and standard range', () => {
    assert.deepEqual(rows(byGauge)[3], ['SQ-A', '16 G', 3, 200, 982, 4.91, '4.80–5.40', 120, 80, 1, 0]);
    assert.deepEqual(rows(byGauge)[4].slice(0, 5), ['SQ-A', '18 G', 1, 50, 250]);
  });

  it('Bundles: oldest first; opening bundle; part-dispatched counts the yard part', () => {
    const list = rows(byBundle).slice(2, -1);
    assert.deepEqual(list.map((row) => row[0]), ['A4', 'A1', 'A2', 'A3', 'B1', 'B2']);
    assert.deepEqual(list[0], ['A4', '20 Nov 2026', '—', 'SQ-A', '18 G', 50, 250, 5, 'OK', 0, 50, 'yes']);
    assert.deepEqual(list[3].slice(5, 7), [40, 200]);
    assert.deepEqual(list.map((row) => row[8]), ['OK', 'OK', 'below', 'OK', 'OK', 'above']);
  });

  it('without lock read access, Locked and Free are empty, never 0', () => {
    const [s1, s2, s3] = pipeStockSheets(bundles, null, at);
    assert.deepEqual(total(s1).slice(5, 7), [null, null]);
    assert.deepEqual(total(s2).slice(7, 9), [null, null]);
    assert.deepEqual(rows(s3)[2].slice(9, 11), [null, null]);
  });

  it('no money and no customer names in the file', () => {
    const files = unzipSync(buildPipeStockXlsx(bundles, locks, at));
    assert.ok(files['xl/worksheets/sheet3.xml']);
    const text = strFromU8(files['xl/sharedStrings.xml']);
    assert.doesNotMatch(text, /price|PKR|bRsb|customer|amount/i);
  });

  it('summary for the export screen', () => {
    assert.deepEqual(pipeStockSummary(bundles), { bundles: 6, pipes: 350, kgMilli: 3332000, sizes: 2, rows: [2, 3, 6] });
  });
});

describe('Pipe stock over 1000 bundles (P-46)', () => {
  it('counts every paged bundle, the oldest included', async () => {
    const { allPages } = await import('../../lib/paged.ts');
    const many = Array.from({ length: 1500 }, (_, i) =>
      bundle(`P${1500 - i}`, new Date(Date.UTC(2026, 0, 1) + (1500 - i) * 3600000).toISOString(), 'a', 'SQ-A', 'g16', '16 G', 10, '50'));
    const { data } = await allPages(async (from, to) => ({ data: many.slice(from, Math.min(to + 1, from + 1000)), error: null }));
    const [bySize, , byBundle] = pipeStockSheets(data, new Map([['a:g16', 25]]), at);
    assert.equal(total(bySize)[col(bySize, 'Pipes')], 15000);
    assert.equal(byBundle.rows.length - 3, 1500);
    assert.deepEqual(rows(byBundle).slice(2, 5).map((row) => [row[0], row[9]]), [['P1', 10], ['P2', 10], ['P3', 5]]);
  });
});
