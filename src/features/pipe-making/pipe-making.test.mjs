import assert from 'node:assert/strict';
import { english } from '../../i18n/text.ts';
import { describe, it } from 'node:test';
import {
  bundleHistory, bundleHeadLine, bundleSetup, bundleWeightLine, bundleWhen, correctedNotice, correctionEffect, correctionProblem,
  inventoryFooter, inventoryRow, inventorySizes, matchesBundle, sizeBundleRow, sizeCard, sizeRow, onMachineRow, runningDays, runTotalsLine, supervisionReady, whoName,
  afterBundleLine, bundleSavedNotice, CANCEL_ACTIONS, cancelBody, completedNotice, completeProblem, completeSummary, emptyCompleteForm, nextBundleCode,
  perPipeCheck, pipesError, pipeTab, pipeTabs, rejectedLine, staysLoaded, weightError,
  canShowStart, canShowUnload, cardLoadLine, leftLine, loadedNotice, machineState, matchesStrip, noReadyLine, processBalance,
  readyFor, readyHeader, readyRow, setupLine, startedNotice, statusLabel, stillLoadedLines, stripLine, todayLine, unloadBody, unloadedNotice,
  unloadStrips, unloadTitle, waitingStrips,
} from './pipe-logic.ts';
import { toInventory } from './inventory-rows.ts';

const sq50 = { id: 'sq50', code: 'SQ-50', widthMm: '50.00', lengthMm: '50.00', stripWidthMm: '200.00' };
const g16 = { id: 'g16', name: '16 G', fromMm: '1.45', toMm: '1.65' };
const m3 = { id: 'm3', name: 'M3', isActive: true, mold: sq50, gauge: g16 };
const now = new Date(2026, 11, 1, 11, 0);
const at = (day, h, min) => new Date(2026, 11, day, h, min).toISOString();
const nov = (day, h, min) => new Date(2026, 10, day, h, min).toISOString();
const rs = (code, seq, startKg, usedKg = '0.000', over = {}) => ({
  id: `rs-${code}`, stripId: code, code, seq, startKg, usedKg, wasteKg: '0.000', loadedAt: at(1, 8, 40), leftoverSince: null, ...over,
});
const day = (over = {}) => ({ machine: m3, run: null, leftovers: [], bundlesToday: [], ...over });
const strip = (code, thicknessMm, widthMm, leftKg, slitOn, over = {}) => ({
  id: code, code, thicknessMm, widthMm, leftKg, weightKg: leftKg, slitOn, backFrom: null, ...over,
});

describe('Pipe making tabs (FR-PIP-001 revised 5 Dec, PIP-035)', () => {
  const tabsOf = (keys) => pipeTabs((key) => keys.includes(key));
  const ALL = ['pipe_making.my_machines', 'pipe_making.on_machine', 'pipe_making.inventory'];
  it('every view: My machines first, then Ready strips, On machine, Inventory; opens on My machines', () => {
    const tabs = tabsOf(ALL);
    assert.deepEqual(tabs, ['machines', 'ready', 'on_machine', 'inventory']);
    assert.equal(pipeTab(tabs, 'machines'), 'machines');
    assert.equal(pipeTab(tabs, 'inventory'), 'inventory', 'a picked tab stays while it is shown');
  });
  it('only My machines: one tab, so no tab bar and no Ready strips tab', () => {
    assert.deepEqual(tabsOf(['pipe_making.my_machines', 'pipe_making.load_strip']), ['machines']);
  });
  it('a recorder with On machine only opens on On machine; My machines is not shown', () => {
    const tabs = tabsOf(['pipe_making.on_machine', 'pipe_making.add_production']);
    assert.deepEqual(tabs, ['on_machine']);
    assert.equal(pipeTab(tabs, 'machines'), 'on_machine');
  });
  it('Ready strips needs the My machines view; no view: no tabs', () => {
    assert.deepEqual(tabsOf(['pipe_making.inventory']), ['inventory']);
    assert.deepEqual(tabsOf([]), []);
    assert.equal(pipeTab([], 'machines'), null);
  });
});

