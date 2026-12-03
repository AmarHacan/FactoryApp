/** The message of a thrown error or a Supabase/PostgREST error object; '' when there is none (a network failure). */
export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? '');

/** Shown under Save when a save failed without a message from the database. */
export const SAVE_CONNECTION_ERROR = 'Couldn’t save. Check your connection and try again.';
