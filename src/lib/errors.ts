import { isNoSessionError } from './supabase-guard.ts';
import { isViewAsError } from '../features/view-as/view-as-logic.ts';
import { viewAsStore } from '../features/view-as/view-as-store.ts';

/**
 * The message of a thrown error or a Supabase/PostgREST error object; '' when there is none (a network failure, or a
 * request refused in the app because no one is signed in — BUG-001), so the screen shows its own connection text.
 */
export const errorText = (error: unknown) => {
  if (isNoSessionError(error)) return '';
  // USR-011: a write while viewing as another user (refused in the app or by the database, VIW01) says read only.
  if (isViewAsError(error)) return viewAsStore.readOnlyLine() || (error instanceof Error ? error.message : String((error as { message?: string }).message ?? ''));
  return error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? '');
};

/** Shown under Save when a save failed without a message from the database. */
export const SAVE_CONNECTION_ERROR = 'Couldn’t save. Check your connection and try again.';