describe('machine card (FR-PIP-016c, 019)', () => {
  it('mold, size and gauge on one line', () => {
    assert.equal(setupLine(m3), 'SQ-50 · 50 × 50 mm · 16 G 1.45–1.65 mm');
    assert.equal(setupLine({ ...m3, gauge: null }), 'SQ-50 · 50 × 50 mm');
    assert.equal(setupLine({ ...m3, mold: null, gauge: null }), 'No mold');
  });
  it('status: Free, Loaded waiting, Running since, Since yesterday', () => {
    assert.deepEqual(statusLabel(day(), now), { text: 'Free', amber: false });
    const waiting = { id: 'r', status: 'waiting', startedAt: null, strips: [rs('CCC-A1', 1, '1268.000')] };
    assert.deepEqual(statusLabel(day({ run: waiting }), now), { text: 'Loaded, waiting', amber: false });
    const running = { ...waiting, status: 'in_process', startedAt: at(1, 9, 12) };
    assert.deepEqual(statusLabel(day({ run: running }), now), { text: 'Running since 09:12', amber: false });
    assert.deepEqual(statusLabel(day({ run: { ...running, startedAt: nov(30, 12, 0) } }), now), { text: 'Since yesterday 12:00', amber: true });
  });
  it('a leftover waits from the next day; on the day it ended the machine is free with "Still loaded"', () => {
    const left = { stripId: 'd', code: 'DDD-B1', leftKg: '73.000', weightKg: '1326.000', since: at(1, 10, 5) };
    assert.equal(machineState(day({ leftovers: [left] }), now), 'free');
    assert.deepEqual(stillLoadedLines(day({ leftovers: [left] }), now), [{ text: 'Still loaded: DDD-B1 · used first next process', kg: '73 kg' }]);
    const old = { ...left, since: nov(28, 18, 5) };
    assert.equal(machineState(day({ leftovers: [old] }), now), 'waiting');
    assert.deepEqual(stillLoadedLines(day({ leftovers: [old] }), now), []);
    assert.deepEqual(waitingStrips(day({ leftovers: [old] })).map((w) => [w.text, w.kg]), [['DDD-B1 from yesterday · used first', '73 kg']]);
  });
  it('today line', () => {
    const bundles = [{ id: 'b2', code: '011226-2', createdAt: at(1, 11, 20), pipes: 40, weightKg: '551.000' },
      { id: 'b1', code: '011226-1', createdAt: at(1, 9, 55), pipes: 48, weightKg: '660.000' }];
    assert.equal(todayLine(day(), now), 'Today: no process yet');
    assert.equal(todayLine(day({ bundlesToday: bundles }), now), 'Today: 2 bundles · 88 pipes · 1,211 kg');
    const running = { id: 'r', status: 'in_process', startedAt: at(1, 9, 12), strips: [] };
    assert.equal(todayLine(day({ run: running }), now), 'No bundles yet');
    assert.equal(todayLine(day({ run: running, bundlesToday: bundles }), now), '2 bundles · 88 pipes · 1,211 kg');
  });
});

describe('weights (FR-PIP-027: loaded − in bundles = left)', () => {
  const strips = [rs('CCC-A1', 1, '1268.000', '1211.000'), rs('DDD-B1', 2, '1326.000')];
  it('process balance in grams', () => {
    assert.deepEqual(processBalance(strips), { loaded: 2594000, inBundles: 1211000, left: 1383000 });
    assert.deepEqual(leftLine(strips), { text: 'Left in process: 2,594 − 1,211', left: '1,383 kg' });
  });
  it('one line per strip; used up at 0', () => {
    assert.deepEqual(stripLine(strips[0]), { text: 'CCC-A1 1,268 − 1,211 = 57', left: '57 kg', usedUp: false });
    assert.equal(stripLine(rs('CCC-A1', 1, '1268.000', '1268.000')).usedUp, true);
  });
  it('card line while running, waiting and free', () => {
    const running = { id: 'r', status: 'in_process', startedAt: at(1, 9, 12), strips };
    assert.equal(cardLoadLine(day({ run: running }), [], now), '2 strips loaded · 1,383 kg left in process');
    const waiting = { id: 'r', status: 'waiting', startedAt: null, strips: [rs('CCC-A1', 1, '1268.000')] };
    assert.equal(cardLoadLine(day({ run: waiting }), [], now), '1 strip loaded, waiting · 1,268 kg');
    const ready = [strip('CCC-A1', '1.520', '200.000', '1268.000', '2026-11-21'), strip('DDD-B1', '1.490', '200.000', '1326.000', '2026-11-20')];
    assert.equal(cardLoadLine(day(), ready, now), 'Ready strips: 2 · 2,594 kg (200 mm)');
    assert.equal(cardLoadLine(day({ machine: { ...m3, mold: null } }), ready, now), 'No mold on M3. Ask your supervisor.');
  });
});

