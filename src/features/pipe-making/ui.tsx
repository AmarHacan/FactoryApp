import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Menu, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useAccess } from '@/src/features/access/hooks';
import { ConfirmDialog } from '@/src/features/access/ui';
import { OpeningTag } from '@/src/features/opening/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { uuid } from '@/src/lib/uuid';
import { AddBundleDialog } from './bundle-dialog';
import { usePresenceDetail } from '../presence/hooks';
import { useLoadStrip, useMyMachines, useReadyStrips, useRemoveStrip, useStartRun, useUnloadStrip } from './hooks';
import {
  bundleRow, canShowStart, canShowUnload, cardLoadLine, leftLine, loadedNotice, machineState, matchesStrip, NO_MACHINE_BODY, NO_MACHINE_TITLE,
  noMoldLine, noReadyLine, readyFor, readyHeader, readyRow, setupLine, startedNotice, statusLabel, stillLoadedLines, stripLine, todayLine,
  unloadBody, unloadedNotice, unloadStrips, unloadTitle, waitingStrips, bundleWhen, type Bundle, type MachineDay, type People, type ReadyStrip,
  type RunStrip, type WaitingStrip,
} from './pipe-logic';

type Toast = { text: string; error?: boolean; undo?: () => void };
const failure = (error: unknown) => errorText(error) || SAVE_CONNECTION_ERROR;

/** Loading, failed or empty states shared by My machines and the machine screen. */
function Message({ title, body, onRetry }: { title?: string; body: string; onRetry?: () => void }) {
  const { t } = useText();
  return (
    <View style={f.message}>
      {title ? <Text style={s.messageTitle}>{title}</Text> : null}
      <Text style={f.messageText}>{body}</Text>
      {onRetry ? <Button mode="outlined" onPress={onRetry}>{t('common.retry')}</Button> : null}
    </View>
  );
}

function useMachineData() {
  const machines = useMyMachines();
  const ready = useReadyStrips();
  const refetch = () => { void machines.refetch(); void ready.refetch(); };
  return { machines, ready, refetch };
}

/** Free (tonal), Loaded waiting / Running (blue), Since yesterday (amber). */
export function StatusTag({ day }: { day: MachineDay }) {
  const { t } = useText();
  const status = statusLabel(day, new Date(), t);
  const state = machineState(day);
  return <Text style={[s.tag, status.amber ? s.tagAmber : state === 'free' ? s.tagFree : s.tagBusy]}>{status.text}</Text>;
}

/**
 * My machines (FR-PIP-016c, 024; flow step 1): one details-only card per assigned machine (Admin: every active machine,
 * PIP-035); tapping opens it. `header` (the Pipe making tab bar) scrolls with the cards.
 */
export function MyMachines({ onOpen, header }: { onOpen: (machineId: string) => void; header?: ReactNode }) {
  const { machines, ready, refetch } = useMachineData();
  const { t } = useText();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await Promise.all([machines.refetch(), ready.refetch()]); } finally { setRefreshing(false); } };

  if (machines.isError) return <Message body={t('pipe.ui.machinesFailed')} onRetry={refetch} />;
  if (!machines.data) return <View style={f.message}><ActivityIndicator color={c.primary} /></View>;
  return (
    <ScrollView style={f.screen} contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
      {header}
      {machines.data.length === 0 ? <Message title={t(NO_MACHINE_TITLE)} body={t(NO_MACHINE_BODY)} /> : null}
      {machines.data.map((day) => (
        <Pressable key={day.machine.id} onPress={() => onOpen(day.machine.id)} accessibilityRole="button"
          accessibilityLabel={t('pipe.ui.open', { name: day.machine.name, status: statusLabel(day, new Date(), t).text })}
          style={({ pressed }) => [s.card, pressed ? s.pressed : null]}>
          <View style={s.cardTitle}>
            <Text style={s.cardName}>{day.machine.name}</Text>
            <StatusTag day={day} />
            <View style={f.flex} />
            <MaterialCommunityIcons name="chevron-right" size={20} color={c.outline} />
          </View>
          <Text style={s.muted}>{setupLine(day.machine, t)}</Text>
          <Text style={s.body}>{cardLoadLine(day, ready.data ?? [], new Date(), t)}</Text>
          <Text style={s.muted}>{todayLine(day, new Date(), t)}</Text>
        </Pressable>
      ))}
      {machines.data.length > 1 ? <Text style={f.info}>{t('pipe.ui.tapMachine')}</Text> : null}
    </ScrollView>
  );
}

