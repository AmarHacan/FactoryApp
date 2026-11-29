import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatShortDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { CountBar, flowStyles as f, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';
import { useWashCandidates, useWashingRuns } from '@/src/features/washing/hooks';
import type { WashCandidate, WashingRun, WashingRunCoil } from '@/src/features/washing/models';
import { WashingRepository } from '@/src/features/washing/repository';
import { formatDiff, formatMilli, hhmm, storedToMilli } from '@/src/features/washing/washing-math';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess, useProcessTabs } from '@/src/features/access/hooks';

type Tab = 'ready' | 'in_washing' | 'inventory';
type Item =
  | { kind: 'ready'; key: string; coil: WashCandidate }
  | { kind: 'in_washing'; key: string; run: WashingRun; coil: WashingRunCoil }
  | { kind: 'inventory'; key: string; run: WashingRun; coil: WashingRunCoil };

const isToday = (date: Date) => toIsoDate(date) === toIsoDate(new Date());
/** "10:30" today, "21 Nov 10:30" on an earlier day. */
const sinceText = (date: Date) => (isToday(date) ? hhmm(date) : `${formatShortDate(toIsoDate(date))} ${hhmm(date)}`);
const diffMilliOf = (coil: WashingRunCoil) => storedToMilli(coil.weightAfterKg ?? coil.weightBeforeKg) - storedToMilli(coil.weightBeforeKg);

/**
 * Acid pickling / washing V2 (docs/27): one coil per wash, three tabs counted in coils (FR-WSH-001).
 * - Ready to wash (default, FR-WSH-003, 016): never-washed child coils, newest first; tap to start washing that coil.
 * - In washing (FR-WSH-019): coils in the tank, oldest first; tap to weigh it out.
 * - Inventory (FR-WSH-020): washed coils waiting for Cold rolling, newest wash first. Read-only.
 */
/** FR-USR-017: opens with any washing view; each tab needs its own view. */
export default function WashingRoute() {
  return <RequireAccess process="washing"><WashingScreen /></RequireAccess>;
}