describe('Start and Unload (FR-PIP-041, 029)', () => {
  it('visible only while waiting, with the operation', () => {
    assert.equal(canShowStart('waiting', true), true);
    assert.equal(canShowStart('waiting', false), false);
    assert.equal(canShowStart('running', true), false);
    assert.equal(canShowStart('free', true), false);
    assert.equal(canShowUnload('waiting', true), true);
    assert.equal(canShowUnload('running', true), false);
    assert.equal(canShowUnload('waiting', false), false);
  });
  it('a Free machine with a Still loaded strip: shown once, with Unload (PIP-039)', () => {
    const left = { stripId: 'd', code: 'DDD-B1', leftKg: '73.000', weightKg: '1326.000', since: at(1, 10, 5) };
    const free = day({ leftovers: [left] });
    assert.equal(machineState(free, now), 'free');
    assert.deepEqual(waitingStrips(free, now), []);
    assert.equal(stillLoadedLines(free, now).length, 1);
    assert.equal(canShowUnload('free', true), true);
    assert.equal(canShowUnload('free', false), false);
    assert.deepEqual(unloadStrips(free, now).map((w) => [w.stripId, w.code, w.kg]), [['d', 'DDD-B1', '73 kg']]);
    assert.deepEqual(unloadStrips(day(), now), []);
  });
  it('a waiting leftover (next day) has no Still loaded line (PIP-039)', () => {
    const old = { stripId: 'd', code: 'DDD-B1', leftKg: '73.000', weightKg: '1326.000', since: nov(28, 18, 5) };
    const waiting = day({ leftovers: [old] });
    assert.deepEqual(stillLoadedLines(waiting, now), []);
    assert.deepEqual(waitingStrips(waiting, now).map((w) => w.text), ['DDD-B1 from yesterday · used first']);
    assert.deepEqual(unloadStrips(waiting, now).map((w) => w.code), ['DDD-B1']);
  });
  it('no Unload while a process runs (PIP-039)', () => {
    const running = day({ run: { id: 'r', status: 'in_process', startedAt: at(1, 9, 12), strips: [rs('CCC-A1', 1, '1268.000')] } });
    assert.equal(canShowUnload(machineState(running, now), true), false);
    assert.deepEqual(unloadStrips(running, now), []);
  });
  it('waiting strips in load order; leftover first', () => {
    const run = { id: 'r', status: 'waiting', startedAt: null, strips: [
      rs('EEE-B2', 2, '1210.000'), rs('DDD-B1', 1, '73.000', '0.000', { leftoverSince: nov(30, 18, 5) })] };
    assert.deepEqual(waitingStrips(day({ run })).map((w) => [w.text, w.kg, w.leftover]),
      [['DDD-B1 from yesterday · used first', '73 kg', true], ['EEE-B2 loaded 08:40', '1,210 kg', false]]);
  });
  it('messages', () => {
    assert.equal(startedNotice('M3', at(1, 7, 5), ['DDD-B1']), 'Process started on M3 at 07:05 with DDD-B1.');
    assert.equal(unloadTitle('DDD-B1'), 'Unload DDD-B1?');
    assert.equal(unloadBody('M3', { kg: '73 kg' }, true),
      '73 kg goes back to Ready strips. Any machine whose mold and gauge fit can load it. M3 is then free, and its mold and gauge can be changed.');
    assert.equal(unloadBody('M3', { kg: '73 kg' }, false), '73 kg goes back to Ready strips. Any machine whose mold and gauge fit can load it.');
    assert.equal(unloadedNotice('M3', { code: 'DDD-B1', kg: '73 kg' }), 'DDD-B1 unloaded from M3: 73 kg back in Ready strips.');
    assert.equal(loadedNotice('CCC-A1', 'M3', 'waiting', 1), 'CCC-A1 loaded on M3. Tap Start when bundling begins.');
    assert.equal(loadedNotice('DDD-B1', 'M3', 'in_process', 2), 'DDD-B1 loaded on M3 (strip 2).');
  });
});

