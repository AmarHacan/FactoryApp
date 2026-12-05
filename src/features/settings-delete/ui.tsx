import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, HelperText } from 'react-native-paper';
import { accessColors as c, ConfirmDialog } from '@/src/features/access/ui';
import { useText } from '@/src/i18n/language';
import { errorText } from '@/src/lib/errors';
import { blockedLine, deleteBody, deletedNotice, deleteTitle, inUseMessage, type SettingsKind, swipeAction } from './delete-logic';
import { useDeleteStates, useSettingsDelete } from './hooks';

/** The confirm dialog for one item; shared by the list swipe and the Edit screen. */
function useConfirmDelete(kind: SettingsKind, onDeleted: (notice: string) => void) {
  const { t } = useText();
  const remove = useSettingsDelete();
  const [target, setTarget] = useState<{ id: string; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ask = (id: string, label: string) => { setError(null); setTarget({ id, label }); };
  const dialog = (
    <ConfirmDialog visible={target !== null} title={target ? deleteTitle(target.label, t) : ''} body={deleteBody(t)} action={t('delete.action')}
      busy={remove.isPending} error={error} onCancel={() => setTarget(null)}
      onConfirm={() => {
        if (!target || remove.isPending) return;
        remove.mutate({ kind, id: target.id }, {
          onSuccess: () => { setTarget(null); onDeleted(deletedNotice(target.label, t)); },
          onError: (failure) => setError(errorText(failure) || t('delete.offline')),
        });
      }} />
  );
  return { ask, dialog };
}

/**
 * A list's swipe-to-delete (FR-SET-014/015/016): one row open at a time; the red bin opens the dialog, the grey one
 * says why it can't. Without the Add / edit key nothing swipes.
 */
export function useListDelete(kind: SettingsKind, canEdit: boolean, onNotice: (notice: string) => void) {
  const { t } = useText();
  const states = useDeleteStates(kind, canEdit);
  const [openId, setOpenId] = useState<string | null>(null);
  const confirm = useConfirmDelete(kind, onNotice);
  return {
    /** Props for SwipeRow. */
    swipe: (id: string, label: string) => {
      const state = states.data?.get(id);
      return {
        open: openId === id,
        onOpenChange: (next: boolean) => setOpenId(next ? id : null),
        action: swipeAction(state, canEdit, t),
        onAction: () => {
          setOpenId(null);
          if (state?.canDelete) confirm.ask(id, label);
          else if (state) onNotice(inUseMessage(label, state.reason, t));
        },
      };
    },
    /** A tap on a row while one is open only closes it; true when it did. */
    closeOpen: () => { if (openId === null) return false; setOpenId(null); return true; },
    dialog: confirm.dialog as ReactNode,
  };
}

/** Edit screen: red outlined "Delete {label}" when unused, a greyed Delete and the reason when used. */
export function DeleteSection({ kind, id, label, onDeleted }: {
  kind: SettingsKind; id: string; label: string; onDeleted: (notice: string) => void;
}) {
  const { t } = useText();
  const states = useDeleteStates(kind, true);
  const confirm = useConfirmDelete(kind, onDeleted);
  const state = states.data?.get(id);
  if (!state) return null;
  return (
    <View style={s.section}>
      <Button mode="outlined" icon="trash-can-outline" disabled={!state.canDelete} textColor={state.canDelete ? c.err : undefined}
        style={[s.button, state.canDelete ? s.danger : null]} contentStyle={s.content}
        onPress={() => confirm.ask(id, label)}>
        {state.canDelete ? t('delete.button', { label }) : t('delete.action')}
      </Button>
      {state.canDelete ? null : <HelperText type="info" visible>{blockedLine(state.reason, t)}</HelperText>}
      {confirm.dialog}
    </View>
  );
}

const s = StyleSheet.create({
  section: { marginTop: 8 },
  button: { borderRadius: 13 },
  danger: { borderColor: c.err },
  content: { minHeight: 48 },
});
