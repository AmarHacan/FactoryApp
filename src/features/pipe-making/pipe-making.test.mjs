import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toAccess } from '../access/access-logic.ts';
import {
  canShowStart, canShowUnload, cardLoadLine, landsOnMyMachines, leftLine, loadedNotice, machineState, matchesStrip, noReadyLine, processBalance,
  readyFor, readyHeader, readyRow, setupLine, startedNotice, statusLabel, stillLoadedLines, stripLine, todayLine, unloadBody, unloadedNotice,
  unloadTitle, waitingStrips,
} from './pipe-logic.ts';

const access = (keys, isAdmin = false) => toAccess({
  is_admin: isAdmin, roles: [], extra_keys: [], access_keys: keys, is_active: true, first_name: null, last_name: null, username: null,
});
const OPERATOR = ['pipe_making.my_machines', 'pipe_making.load_strip', 'pipe_making.start_process', 'pipe_making.add_bundle'];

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

describe('landing (FR-USR-010, FR-PIP-016c; readings a and b)', () => {
  it('lands on My machines only with Pipe making alone and Load strip', () => {
    assert.equal(landsOnMyMachines(access(OPERATOR)), true);
    assert.equal(landsOnMyMachines(access(['pipe_making.my_machines'])), false, 'no Load strip');
    assert.equal(landsOnMyMachines(access([...OPERATOR, 'washing.ready'])), false, 'another process view');
    assert.equal(landsOnMyMachines(access([...OPERATOR, 'molds.list'])), false, 'setup processes count as others');
    assert.equal(landsOnMyMachines(access(OPERATOR, true)), false, 'Admin keeps Home');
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
    assert.deepEqual(statusLabel(day({ run: { ...running, startedAt: nov(30, 22, 40) } }), now), { text: 'Since yesterday 22:40', amber: true });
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
