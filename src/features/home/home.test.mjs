import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  bigSlittingAvailable, bigSlittingToday, bigSlittingWaste, formatNow, formatToday, formatWaste, localDay, pipeMakingToday, pipeMakingWaste,
  receivingAvailable, receivingToday, rollingTabs, rollingToday, rollingWaste, smallSlittingStock, smallSlittingToday, smallSlittingWaste,
  washingTabs, washingToday,
} from './process-counts.ts';

const text = (parts) => parts.map((part) => (part.amber ? `[${part.text}]` : part.text)).join(' · ');

describe('now line (FR-APP-003)', () => {
  it('words each process and drops parts that are 0', () => {
    assert.equal(text(formatNow({ process: 'receiving', available: 2 })), '2 coils available');
    assert.equal(text(formatNow({ process: 'receiving', available: 1 })), '1 coil available');
    assert.equal(text(formatNow({ process: 'big-slitting', toSlit: 5, notFinished: 0 })), '5 coils to slit');
    assert.equal(text(formatNow({ process: 'washing', ready: 2, inProcess: 3 })), '2 ready · 3 in washing');
    assert.equal(text(formatNow({ process: 'washing', ready: 0, inProcess: 3 })), '3 in washing');
    assert.equal(text(formatNow({ process: 'rolling', ready: 3, inProcess: 1 })), '3 ready · 1 in rolling');
    assert.equal(text(formatNow({ process: 'small-slitting', toSlit: 1 })), '1 coil to slit');
    assert.equal(text(formatNow({ process: 'pipe-making', ready: 4, running: 2 })), '4 ready · 2 running');
  });
  it('marks legacy not-finished Big slitting operations in amber', () => {
    assert.equal(text(formatNow({ process: 'big-slitting', toSlit: 5, notFinished: 1 })), '5 to slit · [1 not finished]');
    assert.equal(text(formatNow({ process: 'big-slitting', toSlit: 0, notFinished: 2 })), '[2 not finished]');
  });
  it('reads "Nothing waiting" when everything is 0', () => {
    assert.equal(text(formatNow({ process: 'washing', ready: 0, inProcess: 0 })), 'Nothing waiting');
    assert.equal(text(formatNow({ process: 'big-slitting', toSlit: 0, notFinished: 0 })), 'Nothing waiting');
  });
});

describe('today column (FR-APP-004)', () => {
  it('shows count and kg, singular and plural, or "–" over "none yet"', () => {
    assert.deepEqual(formatToday({ count: 2, kgMilli: 15_960_000 }, 'coil'), { main: '2 coils', sub: '15,960 kg' });
    assert.deepEqual(formatToday({ count: 1, kgMilli: 3_931_000 }, 'coil'), { main: '1 coil', sub: '3,931 kg' });
    assert.deepEqual(formatToday({ count: 1, kgMilli: 660_000 }, 'pipe'), { main: '1 pipe', sub: '660 kg' });
    assert.deepEqual(formatToday({ count: 0, kgMilli: 0 }, 'strip'), { main: '–', sub: 'none yet' });
  });
  it('uses the phone\'s calendar day', () => {
    const day = localDay(new Date(2026, 10, 28, 23, 59));
    assert.equal(day.date, '2026-11-28');
    assert.equal(day.endMs - day.startMs, 24 * 3600 * 1000);
    assert.equal(day.startMs, new Date(2026, 10, 28).getTime());
  });
});

