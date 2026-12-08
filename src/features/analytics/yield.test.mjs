import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dayEntries, parseRangeTotals, rolledOf, wasteOf } from './range-totals.ts';
import { lastMonth, lostMilli, overallYield, pctText, wasteTotal, yieldOf } from './yield-logic.ts';

// analytics_range_totals' answer (PROP-043, ANL-006); the server sums the range (pgTAP analytics_range_totals.test.sql).
const raw = {
  yields: [
    { process: 'pipe_making', in_kg: '3760.000', out_kg: '3700.000', waste_kg: '60.000' },
    { process: 'big_slitting', in_kg: '10000.000', out_kg: '9530.000', waste_kg: '500.000' },
    { process: 'washing', in_kg: '4960.000', out_kg: '4880.000', waste_kg: null },
    { process: 'cold_rolling', in_kg: '5880.000', out_kg: '5800.000', waste_kg: '80.000', count: 2 },
    { process: 'small_slitting', in_kg: '4800.000', out_kg: '4750.000', waste_kg: '50.000' },
  ],
  pipes: { count: 3003, kg: '10010.000' },
  pipes_by_day: [{ day: '2026-12-01', pipes: 30 }, { day: '2026-12-04', pipes: 12 }],
  machines: [{ machine_id: 'a', seconds: 57600 }, { machine_id: 'c', seconds: 43200 }],
};

describe('Yield and waste from the server totals (FR-ANL-012, 016, 017; ANL-006)', () => {
  const totals = parseRangeTotals(raw);
  const by = Object.fromEntries(totals.yields.map((row) => [row.process, row]));

  it('lists the five processes in the order the metal moves', () => {
    assert.deepEqual(totals.yields.map((row) => row.process), ['big_slitting', 'washing', 'cold_rolling', 'small_slitting', 'pipe_making']);
  });

  it('reads kg in, out and waste in milli-kg; washing has no waste record', () => {
    assert.deepEqual([by.big_slitting.inMilli, by.big_slitting.outMilli, by.big_slitting.wasteMilli], [10_000_000, 9_530_000, 500_000]);
    assert.deepEqual([by.washing.inMilli, by.washing.outMilli, by.washing.wasteMilli], [4_960_000, 4_880_000, null]);
    assert.equal(lostMilli(by.big_slitting), 470_000);
    assert.equal(pctText(yieldOf(by.big_slitting)), '95.3');
  });

  it('the waste tile total is the sum of the Yield screen\'s waste', () => {
    const waste = wasteOf(totals);
    assert.deepEqual(waste, { big_slitting: 500_000, cold_rolling: 80_000, small_slitting: 50_000, pipe_making: 60_000 });
    assert.equal(wasteTotal(waste), totals.yields.reduce((n, row) => n + (row.wasteMilli ?? 0), 0));
  });

  it('pipes made, the Cold rolling tile, machine hours and the per-day chart entries', () => {
    assert.deepEqual(totals.pipes, { count: 3003, kgMilli: 10_010_000 });
    assert.deepEqual(rolledOf(totals), { count: 2, kgMilli: 5_800_000 });
    assert.deepEqual(totals.machineHours, { a: 16, c: 12 });
    assert.deepEqual(dayEntries(totals.pipesByDay), [
      { createdAt: '2026-12-01T12:00:00+05:00', pipes: 30, isOpening: false },
      { createdAt: '2026-12-04T12:00:00+05:00', pipes: 12, isOpening: false },
    ]);
  });

  it('before it loads (or a range with nothing): zeros, and no overall yield', () => {
    const empty = parseRangeTotals(undefined);
    assert.deepEqual(empty.yields.map((row) => row.inMilli), [0, 0, 0, 0, 0]);
    assert.equal(wasteTotal(wasteOf(empty)), 0);
    assert.deepEqual([empty.pipes, empty.rolledCount, empty.pipesByDay, empty.machineHours], [{ count: 0, kgMilli: 0 }, 0, [], {}]);
    assert.equal(overallYield(empty.yields), null);
  });

  it('overall yield multiplies the process yields; a process with nothing finished is left out', () => {
    const expected = (9530 / 10000) * (4880 / 4960) * (5800 / 5880) * (4750 / 4800) * (3700 / 3760);
    assert.ok(Math.abs(overallYield(totals.yields) - expected) < 1e-12);
    const some = parseRangeTotals({ yields: [{ process: 'washing', in_kg: '4950', out_kg: '4900', waste_kg: null }] });
    assert.ok(Math.abs(overallYield(some.yields) - 4900 / 4950) < 1e-12);
    assert.equal(overallYield([]), null);
  });

  it('last month is the calendar month before, also across the new year', () => {
    const range = lastMonth(new Date(2027, 0, 10));
    assert.equal(range.date, '2026-12-01');
    assert.equal(range.startMs, new Date(2026, 11, 1).getTime());
    assert.equal(range.endMs, new Date(2027, 0, 1).getTime());
  });
});
