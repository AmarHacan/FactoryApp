import { isNoSessionError } from './supabase-guard.ts';

/**
 * The message of a thrown error or a Supabase/PostgREST error object; '' when there is none (a network failure, or a
 * request refused in the app because no one is signed in — BUG-001), so the screen shows its own connection text.
 */
export const errorText = (error: unknown) => {
  if (isNoSessionError(error)) return '';
  return error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? '');
};

/** Shown under Save when a save failed without a message from the database. */
export const SAVE_CONNECTION_ERROR = 'Couldn’t save. Check your connection and try again.';
