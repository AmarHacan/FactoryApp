import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hoursSinceFirst, hrWait, machineUse, perDayTotals, pipesPerDay, runPct } from './chart-logic.ts';

const at = (month, day, hour = 9) => new Date(2026, month, day, hour).toISOString();
const now = new Date(2026, 11, 5, 12, 0); // 5 Dec 2026, local time

describe('Analytics charts (FR-ANL-009, 010, 013)', () => {
  it('pipes per day this month, with last month on the same day numbers', () => {
    const bundles = [
      { createdAt: at(11, 1), pipes: 100, isOpening: false },
      { createdAt: at(11, 1, 15), pipes: 20, isOpening: false },
      { createdAt: at(11, 5), pipes: 30, isOpening: false },
      { createdAt: at(11, 3), pipes: 999, isOpening: true },
      { createdAt: at(10, 2), pipes: 80, isOpening: false },
      { createdAt: at(10, 30), pipes: 50, isOpening: false },
    ];
    const days = pipesPerDay(bundles, now);
    assert.deepEqual(days.map((day) => day.pipes), [120, 0, 0, 0, 30]);
    assert.deepEqual(days.map((day) => day.lastPipes), [0, 80, 0, 0, 0]);
    assert.deepEqual(perDayTotals(days), { pipes: 150, lastPipes: 80 });
  });

  it('a day past the end of last month has no last-month figure', () => {
    const days = pipesPerDay([], new Date(2026, 2, 31, 10)); // 31 Mar; Feb 2026 has 28 days
    assert.equal(days.length, 31);
    assert.equal(days[27].lastPipes, 0);
    assert.equal(days[28].lastPipes, null);
  });

  it('HR coils wait 0–7, 8–30 and over 30 days', () => {
    const coil = (since, kg) => ({ id: since, code: since, widthMm: '1', thicknessMm: '1', kgMilli: kg, since, isOpening: false });
    const bars = hrWait([coil('2026-12-05', 1000), coil('2026-11-28', 2000), coil('2026-11-27', 3000), coil('2026-11-05', 4000), coil('2026-11-04', 5000)], now);
    assert.deepEqual(bars, [
      { band: 'week', count: 2, kgMilli: 3000 },
      { band: 'month', count: 2, kgMilli: 7000 },
      { band: 'older', count: 1, kgMilli: 5000 },
    ]);
  });

  it('machine use: start to end or now, clipped to the 1st; busiest first', () => {
    const machine = (id, name, mold, gauge) => ({ machine: { id, name, isActive: true, mold: mold ? { code: mold } : null, gauge: gauge ? { name: gauge } : null } });
    const run = (machineId, startedAt, finishedAt) => ({ machineId, startedAt, finishedAt, status: finishedAt ? 'finished' : 'in_process' });
    const use = machineUse([machine('a', 'M1', 'SQ-50', '16 G'), machine('b', 'M2', null, null), machine('c', 'M3', 'X', '18 G')], [
      run('a', at(10, 30, 0), at(11, 1, 6)),
      run('a', at(11, 2, 0), at(11, 2, 10)),
      run('c', at(11, 5, 0), null),
    ], now);
    assert.deepEqual(use.map((m) => [m.name, m.hours]), [['M1', 16], ['M3', 12], ['M2', 0]]);
    assert.deepEqual([use[0].mold, use[0].gauge, use[2].mold], ['SQ-50', '16 G', null]);
    assert.equal(hoursSinceFirst(now), 108);
    assert.equal(runPct(16, 108), 15);
    assert.equal(runPct(1, 0), 0);
  });
});