/**
 * The machine screen (FR-PIP-019, 004, 004a, 029, 041; flow steps 2–4, 6, 10, 10a–10d): the card (status, mold and
 * gauge, today, loaded strips with Start and Unload strip, or the running strips and Left in process), search, the
 * ready strips with Load (Undo in the toast) and today's bundles.
 */
export function MachinePanel({ machineId }: { machineId: string }) {
  const { can } = useAccess();
  const { t } = useText();
  const router = useRouter();
  // End & complete and Cancel process come back here with their toast (as Manage machines does).
  const { notice } = useLocalSearchParams<{ notice?: string }>();
  const { machines, ready, refetch } = useMachineData();
  const [adding, setAdding] = useState(false);
  const load = useLoadStrip();
  const start = useStartRun();
  const unload = useUnloadStrip();
  const remove = useRemoveStrip();
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<Toast | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const [confirm, setConfirm] = useState<WaitingStrip | null>(null);
  const [unloadError, setUnloadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // One key per Start attempt: a retry after a lost answer can't start twice.
  const startKey = useRef(uuid());
  useEffect(() => {
    if (!notice) return;
    setToast({ text: notice });
    router.setParams({ notice: undefined });
  }, [notice, router]);

  const day = machines.data?.find((item) => item.machine.id === machineId);
  // USR-010 (FR-USR-024): the heartbeat names the machine ("Pipe making › M2") while My machines shows it.
  usePresenceDetail('pipe-machine', day?.machine.name);
  if (machines.isError) return <Message body={t('pipe.ui.machineFailed')} onRetry={refetch} />;
  if (!machines.data) return <View style={f.message}><ActivityIndicator color={c.primary} /></View>;
  if (!day) return <Message title={t(NO_MACHINE_TITLE)} body={t(NO_MACHINE_BODY)} />;

  const { machine } = day;
  const state = machineState(day);
  const waiting = waitingStrips(day, new Date(), t);
  const unloadable = unloadStrips(day, new Date(), t);
  const running = state === 'running' ? day.run?.strips ?? [] : [];
  const { shown, hidden } = readyFor(machine, ready.data ?? []);
  const listed = search.trim() ? shown.filter((strip) => matchesStrip(strip, search)) : shown;
  const canLoad = can('pipe_making.load_strip') && machine.isActive;

  const onRefresh = async () => { setRefreshing(true); try { await Promise.all([machines.refetch(), ready.refetch()]); } finally { setRefreshing(false); } };

  const onLoad = async (strip: ReadyStrip) => {
    setLoading(strip.id);
    try {
      const result = await load.mutateAsync({ stripId: strip.id, machineId: machine.id, key: uuid() });
      // Undo (FR-PIP-004a): before Start it unloads (no confirm); while running it removes, until the next bundle.
      const undo = () => {
        const call = result.status === 'waiting' ? unload.mutateAsync(strip.id) : remove.mutateAsync(result.runStripId);
        call.then(() => setToast({ text: t('pipe.ui.backInReady', { code: strip.code }) }))
          .catch((error: unknown) => setToast({ text: failure(error), error: true }));
      };
      setToast({ text: loadedNotice(strip.code, machine.name, result.status, result.seq, t), undo });
    } catch (error) {
      setToast({ text: failure(error), error: true });
    } finally {
      setLoading(null);
    }
  };

  const onStart = async () => {
    try {
      const startedAt = await start.mutateAsync({ machineId: machine.id, key: startKey.current });
      startKey.current = uuid();
      setToast({ text: startedNotice(machine.name, startedAt, waiting.map((strip) => strip.code), t) });
    } catch (error) {
      setToast({ text: failure(error), error: true });
    }
  };

  const askUnload = (strip: WaitingStrip) => { setPickOpen(false); setUnloadError(null); setConfirm(strip); };
  const onUnload = async () => {
    if (!confirm) return;
    try {
      await unload.mutateAsync(confirm.stripId);
      setToast({ text: unloadedNotice(machine.name, confirm, t) });
      setConfirm(null);
    } catch (error) {
      setUnloadError(failure(error));
    }
  };

  return (
    <View style={f.screen}>
      <ScrollView style={f.flex} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <View style={s.card}>
          <View style={s.cardTitle}>
            <Text style={s.cardName}>{machine.name}</Text>
            <StatusTag day={day} />
          </View>
          <Text style={s.muted}>{setupLine(machine, t)}</Text>
          <Text style={s.muted}>{todayLine(day, new Date(), t)}</Text>
          {!machine.mold ? <Text style={s.warn}>{noMoldLine(machine.name, t)}</Text> : null}
          {stillLoadedLines(day, new Date(), t).map((line) => <KgLine key={line.text} text={line.text} kg={line.kg} />)}
          {waiting.map((strip) => <KgLine key={strip.stripId} text={strip.text} kg={strip.kg} opening={strip.isOpening} />)}
          <RunLines strips={running} />
          {state === 'running' && can('pipe_making.add_bundle') ? (
            <Button mode="contained" icon="plus" onPress={() => setAdding(true)} style={f.btnShape} contentStyle={f.btn} labelStyle={f.btnLabel}>
              Add bundle
            </Button>
          ) : null}
          {state === 'running' && can('pipe_making.end_complete') ? (
            <Button mode="outlined" onPress={() => router.push({ pathname: '/pipe-complete', params: { id: machine.id, from: 'machine' } })}
              style={f.btnShape} contentStyle={f.btnSecondary}>{t('pipe.ui.endComplete')}</Button>
          ) : null}
          {canShowStart(state, can('pipe_making.start_process')) && machine.isActive ? (
            <Button mode="contained" onPress={() => void onStart()} loading={start.isPending} disabled={start.isPending}
              style={f.btnShape} contentStyle={f.btn} labelStyle={f.btnLabel}>{t('pipe.ui.start')}</Button>
          ) : null}
          {canShowUnload(state, can('pipe_making.load_strip')) && unloadable.length > 0 ? (
            unloadable.length === 1 ? (
              <Button mode="outlined" onPress={() => { const only = unloadable[0]; if (only) askUnload(only); }}
                style={f.btnShape} contentStyle={f.btnSecondary}>{t('pipe.ui.unloadStrip')}</Button>
            ) : (
              <Menu visible={pickOpen} onDismiss={() => setPickOpen(false)} anchor={
                <Button mode="outlined" onPress={() => setPickOpen(true)} style={f.btnShape} contentStyle={f.btnSecondary}>{t('pipe.ui.unloadStrip')}</Button>}>
                {unloadable.map((strip) => <Menu.Item key={strip.stripId} title={`${strip.code} · ${strip.kg}`} onPress={() => askUnload(strip)} />)}
              </Menu>
            )
          ) : null}
        </View>

        {machine.mold ? (
          <>
            <Searchbar placeholder={t('pipe.ui.searchStrip')} value={search} onChangeText={setSearch} autoCapitalize="characters"
              style={f.search} inputStyle={f.searchInput} />
            <Text style={s.listHead}>{readyHeader(machine, shown.length, hidden, t)}</Text>
            {ready.isError ? <Message body={t('pipe.ui.readyFailed')} onRetry={() => void ready.refetch()} /> : null}
            {ready.data && listed.length === 0
              ? <Text style={f.info}>{search.trim() ? t('pipe.ui.noMatch') : noReadyLine(machine.name, t)}</Text> : null}
            {listed.length > 0 ? (
              <View style={f.card}>
                {listed.map((strip, index) => {
                  const row = readyRow(strip, t);
                  return (
                    <View key={strip.id} style={[s.stripRow, index < listed.length - 1 ? s.line : null]}>
                      <View style={f.colMain}>
                        <Text style={f.id}>{strip.code} <Text style={f.small}>{row.sub}</Text></Text>
                        {strip.isOpening ? <OpeningTag /> : null}
                        <Text style={s.muted}>{row.size}</Text>
                      </View>
                      <Text style={f.nv}>{row.kg}</Text>
                      {canLoad ? (
                        <Button mode="contained-tonal" compact onPress={() => void onLoad(strip)} loading={loading === strip.id}
                          disabled={loading !== null} accessibilityLabel={t('pipe.ui.loadLabel', { code: strip.code })}>{t('pipe.ui.load')}</Button>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
          </>
        ) : null}

        <BundleList title={t('pipe.ui.bundlesToday', { n: day.bundlesToday.length })} bundles={day.bundlesToday} />
      </ScrollView>

      {day.run && state === 'running' ? (
        <AddBundleDialog machine={machine} run={day.run} visible={adding} onClose={() => setAdding(false)}
          onSaved={(notice) => { setAdding(false); setToast({ text: notice }); }} />
      ) : null}
      <ConfirmDialog visible={confirm !== null} title={confirm ? unloadTitle(confirm.code, t) : ''} action={t('pipe.ui.unload')}
        body={confirm ? unloadBody(machine.name, confirm, unloadable.length === 1, t) : ''} busy={unload.isPending} error={unloadError}
        onCancel={() => setConfirm(null)} onConfirm={() => void onUnload()} />
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={toast?.undo ? 8000 : 5000}
          style={toast?.error ? f.toastError : f.toastOk}
          action={toast?.undo ? { label: t('pipe.ui.undo'), onPress: toast.undo } : undefined}>{toast?.text ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

/** A running process's strips, one line each, and Left in process (FR-PIP-027). */
export function RunLines({ strips }: { strips: readonly RunStrip[] }) {
  const { t } = useText();
  if (strips.length === 0) return null;
  const left = leftLine(strips, t);
  return (
    <>
      {strips.map((strip) => {
        const line = stripLine(strip);
        return <KgLine key={strip.id} text={line.text} kg={line.usedUp ? t('pipe.ui.usedUp', { left: line.left }) : line.left} opening={strip.isOpening} />;
      })}
      <KgLine text={left.text} kg={left.left} bold />
    </>
  );
}

/** Bundles, newest first: ID, time (with who added it when `people` is given, step 12a), pipes, kg. */
export function BundleList({ title, bundles, people }: { title: string; bundles: readonly Bundle[]; people?: People }) {
  if (bundles.length === 0) return null;
  return (
    <>
      <Text style={s.listHead}>{title}</Text>
      <View style={f.card}>
        {bundles.map((bundle, index) => {
          const row = bundleRow(bundle);
          return (
            <View key={bundle.id} style={[s.stripRow, index < bundles.length - 1 ? s.line : null]}>
              <View style={f.colMain}>
                <Text style={f.id}>{row.code}</Text>
                <Text style={s.muted}>{people ? bundleWhen(bundle, people) : row.time}</Text>
              </View>
              <Text style={f.nv}>{row.pipes}</Text>
              <Text style={[f.nv, s.kgCol]}>{row.kg}</Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

function KgLine({ text, kg, bold, opening }: { text: string; kg: string; bold?: boolean; opening?: boolean }) {
  return (
    <View style={s.kgLine}>
      {opening ? <OpeningTag /> : null}
      <Text style={[s.body, f.flex, bold ? s.bold : null]}>{text}</Text>
      <Text style={[f.nv, bold ? s.bold : null]}>{kg}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 16, paddingBottom: 32 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 6, padding: 12 },
  pressed: { backgroundColor: c.newBg },
  cardTitle: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  cardName: { color: c.fg, fontSize: 17, fontWeight: '700' },
  tag: { borderRadius: 8, fontSize: 12, fontWeight: '600', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2 },
  tagFree: { backgroundColor: c.tonal, color: c.onTonal },
  tagBusy: { backgroundColor: c.newBg, color: c.primary },
  tagAmber: { backgroundColor: c.warnBg, color: c.warnFg },
  muted: { color: c.muted, fontSize: 13 },
  body: { color: c.body, fontSize: 14 },
  bold: { color: c.fg, fontWeight: '700' },
  warn: { color: c.warnFg, fontSize: 14, fontWeight: '600' },
  kgLine: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  listHead: { color: c.muted, fontSize: 12, fontWeight: '600', paddingHorizontal: 2 },
  stripRow: { alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 42, paddingHorizontal: 12, paddingVertical: 4 },
  line: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  kgCol: { minWidth: 56, textAlign: 'right' },
  messageTitle: { color: c.fg, fontSize: 16, fontWeight: '700' },
});

/** The card, title and text styles of the machine card, shared by the On machine detail. */
export const pipeStyles = s;
