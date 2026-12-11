import assert from 'node:assert/strict';
import test from 'node:test';
import { changeLine, changesOf, formFrom, fromDbChanges, savedToast, stockDiffKg, toChanges, toHistory } from './receiving-edit.ts';
import { activityText, toActivity } from '../../inventory-delete/delete-logic.ts';

// REC-001 (docs/25 FR-REC-027–030): what the edit form sends and says.
const coil = { coilId: 'COIL-4F9A', thicknessMm: '2.800', widthMm: '1210.000', weightKg: '8105.000', entryDate: '2026-11-20',
  source: null, biltyNumber: 'BL-55187', certificationReference: null };

test('the form starts from the stored coil, numbers without trailing zeros', () => {
  assert.deepEqual(formFrom(coil), { coilId: 'COIL-4F9A', thicknessMm: '2.8', widthMm: '1210', weightKg: '8105', entryDate: '2026-11-20',
    source: '', biltyNumber: 'BL-55187', certificationReference: '' });
});

test('only changed fields count; 8105 and 8105.0 are the same weight; references compare trimmed', () => {
  const before = formFrom(coil);
  assert.deepEqual(changesOf(before, { ...before, weightKg: '8105.0', biltyNumber: ' BL-55187 ' }), []);
  const changes = changesOf(before, { ...before, weightKg: '8150', biltyNumber: '' });
  assert.deepEqual(changes, [{ field: 'weightKg', old: '8105', new: '8150' }, { field: 'biltyNumber', old: 'BL-55187', new: '' }]);
  assert.deepEqual(toChanges(changes), { weight_kg: '8150', bilty_number: '' });
  assert.equal(stockDiffKg(changes), 45);
  assert.equal(stockDiffKg([{ field: 'weightKg', old: '8105.5', new: '8105.25' }]), -0.25);
  assert.equal(stockDiffKg([{ field: 'biltyNumber', old: 'a', new: 'b' }]), null);
});

test('the toast spells out one change and counts more', () => {
  const one = [{ field: 'weightKg', old: '8105', new: '8150' }];
  assert.equal(savedToast('COIL-4F9A', one), 'COIL-4F9A updated: Weight 8,105 kg → 8,150 kg.');
  assert.equal(savedToast('COIL-4F9A', [...one, { field: 'biltyNumber', old: 'a', new: 'b' }]), 'COIL-4F9A updated: 2 changes.');
  assert.equal(changeLine({ field: 'biltyNumber', old: 'BL-1', new: null }), 'Bilty no. BL-1 → —');
});

test('history and Activity read the database rows', () => {
  const changes = [{ field: 'bilty_number', old: 'BL-55120', new: 'BL-55102' }, { field: 'unknown', old: '1', new: '2' }];
  assert.deepEqual(fromDbChanges(changes), [{ field: 'biltyNumber', old: 'BL-55120', new: 'BL-55102' }]);
  const history = toHistory({ received_by: 'Bilal', received_at: '2026-11-18T10:30:00Z', slit_on: '2026-11-21',
    edits: [{ edit_id: 'e1', at: '2026-12-09T06:05:00Z', by: 'Kamran', reason: 'Bilty typed wrong', changes }] });
  assert.equal(history?.slitOn, '2026-11-21');
  assert.equal(history?.edits[0]?.changes.length, 1);
  const [row] = toActivity([{ id: 'e1', happened_at: '2026-12-09T06:05:00Z', kind: 'changed', action: 'edited', code: 'AAA', by_name: 'Kamran',
    reason: 'Bilty typed wrong', effect: null, summary: { draft_id: 'd1', changes }, removed: null }]);
  assert.equal(row.action, 'edited');
  assert.deepEqual(activityText(row), { title: 'Edited: AAA', line: 'by Kamran · Bilty no. BL-55120 → BL-55102' });
});
