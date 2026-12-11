import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Modal, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEditedCoils, useFinishReceiving, useReceivingHistory, useReceivingRegister } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { receivingAvailable } from '@/src/features/home/process-counts';
import type { ReceivingRegisterEntry } from '@/src/features/receiving/models/receiving-draft';
import { receivingColors as c, receivingStatusDisplay } from '@/src/features/receiving/receiving-colors';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { formatDateTime, formatDecimal, formatLongDate, formatShortDate, kgToTonnes } from '@/src/features/receiving/services/receiving-format';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';
import { CountBar } from '@/src/features/slitting/ui';
import { OpeningTag } from '@/src/features/opening/ui';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { useProcessTabs } from '@/src/features/access/hooks';
import { SwipeRow } from '@/src/features/access/ui';
import { ActivityAction, useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { useTabSwipe } from '@/src/lib/use-tab-swipe';
import { useText } from '@/src/i18n/language';
import { around } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Receiving V2 (docs/25 section 12): two tabs.
 * - Available (default, FR-REC-016): only coils whose parent coil is `available` (not in slitting, not used up). With
 *   Receiving's Delete tick a coil swipes left to delete it (docs/44 D1, DEL-REC); the clock icon opens Activity.
 * - History (FR-REC-016/017): every coil with its status. An entry whose posting failed (Not finished) is here.
 * Operators without History access (FR-REC-024) see only Available, with a count line instead of the tabs.
 */
type Tab = 'available' | 'history';
const TABS: readonly Tab[] = ['available', 'history'];
const mono = Platform.select({ android: 'monospace', ios: 'Menlo' });

/** FR-USR-017: opens with any receiving view; each tab needs its own view. */
export default function ReceivingRoute() {
  return <RequireAccess process="receiving"><ReceivingScreen /></RequireAccess>;
}

function ReceivingScreen() {
  const router = useRouter();
  const { t } = useText();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ savedId?: string; savedCoil?: string; notice?: 'saved' | 'unposted' }>();
  const service = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const register = useReceivingRegister(service);
  const finish = useFinishReceiving(service);
  const edited = useEditedCoils();

  const [search, setSearch] = useState('');
  const [tabChoice, setTab] = useState<Tab>('available');
  const { tab, allowed } = useProcessTabs('receiving', tabChoice, TABS);
  const swipe = useTabSwipe(TABS.filter(allowed), tab, setTab);
  // FR-REC-024: without the History view the tab bar becomes a single count line.
  const showHistory = allowed('history');
  const [selected, setSelected] = useState<ReceivingRegisterEntry | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);
  const del = useInventoryDelete('receiving', (message, tone) => setToast({ message, tone: tone === 'ok' ? 'success' : 'error' }), register.data);

  // A save from the receive-coil screen arrives as params: show the toast and highlight the row for ~3 s (section 4.4).
  useEffect(() => {
    if (!params.savedId || !params.notice) return;
    setHighlightId(params.savedId);
    // A finished coil is Available; one that isn't finished yet is only in History.
    setTab(params.notice === 'saved' ? 'available' : 'history');
    setSearch('');
    setToast(params.notice === 'saved'
      ? { message: t('receiving.toast.saved', { coil: params.savedCoil ?? '' }), tone: 'success' }
      : { message: t('receiving.toast.unposted', { coil: params.savedCoil ?? '' }), tone: 'error' });
    router.setParams({ savedId: undefined, savedCoil: undefined, notice: undefined });
  }, [params.notice, params.savedCoil, params.savedId, router, t]);
  // Separate effect: clearing the params above must not cancel the highlight timer.
  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => setHighlightId(null), 3000);
    return () => clearTimeout(timer);
  }, [highlightId]);

  const entries = useMemo(() => register.data ?? [], [register.data]);
  // Counts are register totals and don't change with the search text (FR-REC-017).
  const availableCount = useMemo(() => receivingAvailable(entries).length, [entries]);
  // The count is bold inside the line, wherever the language puts it.
  const [countBefore, countAfter] = around(t(availableCount === 1 ? 'receiving.countAvailable.one' : 'receiving.countAvailable.other'), 'n');
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return entries.filter((entry) => (tab === 'history' || entry.status === 'available') && (!term || entry.coilId.toLowerCase().includes(term)));
  }, [entries, tab, search]);

  const header = (
    <View style={s.headerBlock}>
      <Operation op="receiving.receive_coil">
        <Button mode="contained" icon="plus" onPress={() => router.push('/receive-coil')} contentStyle={s.primaryBtn} labelStyle={s.btnLabel} style={s.btnShape}>
          {t('receiving.receiveNew')}
        </Button>
      </Operation>
      <Searchbar placeholder={t('receiving.search')} value={search} onChangeText={setSearch} style={s.search} inputStyle={s.searchInput} autoCapitalize="characters" />
      {showHistory ? (
        <CountBar<Tab> loading={register.isLoading} selected={tab} onSelect={setTab} items={[
          { key: 'available', label: t('common.available'), count: availableCount },
          { key: 'history', label: t('common.history'), count: entries.length },
        ]} show={allowed} />
      ) : (
        <View style={s.countLine}>
          <Text style={s.countLineText}>{countBefore}<Text style={s.countLineNum}>{register.isLoading ? '–' : availableCount}</Text>{countAfter}</Text>
          <Text style={s.subText}>{t('receiving.newestFirst')}</Text>
        </View>
      )}
      <View style={[s.tableTop, s.grid, s.th]}>
        <Text style={[s.thText, s.colMain]}>{t('receiving.col.coil')}</Text>
        <Text style={[s.thText, s.colSize]}>{t('common.col.twmm')}</Text>
        <Text style={[s.thText, s.colKg]}>{t('common.col.kg')}</Text>
        <View style={s.colChev} />
      </View>
    </View>
  );

  const emptyState = register.isLoading ? (
    <View style={s.tableBody}>{[0, 1, 2, 3, 4].map((i) => <View key={i} style={[s.grid, s.row]}><View style={s.placeholder} /></View>)}</View>
  ) : register.isError ? (
    <View style={[s.tableBody, s.message]}>
      <Text style={s.messageText}>{t('common.loadCoilsFailed')}</Text>
      <Button mode="outlined" onPress={() => void register.refetch()}>{t('common.retry')}</Button>
    </View>
  ) : (
    <View style={[s.tableBody, s.message]}>
      <Text style={s.messageText}>{entries.length === 0
        ? t('receiving.empty.none')
        : search.trim() ? t('receiving.empty.noMatch')
        : t('receiving.empty.noneWaiting')}</Text>
    </View>
  );

  return (
    <View style={s.screen} {...swipe}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('receiving.title')} titleStyle={s.title} />
        <ActivityAction card="receiving" />
      </Appbar.Header>
      <FlatList
        data={shown}
        keyExtractor={(entry) => entry.id}
        ListHeaderComponent={header}
        ListEmptyComponent={emptyState}
        ListFooterComponent={showHistory && tab === 'available' && shown.length > 0
          ? <Text style={s.hint}>{t('receiving.hint.history')}</Text> : null}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshing={register.isRefetching}
        onRefresh={() => void register.refetch()}
        onScrollBeginDrag={del.closeOpen}
        renderItem={({ item, index }) => {
          // REC-001: a received coil opens its own screen (FR-REC-026); opening and unfinished entries keep the sheet.
          const open = () => {
            if (del.closeOpen()) return;
            if (item.parentCoilId && !item.isOpening) router.push({ pathname: '/receiving-coil', params: { id: item.id } });
            else setSelected(item);
          };
          const row = <RegisterRow entry={item} compact={tab === 'available'} highlighted={item.id === highlightId} last={index === shown.length - 1}
            edited={tab === 'history' && Boolean(item.parentCoilId && edited.data?.has(item.parentCoilId))} onPress={open} />;
          // Delete only from Available (its inventory, DEL-REC).
          return tab === 'available' && item.parentCoilId ? <SwipeRow {...del.swipe(item.parentCoilId)}>{row}</SwipeRow> : row;
        }}
      />
      {del.dialog}
      <Portal>
        <HistorySheet service={service} entry={selected} onClose={() => setSelected(null)}
          finishing={finish.isPending}
          onFinish={(entry) => finish.mutate(entry.id, {
            onSuccess: () => { setSelected(null); setToast({ message: t('receiving.toast.finished', { coil: entry.coilId }), tone: 'success' }); },
            onError: () => setToast({ message: t('receiving.toast.finishFailed'), tone: 'error' }),
          })} />
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000}
          style={toast?.tone === 'error' ? s.toastError : s.toastOk} wrapperStyle={{ bottom: insets.bottom + 8 }}>
          {toast?.message ?? ''}
        </Snackbar>
      </Portal>
    </View>
  );
}

