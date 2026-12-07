/**
 * Swipe between a process screen's tabs (NAV-001, docs/03 FR-NAV-001–005, DEC-057). Pure rules; the gesture is in
 * use-tab-swipe.ts. A swipe does exactly what tapping the next or previous visible tab does: no wrap, hidden tabs
 * skipped, nothing new on screen.
 */

/** Distance (px) a finger must move sideways before the screen takes the gesture from a row or button. */
export const CLAIM_PX = 16;
/** Distance (px) a released swipe must have moved to change the tab; a faster flick needs less. */
export const SWIPE_PX = 60;
const FLICK_PX = 30;
const FLICK_SPEED = 0.4;
/** A swipe starting this close (px) to either side edge stays the phone's back gesture. */
export const EDGE_PX = 32;

/** Where the finger first touched (page coordinates). */
export interface SwipeStart { x: number; y: number }

/**
 * The swipe so far, measured from where the finger first touched. React Native's PanResponder sets x0 only when the
 * screen is granted the gesture (0 before that) and resets dx/dy at the grant, so its own x0/dx/dy can't be used
 * to decide whether to take the gesture, or how far it went in total (NAV-001 fix).
 */
export function swipeFromStart(start: SwipeStart, now: { moveX: number; moveY: number; vx: number }): { x0: number; dx: number; dy: number; vx: number } {
  return { x0: start.x, dx: now.moveX - start.x, dy: now.moveY - start.y, vx: now.vx };
}

/** The tab a swipe moves to: `next` = swipe left, `previous` = swipe right; null past the first or last tab. */
export function swipeTarget<K>(keys: readonly K[], current: K, direction: 'next' | 'previous'): K | null {
  const index = keys.indexOf(current);
  if (index < 0) return null;
  return keys[index + (direction === 'next' ? 1 : -1)] ?? null;
}

/** Whether a move is a sideways swipe the screen should take: clearly horizontal and not from a side edge. */
export function claimsSwipe(move: { x0: number; dx: number; dy: number }, screenWidth: number): boolean {
  if (move.x0 < EDGE_PX || move.x0 > screenWidth - EDGE_PX) return false;
  return Math.abs(move.dx) > CLAIM_PX && Math.abs(move.dx) > 2 * Math.abs(move.dy);
}

/** The direction of a released swipe, or null when it was too short or not sideways enough. */
export function swipeDirection(release: { dx: number; dy: number; vx: number }): 'next' | 'previous' | null {
  const distance = Math.abs(release.dx);
  if (distance <= 2 * Math.abs(release.dy)) return null;
  if (distance < SWIPE_PX && !(distance >= FLICK_PX && Math.abs(release.vx) >= FLICK_SPEED)) return null;
  return release.dx < 0 ? 'next' : 'previous';
}

/**
 * Swipe rows inside a tab screen (DEL-002 hotfix, P-17). React Native asks capture handlers from the screen down to the
 * row and bubble handlers from the row up; once the screen holds a touch, nothing below it is asked again. So a touch
 * that starts on a swipe row is marked at its start (the screen's start capture clears the mark first, then the row's
 * sets it) and the screen leaves that touch's left swipes to the row, and its right swipes too while the row is open.
 * A right swipe on a closed row, or any swipe off the rows, still changes the tab.
 */
const rowTouch = { on: false, open: false };

/** The screen's start capture: a new touch, not on a row yet. Runs before the row's (capture goes from the screen down). */
export function touchStarted(): void {
  rowTouch.on = false;
  rowTouch.open = false;
}

/** A swipe row's start capture: this touch began on a row that can swipe (`open`: its bin is showing). */
export function touchStartedOnRow(open: boolean): void {
  rowTouch.on = true;
  rowTouch.open = open;
}

/** Distance (px) a finger must move sideways on a swipe row before the row takes the gesture from its own press. */
export const ROW_CLAIM_PX = 12;

/** Whether a swipe row takes a move: clearly sideways, and leftwards unless its bin is open (then right closes it). */
export function rowClaims(move: { dx: number; dy: number }, open: boolean): boolean {
  if (Math.abs(move.dx) <= ROW_CLAIM_PX || Math.abs(move.dx) <= 1.5 * Math.abs(move.dy)) return false;
  return move.dx < 0 || open;
}

/** Whether the screen takes a move to change the tab: claimsSwipe, unless the touch belongs to a swipe row. */
export function screenClaims(move: { x0: number; dx: number; dy: number }, screenWidth: number): boolean {
  if (rowTouch.on && (move.dx < 0 || rowTouch.open)) return false;
  return claimsSwipe(move, screenWidth);
}
