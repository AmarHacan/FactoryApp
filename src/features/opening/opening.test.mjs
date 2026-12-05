import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  APP_BUNDLE_CODE, bundleProblems, coilFrom, formatKg, fromParent, isAppBundleCode, isTyped, lineAfter, lineProblems, machineText, nextId,
  saveLabel, savedNotice, shippedStages, stageById, STAGES, totalLine,
} from './opening-logic.ts';

const line = (over = {}) => ({ key: 'k', code: 'KKK', thicknessMm: '2.00', widthMm: '1250', weightKg: '18400', ...over });

describe('stages (FR-OPN-003, 004)', () => {
  it('nine stages in factory order, each saying where it shows up', () => {
    assert.deepEqual(STAGES.map((stage) => stage.id), ['coils', 'slit', 'in_tank', 'washed', 'on_mill', 'rolled', 'strips', 'on_machine', 'bundles']);
    assert.equal(stageById('coils')?.joins, 'Receiving › Available');
    assert.equal(stageById('nope'), undefined);
  });
  it('names the weight for the stage', () => {
    assert.deepEqual(['coils', 'in_tank', 'washed', 'on_mill', 'rolled'].map((id) => stageById(id)?.weightLabel),
      ['Weight now', 'Before wash', 'After wash', 'Before rolling', 'After rolling']);
  });
  it('lists only the stages whose database part is applied (step by step)', () => {
    assert.deepEqual(shippedStages(0), []);
    assert.deepEqual(shippedStages(1), ['coils']);
    assert.deepEqual(shippedStages(2), ['coils', 'slit', 'in_tank', 'washed', 'on_mill', 'rolled']);
    assert.deepEqual(shippedStages(3), [...shippedStages(2), 'strips', 'on_machine']);
    assert.deepEqual(shippedStages(4), [...shippedStages(3), 'bundles']);
    assert.deepEqual(shippedStages(9), shippedStages(4));
  });
});

describe('Add line (FR-OPN-004)', () => {
  it('suggests the next ID after a number or a dash-letter', () => {
    assert.equal(nextId('GGG-A3'), 'GGG-A4');
    assert.equal(nextId('KKK-9'), 'KKK-10');
    assert.equal(nextId('A-009'), 'A-010');
    assert.equal(nextId('CCC-A'), 'CCC-B');
    assert.equal(nextId('CCC-Z'), 'CCC-AA');
    assert.equal(nextId('ccc-b'), 'ccc-c');
  });
  it('suggests nothing otherwise', () => {
    assert.equal(nextId('KKK'), '');
    assert.equal(nextId(''), '');
  });
  it('copies thickness and width (or pipes), not the weight', () => {
    assert.deepEqual(lineAfter(line({ code: 'GGG-A3', weightKg: '500' }), 'n'),
      { key: 'n', code: 'GGG-A4', thicknessMm: '2.00', widthMm: '1250', weightKg: '', machineId: '', pipes: '' });
    assert.deepEqual(lineAfter(undefined, 'f'), { key: 'f', code: '', thicknessMm: '', widthMm: '', weightKg: '', machineId: '', pipes: '' });
    assert.equal(lineAfter(line({ code: 'B-1187', pipes: '48' }), 'p').pipes, '48');
  });
});

describe('Save (FR-OPN-008)', () => {
  it('names the first problem on the button', () => {
    assert.equal(saveLabel(1, []), 'Save 1 item');
    assert.equal(saveLabel(3, []), 'Save 3 items');
    const missing = lineProblems([line(), line({ code: 'LLL' }), line({ code: '', weightKg: '' })]);
    assert.equal(saveLabel(3, missing), 'Enter the ID on line 3');
    const twice = lineProblems([line(), line({ code: ' kkk ' })]);
    assert.equal(saveLabel(2, twice), 'Fix line 2: ID already used');
    assert.equal(saveLabel(1, lineProblems([line({ weightKg: '0' })])), 'Fix line 1: More than 0');
  });
  it('checks each field: required, above 0, at most 3 decimals', () => {
    assert.deepEqual(lineProblems([line({ thicknessMm: '2.0001', widthMm: 'x', weightKg: '' })]), [
      { line: 1, field: 'thickness_mm', message: 'At most 3 decimals.' },
      { line: 1, field: 'width_mm', message: 'Enter a number.' },
      { line: 1, field: 'weight_kg', message: 'Enter the weight.' },
    ]);
    assert.deepEqual(lineProblems([line()]), []);
  });
  it('totals the lines and says what was saved', () => {
    assert.equal(totalLine([line(), line({ weightKg: '17848' }), line({ weightKg: '' })]), '3 lines · 36,248 kg');
    assert.equal(totalLine([line({ weightKg: '' })]), '1 line');
    assert.equal(formatKg(6400.5), '6,400.5');
    assert.equal(savedNotice(3, stageById('coils')), '3 items saved in Coils not slit yet. They are live now.');
    assert.ok(isTyped(line()));
    assert.ok(!isTyped(line({ code: '', weightKg: '' })));
  });
});

describe('Opening tag text (FR-OPN-011)', () => {
  it('drops "From {parent}" for an opening item, which shows the tag instead', () => {
    assert.equal(fromParent('FST-8532', false, 'not washed'), 'From FST-8532 · not washed');
    assert.equal(fromParent('—', true, 'not washed'), 'not washed');
  });
  it('names an opening coil on a form', () => {
    assert.equal(coilFrom('FST-8532', false), 'Coil · from FST-8532');
    assert.equal(coilFrom('—', true, ' · washed 1 Dec'), 'Coil · opening stock · washed 1 Dec');
  });
});

