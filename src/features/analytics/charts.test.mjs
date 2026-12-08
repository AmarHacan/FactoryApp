import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hrWait, machineUse, runPct } from './chart-logic.ts';

const now = new Date(2026, 11, 5, 12, 0); // 5 Dec 2026, local time

describe('Analytics charts (FR-ANL-010, 013; per day: range.test.mjs)', () => {
  it('HR coils wait 0–7, 8–30 and over 30 days', () => {
    const coil = (since, kg) => ({ id: since, code: since, widthMm: '1', thicknessMm: '1', kgMilli: kg, since, isOpening: false });
    const bars = hrWait([coil('2026-12-05', 1000), coil('2026-11-28', 2000), coil('2026-11-27', 3000), coil('2026-11-05', 4000), coil('2026-11-04', 5000)], now);
    assert.deepEqual(bars, [
      { band: 'week', count: 2, kgMilli: 3000 },
      { band: 'month', count: 2, kgMilli: 7000 },
      { band: 'older', count: 1, kgMilli: 5000 },
    ]);
  });

  it('machine use: the server\'s hours per machine (ANL-006); busiest first, a machine that didn\'t run has 0', () => {
    const machine = (id, name, mold, gauge) => ({ machine: { id, name, isActive: true, mold: mold ? { code: mold } : null, gauge: gauge ? { name: gauge } : null } });
    const use = machineUse([machine('a', 'M1', 'SQ-50', '16 G'), machine('b', 'M2', null, null), machine('c', 'M3', 'X', '18 G')], { a: 16, c: 12 });
    assert.deepEqual(use.map((m) => [m.name, m.hours]), [['M1', 16], ['M3', 12], ['M2', 0]]);
    assert.deepEqual([use[0].mold, use[0].gauge, use[2].mold], ['SQ-50', '16 G', null]);
    assert.equal(runPct(16, 108), 15);
    assert.equal(runPct(1, 0), 0);
  });
});
