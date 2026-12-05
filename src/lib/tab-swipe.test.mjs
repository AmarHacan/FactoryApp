import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { claimsSwipe, swipeDirection, swipeFromStart, swipeTarget } from './tab-swipe.ts';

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
  it('measures from where the finger touched, not PanResponder’s x0/dx (0 before the grant, reset at the grant)', () => {
    // Finger down at x 200 mid-screen; PanResponder would report x0 0 here, which read as the left edge before the fix.
    const start = { x: 200, y: 300 };
    const move = { x0: 0, dx: 0, dy: 0, moveX: 160, moveY: 305, vx: -0.2 };
    assert.equal(claimsSwipe(move, 400), false, 'PanResponder’s own x0 of 0 is the bug: every swipe looked like an edge swipe');
    assert.deepEqual(swipeFromStart(start, move), { x0: 200, dx: -40, dy: 5, vx: -0.2 });
    assert.equal(claimsSwipe(swipeFromStart(start, move), 400), true);
    // Released at x 130: 70 px in total (PanResponder's dx would be only the part after the claim).
    assert.equal(swipeDirection(swipeFromStart(start, { moveX: 130, moveY: 310, vx: -0.1 })), 'next');
    assert.equal(claimsSwipe(swipeFromStart({ x: 10, y: 300 }, { moveX: 80, moveY: 300, vx: 0 }), 400), false, 'edge start still left to back');
  });
  it('a released swipe changes the tab when long or fast enough', () => {
    assert.equal(swipeDirection({ dx: -80, dy: 10, vx: 0.1 }), 'next');
    assert.equal(swipeDirection({ dx: 80, dy: 10, vx: 0.1 }), 'previous');
    assert.equal(swipeDirection({ dx: -40, dy: 5, vx: -0.8 }), 'next', 'flick');
    assert.equal(swipeDirection({ dx: -40, dy: 5, vx: -0.1 }), null, 'short and slow');
    assert.equal(swipeDirection({ dx: -80, dy: 60, vx: -1 }), null, 'not sideways');
  });
});
