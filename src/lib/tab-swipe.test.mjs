import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  claimsSwipe, rowClaims, screenClaims, swipeDirection, swipeFromStart, swipeTarget, touchStarted, touchStartedOnRow,
} from './tab-swipe.ts';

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

/**
 * The real responder order (React Native ResponderEventPlugin, P-17): on touch start every start-capture handler runs
 * from the screen down to the row; on each move, while nobody below holds the touch, move-capture runs from the screen
 * down, then move-bubble from the row up, and the first true wins. Once the screen holds the touch, only it and its
 * parents are asked again, so the row can never take it back. Handlers are the ones the components use: the screen
 * (use-tab-swipe.ts) records its start and claims with screenClaims in the bubble phase; SwipeRow (access/ui.tsx) marks
 * its touch at the start and claims with rowClaims in the capture phase, with PanResponder's accumulated dx.
 */
function replay({ onRow, rowSwipes = true, open = false, startX = 200, path }) {
  const start = { x: startX, y: 300 };
  touchStarted(); // screen start capture (first: capture goes from the screen down)
  if (onRow && rowSwipes) touchStartedOnRow(open); // SwipeRow start capture
  let holder = null;
  for (const [x, y] of path) {
    if (holder === 'screen') break;
    const row = { dx: x - start.x, dy: y - start.y };
    if (onRow && rowSwipes && holder === null && rowClaims(row, open)) { holder = 'row'; break; }
    if (holder === null && screenClaims(swipeFromStart(start, { moveX: x, moveY: y, vx: 0 }), 400)) holder = 'screen';
  }
  return holder;
}
// A finger moving 4 px per event, so every threshold is crossed one event at a time.
const left = Array.from({ length: 25 }, (_, i) => [200 - 4 * (i + 1), 301]);
const right = Array.from({ length: 25 }, (_, i) => [200 + 4 * (i + 1), 301]);

describe('swipe rows inside a tab screen (DEL-002 hotfix, P-17)', () => {
  it('a left swipe on a row opens the row and never changes the tab', () => {
    assert.equal(replay({ onRow: true, path: left }), 'row');
  });
  it('a left swipe off the rows still changes the tab', () => {
    assert.equal(replay({ onRow: false, path: left }), 'screen');
  });
  it('a right swipe on a closed row changes the tab; on an open row it closes the row', () => {
    assert.equal(replay({ onRow: true, path: right }), 'screen');
    assert.equal(replay({ onRow: true, open: true, path: right }), 'row');
  });
  it('a row that cannot swipe (no Delete key) leaves every swipe to the tabs', () => {
    assert.equal(replay({ onRow: true, rowSwipes: false, path: left }), 'screen');
  });
  it('even if the row has not claimed yet (slow, slightly diagonal start), the screen does not take a row touch leftwards', () => {
    // Sideways but steep at first: the row waits for 1.5×, the screen would claim at 2× only; the mark stops it anyway.
    touchStarted();
    touchStartedOnRow(false);
    assert.equal(screenClaims({ x0: 200, dx: -40, dy: 5 }, 400), false);
    touchStarted();
    assert.equal(screenClaims({ x0: 200, dx: -40, dy: 5 }, 400), true, 'the next touch off the rows is the screen’s again');
  });
  it('the row takes only clear sideways moves, so the list still scrolls and taps still press', () => {
    assert.equal(rowClaims({ dx: -10, dy: 0 }, false), false, 'a wobble');
    assert.equal(rowClaims({ dx: -20, dy: 20 }, false), false, 'vertical scroll');
    assert.equal(rowClaims({ dx: -20, dy: 5 }, false), true);
  });
});