function RegisterRow({ entry, compact, highlighted, last, edited, onPress }: {
  entry: ReceivingRegisterEntry; compact: boolean; highlighted: boolean; last: boolean; edited: boolean; onPress: () => void;
}) {
  const { t, language } = useText();
  const status = receivingStatusDisplay[entry.status];
  const date = formatShortDate(entry.entryDate, language);
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={t('receiving.row.label', {
        coil: entry.coilId, status: t(status.label), opening: entry.isOpening ? t('receiving.row.openingLabel') : '', date,
        thickness: formatDecimal(entry.thicknessMm), width: formatDecimal(entry.widthMm, false), kg: formatDecimal(entry.weightKg),
      })}
      accessibilityHint={t('receiving.row.hint')}
      style={({ pressed }) => [s.grid, s.row, s.rowBg, last ? s.rowLast : null, highlighted ? s.rowNew : null, pressed ? s.rowPressed : null]}>
      <View style={s.colMain}>
        <Text style={s.id} numberOfLines={1}>{entry.coilId}</Text>
        <View style={s.sub}>
          {/* FR-REC-030: an edited coil's History row. */}
          {edited ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
          <View style={[s.dot, { backgroundColor: status.dot }]} />
          {/* Available rows are all Available, so they say only when the coil was received (FR-REC-016). */}
          {/* Opening stock (FR-OPN-011): the grey tag stands where the received date would be. */}
          {entry.isOpening && compact ? <OpeningTag />
            : <Text style={s.subText} numberOfLines={1}>{compact ? t('receiving.row.received', { date }) : `${t(status.label)} · ${date}`}</Text>}
          {entry.isOpening && !compact ? <OpeningTag /> : null}
        </View>
      </View>
      <Text style={[s.nv, s.colSize]} numberOfLines={1}>{formatDecimal(entry.thicknessMm)} × {formatDecimal(entry.widthMm, false)}</Text>
      <Text style={[s.nv, s.nvBold, s.colKg]} numberOfLines={1}>{formatDecimal(entry.weightKg)}</Text>
      <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} style={s.colChev} />
    </Pressable>
  );
}

