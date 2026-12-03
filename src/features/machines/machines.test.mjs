import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addOperatorsLabel, busyLine, candidateGroups, chooseMold, deactivateBlocked, draftOf, gaugeHint, gaugeOptions, gaugePickHeader,
  gaugeValue, hasChanges, inactiveLine, leaveBody, leavesNoOperator, leaveTitle, machineAddedNotice, machineErrorPlace, machineLocks, machineSaveLabel,
  machinesByOperator, machinesHeader, machineStatus, machineSubtitle, matchesMachine, moldHint, moldOptions, moldPickHeader, moldValue,
  nameError, nameInitials, noOperatorBody, noOperatorTitle, noteError, operatorLine, personInitials, personName, savedNotice,
  setupSaveLabel, sortMachines,
} from './machines-logic.ts';

const op = (first, last, over = {}) => ({ userId: `${first}-${last}`, firstName: first, lastName: last, since: '2026-11-28T09:00:00Z', ...over });
const rt4060 = { id: 'rt4060', code: 'RT-4060', widthMm: '40.00', lengthMm: '60.00', stripWidthMm: '200.00' };
const g16 = { id: 'g16', name: '16 G', fromMm: '1.20', toMm: '1.60' };
const machine = (over = {}) => ({
  id: 'm3', name: 'M3', note: 'Line 2, near the door', isActive: true, mold: rt4060, gauge: g16, run: null,
  operators: [op('Usman', 'Farooq'), op('Hamza', 'Ali')], ...over,
});
const run = { startedAt: new Date(2026, 10, 30, 7, 5).toISOString(), startedBy: { userId: 'u', firstName: 'Usman', lastName: 'Farooq' } };

describe('machine list (FR-PIP-021, FR-SET-003)', () => {
  it('sub-line: mold with size, gauge, operators by first name', () => {
    assert.equal(machineSubtitle(machine()), 'RT-4060 40 × 60 mm · 16 G · Hamza, Usman');
    assert.equal(machineSubtitle(machine({ mold: null, gauge: null, operators: [] })), 'No mold · no operator');
    assert.equal(machineSubtitle(machine({ gauge: null, operators: [] })), 'RT-4060 40 × 60 mm · no gauge · no operator');
    assert.equal(machineSubtitle(machine({ mold: { ...rt4060, widthMm: null, lengthMm: null } })), 'RT-4060 · 16 G · Hamza, Usman');
  });
  it('status, order and header', () => {
    assert.equal(machineStatus(machine()), 'Free');
    assert.equal(machineStatus(machine({ run })), 'Busy');
    assert.equal(machineStatus(machine({ isActive: false, run })), 'Inactive');
    const list = [machine({ name: 'M10' }), machine({ name: 'M5', isActive: false, operators: [] }), machine({ name: 'M2', run, operators: [] })];
    assert.deepEqual(sortMachines(list).map((m) => m.name), ['M2', 'M10', 'M5']);
    assert.equal(machinesHeader(list), '3 machines · 1 busy · 1 without operator');
    assert.equal(machinesHeader([machine()]), '1 machine · 0 busy · 0 without operator');
  });
  it('searches machine or operator', () => {
    assert.ok(matchesMachine(machine(), 'm3'));
    assert.ok(matchesMachine(machine(), 'farooq'));
    assert.ok(!matchesMachine(machine(), 'bilal'));
  });
  it('names a user without an app_users row', () => {
    assert.equal(personName({ userId: 'x', firstName: null, lastName: null }), 'Unknown user');
    assert.equal(personInitials({ userId: 'x', firstName: 'Usman', lastName: 'Farooq' }), 'UF');
    assert.equal(nameInitials('Ali  Hassan'), 'AH');
    assert.equal(nameInitials('Ali'), 'A');
  });
});

