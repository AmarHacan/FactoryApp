/**
 * The current view (USR-011), outside React so the request guard (src/lib/supabase.ts) and the error text
 * (src/lib/errors.ts) can read it. Not saved anywhere: closing the app ends the view (V6). Pure: no React Native imports.
 */
import type { ViewSession } from './view-as-logic.ts';

let current: ViewSession | null = null;
let readOnlyLine = '';
let endPending = false;
const listeners = new Set<() => void>();

export const viewAsStore = {
  get: (): ViewSession | null => current,
  /** The localised "Read only. You are viewing as {first name}, so nothing is saved." for the current view. */
  readOnlyLine: () => readOnlyLine,
  set(view: ViewSession | null, line = '') {
    current = view;
    readOnlyLine = view ? line : '';
    for (const listener of [...listeners]) listener();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  /** Exit could not reach the server (offline): end_view_as is sent again at the next chance. */
  markEndPending: () => { endPending = true; },
  takeEndPending: (): boolean => { const was = endPending; endPending = false; return was; },
};
