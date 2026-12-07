import { useSyncExternalStore } from 'react';
import { presetRange, type DateRange, type Preset } from './range-logic';

/**
 * The Analytics range (FR-ANL-018): kept in memory only, so it resets to This month when the app opens; nothing is
 * saved. A ready preset is worked out again from today, so "Today" stays today after midnight.
 */
type Picked = { preset: Preset; from?: Date; to?: Date };
let picked: Picked = { preset: 'thisMonth' };
const listeners = new Set<() => void>();

export function setAnalyticsRange(next: Picked) {
  picked = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => picked;

/** The picked range on `now`'s day. */
export function useAnalyticsRange(now: Date): DateRange {
  const current = useSyncExternalStore(subscribe, snapshot);
  return presetRange(current.preset, now, current.from && current.to ? { from: current.from, to: current.to } : undefined);
}