describe('ready strips (FR-PIP-002, 019)', () => {
  const all = [
    strip('CCC-A1', '1.520', '200.000', '1268.000', '2026-11-21'),
    strip('DDD-B1', '1.490', '200.000', '73.000', '2026-11-20', { weightKg: '1326.000', backFrom: 'M3' }),
    strip('CCC-A2', '1.520', '250.000', '1382.000', '2026-11-21'),
    strip('EEE-A2', '1.800', '200.000', '1200.000', '2026-11-19'),
  ];
  it('filters on mold width and gauge thickness; oldest slit first', () => {
    const { shown, hidden } = readyFor(m3, all);
    assert.deepEqual(shown.map((s) => s.code), ['DDD-B1', 'CCC-A1']);
    assert.equal(hidden, 2);
    assert.deepEqual(readyFor({ ...m3, gauge: null }, all).shown.map((s) => s.code), ['EEE-A2', 'DDD-B1', 'CCC-A1']);
    assert.equal(readyHeader(m3, 2, 2), 'Ready · 2 · 200 mm · 1.45–1.65 mm · 2 hidden · oldest first');
    assert.equal(readyHeader({ ...m3, gauge: null }, 1, 0), 'Ready · 1 · 200 mm · oldest first');
    assert.equal(noReadyLine('M3'), 'No more strips ready for M3 today.');
  });
  it('rows: slit date, or back from a machine with what is left', () => {
    assert.deepEqual(readyRow(all[0]), { sub: 'Slit 21 Nov', size: '1.52 × 200', kg: '1,268' });
    assert.deepEqual(readyRow(all[1]), { sub: 'Back from M3 · 73 of 1,326 kg', size: '1.49 × 200', kg: '73' });
    assert.ok(matchesStrip(all[0], 'ccc'));
    assert.ok(!matchesStrip(all[0], 'ddd'));
  });
});

describe('Add bundle (FR-PIP-007, 014, 027, 028)', () => {
  const std = { stdKg: '13.750', minKg: '13.400', maxKg: '14.100' };
  it('checks pipes and weight against what is left', () => {
    assert.equal(pipesError(''), 'Enter the pipes');
    assert.equal(pipesError('0'), 'Pipes must be a whole number above 0');
    assert.equal(pipesError('4.5'), 'Pipes must be a whole number above 0');
    assert.equal(pipesError('48'), null);
    assert.equal(weightError('660', 1268000), null);
    assert.equal(weightError('0', 1268000), 'Weight must be above 0, at most 3 decimals');
    assert.equal(weightError('1.2345', 1268000), 'Weight must be above 0, at most 3 decimals');
    assert.equal(weightError('2000', 693000), 'Only 693 kg left in the process. Load another strip first.');
  });
  it('weight per pipe: green within, yellow below, red above; none without a standard', () => {
    assert.deepEqual(perPipeCheck(660000, 48, std), {
      formula: 'Per pipe: 660 ÷ 48', value: '13.75 kg', guide: 'Standard 13.75 kg · tolerance 13.4–14.1 kg', state: 'within', message: null });
    assert.equal(perPipeCheck(130000, 10, std)?.message, 'Below tolerance: 13 kg per pipe, limit 13.4');
    assert.equal(perPipeCheck(146000, 10, std)?.state, 'above');
    assert.equal(perPipeCheck(146000, 10, std)?.message, 'Above tolerance: 14.6 kg per pipe, limit 14.1');
    assert.equal(perPipeCheck(660000, 48, { stdKg: null, minKg: null, maxKg: null }), null);
  });
  it('the process after the bundle, the next ID and the toast', () => {
    assert.equal(afterBundleLine([rs('CCC-A1', 1, '1268.000')], 660000), '1,268 − 660 = 608 kg');
    assert.equal(nextBundleCode(0, new Date(2026, 10, 28, 12, 0)), '281126-1');
    assert.equal(nextBundleCode(4, new Date(2026, 10, 28, 12, 0)), '281126-5');
    assert.equal(bundleSavedNotice('281126-1', 48, 660000), 'Bundle 281126-1 saved to inventory: 48 pipes · 660 kg.');
  });
});

