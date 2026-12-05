import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { claimsSwipe, swipeDirection, swipeTarget } from './tab-swipe.ts';

const tabs = ['ready', 'in_rolling', 'inventory'];

describe('swipe between tabs (NAV-001, FR-NAV-001–005)', () => {
  it('swipe left = the next tab, swipe right = the previous one, in tab order', () => {
    assert.equal(swipeTarget(tabs, 'ready', 'next'), 'in_rolling');
    assert.equal(swipeTarget(tabs, 'inventory', 'previous'), 'in_rolling');
  });
  it('no wrap past the first or last tab', () => {
    assert.equal(swipeTarget(tabs, 'inventory', 'next'), null);
    assert.equal(swipeTarget(tabs, 'ready', 'previous'), null);
  });
  it('hidden tabs are skipped (only visible keys are passed)', () => {
    assert.equal(swipeTarget(['ready', 'inventory'], 'ready', 'next'), 'inventory');
    assert.equal(swipeTarget(['ready'], 'ready', 'next'), null);
  });
  it('takes only clearly sideways moves that start away from the edges (back gesture)', () => {
    assert.equal(claimsSwipe({ x0: 200, dx: -40, dy: 5 }, 400), true);
    assert.equal(claimsSwipe({ x0: 200, dx: -40, dy: 30 }, 400), false, 'diagonal: vertical scroll keeps it');
    assert.equal(claimsSwipe({ x0: 200, dx: 0, dy: 80 }, 400), false, 'vertical scroll / pull-to-refresh');
    assert.equal(claimsSwipe({ x0: 200, dx: -10, dy: 0 }, 400), false, 'a tap that wobbles');
    assert.equal(claimsSwipe({ x0: 10, dx: 60, dy: 0 }, 400), false, 'left edge: back gesture');
    assert.equal(claimsSwipe({ x0: 395, dx: -60, dy: 0 }, 400), false, 'right edge: back gesture');
  });
  it('a released swipe changes the tab when long or fast enough', () => {
    assert.equal(swipeDirection({ dx: -80, dy: 10, vx: 0.1 }), 'next');
    assert.equal(swipeDirection({ dx: 80, dy: 10, vx: 0.1 }), 'previous');
    assert.equal(swipeDirection({ dx: -40, dy: 5, vx: -0.8 }), 'next', 'flick');
    assert.equal(swipeDirection({ dx: -40, dy: 5, vx: -0.1 }), null, 'short and slow');
    assert.equal(swipeDirection({ dx: -80, dy: 60, vx: -1 }), null, 'not sideways');
  });
});
