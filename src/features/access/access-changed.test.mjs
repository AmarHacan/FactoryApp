import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { english } from '../../i18n/text.ts';
import { guardedProcess, isAccessRefusal, processText } from './access-logic.ts';

describe('Your access changed (FR-ACS-007)', () => {
  it('names the screen\'s process: its own, an operation\'s, or the first shared one', () => {
    assert.equal(guardedProcess({ process: 'washing' }), 'washing');
    assert.equal(guardedProcess({ op: 'cold_rolling.finish' }), 'cold_rolling');
    assert.equal(guardedProcess({ anyOf: ['sales_orders', 'approvals'] }), 'sales_orders');
    assert.equal(guardedProcess({}), null);
  });

  it('shows the process name in the app language', () => {
    assert.equal(processText(english, 'washing'), english('accessCatalog.process.washing'));
  });

  it('a 42501 refusal reloads access; other errors do not', () => {
    assert.equal(isAccessRefusal({ code: '42501', message: 'You don\'t have access to do this.' }), true);
    assert.equal(isAccessRefusal({ code: 'PGRST301' }), false);
    assert.equal(isAccessRefusal(null), false);
  });
});
