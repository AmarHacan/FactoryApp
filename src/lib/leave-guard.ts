/**
 * One place for "leave without saving?" (e.g. FR-SET-013). The focused screen with unsaved changes registers a guard;
 * anything that leaves it — the header Back, Android back, a tab press — asks first. A guard returns true when it
 * stopped the leave (it then asks and calls `proceed` on Leave), false to let it go at once.
 */
export type LeaveGuard = (proceed: () => void) => boolean;

let current: LeaveGuard | null = null;

/** Registers the guard; returns the function that removes it (only if it is still the one registered). */
export function setLeaveGuard(guard: LeaveGuard): () => void {
  current = guard;
  return () => { if (current === guard) current = null; };
}

/** Leaves through the guard: `proceed` runs now when nothing stops it, or later on Leave. */
export function leaveVia(proceed: () => void): void {
  if (!current?.(proceed)) proceed();
}

/** For a navigation event that can be cancelled: true when the guard stopped it (the caller then prevents it). */
export const leaveBlocked = (proceed: () => void): boolean => Boolean(current?.(proceed));