describe('Strip on a machine (FR-OPN-006)', () => {
  const m3 = { id: 'm3', name: 'Machine 3', moldCode: 'RT-4060', stripWidthMm: '200.00', fromMm: '1.20', toMm: '1.60' };
  const m5 = { ...m3, id: 'm5', name: 'Machine 5' };
  const line = (key, change) => ({ ...lineAfter(undefined, key), code: key, thicknessMm: '1.5', widthMm: '200', weightKg: '420', ...change });
  it('needs a machine, once per save, and its strip width and gauge', () => {
    assert.deepEqual(lineProblems([line('A', { machineId: 'm3' }), line('B', { machineId: 'm5' })], [m3, m5]), []);
    assert.deepEqual(lineProblems([line('A', {})], [m3]), [{ line: 1, field: 'machine_id', message: 'Choose the machine.' }]);
    assert.deepEqual(lineProblems([line('A', { machineId: 'm3' }), line('B', { machineId: 'm3' })], [m3]),
      [{ line: 2, field: 'machine_id', message: 'Machine 3 is on another line.' }]);
    assert.deepEqual(lineProblems([line('A', { machineId: 'm3', widthMm: '180', thicknessMm: '2' })], [m3]), [
      { line: 1, field: 'width_mm', message: 'Machine 3 takes 200 mm strips.' },
      { line: 1, field: 'thickness_mm', message: 'Machine 3 takes 1.2 to 1.6 mm strips.' },
    ]);
  });
  it('names the machine problem on the button, and a new line has no machine', () => {
    assert.equal(saveLabel(3, [{ line: 3, field: 'machine_id', message: 'Choose the machine.' }]), 'Choose the machine on line 3');
    assert.equal(lineAfter(line('A', { machineId: 'm3' }), 'k').machineId, '');
    assert.equal(machineText(m3), 'Machine 3 · RT-4060 · for 200 mm strips · 1.2–1.6 mm');
  });
});

describe('Opening strips in Pipe making (FR-OPN-011)', async () => {
  const { readyRow, waitingStrips } = await import('../pipe-making/pipe-logic.ts');
  const strip = { id: 's', code: 'GGG-A3', thicknessMm: '1.5', widthMm: '200', leftKg: '480', weightKg: '480', slitOn: '', backFrom: null };
  it('shows no Small slitting date for an opening strip (the tag shows instead)', () => {
    assert.equal(readyRow({ ...strip, isOpening: true }).sub, '');
    assert.equal(readyRow({ ...strip, isOpening: true, leftKg: '400' }).sub, 'Partly used · 400 of 480 kg');
  });
  it('marks an opening strip waiting on a machine', () => {
    const run = { id: 'r', status: 'waiting', startedAt: null, strips: [{ id: 'rs', stripId: 's', code: 'GGG-A3', seq: 1, startKg: '420',
      usedKg: '0', wasteKg: '0', loadedAt: '2026-12-03T05:00:00Z', leftoverSince: null, isOpening: true }] };
    assert.equal(waitingStrips({ run, leftovers: [] })[0]?.isOpening, true);
  });
});

describe('Pipe bundles (FR-OPN-007)', () => {
  const today = '2026-12-05';
  const setup = { moldId: 'mo', gaugeId: 'g16' };
  const line = (code, change = {}) => ({ ...lineAfter(undefined, code), code, pipes: '48', weightKg: '660', ...change });
  it('refuses an ID in the app form dated today or later; past dates and non-dates are ordinary IDs', () => {
    assert.ok(isAppBundleCode('051226-4', today));
    assert.ok(isAppBundleCode(' 010127-1 ', today));
    assert.ok(!isAppBundleCode('041226-4', today));
    assert.ok(!isAppBundleCode('301126-12', today));
    assert.ok(!isAppBundleCode('310226-1', today), '31 Feb is no date');
    assert.ok(!isAppBundleCode('B-1187', today));
    assert.ok(!isAppBundleCode('0512267-1', today));
  });
  it('takes an empty ID, whole pipes and a weight', () => {
    assert.deepEqual(bundleProblems([line('B-1187'), line(''), line('')], setup, today), []);
    assert.deepEqual(bundleProblems([line('051226-4'), line('b-1', { pipes: '48.5' }), line(' B-1 ', { pipes: '', weightKg: '0' })], setup, today), [
      { line: 1, field: 'code', message: APP_BUNDLE_CODE },
      { line: 2, field: 'pipes_qty', message: 'Whole pipes.' },
      { line: 3, field: 'code', message: 'Already used. Check the tag.' },
      { line: 3, field: 'pipes_qty', message: 'Enter the pipes.' },
      { line: 3, field: 'weight_kg', message: 'More than 0.' },
    ]);
  });
  it('needs the mold, then the gauge, named on the button without a line', () => {
    assert.equal(saveLabel(2, bundleProblems([line('')], { moldId: '', gaugeId: '' }, today)), 'Choose the mold');
    assert.equal(saveLabel(2, bundleProblems([line('')], { moldId: 'mo', gaugeId: '' }, today)), 'Choose the gauge');
    assert.equal(saveLabel(3, bundleProblems([line(''), line(''), line('', { weightKg: '' })], setup, today)), 'Enter the weight on line 3');
    assert.equal(saveLabel(1, bundleProblems([line('051226-4')], setup, today)),
      'Fix line 1: IDs like 301126-4 are given by the app. Leave it empty to get one');
  });
});
