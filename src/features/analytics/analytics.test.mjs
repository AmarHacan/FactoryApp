import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countGroup, yardStock, machineStock, monthPipes, monthRangeText, monthRolled, monthToDate, pipeSizes, pipeSizeText, share, sinceDate, sizeGroups,
  sizeTitle, stageItems, stockStages, stockTotal, stripMachines, totalCounts,
} from './stock-logic.ts';

const coil = (id, widthMm, thicknessMm, weightKg, entryDate, status = 'available', extra = {}) =>
  ({ id, coilId: id, widthMm, thicknessMm, weightKg, entryDate, status, parentCoilId: null, ...extra });
const machine = (id, name, stripWidthMm, gauge = null, isActive = true) => ({
  id, name, isActive, mold: stripWidthMm ? { id: `m-${id}`, code: `MOLD-${id}`, widthMm: '50', lengthMm: '50', stripWidthMm } : null, gauge,
});
const bundle = (id, moldId, moldCode, gaugeId, gaugeName, pipes, weightKg, extra = {}) => ({
  id, code: id, createdAt: '2026-12-03T08:00:00.000Z', createdBy: 'u', pipes, pipesLeft: pipes, weightKg, perPipeKg: '1', tolerance: 'within', corrected: false,
  isOpening: false, runId: 'r', runStatus: 'finished', machine: 'M1', moldId, moldCode, moldWidthMm: '50', moldLengthMm: '50', gaugeId, gaugeName,
  standard: { stdKg: null, minKg: null, maxKg: null }, ...extra,
});

const input = {
  register: [
    coil('C1', '1219', '1.6', '9800', '2026-11-21'),
    coil('C2', '1219', '1.60', '10000', '2026-11-25', 'available', { isOpening: true }),
    coil('C3', '1250', '2', '10100', '2026-11-28'),
    coil('C4', '1000', '1.2', '8500', '2026-12-02', 'consumed'),
  ],
  washCandidates: [{ childId: 'b1', childCode: 'B-1', parentCode: 'C9', isOpening: false, thicknessMm: '1.6', widthMm: '300', weightBeforeKg: '2450.5', createdAt: '2026-12-01T05:00:00Z' }],
  rollCandidates: [{ childId: 'w1', childCode: 'W-1', parentCode: 'C9', isOpening: false, thicknessMm: '1.6', widthMm: '300', weightKg: '2400', washedAt: '2026-12-02T05:00:00Z' }],
  smallCandidates: [{ childId: 'r1', coilCode: 'R-1', isOpening: false, thicknessMm: '1.2', widthMm: '300', weightKg: '2380', rolledAt: '2026-12-03T05:00:00Z' }],
  readyStrips: [
    { id: 's1', code: 'S-1', thicknessMm: '1.2', widthMm: '113', leftKg: '400', weightKg: '456', slitOn: '2026-12-01', backFrom: null },
    { id: 's2', code: 'S-2', thicknessMm: '2', widthMm: '250', leftKg: '2000', weightKg: '2000', slitOn: '2026-12-02', backFrom: null },
  ],
  machines: [
    { machine: machine('2', 'M2', '113', { id: 'g', name: '18 G', fromMm: '1.1', toMm: '1.3' }), leftovers: [], bundlesToday: [],
      run: { id: 'run', status: 'in_process', startedAt: 'x', startedBy: null, stdKg: null, minKg: null, maxKg: null, bundles: [], strips: [
        { id: 'a', stripId: 'L1', code: 'L-1', seq: 1, startKg: '500', usedKg: '300', wasteKg: '20', loadedAt: 'x', leftoverSince: null },
        { id: 'b', stripId: 'L2', code: 'L-2', seq: 2, startKg: '400', usedKg: '400', wasteKg: '0', loadedAt: 'x', leftoverSince: null },
      ] } },
    { machine: machine('1', 'M1', '97'), run: null, bundlesToday: [], leftovers: [{ stripId: 'L3', code: 'L-3', leftKg: '57', weightKg: '500', since: 'x' }] },
    { machine: machine('3', 'M3', '113', null, false), run: null, bundlesToday: [], leftovers: [] },
  ],
  bundles: [
    bundle('P1', 'sq50', 'SQ-50', 'g16', '16 G', 70, '962.5'),
    bundle('P2', 'sq50', 'SQ-50', 'g18', '18 G', 70, '385', { tolerance: 'below' }),
    bundle('P3', 'sq40', 'SQ-40', 'g18', '18 G', 50, '1028.4', { tolerance: 'above', isOpening: true, createdAt: '2026-11-20T08:00:00.000Z' }),
    // SAL-003: 30 of 50 pipes dispatched (20 left × 5.5 kg = 110 kg in the yard); a fully dispatched bundle leaves stock.
    bundle('P5', 'sq50', 'SQ-50', 'g16', '16 G', 50, '275', { pipesLeft: 20, perPipeKg: '5.5', createdAt: '2026-11-10T08:00:00.000Z' }),
    bundle('P6', 'sq50', 'SQ-50', 'g16', '16 G', 40, '220', { pipesLeft: 0, perPipeKg: '5.5', createdAt: '2026-11-10T08:00:00.000Z' }),
  ],
};