describe('End & complete (FR-PIP-008, 009, 011–013, 029)', () => {
  const strips = [rs('CCC-A1', 1, '1268.000', '1268.000'), rs('DDD-B1', 2, '1326.000', '1213.000')];
  const bundles = [48, 40, 50, 42].map((pipes, i) => ({ id: `b${i}`, code: `281126-${i + 1}`, createdAt: at(1, 10 + i, 0), pipes,
    weightKg: ['660.000', '551.000', '690.000', '580.000'][i] }));
  const run = { id: 'r', status: 'in_process', startedAt: at(1, 9, 12), stdKg: null, minKg: null, maxKg: null, strips, bundles };
  it('form: waste required and within what is left; a reason with rejects; Other needs a note', () => {
    const form = (over) => ({ ...emptyCompleteForm(), ...over });
    assert.equal(completeProblem(form({}), 113000), 'Enter the waste weight (0 if none)');
    assert.equal(completeProblem(form({ waste: '120' }), 113000), 'Only 113 kg left in the process');
    assert.equal(completeProblem(form({ waste: '40', rejected: '3' }), 113000), 'Choose a reason for the rejected pipes');
    assert.equal(completeProblem(form({ waste: '40', rejected: '3', reason: 'Other' }), 113000), 'Describe the reason');
    assert.equal(completeProblem(form({ waste: '40', rejected: '3', reason: 'Weld' }), 113000), null);
    assert.equal(completeProblem(form({ waste: '0' }), 113000), null);
    assert.equal(rejectedLine(form({ rejected: '3', reason: 'Weld' })), '3 pipes · Weld');
    assert.equal(rejectedLine(form({})), 'None');
  });
  it('waste comes off the last loaded strip; what is left stays loaded', () => {
    assert.deepEqual(staysLoaded(strips, 40000), [{ code: 'DDD-B1', text: 'DDD-B1 113 − 40 = 73 kg', leftMilli: 73000 }]);
    assert.deepEqual(staysLoaded(strips, 113000), []);
  });
  it('summary and check rows (acceptance 4a)', () => {
    const sum = completeSummary({ name: 'M3', mold: sq50 }, run, new Date(2026, 11, 1, 18, 5));
    assert.equal(sum.machine, 'M3 · SQ-50 · 50 × 50 mm');
    assert.equal(sum.time, '09:12–18:05 · 8 h 53 min');
    assert.equal(sum.strips, 'CCC-A1, DDD-B1 · 2,594 kg');
    assert.equal(sum.bundles, '4 · 180 pipes · 2,481 kg');
    assert.equal(sum.bundleRange, '281126-1 … 281126-4');
    assert.equal(sum.left, '2,594 − 2,481 = 113 kg');
    assert.equal(completedNotice('M3', 4, 180), 'Process on M3 completed: 4 bundles · 180 pipes in inventory.');
  });
  it('Cancel process says what goes back and what stays', () => {
    const mixed = [rs('DDD-B1', 1, '73.000', '0.000', { leftoverSince: nov(30, 18, 5) }), rs('EEE-B2', 2, '1210.000')];
    assert.equal(cancelBody('M3', mixed), 'EEE-B2 goes back to Ready strips. DDD-B1 stays loaded on M3. No bundle was saved.');
    // A sentence with nothing to name is left out (PM, 3 Dec).
    assert.equal(cancelBody('M3', [rs('EEE-B2', 1, '1210.000')]), 'EEE-B2 goes back to Ready strips. No bundle was saved.');
    assert.equal(cancelBody('M3', [mixed[0]]), 'DDD-B1 stays loaded on M3. No bundle was saved.');
    // LNG-001: the actions are names in the text files; their English is unchanged.
    assert.deepEqual({ keep: english(CANCEL_ACTIONS.keep), cancel: english(CANCEL_ACTIONS.cancel) }, { keep: 'Keep process', cancel: 'Cancel process' });
  });
});

