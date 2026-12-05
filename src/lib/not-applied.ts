/**
 * Reading data a migration adds before that migration is applied. The app ships by OTA ahead of the owner's "apply",
 * so a list asks for the new columns and asks again without them while the database doesn't have them yet.
 */

/** PostgREST and Postgres codes for a table, column or function that isn't there yet (migration not applied). */
const MISSING = new Set(['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703', '42883']);
export const isNotApplied = (error: { code?: string } | null | undefined) => Boolean(error?.code && MISSING.has(error.code));

/** Runs `query` with `columns` (e.g. ', language'), and once more with '' when the database doesn't have them yet. */
export async function withOptionalColumns<T extends { error: { code?: string } | null }>(
  query: (columns: string) => PromiseLike<T>,
  columns: string,
): Promise<T> {
  const result = await query(columns);
  return isNotApplied(result.error) ? query('') : result;
}