describe('shared tab counts and today figures (FR-APP-011)', () => {
  const day = localDay(new Date(2026, 10, 28, 12));
  const at = (h) => new Date(2026, 10, 28, h).toISOString();
  const yesterday = new Date(2026, 10, 27, 23).toISOString();

  it('Receiving: available coils; coils received today by entry date', () => {
    const entries = [
      { status: 'available', entryDate: '2026-11-28', weightKg: '7980.000' },
      { status: 'consumed', entryDate: '2026-11-28', weightKg: '7980' },
      { status: 'available', entryDate: '2026-11-27', weightKg: '5000' },
    ];
    assert.equal(receivingAvailable(entries).length, 2);
    assert.deepEqual(receivingToday(entries, day), { count: 2, kgMilli: 15_960_000 });
  });

  it('Big slitting: not finished + ready; child coils of slittings dated today, waste not counted (ANL-009)', () => {
    const operations = [
      { status: 'in_progress', operationDate: '2026-11-28', children: [{ childType: 'coil', createdAt: at(9), weightKg: '3950' }, { childType: 'waste', createdAt: at(9), weightKg: '80' }] },
      { status: 'completed', operationDate: '2026-11-27', children: [{ childType: 'coil', createdAt: yesterday, weightKg: '4000' }] },
      // Saved today but dated yesterday (or edited to yesterday): counts on yesterday, not today.
      { status: 'completed', operationDate: '2026-11-27', children: [{ childType: 'coil', createdAt: at(10), weightKg: '1000' }] },
    ];
    const available = bigSlittingAvailable(operations, [{ id: 'p1' }, { id: 'p2' }]);
    assert.deepEqual([available.inProgress.length, available.ready.length], [1, 2]);
    assert.deepEqual(bigSlittingToday(operations, day), { count: 1, kgMilli: 3_950_000 });
  });

  it('Washing: ready, in the tank, inventory; washed today by the washed time (ANL-009)', () => {
    const coil = (over) => ({ childId: over.id, outAt: null, childStatus: 'available', rolled: false, weightAfterKg: null, weighedAt: null, ...over });
    const runs = [
      { status: 'in_washing', startedAt: at(8), coils: [coil({ id: 'a' }), coil({ id: 'b', outAt: at(10), weightAfterKg: '2650', weighedAt: at(10) })] },
      { status: 'finished', startedAt: at(1), coils: [coil({ id: 'c', outAt: yesterday, weightAfterKg: '2600', weighedAt: yesterday, rolled: true }),
        // Weighed in the app today, washed time yesterday: counts on yesterday.
        coil({ id: 'd', outAt: yesterday, weightAfterKg: '2500', weighedAt: at(9), rolled: true })] },
    ];
    const tabs = washingTabs(runs, [{ childId: 'r' }]);
    assert.deepEqual([tabs.ready.length, tabs.inTank.length, tabs.washed.length], [1, 1, 1]);
    assert.deepEqual(washingToday(runs, day), { count: 1, kgMilli: 2_650_000 });
  });

  it('Cold rolling: ready, on the mill, rolled; finished today', () => {
    const runs = [
      { status: 'rolling', startedAt: at(9), childStatus: 'available', finishedAt: null, weightKg: '2650' },
      { status: 'finished', startedAt: at(6), childStatus: 'available', finishedAt: at(8), weightKg: '3931' },
      { status: 'finished', startedAt: at(1), childStatus: 'consumed', finishedAt: yesterday, weightKg: '2000' },
    ];
    const tabs = rollingTabs(runs, [{ childId: 'x' }, { childId: 'y' }]);
    assert.deepEqual([tabs.ready.length, tabs.onMill.length, tabs.rolled.length], [2, 1, 1]);
    assert.deepEqual(rollingToday(runs, day), { count: 1, kgMilli: 3_931_000 });
    // After PROP-025: the weight after rolling (ROL-001).
    assert.deepEqual(rollingToday(runs.map((run) => ({ ...run, weightOutKg: run.status === 'finished' ? '3878' : null })), day),
      { count: 1, kgMilli: 3_878_000 });
  });

  it('Small slitting: available strips in Inventory; strips of small slittings dated today, waste not counted (ANL-009)', () => {
    const operations = [{ operationDate: '2026-11-28', outputs: [
      { outputType: 'strip', status: 'available', createdAt: at(11), weightKg: '1268' },
      { outputType: 'strip', status: 'in_process', createdAt: at(11), weightKg: '1382' },
      { outputType: 'waste', status: 'recorded', createdAt: at(11), weightKg: '20' },
    ] }, { operationDate: '2026-11-27', outputs: [
      { outputType: 'strip', status: 'available', createdAt: at(10), weightKg: '900' },
    ] }];
    assert.equal(smallSlittingStock(operations).length, 2);
    assert.deepEqual(smallSlittingToday(operations, day), { count: 2, kgMilli: 2_650_000 });
  });
});