describe('supervision (FR-PIP-001, 002, 006, 016, 016a, 016b, 042)', () => {
  const people = new Map([['u-c', { userId: 'u-c', firstName: 'Worker', lastName: 'C' }], ['u-k', { userId: 'u-k', firstName: 'Kashif', lastName: null }],
    ['u-s', { userId: 'u-s', firstName: 'Sana', lastName: 'Khan' }]]);
  it('names: first name, else last name, else a dash', () => {
    assert.equal(whoName(people, 'u-k'), 'Kashif');
    assert.equal(whoName(new Map([['x', { userId: 'x', firstName: null, lastName: 'Ali' }]]), 'x'), 'Ali');
    assert.equal(whoName(people, 'nobody'), '—');
    assert.equal(whoName(people, null), '—');
  });
  it('ready strips: newest first; a width no active machine takes is marked', () => {
    const strips = [strip('CCC-A1', '1.520', '200.000', '1268.000', '2026-11-21'), strip('CCC-A2', '1.520', '250.000', '1382.000', '2026-11-22')];
    const rows = supervisionReady(strips, [m3, { ...m3, isActive: false, mold: { ...sq50, stripWidthMm: '250.00' } }]);
    assert.deepEqual(rows.map((row) => [row.strip.code, row.noMachine]), [['CCC-A2', 'No machine for 250 mm'], ['CCC-A1', null]]);
  });
  it('On machine row and the running card line (step 12a)', () => {
    const run = { id: 'r', status: 'in_process', startedAt: at(1, 9, 12), startedBy: 'u-c', stdKg: null, minKg: null, maxKg: null,
      strips: [rs('CCC-A1', 1, '1268.000', '1268.000'), rs('DDD-B1', 2, '1326.000', '493.000')],
      bundles: [{ id: 'b1', code: '301126-1', createdAt: at(1, 9, 55), createdBy: 'u-c', pipes: 48, weightKg: '660.000' },
        { id: 'b2', code: '301126-2', createdAt: at(1, 10, 5), createdBy: 'u-c', pipes: 40, weightKg: '551.000' },
        { id: 'b3', code: '301126-3', createdAt: at(1, 10, 40), createdBy: 'u-k', pipes: 40, weightKg: '550.000' }] };
    const d = day({ run });
    assert.deepEqual(onMachineRow(d, people, new Date(2026, 11, 1, 10, 22)),
      { title: 'M3 · 2 strips', sub: 'Worker · SQ-50 · since 09:12', running: '1 h 10 min', kg: '2,594' });
    assert.equal(runTotalsLine(run, people), '3 bundles · 128 pipes · 1,761 kg · started by Worker');
    assert.equal(bundleWhen(run.bundles[2], people), '10:40 · Kashif');
    assert.deepEqual(runningDays([day(), d]).map((x) => x.machine.id), ['m3']);
  });
  const bundle = (over = {}) => ({
    id: 'b5', code: '281126-5', createdAt: at(1, 18, 10), createdBy: 'u-c', pipes: 30, weightKg: '438.000', perPipeKg: '14.600',
    tolerance: 'above', corrected: false, isOpening: false, runId: 'r1', runStatus: 'in_process', machine: 'M1', moldId: 'mo-rt', moldCode: 'RT-4060',
    moldWidthMm: '40.00', moldLengthMm: '60.00', gaugeId: 'g-16', gaugeName: '16 G',
    standard: { stdKg: '14.100', minKg: '13.700', maxKg: '14.500' }, corrections: [], leftMilli: 612000, wasteMilli: null, ...over,
  });
  it('Inventory rows, search and the footer (step 13)', () => {
    assert.deepEqual(inventoryRow(bundle()), { tag: 'Above', corrected: false, sub: 'M1 · RT-4060 · 18:10 · 14.6 kg/pipe', pipes: '30', kg: '438' });
    assert.equal(inventoryRow(bundle({ tolerance: 'within' })).sub, 'M1 · RT-4060 · 18:10');
    assert.equal(inventoryRow(bundle({ machine: null, moldCode: null })).sub, 'Opening · 18:10 · 14.6 kg/pipe');
    assert.ok(matchesBundle(bundle(), 'm1'));
    assert.ok(matchesBundle(bundle(), '281126-5'));
    assert.ok(!matchesBundle(bundle(), 'm3'));
    assert.equal(bundleWeightLine(bundle({ perPipeKg: '14.130', weightKg: '438.000', tolerance: 'within' })), '438 kg · 14.13 kg/pipe ✓');
    assert.equal(bundleSetup(bundle()), 'M1 · RT-4060 · 16 G');
  });
  it('Inventory by pipe size and gauge (steps 13, 13a; FR-PIP-016 revised 4 Dec)', () => {
    const sq = { moldId: 'mo-sq', moldCode: 'SQ-50', moldWidthMm: '50.00', moldLengthMm: '50.00', machine: 'M3',
      standard: { stdKg: '13.750', minKg: '13.400', maxKg: '14.100' } };
    const all = [
      bundle({ id: 's4', code: '281126-4', ...sq, tolerance: 'within', perPipeKg: '13.810', pipes: 42, weightKg: '580.000', createdAt: at(1, 17, 40) }),
      bundle({ id: 'r1' }),
      bundle({ id: 's3', code: '271126-5', ...sq, tolerance: 'above', perPipeKg: '14.300', pipes: 40, weightKg: '572.000' }),
      bundle({ id: 'x1', code: '271126-9', ...sq, gaugeId: null, gaugeName: null, tolerance: null, pipes: 10, weightKg: '100.000' }),
      bundle({ id: 's2', code: '271126-2', ...sq, tolerance: 'below', perPipeKg: '13.300', pipes: 44, weightKg: '585.000', corrected: true }),
      bundle({ id: 's1', code: '261126-1', ...sq, gaugeId: 'g-18', gaugeName: '18 G', tolerance: 'below', pipes: 36, weightKg: '356.000' }),
    ];
    const sizes = inventorySizes(all);
    assert.deepEqual(sizes.map((size) => size.title), ['RT-4060 · 16 G', 'SQ-50 · 16 G', 'SQ-50 · 18 G', 'SQ-50 · no gauge']);
    assert.deepEqual(sizes[1].bundles.map((b) => b.id), ['s4', 's3', 's2']);
    assert.deepEqual(sizeRow(sizes[1]), { count: '3 bundles', above: '1 above', below: '1 below', pipes: '126', kg: '1,737' });
    assert.deepEqual(sizeRow(sizes[3]), { count: '1 bundle', above: null, below: null, pipes: '10', kg: '100' });
    assert.equal(sizes.reduce((n, size) => n + size.bundles.length, 0), all.length);
    assert.equal(inventoryFooter(all), '6 bundles · 202 pipes · 2,631 kg. Tap a size to see its bundles.');
    assert.deepEqual(sizeCard(sizes[1]), {
      size: 'SQ-50 · 50 × 50 mm · 16 G', totals: '3 bundles · 126 pipes · 1,737 kg',
      standard: 'Per pipe: standard 13.75 kg · tolerance 13.4–14.1 kg', footer: 'Red: above 14.1 kg per pipe. Yellow: below 13.4.',
    });
    assert.deepEqual(sizeCard(sizes[3]).standard, 'Per pipe: standard 13.75 kg · tolerance 13.4–14.1 kg');
    assert.deepEqual(sizeCard(inventorySizes([bundle({ standard: { stdKg: null, minKg: null, maxKg: null } })])[0]),
      { size: 'RT-4060 · 40 × 60 mm · 16 G', totals: '1 bundle · 30 pipes · 438 kg', standard: null, footer: null });
    assert.deepEqual(sizeBundleRow(sizes[1].bundles[1]),
      { id: '271126-5 · Above', tone: 'above', corrected: false, sub: 'M3 · 1 Dec 18:10 · 14.3 kg/pipe', pipes: '40', kg: '572' });
    assert.equal(sizeBundleRow(sizes[1].bundles[2]).id, '271126-2 · Below');
    assert.equal(sizeBundleRow(sizes[1].bundles[2]).corrected, true);
    assert.equal(sizeBundleRow(sizes[1].bundles[0]).tone, null);
  });
  it('Correct bundle: problems and the effect while running and after completion (step 14)', () => {
    assert.equal(correctionProblem(bundle(), '30', '438', 'x'), 'Change the pipes or the weight');
    assert.equal(correctionProblem(bundle(), '31', '438', ''), 'Give a reason');
    assert.equal(correctionProblem(bundle(), '31', '438', 'Pipes miscounted'), null);
    assert.deepEqual(correctionEffect(bundle(), 438000),
      { label: 'Left in process on M1', text: 'Weight unchanged, so no change', value: '612 kg', refused: null });
    assert.equal(correctionEffect(bundle(), 458000).text, '612 − 20');
    assert.equal(correctionProblem(bundle(), '30', '1100', 'r'), 'Only 612 kg left in the process');
    const done = bundle({ runStatus: 'finished', leftMilli: null, wasteMilli: 20000 });
    assert.deepEqual(correctionEffect(done, 418000), { label: 'Waste on this process', text: '20 + 20', value: '40 kg', refused: null });
    assert.equal(correctionProblem(done, '30', '480', 'r'), 'Waste would go below 0: only 20 kg waste on this process');
    assert.equal(correctedNotice('281126-5', 31, 438000), '281126-5 corrected: 31 pipes · 438 kg.');
  });
  it('history, newest first, then the original save (step 15)', () => {
    const b = bundle({ pipes: 31, corrected: true, corrections: [
      { at: at(1, 18, 22), by: 'u-s', oldPipes: 30, newPipes: 31, oldKg: '438.000', newKg: '438.000', reason: 'Pipes miscounted: 31 in the bundle' },
      { at: at(1, 18, 40), by: 'u-s', oldPipes: 31, newPipes: 31, oldKg: '438.000', newKg: '440.000', reason: 'Weighed again', fromEdit: true }] });
    assert.deepEqual(bundleHistory(b, people), [
      { title: 'Edited weight 438 → 440 kg', sub: '1 Dec 18:40 · Sana · “Weighed again”' },
      { title: 'Corrected pipes 30 → 31', sub: '1 Dec 18:22 · Sana · “Pipes miscounted: 31 in the bundle”' },
      { title: 'Saved 30 pipes · 438 kg', sub: '1 Dec 18:10 · Worker' },
    ]);
    assert.equal(bundleHeadLine(b, people), 'M1 · RT-4060 · 16 G · saved 18:10 by Worker · process running');
  });
});