describe('Stock report stages (docs/42 FR-ANL-003, 007)', () => {
  it('counts each stage as its process screen does, in the order the metal moves', () => {
    assert.deepEqual(stockStages(input).map((stage) => [stage.id, stage.count, stage.kgMilli]), [
      ['hr', 3, 29_900_000], // available only; the opening coil counts
      ['big_slit', 1, 2_450_500],
      ['washed', 1, 2_400_000],
      ['rolled', 1, 2_380_000],
      ['strips', 2, 2_400_000], // kg left, not the strip weight
      ['on_machines', 2, 237_000], // 500 − 300 − 20 = 180 on L-1, L-2 used up, 57 still loaded on M1
      ['pipes', 4, 2_485_900], // pipes left only (P5's 110 kg); P6 is all dispatched
    ]);
  });
  it('totals kg and counts coils, strips and bundles; the tiles use the same total', () => {
    const total = stockTotal(stockStages(input));
    assert.deepEqual(total, { kgMilli: 42_253_400, coils: 6, strips: 4, bundles: 4 });
    assert.equal(totalCounts(total), '6 coils · 4 strips · 4 bundles');
  });
  it('shares: a bar per stage, at least 1% when above 0, 0 for an empty total', () => {
    assert.equal(share(50, 200), 25);
    assert.equal(share(1, 100_000), 1);
    assert.equal(share(0, 100), 0);
    assert.equal(share(5, 0), 0);
  });
});

describe('Coil and strip sizes (FR-ANL-004, 005)', () => {
  it('groups by width × thickness (1.6 = 1.60), largest kg first, oldest first inside', () => {
    const groups = sizeGroups(stageItems('hr', input));
    assert.deepEqual(groups.map((group) => [sizeTitle(group), group.items.length, group.kgMilli, group.oldest]), [
      ['1,219 × 1.6', 2, 19_800_000, '2026-11-21'],
      ['1,250 × 2', 1, 10_100_000, '2026-11-28'],
    ]);
    assert.deepEqual(groups[0].items.map((item) => [item.code, item.isOpening]), [['C1', false], ['C2', true]]);
  });
  it('a strip size names the active machines that take it, or none', () => {
    const [wide, narrow] = sizeGroups(stageItems('strips', input));
    assert.deepEqual(stripMachines(narrow, input.machines), ['M2']); // M3 has the mold but is inactive
    assert.deepEqual(stripMachines(wide, input.machines), []);
  });
  it('dates: a calendar day stays that day; a time is its moment', () => {
    assert.equal(sinceDate('2026-12-02').getDate(), 2);
    assert.equal(sinceDate('2026-12-02T05:00:00Z').toISOString(), '2026-12-02T05:00:00.000Z');
  });
});

describe('On machines (FR-ANL-003)', () => {
  it('lists machines with kg left, by name; used-up strips and empty machines are left out', () => {
    assert.deepEqual(machineStock(input.machines).map((m) => [m.name, m.strips.map((s) => s.code), m.kgMilli]), [
      ['M1', ['L-3'], 57_000],
      ['M2', ['L-1'], 180_000],
    ]);
  });
});

describe('Pipe inventory by size (FR-ANL-006, 011)', () => {
  it('groups gauges under their size, largest kg first, with bars against the largest size and tolerance counts', () => {
    const sizes = pipeSizes(input.bundles);
    assert.deepEqual(sizes.map((size) => [size.code, size.bundles, size.pipes, size.kgMilli, size.bar]), [
      ['SQ-50', 3, 160, 1_457_500, 100],
      ['SQ-40', 1, 50, 1_028_400, 71],
    ]);
    assert.deepEqual(sizes[0].gauges.map((g) => [g.size.latest.gaugeName, g.pipes, g.kgMilli, g.below, g.above]), [
      ['16 G', 90, 1_072_500, 0, 0], ['18 G', 70, 385_000, 1, 0],
    ]);
    assert.equal(sizes[1].gauges[0].above, 1);
    assert.equal(pipeSizeText(sizes[0]), '50×50');
    assert.equal(countGroup(3120), '3,120');
    assert.deepEqual(yardStock(input.bundles), { bundles: 4, pipes: 210, kgMilli: 2_485_900 });
  });
});

describe('This month (FR-ANL-008 tiles 4, 5)', () => {
  const now = new Date(2026, 11, 5, 10, 12);
  it('runs from the 1st to the end of today; the range reads "1–5 Dec"', () => {
    const month = monthToDate(now);
    assert.equal(month.startMs, new Date(2026, 11, 1).getTime());
    assert.equal(month.endMs, new Date(2026, 11, 6).getTime());
    assert.equal(monthRangeText(now, 'en'), '1–5 Dec');
    assert.equal(monthRangeText(new Date(2026, 11, 1), 'en'), '1 Dec');
    assert.equal(monthRangeText(now, 'zh'), '12月1日–5日');
  });
  it('pipes made this month leave out opening bundles and earlier months', () => {
    const made = monthPipes([...input.bundles, bundle('P4', 'sq50', 'SQ-50', 'g16', '16 G', 10, '100', { createdAt: '2026-11-30T08:00:00.000Z' })], now);
    assert.deepEqual(made, { count: 140, kgMilli: 1_347_500 });
  });
  it('cold rolling counts coils finished this month', () => {
    const run = (finishedAt, status = 'finished') => ({ status, finishedAt, weightOutKg: '1000', weightInKg: '1010', childWeightKg: '1010' });
    const rolled = monthRolled([run('2026-12-02T08:00:00.000Z'), run('2026-11-29T08:00:00.000Z'), run(null, 'rolling')], now);
    assert.equal(rolled.count, 1);
  });
});