function WashingScreen() {
  const router = useRouter();
  const { can } = useAccess();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: Tab; notice?: string; tone?: 'ok' | 'error' }>();
  const repository = useMemo(() => new WashingRepository(), []);
  const runs = useWashingRuns(repository);
  const candidates = useWashCandidates(repository);
  const [search, setSearch] = useState('');
  const [picked, setTab] = useState<Tab>('ready');
  const { tab, allowed } = useProcessTabs('washing', picked, ['ready', 'in_washing', 'inventory']);
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);

  // A start or save arrives as params: switch to the tab it names and show the toast.
  useEffect(() => {
    if (!params.notice && !params.tab) return;
    if (params.tab) setTab(params.tab);
    if (params.notice) setToast({ message: params.notice, tone: params.tone === 'error' ? 'error' : 'ok' });
    router.setParams({ tab: undefined, notice: undefined, tone: undefined });
  }, [params.notice, params.tab, params.tone, router]);

  const ready = useMemo(() => candidates.data ?? [], [candidates.data]);
  const inTank = useMemo(() => (runs.data ?? [])
    .filter((run) => run.status === 'in_washing')
    .flatMap((run) => run.coils.filter((coil) => coil.outAt === null).map((coil) => ({ run, coil })))
    .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt)), [runs.data]);
  // Washed and not yet used by a later stage (child coil still available). A coil washed twice before the
  // wash-once rule shows its latest wash only.
  const washed = useMemo(() => {
    const latest = new Map<string, { run: WashingRun; coil: WashingRunCoil }>();
    for (const run of runs.data ?? []) {
      for (const coil of run.coils) {
        if (coil.outAt === null || coil.childStatus !== 'available' || coil.rolled) continue;
        const seen = latest.get(coil.childId);
        if (!seen || (seen.coil.outAt ?? '') < coil.outAt) latest.set(coil.childId, { run, coil });
      }
    }
    return [...latest.values()].sort((a, b) => (b.coil.outAt ?? '').localeCompare(a.coil.outAt ?? ''));
  }, [runs.data]);
  const washedKg = useMemo(() => washed.reduce((sum, { coil }) => sum + storedToMilli(coil.weightAfterKg ?? '0'), 0), [washed]);

  const term = search.trim().toLowerCase();
  const matches = (...texts: (string | null)[]) => !term || texts.some((text) => (text ?? '').toLowerCase().includes(term));
  const items: Item[] = tab === 'ready'
    ? ready.filter((coil) => matches(coil.childCode, coil.parentCode)).map((coil) => ({ kind: 'ready', key: coil.childId, coil }))
    : tab === 'in_washing'
      ? inTank.filter(({ run, coil }) => matches(coil.childCode, coil.parentCode, run.reference))
        .map(({ run, coil }) => ({ kind: 'in_washing', key: coil.id, run, coil }))
      : washed.filter(({ run, coil }) => matches(coil.childCode, run.reference))
        .map(({ run, coil }) => ({ kind: 'inventory', key: coil.id, run, coil }));

  const loading = tab === 'ready' ? candidates.isLoading : runs.isLoading;
  const failed = tab === 'ready' ? candidates.isError : runs.isError;
  const refetch = () => { void runs.refetch(); void candidates.refetch(); };

  const header = (
    <View style={s.header}>
      <Searchbar placeholder="Search coil ID or reference" value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <CountBar<Tab> loading={runs.isLoading || candidates.isLoading} selected={tab} onSelect={setTab} items={[
        { key: 'ready', label: 'Ready to wash', count: ready.length },
        { key: 'in_washing', label: 'In washing', count: inTank.length },
        { key: 'inventory', label: 'Inventory', count: washed.length },
      ]} show={allowed} />
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>{tab === 'ready' ? 'Coil · from' : tab === 'in_washing' ? 'Coil · in tank since' : 'Coil · washed'}</Text>
        <Text style={[f.thText, f.right, s.colSize]}>T × W mm</Text>
        <Text style={[f.thText, f.right, s.colKg]}>{tab === 'inventory' ? 'kg after' : 'kg'}</Text>
        {tab === 'inventory' ? null : <View style={s.colChev} />}
      </View>
    </View>
  );

  const empty = loading ? (
    <View style={f.tableBody}>{[0, 1, 2, 3].map((i) => <View key={i} style={[f.grid, s.placeholderRow]}><View style={f.placeholder} /></View>)}</View>
  ) : failed ? (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>Couldn&apos;t load coils. Check your connection.</Text>
      <Button mode="outlined" onPress={refetch}>Retry</Button>
    </View>
  ) : (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>{term ? 'Nothing matches. Clear the search.'
        : tab === 'ready' ? 'No coils are ready to wash. Slit a coil in Big Slitting first.'
          : tab === 'in_washing' ? 'No coils in washing. Open Ready to wash to start one.'
            : 'No washed coils waiting for Cold rolling.'}</Text>
    </View>
  );

  const footer = items.length === 0 || loading || failed ? null
    : tab === 'ready' ? <Text style={[f.info, s.footer]}>Tap a coil to start washing it. Each coil is washed once; after washing it goes on to Cold rolling and doesn&apos;t appear here again.</Text>
      : tab === 'in_washing' ? <Text style={[f.info, s.footer]}>kg is the weight before washing. Tap a coil when it comes out of the tank.</Text>
        : <Text style={[f.info, s.footer]}><Text style={s.footerStrong}>{washed.length} coil{washed.length === 1 ? '' : 's'} · {formatMilli(washedKg)} kg</Text> waiting for Cold rolling.</Text>;

  const renderItem = ({ item, index }: { item: Item; index: number }) => {
    const last = index === items.length - 1;
    const { coil } = item;
    const size = `${formatDecimal(coil.thicknessMm)} × ${formatDecimal(coil.widthMm, false)}`;
    const sizeSpoken = `${formatDecimal(coil.thicknessMm)} by ${formatDecimal(coil.widthMm, false)} millimetres`;

    if (item.kind === 'inventory') {
      const washedOn = formatShortDate(toIsoDate(new Date(item.coil.outAt ?? item.run.startedAt)));
      const diff = formatDiff(diffMilliOf(item.coil));
      return (
        <View accessible style={[f.grid, f.row, last ? f.rowLast : null]}
          accessibilityLabel={`${coil.childCode}, washed ${washedOn}, change ${diff} kilograms, ${sizeSpoken}, ${formatDecimal(item.coil.weightAfterKg ?? '0')} kilograms after washing`}>
          <View style={f.colMain}>
            <Text style={f.id} numberOfLines={1}>{coil.childCode}</Text>
            <StatusLine dot={c.ok} text={`Washed ${washedOn} · ${diff} kg`} />
          </View>
          <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{size}</Text>
          <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(item.coil.weightAfterKg ?? '0')}</Text>
        </View>
      );
    }

    const isReady = item.kind === 'ready';
    const sub = isReady ? `From ${coil.parentCode} · not washed` : `From ${coil.parentCode} · in tank since ${sinceText(new Date(item.run.startedAt))}`;
    const open = () => (isReady
      ? router.push({ pathname: '/washing-start', params: { childId: item.coil.childId } })
      : router.push({ pathname: '/washing-weigh', params: { id: item.run.id, childId: item.coil.childId } }));
    return (
      <Pressable onPress={can(isReady ? 'washing.start' : 'washing.weigh_out') ? open : undefined} accessibilityRole="button" accessibilityHint={isReady ? 'Opens Start washing' : 'Opens Weigh'}
        accessibilityLabel={`${coil.childCode}, ${sub}, ${sizeSpoken}, ${formatDecimal(coil.weightBeforeKg)} kilograms`}
        style={({ pressed }) => [f.grid, f.row, last ? f.rowLast : null, pressed ? f.rowPressed : null]}>
        <View style={f.colMain}>
          <Text style={f.id} numberOfLines={1}>{coil.childCode}</Text>
          <StatusLine dot={isReady ? c.ok : c.primary} text={sub} />
        </View>
        <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{size}</Text>
        <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(coil.weightBeforeKg)}</Text>
        <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} style={s.colChev} />
      </Pressable>
    );
  };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={() => router.navigate('/dashboard')} />
        <Appbar.Content title="Acid pickling / washing" titleStyle={f.title} />
      </Appbar.Header>
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshing={runs.isRefetching || candidates.isRefetching}
        onRefresh={refetch}
        renderItem={renderItem}
      />
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4500}
          style={toast?.tone === 'error' ? f.toastError : f.toastOk}>
          {toast?.message ?? ''}
        </Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  header: { gap: 10 },
  colSize: { width: 76 },
  colKg: { width: 60 },
  colChev: { width: 16 },
  placeholderRow: { minHeight: 52, paddingVertical: 6 },
  footer: { marginTop: 12 },
  footerStrong: { color: c.fg, fontWeight: '700' },
});