describe('Opening bundles in Inventory (docs/39 FR-OPN-007, 011; PROP-016 part 4)', () => {
  const copy = { mold_id: 'mo-rt', mold_code: 'RT-4060', mold_width_mm: '40.00', mold_length_mm: '60.00', gauge_id: 'g-16', gauge_name: '16 G',
    std_weight_per_pipe_kg: '14.100', std_weight_min_kg: '13.700', std_weight_max_kg: '14.500' };
  const row = (over = {}) => ({ id: 'b', bundle_code: 'B-1187', created_at: at(5, 9, 0), created_by: 'u', pipes_qty: 48,
    weight_kg: '660.000', per_pipe_kg: '13.750', tolerance_state: 'within', corrected: false, run: null, ...over });
  const opening = toInventory(row({ is_opening: true, ...copy }));
  const fromRun = toInventory(row({ id: 'r', bundle_code: '051226-1', run: { id: 'r1', status: 'finished', machine: { name: 'M1' }, ...copy } }));
  it('takes the mold, gauge and standard from the bundle when it has no process', () => {
    assert.deepEqual([opening.isOpening, opening.runId, opening.machine, opening.moldCode, opening.gaugeId, opening.standard.maxKg],
      [true, null, null, 'RT-4060', 'g-16', '14.500']);
    assert.deepEqual([fromRun.isOpening, fromRun.machine, fromRun.moldCode], [false, 'M1', 'RT-4060']);
    assert.equal(toInventory(row()).moldId, null, 'before part 4 is applied a bundle without a process has no size');
  });
  it('groups opening bundles with the process bundles of the same mold and gauge', () => {
    const sizes = inventorySizes([fromRun, opening]);
    assert.deepEqual(sizes.map((size) => [size.title, size.bundles.length]), [['RT-4060 · 16 G', 2]]);
    assert.equal(sizeCard(sizes[0]).size, 'RT-4060 · 40 × 60 mm · 16 G');
  });
  it('shows no machine beside the Opening tag', () => {
    assert.equal(inventoryRow(opening).sub, 'RT-4060 · 09:00');
    assert.equal(sizeBundleRow(opening).sub, '5 Dec 09:00 · 13.75 kg/pipe');
  });
  it('a correction changes only the opening bundle', () => {
    const detail = { ...opening, corrections: [], leftMilli: null, wasteMilli: null };
    assert.deepEqual(correctionEffect(detail, 700000),
      { label: 'Opening stock', text: 'No process, only this bundle changes', value: '', refused: null });
    assert.equal(correctionProblem(detail, '48', '700', 'Reweighed'), null);
  });
});
