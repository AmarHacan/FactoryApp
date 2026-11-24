/**
 * Access checks for screens (roles-and-access, step 1).
 *
 * Roles don't exist yet, so every check returns true and everyone sees the admin view.
 * Screens ask here instead of deciding themselves, so the operator view switches on when
 * roles are built without changing the screens (e.g. FR-REC-024: operators see Available only).
 *
 * Hiding something in the UI is not authorization: the database (RLS and functions) stays
 * the authority for what a user can read or write.
 */
export type AccessArea = 'receiving' | 'slitting' | 'washing';

export type Access = {
  /** May see the History tab (past and in-progress work) of an area. */
  canViewHistory: (area: AccessArea) => boolean;
};

const everyone: Access = {
  canViewHistory: () => true,
};

export function useAccess(): Access {
  return everyone;
}
