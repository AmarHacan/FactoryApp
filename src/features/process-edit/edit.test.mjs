import assert from 'node:assert/strict';
import test from 'node:test';
import { changeLine, diffKg, savedToast, toPayload, toRecordHistory, washChanges, washFormFrom } from './edit-logic.ts';
import { activityText, toActivity } from '../inventory-delete/delete-logic.ts';

// EDT-001 Washing (process-edit FRD FR-EDT-003–007): what the edit form sends and what history and Activity say.
const coil = { weightAfterKg: '2955.000', outAt: '2026-12-11T04:30:00Z', reference: 'WR-2026-044', remarks: null };

test('the form starts from the stored coil; only changed fields count', () => {
  const before = washFormFrom(coil);
  assert.deepEqual(before, { weight_after_kg: '2955', out_at: '2026-12-11T04:30:00.000Z', reference: 'WR-2026-044', remarks: '' });
  assert.deepEqual(washChanges(before, { ...before, weight_after_kg: '2955.0', reference: ' WR-2026-044 ', out_at: '2026-12-11T04:30:40.000Z' }), [],
    'same kg, same reference trimmed, the same minute');
  const changes = washChanges(before, { ...before, weight_after_kg: '2975', remarks: 'Scale 2' }, 'BS-1207-A');
  assert.deepEqual(changes, [
    { lineId: null, code: 'BS-1207-A', field: 'weight_after_kg', old: '2955', new: '2975' },
    { lineId: null, code: 'BS-1207-A', field: 'remarks', old: null, new: 'Scale 2' },
  ]);
  assert.deepEqual(toPayload(changes), { weight_after_kg: '2975', remarks: 'Scale 2' });
  assert.deepEqual(toPayload([{ lineId: null, code: 'X', field: 'reference', old: 'A', new: null }]), { reference: '' }, 'empty clears it');
  assert.equal(diffKg(changes, 'weight_after_kg'), 20);
  assert.equal(diffKg(changes, 'out_at'), null);
});

test('toast, history and Activity read the log rows', () => {
  const change = { lineId: null, code: 'BS-1207-A', field: 'weight_after_kg', old: '2955.000', new: '2975.000' };
  assert.equal(changeLine(change), 'kg out 2,955 kg → 2,975 kg');
  assert.equal(changeLine({ ...change, lineId: 'l1', code: 'CCC-B' }), 'CCC-B kg out 2,955 kg → 2,975 kg', 'a line starts with its code');
  assert.equal(savedToast('BS-1207-A', [change]), 'BS-1207-A updated: kg out 2,955 kg → 2,975 kg.');
  const history = toRecordHistory({ saved_by: 'Sami', saved_at: '2026-12-11T04:31:00Z',
    edits: [{ edit_id: 'e1', at: '2026-12-11T07:05:00Z', by: 'Kamran', reason: 'Scale re-checked',
      changes: [{ line_id: null, code: 'BS-1207-A', field: 'weight_after_kg', old: '2955.000', new: '2975.000' }] }] });
  assert.equal(history?.savedBy, 'Sami');
  assert.deepEqual(history?.edits[0]?.changes, [change]);
  assert.equal(toRecordHistory(null), null);
  const [row] = toActivity([{ id: 'e1', happened_at: '2026-12-11T07:05:00Z', kind: 'changed', action: 'edited', code: 'BS-1207-A', by_name: 'Kamran',
    reason: 'Scale re-checked', effect: null, summary: { record_id: 'c1', changes: [{ line_id: null, code: 'BS-1207-A', field: 'weight_after_kg',
      old: '2955.000', new: '2975.000' }] }, removed: null }]);
  assert.deepEqual(activityText(row), { title: 'Edited: BS-1207-A', line: 'by Kamran · kg out 2,955 kg → 2,975 kg' });
});
