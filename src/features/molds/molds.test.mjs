import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addedNotice, codeError, deactivateBlocked, lengthError, matchesMold, missingWidthLine, missingWidths, mm, mmError, moldBadge,
  moldErrorPlace, moldPreview, moldsHeader, moldSubtitle, moldUseLine, saveLabel, sortMolds,
} from './molds-logic.ts';

const mold = (over = {}) => ({
  id: 'm', code: 'RT-4060', widthMm: '40.00', lengthMm: '60.00', stripWidthMm: '200.00', isActive: true, machines: [], gaugeCount: 0, ...over,
});

describe('mold text (FR-PIP-030, 031)', () => {
  it('drops trailing zeros', () => {
    assert.equal(mm('200.00'), '200');
    assert.equal(mm('40.50'), '40.5');
    assert.equal(mm('0.75'), '0.75');
    assert.equal(mm('200'), '200');
  });
  it('shows width × length, width only as round, or no size', () => {
    assert.equal(moldSubtitle(mold()), '40 × 60 mm · for 200 mm strips');
    assert.equal(moldSubtitle(mold({ code: 'RO-25', widthMm: '25', lengthMm: null, stripWidthMm: '100' })), 'Ø 25 mm · for 100 mm strips');
    assert.equal(moldSubtitle(mold({ widthMm: null, lengthMm: null })), 'for 200 mm strips');
  });
  it('previews exactly as the design', () => {
    assert.equal(moldPreview(mold()), 'RT-4060 · 40 × 60 mm · for 200 mm strips');
    assert.equal(moldPreview(mold({ code: ' RT-3060 ', widthMm: '30', lengthMm: '60', stripWidthMm: '180' })), 'RT-3060 · 30 × 60 mm · for 180 mm strips');
  });
  it('badges with the leading letters', () => {
    assert.equal(moldBadge('RT-4060'), 'RT');
    assert.equal(moldBadge('sq50'), 'SQ');
    assert.equal(moldBadge('4060'), '406');
  });
  it('counts and searches', () => {
    assert.equal(moldsHeader(1), '1 mold');
    assert.equal(moldsHeader(5), '5 molds');
    assert.ok(matchesMold(mold(), 'rt-40'));
    assert.ok(matchesMold(mold(), '200 mm'));
    assert.ok(!matchesMold(mold(), 'SQ'));
  });
  it('the added toast', () => {
    assert.equal(addedNotice('RT-3060'), 'RT-3060 added. Add its gauges in Settings → Gauges.');
  });
});

describe('sort (FR-PIP-030)', () => {
  it('active by strip width then code, inactive last', () => {
    const list = [
      mold({ code: 'SQ-50', stripWidthMm: '250' }), mold({ code: 'RT-2040', stripWidthMm: '120', isActive: false }),
      mold({ code: 'RT-4060', stripWidthMm: '200' }), mold({ code: 'RO-25', stripWidthMm: '100' }),
      mold({ code: 'RT-3060', stripWidthMm: '200.00' }),
    ];
    assert.deepEqual(sortMolds(list).map((item) => item.code), ['RO-25', 'RT-3060', 'RT-4060', 'SQ-50', 'RT-2040']);
  });
});

describe('missing strip widths (FR-PIP-030)', () => {
  const molds = [mold({ stripWidthMm: '200.00' }), mold({ stripWidthMm: '150.00', isActive: false })];
  it('lists ready widths no active mold takes, with counts', () => {
    const missing = missingWidths(molds, ['150.000', '200.000', '150.000', '150', '150.000', '300.000']);
    assert.deepEqual(missing, [{ width: '150', count: 4 }, { width: '300', count: 1 }]);
    assert.equal(missingWidthLine(missing.slice(0, 1)), 'No active mold takes 150 mm strips (4 ready).');
    assert.equal(missingWidthLine(missing), 'No active mold takes 150 mm strips (4 ready) or 300 mm strips (1 ready).');
  });
  it('says nothing when every width has a mold', () => {
    assert.equal(missingWidthLine(missingWidths(molds, ['200.000'])), null);
    assert.equal(missingWidthLine(missingWidths(molds, [])), null);
  });
});

describe('form rules (FR-PIP-031, FR-SET-001)', () => {
  const list = [mold({ id: 'a', code: 'RT-4060' })];
  it('code: required, at most 20, unique ignoring case', () => {
    assert.equal(codeError(' ', list, null), 'Enter the code.');
    assert.equal(codeError('X'.repeat(21), list, null), 'Use at most 20 characters.');
    assert.equal(codeError('rt-4060', list, null), '“RT-4060” is already a mold.');
    assert.equal(codeError('rt-4060', list, 'a'), null);
  });
  it('sizes: above 0, at most 2 decimals; strip width required; length needs width', () => {
    assert.equal(mmError('', 'the strip width', true), 'Enter the strip width.');
    assert.equal(mmError('', 'the width', false), null);
    assert.equal(mmError('0', 'the width', false), 'Must be above 0.');
    assert.equal(mmError('1.234', 'the width', false), 'Use at most 2 decimals.');
    assert.equal(mmError('12a', 'the width', false), 'Enter a number in mm.');
    assert.equal(mmError('40.5', 'the width', false), null);
    assert.equal(lengthError('', '60'), 'Enter the width too.');
    assert.equal(lengthError('40', '60'), null);
    assert.equal(lengthError('', ''), null);
  });
  it('an attached mold is blocked in the database words', () => {
    assert.equal(deactivateBlocked(mold({ machines: ['M4', 'M3'] })), 'RT-4060 is on M3, M4. Change their mold first.');
    assert.equal(deactivateBlocked(mold()), null);
    assert.equal(moldUseLine(mold({ machines: ['M4', 'M3'], gaugeCount: 3 })), 'On M3, M4 · 3 gauges');
    assert.equal(moldUseLine(mold({ gaugeCount: 1 })), 'Not on a machine · 1 gauge');
  });
  it('puts database refusals under their field', () => {
    assert.equal(moldErrorPlace('RT-4060 is on M1, M3. Change their mold first.'), 'active');
    assert.equal(moldErrorPlace('This code already exists.'), 'code');
    assert.equal(moldErrorPlace('Length needs a width'), 'length');
    assert.equal(moldErrorPlace('Strip width must be above 0'), 'strip');
    assert.equal(moldErrorPlace('Width must be above 0'), 'width');
    assert.equal(moldErrorPlace('You don’t have access to do this.'), 'form');
  });
  it('the Save button says what to do', () => {
    assert.equal(saveLabel('', null), 'Enter the code');
    assert.equal(saveLabel('RT-3060', null), 'Save RT-3060');
    assert.equal(saveLabel('rt-4060', 'code'), 'Fix the code');
    assert.equal(saveLabel('RT-4060', 'active'), 'Fix Active');
  });
});
