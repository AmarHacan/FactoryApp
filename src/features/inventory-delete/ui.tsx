import { useRouter } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Appbar, Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { useAccess } from '@/src/features/access/hooks';
import { accessColors as c } from '@/src/features/access/ui';
import { useText } from '@/src/i18n/language';
import { errorText } from '@/src/lib/errors';
import {
  confirmText, DELETE_KEY, type DeleteCard, deletedNotice, type InUse, inUseFromError, inUseText, inUseTitle, isGone, reasonOk,
  type RowState, swipeAction,
} from './delete-logic';
import { useDeleteRecord, useDeleteStates } from './hooks';

export type Notice = (message: string, tone: 'ok' | 'error') => void;

/**
 * Swipe-to-delete on a card's Inventory rows (DEL-REC, DEL-BS, DEL-WASH, DEL-ROLL, DEL-SS, DEL-PIPE, DEL-OPEN; FR-DEL-002–004):
 * with the card's Delete key a row swipes left to a red Delete bin (confirm with a reason) or a grey In use bin (what
 * uses it). One row open at a time. Without the key nothing swipes. `watch`: the list's data, so the states reload with it.
 */
export function useInventoryDelete(card: DeleteCard, onNotice: Notice, watch?: unknown) {
  const { t } = useText();
  const { can } = useAccess();
  const allowed = can(DELETE_KEY[card]);
  const states = useDeleteStates(card, allowed);
  const remove = useDeleteRecord();
  const [openId, setOpenId] = useState<string | null>(null);
  const [target, setTarget] = useState<RowState | null>(null);
  const [inUse, setInUse] = useState<{ label: string; use: InUse } | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  // The list changed (a save, a pull to refresh): what can be deleted may have changed too.
  const first = useRef(true);
  const refetch = states.refetch;
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (allowed) void refetch();
  }, [watch, allowed, refetch]);

  const ask = (state: RowState) => { setReason(''); setError(null); setTarget(state); };
  const confirm = target ? confirmText(card, target, t) : null;
  const submit = () => {
    if (!target || remove.isPending || !reasonOk(reason)) return;
    remove.mutate({ card, id: target.id, reason }, {
      onSuccess: () => { setTarget(null); onNotice(deletedNotice(target.label, t, card), 'ok'); },
      onError: (failure) => {
        const use = inUseFromError(failure);
        if (use) { setTarget(null); setInUse({ label: target.label, use }); void refetch(); return; }
        if (isGone(failure)) { setTarget(null); onNotice(t('del.gone'), 'error'); void refetch(); return; }
        setError(errorText(failure) || t('del.offline'));
      },
    });
  };

  const dialog = (
    <Portal>
      <Dialog visible={target !== null} onDismiss={remove.isPending ? undefined : () => setTarget(null)}>
        <Dialog.Title>{confirm?.title ?? ''}</Dialog.Title>
        <Dialog.Content style={s.body}>
          <Text style={s.text}>{confirm?.body ?? ''}</Text>
          <TextInput mode="outlined" label={t('del.reason')} value={reason} onChangeText={setReason} maxLength={200}
            autoFocus disabled={remove.isPending} accessibilityLabel={t('del.reason')} />
          <Text style={s.warn}>{t('del.undo')}</Text>
          {error ? <HelperText type="error" visible>{error}</HelperText> : null}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={() => setTarget(null)} disabled={remove.isPending}>{t('del.keep')}</Button>
          <Button onPress={submit} loading={remove.isPending} disabled={remove.isPending || !reasonOk(reason)} textColor={c.err}>
            {confirm?.action ?? t('del.action')}
          </Button>
        </Dialog.Actions>
      </Dialog>
      <Dialog visible={inUse !== null} onDismiss={() => setInUse(null)}>
        <Dialog.Title>{inUse ? inUseTitle(inUse.label, t) : ''}</Dialog.Title>
        <Dialog.Content><Text style={s.text}>{inUse ? inUseText(inUse.use, t) : ''}</Text></Dialog.Content>
        <Dialog.Actions><Button onPress={() => setInUse(null)}>{t('del.close')}</Button></Dialog.Actions>
      </Dialog>
    </Portal>
  );

  const open = (id: string) => {
    const state = states.data?.get(id);
    if (!state) return;
    if (state.canDelete) ask(state);
    else if (state.use) setInUse({ label: state.label, use: state.use });
  };

  return {
    allowed,
    /** Whether the row's state has loaded (a Delete button waits for it). */
    ready: (id: string) => states.data?.has(id) === true,
    /** The row's state; undefined without the key, before it loaded or before the migration. */
    state: (id: string): RowState | undefined => (allowed ? states.data?.get(id) : undefined),
    /** A Delete button on a record's own screen: the same confirm, or what uses it. */
    ask: open,
    /** Props for SwipeRow (src/features/access/ui). */
    swipe: (id: string) => {
      const state = states.data?.get(id);
      return {
        open: openId === id,
        onOpenChange: (next: boolean) => setOpenId(next ? id : null),
        action: swipeAction(state, allowed, t),
        onAction: () => { setOpenId(null); open(id); },
      };
    },
    /** A tap on a row while one is open only closes it; true when it did. */
    closeOpen: () => { if (openId === null) return false; setOpenId(null); return true; },
    dialog: dialog as ReactNode,
  };
}

/**
 * A record's own Delete on its Edit screen (Molds, Gauges, Machines, Customers; DEL-CUST, FR-DEL-007, 009): red outlined
 * "Delete {label}" opens the confirm with a reason; when in use it is greyed with why under it. Nothing without the key.
 */
export function DeleteSection({ card, id, label, onDeleted }: {
  card: DeleteCard; id: string; label: string; onDeleted: (notice: string) => void;
}) {
  const { t } = useText();
  const del = useInventoryDelete(card, onDeleted);
  const state = del.state(id);
  if (!state) return null;
  return (
    <View style={s.section}>
      <Button mode="outlined" icon="trash-can-outline" disabled={!state.canDelete} textColor={state.canDelete ? c.err : undefined}
        style={[s.button, state.canDelete ? s.danger : null]} contentStyle={s.buttonContent} onPress={() => del.ask(id)}>
        {state.canDelete ? t('delete.button', { label }) : t('del.action')}
      </Button>
      {state.use ? <HelperText type="info" visible>{inUseText(state.use, t)}</HelperText> : null}
      {del.dialog}
    </View>
  );
}

/** The clock icon at the top right of a process screen (DEL-ACTIVITY): opens that process's Activity. */
export function ActivityAction({ card }: { card: DeleteCard }) {
  const router = useRouter();
  const { t } = useText();
  return <Appbar.Action icon="history" accessibilityLabel={t('del.activity')} onPress={() => router.push({ pathname: '/activity', params: { card } })} />;
}

const s = StyleSheet.create({
  body: { gap: 12 },
  text: { color: c.body, fontSize: 15, lineHeight: 22 },
  warn: { color: c.err, fontSize: 13.5 },
  section: { marginTop: 8 },
  button: { borderRadius: 13 },
  danger: { borderColor: c.err },
  buttonContent: { minHeight: 48 },
});