describe('locks (FR-SET-008, 010, SET-MM-VIEW)', () => {
  const all = { setup: true, assign: true, edit: true };
  it('free machine with every operation: all editable', () => {
    assert.deepEqual(machineLocks(machine(), all), { inactive: false, busy: false, setup: true, operators: true, edit: true });
  });
  it('busy: mold and gauge locked, operators still change', () => {
    assert.deepEqual(machineLocks(machine({ run }), all), { inactive: false, busy: true, setup: false, operators: true, edit: true });
  });
  it('inactive: only Edit machine', () => {
    assert.deepEqual(machineLocks(machine({ isActive: false, run }), all), { inactive: true, busy: false, setup: false, operators: false, edit: true });
  });
  it('view only: nothing editable', () => {
    assert.deepEqual(machineLocks(machine(), { setup: false, assign: false, edit: false }),
      { inactive: false, busy: false, setup: false, operators: false, edit: false });
  });
  it('lines', () => {
    assert.equal(busyLine(run), 'Process running since 07:05 (started by Usman). Mold and gauge are locked until it ends.');
    assert.equal(busyLine({ ...run, startedBy: null }), 'Process running since 07:05. Mold and gauge are locked until it ends.');
    assert.equal(inactiveLine('M5'), 'M5 is inactive. Turn it on in Edit machine to set it up or use it.');
  });
});

describe('mold and gauge dropdowns (FR-PIP-025, 026)', () => {
  const mold = (code, w, l, strip, over = {}) => ({ id: code, code, widthMm: w, lengthMm: l, stripWidthMm: strip, isActive: true, machines: [], gaugeCount: 0, ...over });
  const molds = [mold('SQ-50', '50', '50', '250'), mold('RT-4060', '40', '60', '200', { id: 'rt4060', machines: ['M3', 'M4'] }),
    mold('RO-20', '20', null, '80'), mold('OLD', '10', null, '50', { isActive: false })];
  it('field values and hints', () => {
    assert.equal(moldValue(rt4060), 'RT-4060 · 40 × 60 mm');
    assert.equal(moldValue(null), 'No mold');
    assert.equal(gaugeValue(g16), '16 G · 1.20–1.60 mm');
    assert.equal(gaugeValue(null), 'No gauge');
    assert.equal(moldHint(rt4060, 'edit'), 'For 200 mm strips · changing it clears the gauge');
    assert.equal(moldHint(rt4060, 'busy'), 'For 200 mm strips · locked while running');
    assert.equal(moldHint(rt4060, 'view'), 'For 200 mm strips');
    assert.equal(gaugeHint('RT-4060'), 'Only RT-4060’s gauges · strips this thick only');
  });
  it('molds: active only, by strip width, attached now and other machines, searchable', () => {
    const options = moldOptions(molds, machine(), '');
    assert.deepEqual(options.map((o) => o.title), ['RO-20 · Ø 20 mm', 'RT-4060 · 40 × 60 mm', 'SQ-50 · 50 × 50 mm']);
    assert.equal(options[1].sub, 'For 200 mm strips · attached now · on M4');
    assert.equal(options[0].sub, 'For 80 mm strips');
    assert.deepEqual(moldOptions(molds, machine(), 'sq').map((o) => o.id), ['SQ-50']);
    assert.equal(moldPickHeader(molds), '3 active molds · by strip width');
  });
  it('gauges: only the chosen mold\'s active gauges, thinnest first', () => {
    const gauge = (id, moldId, name, from, to, std, over = {}) => ({ id, moldId, moldCode: '', name, fromMm: from, toMm: to, stdKg: std, minKg: null, maxKg: null, isActive: true, machines: [], ...over });
    const gauges = [gauge('g16', 'rt4060', '16 G', '1.20', '1.60', '13.75', { machines: ['M3'] }), gauge('g18', 'rt4060', '18 G', '1.10', '1.30', '13.1', { machines: ['M4'] }),
      gauge('g14', 'rt4060', '14 G', '1.80', '2.10', null), gauge('gx', 'sq50', '12 G', '2.4', '2.8', null), gauge('go', 'rt4060', '20 G', '0.9', '1.0', null, { isActive: false })];
    const options = gaugeOptions(gauges, 'rt4060', machine());
    assert.deepEqual(options.map((o) => o.title), ['18 G · 1.10–1.30 mm', '16 G · 1.20–1.60 mm', '14 G · 1.80–2.10 mm']);
    assert.deepEqual(options.map((o) => o.sub), ['13.10 kg per pipe · on M4', '13.75 kg per pipe · attached now', 'No standard weight']);
    assert.deepEqual(gaugeOptions(gauges, null, machine()), []);
    assert.equal(gaugePickHeader('RT-4060'), 'Gauges of RT-4060 · thinnest first');
  });
  it('changing the mold clears the gauge; the same mold keeps it', () => {
    const draft = draftOf(machine());
    assert.deepEqual(chooseMold(draft, 'sq50'), { ...draft, moldId: 'sq50', gaugeId: null });
    assert.equal(chooseMold(draft, 'rt4060'), draft);
  });
});

