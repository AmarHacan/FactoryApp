import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { blockedLine, deletedNotice, deleteTitle, inUseMessage, swipeAction, toStates } from './delete-logic.ts';

describe('delete unused settings (FR-SET-014/015/016)', () => {
  it('reads can_delete per row', () => {
    const states = toStates([
      { id: 'a', can_delete: true, reason: null },
      { id: 'b', can_delete: false, reason: 'gauges' },
      { id: 'c', can_delete: false, reason: 'used' },
    ]);
    assert.deepEqual(states.get('a'), { canDelete: true, reason: null });
    assert.deepEqual(states.get('b'), { canDelete: false, reason: 'gauges' });
    assert.deepEqual(states.get('c'), { canDelete: false, reason: 'used' });
    assert.equal(states.get('d'), undefined);
  });

  it('an unknown reason counts as used, never as deletable', () => {
    assert.deepEqual(toStates([{ id: 'a', can_delete: true, reason: 'other' }]).get('a'), { canDelete: false, reason: 'used' });
  });

  it('the swipe bin: red Delete, grey In use, none without the key or a state', () => {
    assert.deepEqual(swipeAction({ canDelete: true, reason: null }, true), { label: 'Delete', danger: true });
    assert.deepEqual(swipeAction({ canDelete: false, reason: 'used' }, true), { label: 'In use', danger: false });
    assert.equal(swipeAction({ canDelete: true, reason: null }, false), null);
    assert.equal(swipeAction(undefined, true), null);
  });

  it('words', () => {
    assert.equal(deleteTitle('RT-4060 · 16 G'), 'Delete RT-4060 · 16 G?');
    assert.equal(deletedNotice('M6'), 'M6 deleted.');
    assert.equal(inUseMessage('M6', 'used'), 'M6 is used, so it can’t be deleted. Turn Active off to hide it.');
    assert.equal(inUseMessage('RT-4060', 'gauges'), 'RT-4060 has gauges. Delete its gauges first.');
    assert.equal(blockedLine('used'), 'Used, so it can’t be deleted. Turn Active off to hide it.');
  });
});