describe('Pipe making row (PIP-025, FR-APP-003, FR-APP-004)', () => {
  it('today: pipes and kg of bundles saved today, by the phone’s day', () => {
    const day = localDay(new Date(2026, 11, 1, 12, 0));
    const at = (d, h) => new Date(2026, 11, d, h, 0).toISOString();
    const bundles = [{ createdAt: at(1, 9), pipes: 48, weightKg: '660.000' }, { createdAt: at(1, 11), pipes: 40, weightKg: '551.000' },
      { createdAt: new Date(2026, 10, 30, 23, 0).toISOString(), pipes: 10, weightKg: '100.000' }];
    assert.deepEqual(pipeMakingToday(bundles, day), { count: 88, kgMilli: 1_211_000 });
    assert.deepEqual(formatToday(pipeMakingToday(bundles, day), 'pipe'), { main: '88 pipes', sub: '1,211 kg' });
    assert.deepEqual(formatToday(pipeMakingToday([], day), 'pipe'), { main: '–', sub: 'none yet' });
  });
  it('today leaves out opening bundles entered today (docs/39 FR-OPN-011)', () => {
    const day = localDay(new Date(2026, 11, 5, 12, 0));
    const at = (h) => new Date(2026, 11, 5, h, 0).toISOString();
    const bundles = [{ createdAt: at(9), pipes: 48, weightKg: '660.000', isOpening: false },
      { createdAt: at(10), pipes: 48, weightKg: '655.000', isOpening: true }];
    assert.deepEqual(pipeMakingToday(bundles, day), { count: 48, kgMilli: 660_000 });
  });
  it('today counts bundles by their bundle day when it is read (ANL-009)', () => {
    const day = localDay(new Date(2026, 11, 5, 12, 0));
    const at = (h) => new Date(2026, 11, 5, h, 0).toISOString();
    const bundles = [{ createdAt: at(9), bundleDay: '2026-12-05', pipes: 48, weightKg: '660.000' },
      { createdAt: at(10), bundleDay: '2026-12-04', pipes: 40, weightKg: '551.000' }];
    assert.deepEqual(pipeMakingToday(bundles, day), { count: 48, kgMilli: 660_000 });
  });
});

describe('waste line (HOM-002, FR-APP-004, FR-ANL-017)', () => {
  const day = localDay(new Date(2026, 10, 28, 12));
  const at = (h) => new Date(2026, 10, 28, h).toISOString();
  const yesterday = new Date(2026, 10, 27, 23).toISOString();

  it('Big slitting: waste children of slittings dated today, tolerance waste included (ANL-009)', () => {
    const operations = [
      { operationDate: '2026-11-28', children: [{ childType: 'coil', createdAt: at(9), weightKg: '3950' }, { childType: 'waste', createdAt: at(9), weightKg: '80' },
        { childType: 'waste', createdAt: at(10), weightKg: '12.5', isToleranceWaste: true }] },
      { operationDate: '2026-11-27', children: [{ childType: 'waste', createdAt: yesterday, weightKg: '40' }] },
      { operationDate: '2026-11-27', children: [{ childType: 'waste', createdAt: at(11), weightKg: '7' }] },
    ];
    assert.equal(bigSlittingWaste(operations, day), 92_500);
  });

  it('Cold rolling: the waste of coils finished today only', () => {
    const runs = [
      { status: 'finished', finishedAt: at(8), wasteKg: '53' },
      { status: 'finished', finishedAt: yesterday, wasteKg: '30' },
      { status: 'rolling', finishedAt: null, wasteKg: null },
      { status: 'finished', finishedAt: at(9), wasteKg: null },
    ];
    assert.equal(rollingWaste(runs, day), 53_000);
  });

  it('Small slitting: waste outputs of small slittings dated today, strips not counted (ANL-009)', () => {
    const operations = [{ operationDate: '2026-11-28', outputs: [
      { outputType: 'strip', createdAt: at(11), weightKg: '1268' },
      { outputType: 'waste', createdAt: at(11), weightKg: '20' },
      { outputType: 'waste', createdAt: at(11), weightKg: '4.25', isToleranceWaste: true },
    ] }, { operationDate: '2026-11-27', outputs: [
      { outputType: 'waste', createdAt: at(10), weightKg: '9' },
    ] }];
    assert.equal(smallSlittingWaste(operations, day), 24_250);
  });

  it('Pipe making: each process counted once, on its finished day', () => {
    const runs = [{ finishedAt: at(14), wasteKg: '18.400' }, { finishedAt: at(9), wasteKg: '0' }, { finishedAt: yesterday, wasteKg: '30' }];
    assert.equal(pipeMakingWaste(runs, day), 18_400);
  });

  it('reads "{kg} kg waste", and nothing when there is none', () => {
    assert.equal(formatWaste(92_500), '92.5 kg waste');
    assert.equal(formatWaste(1_250_000), '1,250 kg waste');
    assert.equal(formatWaste(0), null);
  });
});