function HistorySheet({ service, entry, onClose, onFinish, finishing }: {
  service: ReceivingService; entry: ReceivingRegisterEntry | null; onClose: () => void;
  onFinish: (entry: ReceivingRegisterEntry) => void; finishing: boolean;
}) {
  const history = useReceivingHistory(service, entry);
  const { t, language } = useText();
  if (!entry) return null;
  const status = receivingStatusDisplay[entry.status];
  const created = history.data?.audit.find((event) => event.action === 'created');
  const tonnes = kgToTonnes(entry.weightKg);
  const details: [string, string][] = [
    [t('receiving.field.thickness'), `${formatDecimal(entry.thicknessMm)} mm`], [t('receiving.field.width'), `${formatDecimal(entry.widthMm, false)} mm`],
    [t('receiving.field.weight'), `${formatDecimal(entry.weightKg)} kg${tonnes ? ` (${tonnes} t)` : ''}`],
    [t('receiving.field.entryDate'), formatLongDate(entry.entryDate, language)],
    ...([[t('receiving.ref.source'), entry.source], [t('receiving.ref.biltyShort'), entry.biltyNumber],
      [t('receiving.ref.certificateShort'), entry.certificationReference]] as [string, string | null][])
      .filter((pair): pair is [string, string] => Boolean(pair[1])),
  ];
  return (
    <Modal visible onDismiss={onClose} contentContainerStyle={s.sheet}>
      <View style={s.sheetHead}>
        <View style={s.flex}>
          <Text style={[s.id, s.sheetId]} selectable>{entry.coilId}</Text>
          <View style={s.sub}><View style={[s.dot, { backgroundColor: status.dot }]} /><Text style={s.subText}>{t(status.label)}</Text></View>
        </View>
        <Button onPress={onClose} accessibilityLabel={t('receiving.closeHistory')}>{t('common.close')}</Button>
      </View>
      {details.map(([label, value]) => (
        <View key={label} style={s.detail}><Text style={s.dt}>{label}</Text><Text style={s.dd}>{value}</Text></View>
      ))}
      <Text style={s.sheetSection}>{t('common.history')}</Text>
      {history.isLoading ? <ActivityIndicator style={s.sheetLoading} /> : history.isError ? (
        <View style={s.sheetRow}>
          <Text style={s.messageText}>{t('receiving.historyFailed')}</Text>
          <Button compact onPress={() => void history.refetch()}>{t('common.retry')}</Button>
        </View>
      ) : (
        <View style={s.timeline}>
          <Text style={s.event}>{t('receiving.savedBy', {
            name: created?.actorName || created?.actorEmail || t('receiving.savedByUnknown'),
            time: formatDateTime(created?.occurredAt ?? entry.createdAt, language),
          })}</Text>
          <Text style={s.event}>{history.data?.receipt
            ? t('receiving.receivedIntoStock', { time: formatDateTime(history.data.receipt.occurredAt, language) })
            : t('receiving.notReceived')}</Text>
        </View>
      )}
      {entry.status === 'unposted' ? (
        <View style={s.finishBox}>
          <Text style={s.noteText}>{t('receiving.unpostedNote')}</Text>
          <Button mode="contained" icon="check" loading={finishing} disabled={finishing} onPress={() => onFinish(entry)} style={s.btnShape}>{t('receiving.finish')}</Button>
        </View>
      ) : null}
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.screen },
  flex: { flex: 1 },
  appbar: { backgroundColor: c.surface, borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 20, fontWeight: '700' },
  content: { padding: 14, paddingBottom: 32 },
  headerBlock: { gap: 10 },
  btnShape: { borderRadius: 13 },
  primaryBtn: { minHeight: 48 },
  btnLabel: { fontSize: 15, fontWeight: '600' },
  search: { backgroundColor: c.surface, borderColor: c.line, borderWidth: 1, elevation: 0, height: 44 },
  searchInput: { fontSize: 14, minHeight: 0 },
  countLine: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  countLineText: { color: c.body, fontSize: 14 },
  countLineNum: { color: c.fg, fontWeight: '700' },
  hint: { color: c.muted, fontSize: 12.5, marginTop: 10, textAlign: 'center' },
  grid: { alignItems: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 10 },
  colMain: { flex: 1, minWidth: 0 },
  colSize: { textAlign: 'right', width: 84 },
  colKg: { textAlign: 'right', width: 56 },
  colChev: { width: 16 },
  tableTop: { borderTopLeftRadius: 12, borderTopRightRadius: 12, marginTop: 2 },
  th: { backgroundColor: c.screen, borderBottomColor: c.soft, borderColor: c.line, borderWidth: 1, height: 30 },
  thText: { color: c.muted, fontSize: 10.5, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase' },
  tableBody: { backgroundColor: c.surface, borderBottomLeftRadius: 12, borderBottomRightRadius: 12, borderColor: c.line, borderTopWidth: 0, borderWidth: 1 },
  row: { borderBottomColor: c.soft, borderBottomWidth: 1, minHeight: 52, paddingVertical: 6 },
  rowBg: { backgroundColor: c.surface, borderLeftColor: c.line, borderLeftWidth: 1, borderRightColor: c.line, borderRightWidth: 1 },
  rowLast: { borderBottomColor: c.line, borderBottomLeftRadius: 12, borderBottomRightRadius: 12 },
  rowNew: { backgroundColor: c.newBg },
  rowPressed: { backgroundColor: c.screen },
  id: { color: c.fg, fontFamily: mono, fontSize: 13, fontWeight: '600' },
  sub: { alignItems: 'center', flexDirection: 'row', gap: 5, marginTop: 2 },
  subText: { color: c.muted, fontSize: 12 },
  dot: { borderRadius: 4, height: 8, width: 8 },
  editedTag: { backgroundColor: c.warnBg, borderRadius: 4, color: c.warnFg, fontSize: 10.5, fontWeight: '600', overflow: 'hidden', paddingHorizontal: 5 },
  nv: { color: c.body, fontSize: 13, fontVariant: ['tabular-nums'] },
  nvBold: { color: c.fg, fontWeight: '700' },
  placeholder: { backgroundColor: c.soft, borderRadius: 6, flex: 1, height: 24 },
  message: { alignItems: 'center', gap: 10, padding: 20 },
  messageText: { color: c.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  toastOk: { backgroundColor: c.ok },
  toastError: { backgroundColor: '#B3261E' },
  sheet: { backgroundColor: c.surface, borderRadius: 16, gap: 2, margin: 16, padding: 16 },
  sheetHead: { alignItems: 'center', flexDirection: 'row', marginBottom: 8 },
  sheetId: { fontSize: 16 },
  detail: { borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  dt: { color: c.muted, fontSize: 14 },
  dd: { color: c.fg, flexShrink: 1, fontSize: 14, fontWeight: '500', marginLeft: 12, textAlign: 'right' },
  sheetSection: { color: c.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, marginTop: 12, textTransform: 'uppercase' },
  sheetLoading: { marginVertical: 12 },
  sheetRow: { alignItems: 'center', gap: 6, paddingVertical: 8 },
  timeline: { gap: 6, paddingVertical: 8 },
  event: { color: c.body, fontSize: 14, lineHeight: 20 },
  finishBox: { backgroundColor: c.warnBg, borderRadius: 10, gap: 10, marginTop: 8, padding: 12 },
  noteText: { color: c.warnFg, fontSize: 13, lineHeight: 18 },
});
