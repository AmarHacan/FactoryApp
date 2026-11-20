import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Modal, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFinishReceiving, useReceivingHistory, useReceivingRegister } from '@/src/features/receiving/hooks/use-receiving-drafts';
import type { ReceivingCoilStatus, ReceivingRegisterEntry } from '@/src/features/receiving/models/receiving-draft';
import { receivingColors as c, receivingStatusDisplay } from '@/src/features/receiving/receiving-colors';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { formatDateTime, formatDecimal, formatLongDate, formatShortDate, kgToTonnes } from '@/src/features/receiving/services/receiving-format';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';

type Filter = 'all' | Exclude<ReceivingCoilStatus, 'unposted'>;
const filters: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'available', label: 'Available' },
  { key: 'reserved', label: 'In slitting' }, { key: 'consumed', label: 'Used up' },
];
const mono = Platform.select({ android: 'monospace', ios: 'Menlo' });

export default function ReceivingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ savedId?: string; savedCoil?: string; notice?: 'saved' | 'unposted' }>();
  const service = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const register = useReceivingRegister(service);
  const finish = useFinishReceiving(service);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<ReceivingRegisterEntry | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  // A save from the receive-coil screen arrives as params: show the toast and highlight the row for ~3 s (section 4.4).
  useEffect(() => {
    if (!params.savedId || !params.notice) return;
    setHighlightId(params.savedId);
    setFilter('all');
    setSearch('');
    setToast(params.notice === 'saved'
      ? { message: `${params.savedCoil} saved. It's ready for Big Slitting.`, tone: 'success' }
      : { message: `${params.savedCoil} was saved but isn't ready for Big Slitting yet. Open it and tap Finish.`, tone: 'error' });
    router.setParams({ savedId: undefined, savedCoil: undefined, notice: undefined });
  }, [params.notice, params.savedCoil, params.savedId, router]);
  // Separate effect: clearing the params above must not cancel the highlight timer.
  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => setHighlightId(null), 3000);
    return () => clearTimeout(timer);
  }, [highlightId]);

  const entries = useMemo(() => register.data ?? [], [register.data]);
  const counts = useMemo(() => {
    const result: Record<Filter, number> = { all: entries.length, available: 0, reserved: 0, consumed: 0 };
    for (const entry of entries) if (entry.status !== 'unposted') result[entry.status] += 1;
    return result;
  }, [entries]);
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return entries.filter((entry) => (filter === 'all' || entry.status === filter) && (!term || entry.coilId.toLowerCase().includes(term)));
  }, [entries, filter, search]);

  const header = (
    <View style={s.headerBlock}>
      <Button mode="contained" icon="plus" onPress={() => router.push('/receive-coil')} contentStyle={s.primaryBtn} labelStyle={s.btnLabel} style={s.btnShape}>
        Receive new coil
      </Button>
      <Searchbar placeholder="Search coil ID" value={search} onChangeText={setSearch} style={s.search} inputStyle={s.searchInput} autoCapitalize="characters" />
      <View style={s.countBar} accessibilityRole="tablist" accessibilityLabel="Filter by status">
        {filters.map(({ key, label }, index) => {
          const on = filter === key;
          return (
            <Pressable key={key} onPress={() => setFilter(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              accessibilityLabel={`${label}, ${register.isLoading ? 'loading' : counts[key]}`}
              style={[s.count, index > 0 ? s.countDivider : null, on ? s.countOn : null]}>
              <Text style={[s.countNum, on ? s.onTonal : null]}>{register.isLoading ? '–' : counts[key]}</Text>
              <Text style={[s.countLabel, on ? s.onTonal : null]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={[s.tableTop, s.grid, s.th]}>
        <Text style={[s.thText, s.colMain]}>Coil ID · status</Text>
        <Text style={[s.thText, s.colSize]}>T × W mm</Text>
        <Text style={[s.thText, s.colKg]}>kg</Text>
        <View style={s.colChev} />
      </View>
    </View>
  );

  const emptyState = register.isLoading ? (
    <View style={s.tableBody}>{[0, 1, 2, 3, 4].map((i) => <View key={i} style={[s.grid, s.row]}><View style={s.placeholder} /></View>)}</View>
  ) : register.isError ? (
    <View style={[s.tableBody, s.message]}>
      <Text style={s.messageText}>Couldn&apos;t load coils. Check your connection.</Text>
      <Button mode="outlined" onPress={() => void register.refetch()}>Retry</Button>
    </View>
  ) : (
    <View style={[s.tableBody, s.message]}>
      <Text style={s.messageText}>{entries.length === 0
        ? 'No coils received yet. Tap Receive new coil to add the first one.'
        : 'No coils match. Clear the search or pick another filter.'}</Text>
    </View>
  );

  return (
    <View style={s.screen}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={() => router.navigate('/dashboard')} />
        <Appbar.Content title="Receiving" titleStyle={s.title} />
      </Appbar.Header>
      <FlatList
        data={shown}
        keyExtractor={(entry) => entry.id}
        ListHeaderComponent={header}
        ListEmptyComponent={emptyState}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshing={register.isRefetching}
        onRefresh={() => void register.refetch()}
        renderItem={({ item, index }) => (
          <RegisterRow entry={item} highlighted={item.id === highlightId} last={index === shown.length - 1} onPress={() => setSelected(item)} />
        )}
      />
      <Portal>
        <HistorySheet service={service} entry={selected} onClose={() => setSelected(null)}
          finishing={finish.isPending}
          onFinish={(entry) => finish.mutate(entry.id, {
            onSuccess: () => { setSelected(null); setToast({ message: `${entry.coilId} is ready for Big Slitting.`, tone: 'success' }); },
            onError: () => setToast({ message: "Couldn't finish. Check your connection and try again.", tone: 'error' }),
          })} />
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000}
          style={toast?.tone === 'error' ? s.toastError : s.toastOk} wrapperStyle={{ bottom: insets.bottom + 8 }}>
          {toast?.message ?? ''}
        </Snackbar>
      </Portal>
    </View>
  );
}

function RegisterRow({ entry, highlighted, last, onPress }: { entry: ReceivingRegisterEntry; highlighted: boolean; last: boolean; onPress: () => void }) {
  const status = receivingStatusDisplay[entry.status];
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={`${entry.coilId}, ${status.label}, ${formatShortDate(entry.entryDate)}, ${formatDecimal(entry.thicknessMm)} by ${formatDecimal(entry.widthMm, false)} millimetres, ${formatDecimal(entry.weightKg)} kilograms`}
      accessibilityHint="Opens the coil history"
      style={({ pressed }) => [s.grid, s.row, s.rowBg, last ? s.rowLast : null, highlighted ? s.rowNew : null, pressed ? s.rowPressed : null]}>
      <View style={s.colMain}>
        <Text style={s.id} numberOfLines={1}>{entry.coilId}</Text>
        <View style={s.sub}>
          <View style={[s.dot, { backgroundColor: status.dot }]} />
          <Text style={s.subText} numberOfLines={1}>{status.label} · {formatShortDate(entry.entryDate)}</Text>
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
  if (!entry) return null;
  const status = receivingStatusDisplay[entry.status];
  const created = history.data?.audit.find((event) => event.action === 'created');
  const tonnes = kgToTonnes(entry.weightKg);
  const details: [string, string][] = [
    ['Thickness', `${formatDecimal(entry.thicknessMm)} mm`], ['Width', `${formatDecimal(entry.widthMm, false)} mm`],
    ['Weight', `${formatDecimal(entry.weightKg)} kg${tonnes ? ` (${tonnes} t)` : ''}`], ['Entry date', formatLongDate(entry.entryDate)],
    ...([['Source', entry.source], ['Bilty no.', entry.biltyNumber], ['Certificate', entry.certificationReference]] as [string, string | null][])
      .filter((pair): pair is [string, string] => Boolean(pair[1])),
  ];
  return (
    <Modal visible onDismiss={onClose} contentContainerStyle={s.sheet}>
      <View style={s.sheetHead}>
        <View style={s.flex}>
          <Text style={[s.id, s.sheetId]} selectable>{entry.coilId}</Text>
          <View style={s.sub}><View style={[s.dot, { backgroundColor: status.dot }]} /><Text style={s.subText}>{status.label}</Text></View>
        </View>
        <Button onPress={onClose} accessibilityLabel="Close history">Close</Button>
      </View>
      {details.map(([label, value]) => (
        <View key={label} style={s.detail}><Text style={s.dt}>{label}</Text><Text style={s.dd}>{value}</Text></View>
      ))}
      <Text style={s.sheetSection}>History</Text>
      {history.isLoading ? <ActivityIndicator style={s.sheetLoading} /> : history.isError ? (
        <View style={s.sheetRow}>
          <Text style={s.messageText}>Couldn&apos;t load history. Check your connection.</Text>
          <Button compact onPress={() => void history.refetch()}>Retry</Button>
        </View>
      ) : (
        <View style={s.timeline}>
          <Text style={s.event}>Saved by {created?.actorName || created?.actorEmail || 'a signed-in user'} · {formatDateTime(created?.occurredAt ?? entry.createdAt)}</Text>
          <Text style={s.event}>{history.data?.receipt
            ? `Received into stock · ${formatDateTime(history.data.receipt.occurredAt)}`
            : 'Not yet received into stock.'}</Text>
        </View>
      )}
      {entry.status === 'unposted' ? (
        <View style={s.finishBox}>
          <Text style={s.noteText}>This coil was saved but isn&apos;t available for Big Slitting yet.</Text>
          <Button mode="contained" icon="check" loading={finishing} disabled={finishing} onPress={() => onFinish(entry)} style={s.btnShape}>Finish</Button>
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
  countBar: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', overflow: 'hidden' },
  count: { alignItems: 'center', flex: 1, justifyContent: 'center', minHeight: 48, paddingHorizontal: 2, paddingVertical: 4 },
  countDivider: { borderLeftColor: c.soft, borderLeftWidth: 1 },
  countOn: { backgroundColor: c.tonal },
  countNum: { color: c.fg, fontSize: 16, fontVariant: ['tabular-nums'], fontWeight: '700' },
  countLabel: { color: c.muted, fontSize: 11, textAlign: 'center' },
  onTonal: { color: c.onTonal },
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
