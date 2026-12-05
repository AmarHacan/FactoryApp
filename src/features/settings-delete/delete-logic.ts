/**
 * Delete an unused mold, gauge or machine (DEL-001, FR-SET-014/015/016). The database decides what is used
 * (settings_delete_state, PROP-023); these are the words and the row state the screens show.
 */
export type SettingsKind = 'mold' | 'gauge' | 'machine';

/** reason: null when it can be deleted; 'gauges' for a mold that still has gauges; 'used' otherwise. */
export interface DeleteState { canDelete: boolean; reason: 'gauges' | 'used' | null }

export const DELETE_BODY = 'It was never used. This can’t be undone.';
export const deleteTitle = (label: string) => `Delete ${label}?`;
export const deletedNotice = (label: string) => `${label} deleted.`;

/** Tapping the grey "In use" bin. */
export const inUseMessage = (label: string, reason: DeleteState['reason']) => (reason === 'gauges'
  ? `${label} has gauges. Delete its gauges first.`
  : `${label} is used, so it can’t be deleted. Turn Active off to hide it.`);

/** Under the greyed Delete on the Edit screen. */
export const blockedLine = (reason: DeleteState['reason']) => (reason === 'gauges'
  ? 'Has gauges, so it can’t be deleted. Delete its gauges first.'
  : 'Used, so it can’t be deleted. Turn Active off to hide it.');

/** The swipe bin for a row; null (no swipe) without the key or before the state has loaded. */
export function swipeAction(state: DeleteState | undefined, canEdit: boolean): { label: string; danger: boolean } | null {
  if (!canEdit || !state) return null;
  return state.canDelete ? { label: 'Delete', danger: true } : { label: 'In use', danger: false };
}

export function toStates(rows: { id: unknown; can_delete: unknown; reason: unknown }[]): Map<string, DeleteState> {
  return new Map(rows.map((row) => {
    const reason = row.reason === 'gauges' ? 'gauges' : row.reason === null || row.reason === undefined ? null : 'used';
    return [String(row.id), { canDelete: row.can_delete === true && reason === null, reason }];
  }));
}
