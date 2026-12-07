import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { monthToDate } from './stock-logic.ts';
import { lastMonth, lostMilli, overallYield, pctText, processYields, wasteByProcess, wasteTotal, yieldOf } from './yield-logic.ts';

const now = new Date(2026, 11, 5, 12, 0); // 5 Dec 2026, local time
const dec = (day, hour = 9) => new Date(2026, 11, day, hour).toISOString();
const nov = (day, hour = 9) => new Date(2026, 10, day, hour).toISOString();

const child = (type, kg, at) => ({ childType: type, weightKg: kg, createdAt: at });
const op = (status, completedAt, originalWeightKg, children) => ({ status, completedAt, originalWeightKg, children });
const output = (type, kg, at) => ({ outputType: type, weightKg: kg, createdAt: at });

const input = {
  operations: [
    op('completed', dec(2), '10000', [child('coil', '4960', dec(2)), child('coil', '4570', dec(2)), child('waste', '470', dec(2))]),
    // In progress: its waste counts (saved this month), its kg in/out don't (not finished).
    op('in_progress', null, '8000', [child('coil', '3000', dec(4)), child('waste', '30', dec(4))]),
    op('completed', nov(20), '5000', [child('coil', '4950', nov(20)), child('waste', '50', nov(20))]),
  ],
  washRuns: [{ coils: [
    { weightBeforeKg: '4960', weightAfterKg: '4880', outAt: dec(3) },
    { weightBeforeKg: '4570', weightAfterKg: null, outAt: null },
    { weightBeforeKg: '4950', weightAfterKg: '4900', outAt: nov(21) },
  ] }],
  rollRuns: [
    { status: 'finished', finishedAt: dec(4), weightKg: '4880', weightOutKg: '4800', wasteKg: '80' },
    // Finished before weights out were recorded: out = in, no waste.
    { status: 'finished', finishedAt: dec(4), weightKg: '1000', weightOutKg: null, wasteKg: null },
    { status: 'rolling', finishedAt: null, weightKg: '2000', weightOutKg: null, wasteKg: null },
  ],
  smallOperations: [
    { completedAt: dec(4, 15), weightInKg: '4800', outputs: [output('strip', '2380', dec(4, 15)), output('strip', '2370', dec(4, 15)), output('waste', '50', dec(4, 15))] },
  ],
  pipeRuns: [
    { id: 'p1', machineId: 'm1', status: 'finished', startedAt: nov(30), finishedAt: dec(5, 8), wasteKg: '60',
      stripKg: ['2000', '40', '1700', '20'], bundleKg: ['1850', '1850'] },
    { id: 'p2', machineId: 'm2', status: 'in_process', startedAt: dec(5, 9), finishedAt: null, wasteKg: null, stripKg: ['500', '0'], bundleKg: ['500'] },
    { id: 'p3', machineId: 'm1', status: 'finished', startedAt: nov(10), finishedAt: nov(11), wasteKg: '30', stripKg: ['970', '30'], bundleKg: ['970'] },
  ],
};

describe('Yield and waste (FR-ANL-012, 016, 017)', () => {
  const rows = processYields(input, monthToDate(now));
  const by = Object.fromEntries(rows.map((row) => [row.process, row]));

  it('lists the five processes in the order the metal moves', () => {
    assert.deepEqual(rows.map((row) => row.process), ['big_slitting', 'washing', 'cold_rolling', 'small_slitting', 'pipe_making']);
  });

  it('counts kg in and out of what finished this month only', () => {
    assert.deepEqual([by.big_slitting.inMilli, by.big_slitting.outMilli], [10_000_000, 9_530_000]);
    assert.deepEqual([by.washing.inMilli, by.washing.outMilli], [4_960_000, 4_880_000]);
    assert.deepEqual([by.cold_rolling.inMilli, by.cold_rolling.outMilli], [5_880_000, 5_800_000]);
    assert.deepEqual([by.small_slitting.inMilli, by.small_slitting.outMilli], [4_800_000, 4_750_000]);
    assert.deepEqual([by.pipe_making.inMilli, by.pipe_making.outMilli], [3_760_000, 3_700_000]);
    assert.equal(lostMilli(by.big_slitting), 470_000);
    assert.equal(pctText(yieldOf(by.big_slitting)), '95.3');
  });

  it('shows the waste saved this month; washing has no waste record', () => {
    assert.equal(by.big_slitting.wasteMilli, 500_000, 'both operations\' waste saved this month');
    assert.equal(by.washing.wasteMilli, null);
    assert.equal(by.cold_rolling.wasteMilli, 80_000);
    assert.equal(by.small_slitting.wasteMilli, 50_000);
    assert.equal(by.pipe_making.wasteMilli, 60_000, 'the run\'s waste, once; a running process has none yet');
  });

  it('the waste tile total is the sum of the Yield screen\'s waste', () => {
    const waste = wasteByProcess(input, monthToDate(now));
    assert.equal(wasteTotal(waste), rows.reduce((n, row) => n + (row.wasteMilli ?? 0), 0));
    assert.equal(wasteTotal(waste), 690_000);
  });

  it('overall yield multiplies the process yields; last month uses last month\'s processes', () => {
    const expected = (9530 / 10000) * (4880 / 4960) * (5800 / 5880) * (4750 / 4800) * (3700 / 3760);
    assert.ok(Math.abs(overallYield(rows) - expected) < 1e-12);
    const before = processYields(input, lastMonth(now));
    assert.equal(before.find((row) => row.process === 'cold_rolling').inMilli, 0);
    assert.equal(yieldOf(before.find((row) => row.process === 'cold_rolling')), null);
    assert.ok(Math.abs(overallYield(before) - (4950 / 5000) * (4900 / 4950) * (970 / 1000)) < 1e-12, 'processes with nothing finished are left out');
    assert.equal(overallYield([]), null);
  });

  it('last month is the calendar month before, also across the new year', () => {
    const range = lastMonth(new Date(2027, 0, 10));
    assert.equal(range.date, '2026-12-01');
    assert.equal(range.startMs, new Date(2026, 11, 1).getTime());
    assert.equal(range.endMs, new Date(2027, 0, 1).getTime());
  });
});