describe('operators and Save {machine} (FR-PIP-023, FR-SET-006, 007, 009, 011)', () => {
  it('operator line with other machines', () => {
    assert.equal(operatorLine(new Date(2026, 10, 28, 9).toISOString(), []), 'since 28 Nov');
    assert.equal(operatorLine(new Date(2026, 10, 28, 9).toISOString(), ['M10', 'M1']), 'since 28 Nov · also on M1, M10');
    const map = machinesByOperator([machine(), machine({ id: 'm1', name: 'M1', operators: [op('Usman', 'Farooq')] })]);
    assert.deepEqual(map.get('Usman-Farooq'), ['M3', 'M1']);
  });
  it('the Save label counts the changes', () => {
    const m = machine();
    const draft = draftOf(m);
    const ali = { userId: 'ali', name: 'Ali Hassan', username: 'ali.hassan', machineIds: [], machineNames: [] };
    assert.equal(hasChanges(m, draft), false);
    assert.equal(setupSaveLabel('M3', m, draft), 'No changes');
    assert.equal(setupSaveLabel('M3', m, { ...draft, gaugeId: 'g18' }), 'Save M3');
    assert.equal(setupSaveLabel('M3', m, { ...draft, added: [ali] }), 'Save M3 (1 operator added)');
    assert.equal(setupSaveLabel('M3', m, { ...draft, removed: ['Hamza-Ali'] }), 'Save M3 (1 operator removed)');
    assert.equal(setupSaveLabel('M3', m, { ...draft, added: [ali, { ...ali, userId: 'k' }], removed: ['Hamza-Ali'] }), 'Save M3 (2 operators added · 1 removed)');
  });
  it('says what Leave drops (FR-SET-013, SET-MM-LEAVE)', () => {
    const m = machine();
    const draft = draftOf(m);
    const ali = { userId: 'ali', name: 'Ali Hassan', username: 'ali.hassan', machineIds: [], machineNames: [] };
    assert.equal(leaveTitle('M3'), 'Leave M3 without saving?');
    assert.equal(leaveBody(m, { ...draft, added: [ali] }), '1 operator added won’t be saved.');
    assert.equal(leaveBody(m, { ...draft, removed: ['Hamza-Ali'] }), '1 operator removed won’t be saved.');
    assert.equal(leaveBody(m, { ...draft, added: [ali, { ...ali, userId: 'k' }], removed: ['Hamza-Ali'] }),
      '2 operators added · 1 removed won’t be saved.');
    assert.equal(leaveBody(m, { ...draft, gaugeId: 'g18' }), 'The mold and gauge change won’t be saved.');
    assert.equal(leaveBody(m, chooseMold(draft, 'other')), 'The mold and gauge change won’t be saved.');
    assert.equal(leaveBody(m, { ...draft, gaugeId: 'g18', added: [ali] }), 'The mold and gauge change and 1 operator added won’t be saved.');
  });
  it('asks before leaving a machine with nobody', () => {
    const m4 = machine({ name: 'M4', operators: [op('Bilal', 'Aslam')] });
    assert.equal(leavesNoOperator(m4, { ...draftOf(m4), removed: ['Bilal-Aslam'] }), true);
    assert.equal(leavesNoOperator(m4, { ...draftOf(m4), removed: ['Bilal-Aslam'], added: [{ userId: 'a', name: 'A', machineIds: [], machineNames: [] }] }), false);
    assert.equal(leavesNoOperator(machine({ operators: [] }), draftOf(machine({ operators: [] }))), false);
    assert.equal(noOperatorTitle('M4'), 'Leave M4 with no operator?');
    assert.equal(noOperatorBody('M4'), 'Nobody will see M4 in My machines until you assign someone.');
  });
  it('the saved toast', () => {
    assert.equal(savedNotice('M3', { setup: { mold: 'RT-4060', gauge: '18 G' }, added: [], removed: [] }), 'M3 saved: RT-4060 · 18 G.');
    assert.equal(savedNotice('M3', { setup: null, added: ['Ali Hassan'], removed: [] }), 'M3 saved: Ali Hassan added.');
    assert.equal(savedNotice('M3', { setup: null, added: ['Ali Hassan'], removed: ['Hamza Ali'] }), 'M3 saved: Ali Hassan added; Hamza Ali removed.');
  });
  it('the picker: free people first with their username, others with "stays there", none already here or chosen', () => {
    const c = (userId, name, names = []) => ({
      userId, name, username: name.split(' ')[0].toLowerCase(), machineIds: names.map((n) => n.toLowerCase()), machineNames: names,
    });
    const groups = candidateGroups([c('n', 'Naveed Iqbal', ['M5']), c('k', 'Kashif Raza'), c('a', 'Ali Hassan'), c('u', 'Usman Farooq', ['M3', 'M1']),
      c('b', 'Bilal Aslam', ['M4'])], 'm3', ['k']);
    assert.deepEqual(groups.free.map((x) => [x.name, x.sub]), [['Ali Hassan', 'ali']]);
    assert.deepEqual(groups.elsewhere.map((x) => [x.name, x.sub]), [['Bilal Aslam', 'on M4 · stays there'], ['Naveed Iqbal', 'on M5 · stays there']]);
    assert.equal(addOperatorsLabel(1), 'Add 1 operator');
    assert.equal(addOperatorsLabel(2), 'Add 2 operators');
  });
});

