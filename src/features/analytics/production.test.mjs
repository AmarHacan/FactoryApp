import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addMade, bucketMade, bucketRange, buckets, dateWiseSheet, parseProduction, periodFileName, periodSheets,
} from './production-logic.ts';
import { reportDataTime, reportSheets } from './report-logic.ts';

// ANL-007 (docs/42 FR-ANL-019–023): the production report reads one server answer of sums by day and process.
const raw = {
  from: '2026-12-01', to: '2026-12-05',
  days: [
    { day: '2026-12-05', process: 'pipe_making', entries: 9, in_count: 0, out_count: 420, kg_in: '4466', kg_out: '4370', waste_kg: '96', bundles: 9 },
    { day: '2026-12-05', process: 'receiving', entries: 2, in_count: 0, out_count: 2, kg_in: null, kg_out: '18600', waste_kg: null, bundles: 0 },
    { day: '2026-12-04', process: 'big_slitting', entries: 2, in_count: 2, out_count: 6, kg_in: '16400', kg_out: '16300', waste_kg: '100', bundles: 0 },
    { day: '2026-12-04', process: 'pipe_making', entries: 11, in_count: 0, out_count: 500, kg_in: '5318', kg_out: '5200', waste_kg: '118', bundles: 11 },
    { day: '2026-12-04', process: 'unknown', entries: 1, in_count: 0, out_count: 1, kg_in: 1, kg_out: 1, waste_kg: 0, bundles: 0 },
  ],
  totals: [
    { process: 'pipe_making', entries: 20, in_count: 0, out_count: 920, kg_in: '9784', kg_out: '9570', waste_kg: '214', bundles: 20 },
    { process: 'receiving', entries: 2, in_count: 0, out_count: 2, kg_in: null, kg_out: '18600', waste_kg: null, bundles: 0 },
    { process: 'big_slitting', entries: 2, in_count: 2, out_count: 6, kg_in: '16400', kg_out: '16300', waste_kg: '100', bundles: 0 },
  ],
};

test('Period lists all six processes in the order the metal moves; no-waste processes show none', () => {
  const production = parseProduction(raw);
  assert.deepEqual(production.totals.map((row) => row.process),
    ['receiving', 'big_slitting', 'washing', 'rolling', 'small_slitting', 'pipe_making']);
  assert.deepEqual(production.totals[5], { process: 'pipe_making', entries: 20, inCount: 0, outCount: 920, kgIn: 9784, kgOut: 9570, waste: 214, bundles: 20 });
  assert.equal(production.totals[0].waste, null);
  assert.equal(production.totals[2].waste, null, 'washing records no waste');
  assert.equal(production.totals[3].waste, 0, 'cold rolling with nothing made: 0 waste');
  assert.deepEqual(parseProduction(null).totals.map((row) => row.kgOut), [0, 0, 0, 0, 0, 0]);
});

test('Date wise: days newest first, only processes that made something, and the days add up to the period', () => {
  const production = parseProduction(raw);
  const range = { from: new Date(2026, 11, 1), to: new Date(2026, 11, 5) };
  const days = buckets(range);
  assert.deepEqual(days.map((bucket) => bucket.from), ['2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01']);
  assert.deepEqual(bucketMade(production, days[0]).map((row) => row.process), ['receiving', 'pipe_making']);
  assert.deepEqual(bucketMade(production, days[2]), [], 'a day with nothing: "No production"');
  const pipes = addMade('pipe_making', days.flatMap((bucket) => bucketMade(production, bucket)));
  assert.equal(pipes.outCount, production.totals[5].outCount);
  assert.equal(pipes.kgOut, production.totals[5].kgOut);
  assert.equal(pipes.waste, production.totals[5].waste);
  const { from, to } = bucketRange(days[1]);
  assert.deepEqual([from.getDate(), to.getDate()], [4, 4], 'tapping a day makes it the range');
});

test('over 62 days, one line per month, clipped to the range, newest first', () => {
  const months = buckets({ from: new Date(2026, 0, 15), to: new Date(2026, 11, 5) });
  assert.equal(months.length, 12);
  assert.deepEqual(months[0], { from: '2026-12-01', to: '2026-12-05', month: true });
  assert.deepEqual(months[11], { from: '2026-01-15', to: '2026-01-31', month: true });
  assert.equal(buckets({ from: new Date(2026, 9, 5), to: new Date(2026, 11, 5) }).length, 62, '62 days stay daily');
});

test('the Period file: Summary, Date wise (a row per day, Total), then the process sheets; times carry the day; header block (XLS-001)', () => {
  const production = parseProduction(raw);
  const range = { from: new Date(2026, 11, 1), to: new Date(2026, 11, 5) };
  assert.equal(periodFileName('2026-12-01', '2026-12-05'), 'Production_2026-12-01_to_2026-12-05.xlsx');
  const sheet = dateWiseSheet(production, range, ['receiving', 'pipe_making']);
  assert.equal(sheet.rows.length, 1 + 5 + 1);
  assert.deepEqual(sheet.rows[0].map((cell) => cell?.v), ['Date', 'HR coil receiving output (kg)', 'Pipe making output (kg)']);
  assert.deepEqual(sheet.rows[4].map((cell) => cell?.v), ['04-12-2026', 0, 5200]);
  assert.deepEqual(sheet.rows[6].map((cell) => cell?.v), ['Total', 18600, 9570]);
  const report = { day: '2026-12-01', to: '2026-12-05', receiving: [{ at: '2026-12-05T03:40:00Z', code: 'HR-1', width_mm: 1219, thickness_mm: 1.6, kg: 10100, by: 'worker.a' }],
    big_slitting: [], washing: [], rolling: [], small_slitting: [], pipe_bundles: [], pipe_machines: [] };
  const at = new Date('2026-12-05T13:42:00Z'); // 18:42 on the period's last day
  const sheets = periodSheets(report, production, range, ['receiving', 'pipe_making'], at);
  assert.deepEqual(sheets.map((item) => item.name), ['Summary', 'Date wise', 'HR coil receiving', 'Pipe making']);
  assert.deepEqual(sheets.map((item) => item.header?.title), ['Production report · Summary', 'Production report · Date wise',
    'Production report · HR coil receiving', 'Production report · Pipe making']);
  for (const item of sheets) assert.equal(item.header?.dataTime, 'Period: 01-12-2026 to 05-12-2026 (5 days, factory time) · up to 18:42');
  assert.equal(reportDataTime(report, new Date('2026-12-13T13:42:00Z')), 'Period: 01-12-2026 to 05-12-2026 (5 days, factory time)');
  assert.equal(sheets[2].rows[1][0]?.v, '05-12-2026 08:40');
  assert.equal(sheets[1].tailRows, 1);
  const oneDay = reportSheets({ ...report, to: undefined }, ['receiving'], at);
  assert.equal(oneDay[1].rows[1][0]?.v, '05-12-2026 08:40', 'the day file shows the full date and time too (FR-XLS-003)');
});
