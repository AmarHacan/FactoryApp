/** Pure auth rules (BUG-001; unit-tested in auth-architecture.test.mjs). */

/** A new token (refreshed) or a new sign-in: the queries that failed without one can load now. */
export const refetchesFailed = (event: string) => event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN';