describe('machine form (FR-PIP-022, FR-SET-004)', () => {
  const list = [machine({ id: 'm3', name: 'M3' }), machine({ id: 'm1', name: 'M1', run })];
  it('name and note rules', () => {
    assert.equal(nameError('', list, null), 'Enter the name.');
    assert.equal(nameError('M12345678901', list, null), 'Use at most 10 characters.');
    assert.equal(nameError('m3', list, null), '“M3” is already a machine.');
    assert.equal(nameError('m3', list, 'm3'), null);
    assert.equal(noteError('x'.repeat(61)), 'Keep the note to 60 characters.');
    assert.equal(noteError('x'.repeat(60)), null);
  });
  it('a busy machine can\'t be turned off', () => {
    assert.equal(deactivateBlocked(list[1], false), 'M1 has a process running. Finish or cancel it first.');
    assert.equal(deactivateBlocked(list[1], true), null);
    assert.equal(deactivateBlocked(list[0], false), null);
  });
  it('labels, error places and the added toast', () => {
    assert.equal(machineSaveLabel('', null), 'Enter the name');
    assert.equal(machineSaveLabel(' M6 ', null), 'Save M6');
    assert.equal(machineSaveLabel('m3', 'name'), 'Fix the name');
    assert.equal(machineSaveLabel('M1', 'active'), 'Fix Active');
    assert.equal(machineErrorPlace('M1 has a process running. Finish or cancel it first.'), 'active');
    assert.equal(machineErrorPlace('M1 has strips loaded. Unload them first.'), 'active');
    assert.equal(machineErrorPlace('This name already exists.'), 'name');
    assert.equal(machineErrorPlace('Name needs 1 to 10 characters'), 'name');
    assert.equal(machineErrorPlace('The note allows at most 60 characters'), 'note');
    assert.equal(machineErrorPlace('You don\'t have access to do this.'), 'form');
    assert.equal(machineAddedNotice('M6'), 'M6 added. Set its mold, gauge and operators next.');
  });
});
