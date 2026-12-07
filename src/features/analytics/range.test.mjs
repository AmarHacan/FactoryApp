import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { machineUse, runPct } from './chart-logic.ts';
import {
  columnTotals, customProblem, dayCount, presetRange, previousRange, rangeColumns, rangeHours, rangeText, rangeWindow, readFrom,
} from './range-logic.ts';

const now = new Date(2026, 11, 5, 12, 0); // 5 Dec 2026, local time
const d = (month, day) => new Date(2026, month, day);
const at = (month, day, hour = 9) => new Date(2026, month, day, hour).toISOString();
const days = (range) => [range.from, range.to].map((date) => `${date.getDate()}/${date.getMonth() + 1}`);
const custom = (from, to) => presetRange('custom', now, { from, to });

describe('Analytics date range (FR-ANL-018)', () => {
  it('presets on 5 Dec, both ends included', () => {
    assert.deepEqual(days(presetRange('today', now)), ['5/12', '5/12']);
    assert.deepEqual(days(presetRange('yesterday', now)), ['4/12', '4/12']);
    assert.deepEqual(days(presetRange('last7', now)), ['29/11', '5/12']);
    assert.equal(dayCount(presetRange('last7', now)), 7);
    assert.deepEqual(days(presetRange('thisMonth', now)), ['1/12', '5/12']);
    assert.deepEqual(days(presetRange('lastMonth', now)), ['1/11', '30/11']);
    const window = rangeWindow(presetRange('today', now));
    assert.deepEqual([window.startMs, window.endMs], [d(11, 5).getTime(), d(11, 6).getTime()]);
  });

  it('the period before has the same length; This month keeps last month\'s same days', () => {
    assert.deepEqual(days(previousRange(custom(d(10, 15), d(11, 5)))), ['25/10', '14/11']);
    assert.deepEqual(days(previousRange(presetRange('thisMonth', now))), ['1/11', '5/11']);
    assert.deepEqual(days(previousRange(presetRange('thisMonth', new Date(2026, 2, 31, 10)))), ['1/2', '28/2']);
    assert.deepEqual(days(previousRange(presetRange('today', now))), ['4/12', '4/12']);
    assert.deepEqual(days(previousRange(presetRange('lastMonth', now))), ['2/10', '31/10']);
  });

  it('Custom: From ≤ To ≤ today, at most 12 months back', () => {
    assert.equal(customProblem(d(10, 15), d(11, 5), now), null);
    assert.equal(customProblem(null, d(11, 5), now), 'missing');
    assert.equal(customProblem(d(11, 5), d(10, 15), now), 'order');
    assert.equal(customProblem(d(11, 1), d(11, 6), now), 'future');
    assert.equal(customProblem(new Date(2025, 11, 5), d(11, 5), now), null);
    assert.equal(customProblem(new Date(2025, 11, 4), d(11, 5), now), 'tooOld');
  });

  it('range text in English and Chinese', () => {
    assert.equal(rangeText(presetRange('today', now), 'en'), '5 Dec');
    assert.equal(rangeText(presetRange('thisMonth', now), 'en'), '1–5 Dec');
    assert.equal(rangeText(custom(d(10, 15), d(11, 5)), 'en'), '15 Nov–5 Dec');
    assert.equal(rangeText(custom(new Date(2025, 11, 15), d(11, 5)), 'en'), '15 Dec 2025–5 Dec 2026');
    assert.equal(rangeText(presetRange('thisMonth', now), 'zh'), '12月1日–5日');
    assert.equal(rangeText(custom(d(10, 15), d(11, 5)), 'zh'), '11月15日–12月5日');
  });

  it('This month: a column per day with last month on the same day numbers (same as before ANL-004)', () => {
    const bundles = [
      { createdAt: at(11, 1), pipes: 100, isOpening: false },
      { createdAt: at(11, 1, 15), pipes: 20, isOpening: false },
      { createdAt: at(11, 5), pipes: 30, isOpening: false },
      { createdAt: at(11, 3), pipes: 999, isOpening: true },
      { createdAt: at(10, 2), pipes: 80, isOpening: false },
      { createdAt: at(10, 30), pipes: 50, isOpening: false },
    ];
    const columns = rangeColumns(bundles, presetRange('thisMonth', now), now);
    assert.deepEqual(columns.map((column) => column.pipes), [120, 0, 0, 0, 30]);
    assert.deepEqual(columns.map((column) => column.lastPipes), [0, 80, 0, 0, 0]);
    assert.deepEqual(columns.map((column) => column.today), [false, false, false, false, true]);
    assert.deepEqual(columnTotals(columns), { pipes: 150, lastPipes: 80 });
  });

  it('a day past the end of last month has no last-month figure', () => {
    const march = new Date(2026, 2, 31, 10);
    const columns = rangeColumns([], presetRange('thisMonth', march), march);
    assert.equal(columns.length, 31);
    assert.equal(columns[27].lastPipes, 0);
    assert.equal(columns[28].lastPipes, null);
  });

  it('21 days: daily columns, the 21 days before as the dashed line', () => {
    const bundles = [{ createdAt: at(9, 25), pipes: 40, isOpening: false }, { createdAt: at(10, 15), pipes: 7, isOpening: false }];
    const columns = rangeColumns(bundles, custom(d(10, 15), d(11, 5)), now);
    assert.equal(columns.length, 21);
    assert.deepEqual([columns[0].pipes, columns[0].lastPipes], [7, 40]);
    assert.deepEqual(columnTotals(columns), { pipes: 7, lastPipes: 40 });
  });

  it('over 62 days: a column per month, clipped to the range', () => {
    const range = custom(d(8, 7), d(11, 5));
    assert.equal(dayCount(range), 90);
    const bundles = [{ createdAt: at(9, 10), pipes: 50, isOpening: false }, { createdAt: at(8, 1), pipes: 9, isOpening: false },
      { createdAt: at(5, 20), pipes: 11, isOpening: false }];
    const columns = rangeColumns(bundles, range, now);
    assert.deepEqual(columns.map((column) => days(column)), [['7/9', '30/9'], ['1/10', '31/10'], ['1/11', '30/11'], ['1/12', '5/12']]);
    assert.deepEqual(columns.map((column) => column.pipes), [0, 50, 0, 0]);
    assert.equal(columns[0].lastPipes, 11, '7–30 Sep shifted back 90 days: 9 Jun–2 Jul');
    assert.equal(columns[3].today, true);
    assert.equal(rangeColumns([], custom(d(9, 5), d(11, 5)), now).length, 62);
  });

  it('machine use: hours in the range up to now; reads start at the period before', () => {
    assert.equal(rangeHours(presetRange('thisMonth', now), now), 108);
    assert.equal(rangeHours(presetRange('lastMonth', now), now), 720);
    const machine = { machine: { id: 'a', name: 'M1', isActive: true, mold: null, gauge: null } };
    const run = { machineId: 'a', startedAt: at(9, 31, 20), finishedAt: at(10, 1, 6), status: 'finished' };
    const use = machineUse([machine], [run], now, rangeWindow(presetRange('lastMonth', now)));
    assert.equal(use[0].hours, 6);
    assert.equal(runPct(6, 720), 1);
    assert.equal(readFrom(custom(d(10, 15), d(11, 5)), now).getTime(), d(9, 25).getTime());
    assert.equal(readFrom(presetRange('today', now), now).getTime(), d(10, 1).getTime());
  });
});
