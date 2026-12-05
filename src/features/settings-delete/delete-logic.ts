import { english, type Translate } from '../../i18n/text.ts';

/**
 * Delete an unused mold, gauge or machine (DEL-001, FR-SET-014/015/016). The database decides what is used
 * (settings_delete_state, PROP-023); these are the words and the row state the screens show.
 */
export type SettingsKind = 'mold' | 'gauge' | 'machine';

/** reason: null when it can be deleted; 'gauges' for a mold that still has gauges; 'used' otherwise. */
export interface DeleteState { canDelete: boolean; reason: 'gauges' | 'used' | null }

export const deleteBody = (t: Translate = english) => t('delete.body');
export const deleteTitle = (label: string, t: Translate = english) => t('delete.title', { label });
export const deletedNotice = (label: string, t: Translate = english) => t('delete.done', { label });

/** Tapping the grey "In use" bin. */
export const inUseMessage = (label: string, reason: DeleteState['reason'], t: Translate = english) =>
  t(reason === 'gauges' ? 'delete.hasGauges' : 'delete.inUse', { label });

/** Under the greyed Delete on the Edit screen. */
export const blockedLine = (reason: DeleteState['reason'], t: Translate = english) =>
  t(reason === 'gauges' ? 'delete.blocked.gauges' : 'delete.blocked.used');

/** The swipe bin for a row; null (no swipe) without the key or before the state has loaded. */
export function swipeAction(state: DeleteState | undefined, canEdit: boolean, t: Translate = english): { label: string; danger: boolean } | null {
  if (!canEdit || !state) return null;
  return state.canDelete ? { label: t('delete.action'), danger: true } : { label: t('delete.inUseBin'), danger: false };
}

export function toStates(rows: { id: unknown; can_delete: unknown; reason: unknown }[]): Map<string, DeleteState> {
  return new Map(rows.map((row) => {
    const reason = row.reason === 'gauges' ? 'gauges' : row.reason === null || row.reason === undefined ? null : 'used';
    return [String(row.id), { canDelete: row.can_delete === true && reason === null, reason }];
  }));
}
