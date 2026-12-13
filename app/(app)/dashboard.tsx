import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Banner, Snackbar, Text } from 'react-native-paper';
import {
  bigSlittingAvailable, bigSlittingToday, bigSlittingWaste, formatNow, formatToday, formatWaste, localDay, pipeMakingToday, pipeMakingWaste,
  receivingAvailable, receivingToday, rollingTabs, rollingToday, rollingWaste, smallSlittingAvailable, smallSlittingToday, smallSlittingWaste,
  washingTabs, washingToday, type NowCounts, type NowPart, type Today,
} from '@/src/features/home/process-counts';
import type { AccessKey, ProcessId } from '@/src/features/access/catalog';
import { useAccess } from '@/src/features/access/hooks';
import { ProcessPicture, type PictureProcess } from '@/src/features/home/process-picture';
import { AllowPrompt } from '@/src/features/notifications/allow-prompt';
import { useCompletedRuns, useInventory, useMachineDays, useReadyStrips } from '@/src/features/pipe-making/hooks';
import { pipeTabs, runningDays } from '@/src/features/pipe-making/pipe-logic';
import { useReceivingRegister } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { useSalesHomeCounts } from '@/src/features/sales/hooks';
import { useAccountsCounts } from '@/src/features/accounts/hooks';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';
import { useRollCandidates, useRollingRuns } from '@/src/features/rolling/hooks';
import { RollingRepository } from '@/src/features/rolling/repository';
import { useBigSlittingOperations, useReadyParentCoils } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { useSmallCandidates, useSmallOperations } from '@/src/features/small-slitting/hooks';
import { SmallSlittingRepository } from '@/src/features/small-slitting/repository';
import { useWashCandidates, useWashingRuns } from '@/src/features/washing/hooks';
import { WashingRepository } from '@/src/features/washing/repository';
import { useText } from '@/src/i18n/language';
import { appTheme } from '@/src/theme/app-theme';
import type { Translate } from '@/src/i18n/text';

const hhmm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** Query state shared by a row: a row is loading or failed if any of its queries is (FR-APP-008, 010). */
type Q = { isLoading: boolean; isError: boolean; dataUpdatedAt: number; refetch: () => unknown };

interface Row {
  name: string;
  /** The card's short line under the name (BRD-001, FR-BRD-010). */
  short: string;
  /** FR-USR-017 c: the row shows when the user has any view of this process. */
  process: ProcessId & PictureProcess;
  /** Route of the process screen, or null when the user has no screen for it (Pipe making without its views). */
  href: Href | null;
  queries: Q[];
  /** Null when the figures aren't available (not built yet). */
  now: NowCounts | null;
  today: Today | null;
  /** Waste saved today in milli-kg, for the processes that record waste (HOM-002, FR-ANL-017); absent for the others. */
  waste?: number;
  /** Extra queries the waste line alone needs (Pipe making's completed processes); the output figures don't wait on them. */
  wasteQueries?: Q[];
  unit: 'coil' | 'strip' | 'pipe';
}

/** Home's Pipe making row: the Pipe making screen, which opens on My machines, for anyone with one of its tabs (FR-PIP-001, PIP-035). */
function pipeMakingHref(can: (key: AccessKey) => boolean): Href | null {
  return pipeTabs((key) => can(key as AccessKey)).length > 0 ? '/pipe-making' : null;
}

/**
 * Home V2 (docs/03 §2a, FR-APP-002–012; DEC-045): one card per process in route order, two per row, with its picture,
 * name and short line (BRD-001, FR-BRD-010: no step numbers), then the now line (the process's first-tab counts, from
 * the same functions as its tabs) and today's output. Anything that can't load
 * shows "–", never 0. Pipe making (PIP-025): "{a} ready · {b} running" from its first two tabs, and today's pipes and kg.
 */
/** The Home tab, the first screen for every user (FR-USR-010, FR-PIP-016c revised 5 Dec: "Start on Home"; PIP-036). */
export default function HomeScreen() {
  const router = useRouter();
  // LNG-001: every fixed word comes from the text files; figures, IDs and units stay as they are.
  const { t, dayMonth } = useText();
  const access = useAccess();
  const receivingService = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const slitting = useMemo(() => new SlittingRepository(), []);
  const washingRepo = useMemo(() => new WashingRepository(), []);
  const rollingRepo = useMemo(() => new RollingRepository(), []);
  const smallRepo = useMemo(() => new SmallSlittingRepository(), []);

  const register = useReceivingRegister(receivingService);
  const operations = useBigSlittingOperations(slitting);
  const readyParents = useReadyParentCoils(slitting);
  const washRuns = useWashingRuns(washingRepo);
  const washCandidates = useWashCandidates(washingRepo);
  const rollRuns = useRollingRuns(rollingRepo);
  const rollCandidates = useRollCandidates(rollingRepo);
  const smallCandidates = useSmallCandidates(smallRepo);
  const smallOperations = useSmallOperations(smallRepo);
  // Pipe making: the supervision screen's own queries (same keys), so Home and its tabs can't differ (FR-APP-011).
  const pipeReady = useReadyStrips();
  const pipeMachines = useMachineDays(null);
  const pipeBundles = useInventory();
  const day = localDay(new Date());
  // HOM-002: Pipe making's waste is saved on its completed process (pipe_runs), counted once on its finished day.
  const pipeRuns = useCompletedRuns(new Date(day.startMs).toISOString(), new Date(day.endMs).toISOString());

  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // NTF-002 (docs/43 FR-NTF-006): a notification whose screen the person can no longer open lands here with a message.
  const params = useLocalSearchParams<{ notice?: string }>();
  useEffect(() => {
    if (!params.notice) return;
    setNotice(params.notice);
    router.setParams({ notice: undefined });
  }, [params.notice, router]);

  const ops = operations.data ?? [];
  const big = bigSlittingAvailable(ops, readyParents.data ?? []);
  const wash = washingTabs(washRuns.data ?? [], washCandidates.data ?? []);
  const roll = rollingTabs(rollRuns.data ?? [], rollCandidates.data ?? []);
  const entries = register.data ?? [];
  const rows: Row[] = [
      { name: t('process.receiving'), short: t('home.short.receiving'), process: 'receiving', href: '/receiving', queries: [register], unit: 'coil',
        now: { process: 'receiving', available: receivingAvailable(entries).length }, today: receivingToday(entries, day) },
      { name: t('process.big_slitting'), short: t('home.short.big_slitting'), process: 'big_slitting', href: '/big-slitting', queries: [operations, readyParents], unit: 'coil',
        now: { process: 'big-slitting', toSlit: big.ready.length, notFinished: big.inProgress.length }, today: bigSlittingToday(ops, day), waste: bigSlittingWaste(ops, day) },
      { name: t('process.washing'), short: t('home.short.washing'), process: 'washing', href: '/washing', queries: [washRuns, washCandidates], unit: 'coil',
        now: { process: 'washing', ready: wash.ready.length, inProcess: wash.inTank.length }, today: washingToday(washRuns.data ?? [], day) },
      { name: t('process.cold_rolling'), short: t('home.short.cold_rolling'), process: 'cold_rolling', href: '/rolling', queries: [rollRuns, rollCandidates], unit: 'coil',
        now: { process: 'rolling', ready: roll.ready.length, inProcess: roll.onMill.length }, today: rollingToday(rollRuns.data ?? [], day), waste: rollingWaste(rollRuns.data ?? [], day) },
      { name: t('process.small_slitting'), short: t('home.short.small_slitting'), process: 'small_slitting', href: '/small-slitting', queries: [smallCandidates, smallOperations], unit: 'strip',
        now: { process: 'small-slitting', toSlit: smallSlittingAvailable(smallCandidates.data ?? []).length },
        today: smallSlittingToday(smallOperations.data ?? [], day), waste: smallSlittingWaste(smallOperations.data ?? [], day) },
      { name: t('process.pipe_making'), short: t('home.short.pipe_making'), process: 'pipe_making', href: pipeMakingHref(access.can), queries: [pipeReady, pipeMachines, pipeBundles],
        unit: 'pipe', now: { process: 'pipe-making', ready: (pipeReady.data ?? []).length, running: runningDays(pipeMachines.data ?? []).length },
        today: pipeMakingToday(pipeBundles.data ?? [], day), waste: pipeMakingWaste(pipeRuns.data ?? [], day), wasteQueries: [pipeRuns] },
  ];

  const all: Q[] = [register, operations, readyParents, washRuns, washCandidates, rollRuns, rollCandidates, smallCandidates, smallOperations,
    pipeReady, pipeMachines, pipeBundles, pipeRuns];
  // Home's queries are the process screens' own (same keys), so refetching the active ones refreshes every row and
  // saves elsewhere already invalidate them. Stable callback: the focus effect must not re-run on every render.
  const client = useQueryClient();
  const refetchAll = useCallback(() => client.refetchQueries({ type: 'active' }), [client]);
  // Refresh when Home opens (FR-APP-007).
  useFocusEffect(useCallback(() => { void refetchAll(); }, [refetchAll]));
  const onRefresh = async () => { setRefreshing(true); try { await refetchAll(); } finally { setRefreshing(false); } };

  // Rows wait for access so nothing flashes (FR-USR-017 e).
  const shown = access.ready ? rows.filter((row) => access.canProcess(row.process)) : [];
  // Sales and Short orders (docs/41 FR-SAL-009): after the processes, each with any of its view keys. Sales counts
  // pending orders (Approvals) and sent-back ones (Orders); Short orders counts the sizes to make, in red.
  const sales = access.ready && (['sales_orders', 'approvals', 'customers'] as const).some((process) => access.canProcess(process));
  const shortCard = access.ready && access.can('short_orders.list');
  // Dispatch (FR-DSP-006): with any Dispatch view; counts the orders ready to send.
  const dispatchCard = access.ready && access.canProcess('dispatch');
  const salesCounts = useSalesHomeCounts(access.ready && (shortCard || dispatchCard || access.canProcess('sales_orders') || access.canProcess('approvals')));
  const counts = salesCounts.data;
  const salesNow: NowPart[] = [
    ...(counts?.pending !== null && counts?.pending !== undefined ? [{ text: t('home.sales.pending', { n: counts.pending }), amber: counts.pending > 0 }] : []),
    ...(counts?.sentBack ? [{ text: t('home.sales.sentBack', { n: counts.sentBack }), amber: true }] : []),
  ];
  const shortNow: (NowPart & { red?: boolean })[] = counts?.shortSizes === null || counts?.shortSizes === undefined ? []
    : [{ text: counts.shortSizes > 0 ? t(counts.shortSizes === 1 ? 'home.short.sizes.one' : 'home.short.sizes.other', { n: counts.shortSizes })
      : t('home.short.none'), amber: false, red: counts.shortSizes > 0 }];
  const dispatchNow: NowPart[] = counts?.dispatchReady === null || counts?.dispatchReady === undefined ? []
    : [{ text: t(counts.dispatchReady === 1 ? 'home.dispatch.ready.one' : 'home.dispatch.ready.other', { n: counts.dispatchReady }), amber: false }];
  // Accounts (ACT-001, FR-ACT-001): with either Accounts view; "{n} to invoice" with the To invoice key.
  const accountsCard = access.ready && access.canProcess('accounts');
  const accountsCounts = useAccountsCounts(accountsCard);
  const toInvoice = accountsCounts.data?.toInvoice;
  const accountsNow: NowPart[] = toInvoice === null || toInvoice === undefined ? []
    : [{ text: t(toInvoice === 1 ? 'home.accounts.todo.one' : 'home.accounts.todo.other', { n: toInvoice }), amber: toInvoice > 0 }];
  const built = shown.filter((row) => row.queries.length > 0);
  const allFailed = built.length > 0 && built.every((row) => row.queries.some((query) => query.isError));
  const updatedMs = Math.max(0, ...all.filter((query) => !query.isError).map((query) => query.dataUpdatedAt));

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
      <Banner visible={allFailed} icon="wifi-off" actions={[{ label: t('common.retry'), onPress: () => void refetchAll() }]}>
        {t('home.loadFailed')}
      </Banner>
      <Banner visible={access.failed} icon="wifi-off" actions={[{ label: t('common.retry'), onPress: access.refetch }]}>
        {t('access.loadFailed')}
      </Banner>
      <View style={s.dayLine}>
        <Text style={s.dayText}>{t('home.date', { date: dayMonth(new Date()) })}</Text>
        <Text style={s.updated}>{updatedMs > 0 ? t('home.updated', { time: hhmm(updatedMs) }) : t('home.updatedNone')}</Text>
      </View>
      {access.ready && !access.access.isActive ? <Text style={s.info}>{t('access.disabled')}</Text>
        : access.ready && shown.length === 0 && !sales && !shortCard && !dispatchCard && !accountsCard ? <Text style={s.info}>{t('home.noAccess')}</Text> : null}
      {shown.length > 0 || sales || shortCard || dispatchCard || accountsCard ? <View style={s.grid}>
        {shown.map((row) => (
          <ProcessCard key={row.process} row={row} t={t}
            onPress={() => (row.href ? router.push(row.href) : setNotice(t('home.notBuilt', { name: row.name })))} />
        ))}
        {sales ? <ExtraCard icon="receipt-text-outline" name={t('sales.title')} short={t('home.short.sales')} now={salesNow}
          onPress={() => router.push('/sales')} /> : null}
        {shortCard ? <ExtraCard icon="clipboard-alert-outline" name={t('short.title')} short={t('home.short.short')} now={shortNow}
          onPress={() => router.push('/short-orders')} /> : null}
        {dispatchCard ? <ExtraCard icon="truck-delivery-outline" name={t('dispatch.title')} short={t('home.short.dispatch')} now={dispatchNow}
          onPress={() => router.push('/dispatch')} /> : null}
        {accountsCard ? <ExtraCard icon="file-document-multiple-outline" name={t('accounts.title')} short={t('home.short.accounts')} now={accountsNow}
          onPress={() => router.push('/accounts')} /> : null}
      </View> : null}
      <Snackbar visible={notice !== null} onDismiss={() => setNotice(null)} duration={3000}>{notice ?? ''}</Snackbar>
      {/* NTF-003 (docs/43 FR-NTF-007): the once-per-phone question. */}
      {access.ready ? <AllowPrompt /> : null}
    </ScrollView>
  );
}

/** Home's Sales, Short orders and Dispatch cards (SAL-HOME): the process card's look with an icon and one line of counts. */
function ExtraCard({ icon, name, short, now, onPress }: {
  icon: 'receipt-text-outline' | 'clipboard-alert-outline' | 'truck-delivery-outline' | 'file-document-multiple-outline'; name: string; short: string; now: (NowPart & { red?: boolean })[]; onPress: () => void;
}) {
  const nowText = now.map((part) => part.text).join(' · ');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={[name, short, nowText].filter(Boolean).join(', ')}
      style={({ pressed }) => [s.card, pressed && s.pressed]}>
      <View style={s.tile}><MaterialCommunityIcons name={icon} size={30} color={appTheme.colors.onSecondaryContainer} /></View>
      <Text style={s.name} numberOfLines={2}>{name}</Text>
      <Text style={s.short} numberOfLines={2}>{short}</Text>
      {now.length > 0 ? (
        <Text style={[s.nowText, s.nowLine]} numberOfLines={2}>
          {now.map((part, i) => (
            <Text key={part.text} style={part.red ? s.red : part.amber ? s.amber : undefined}>{i > 0 ? ' · ' : ''}{part.text}</Text>
          ))}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** One process card (FR-BRD-010): the whole card opens the process. Figures and their rules as the row had them. */
function ProcessCard({ row, t, onPress }: { row: Row; t: Translate; onPress: () => void }) {
  const loading = row.queries.some((query) => query.isLoading);
  const failed = row.queries.some((query) => query.isError);
  // "–", never 0, for anything not loaded, failed or not built yet (FR-APP-008, 010).
  const known = !loading && !failed && row.now !== null && row.today !== null;
  const now: NowPart[] | null = known && row.now ? formatNow(row.now, t) : null;
  const today = known && row.today ? formatToday(row.today, row.unit, t) : { main: '–', sub: '' };
  const waiting = now !== null && !(now.length === 1 && now[0]?.idle);
  const nowText = now === null ? '–' : now.map((part) => part.text).join(' · ');
  // HOM-002: the muted waste line, only once its figures loaded and above 0; nothing for Receiving and Washing.
  const wasteKnown = known && !(row.wasteQueries ?? []).some((query) => query.isLoading || query.isError);
  const waste = wasteKnown && row.waste !== undefined ? formatWaste(row.waste, t) : null;
  const label = t('home.card.label', {
    name: row.name, now: nowText, today: today.main === '–' ? (today.sub || t('home.card.notAvailable')) : `${today.main}, ${today.sub}`,
  });
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={waste ? `${label}, ${waste}` : label}
      style={({ pressed }) => [s.card, pressed && s.pressed]}>
      <View style={s.tile}><ProcessPicture process={row.process} /></View>
      <Text style={s.name} numberOfLines={2}>{row.name}</Text>
      <Text style={s.short} numberOfLines={2}>{row.short}</Text>
      <View style={s.nowLine}>
        {waiting ? <View style={s.dot} /> : null}
        <Text style={s.nowText} numberOfLines={2}>
          {now === null ? '–' : now.map((part, i) => (
            <Text key={part.text} style={part.amber ? s.amber : undefined}>{i > 0 ? ' · ' : ''}{part.text}</Text>
          ))}
        </Text>
      </View>
      <Text style={s.todayLine} numberOfLines={1}>
        <Text style={s.todayMain}>{t('home.card.today', { main: today.main })}</Text>
        {today.sub ? <Text style={s.todaySub}> · {today.sub}</Text> : null}
      </Text>
      {waste ? <Text style={s.wasteLine} numberOfLines={1}>{waste}</Text> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { backgroundColor: c.screen, flex: 1 },
  content: { gap: 10, padding: 16, paddingBottom: 32 },
  dayLine: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 2 },
  dayText: { color: c.fg, fontSize: 15, fontWeight: '700' },
  updated: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  info: { color: c.muted, fontSize: 15, lineHeight: 21, paddingHorizontal: 2, paddingVertical: 24, textAlign: 'center' },
  // Two cards per row (FR-BRD-010); an odd last card keeps its half width, so there are no gaps before it.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flexBasis: '48%', flexGrow: 0, gap: 4,
    minHeight: 168, padding: 12,
  },
  pressed: { backgroundColor: c.newBg },
  tile: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 12, height: 48, justifyContent: 'center', marginBottom: 4, width: 48 },
  name: { color: c.fg, fontSize: 15, fontWeight: '600' },
  short: { color: c.muted, fontSize: 12.5 },
  nowLine: { alignItems: 'center', flexDirection: 'row', gap: 6, marginTop: 4 },
  dot: { backgroundColor: c.ok, borderRadius: 4, height: 8, width: 8 },
  nowText: { color: c.muted, flexShrink: 1, fontSize: 13 },
  amber: { color: c.warnFg, fontWeight: '600' },
  red: { color: c.err, fontWeight: '700' },
  todayLine: { fontVariant: ['tabular-nums'] },
  todayMain: { color: c.fg, fontSize: 13, fontWeight: '600' },
  todaySub: { color: c.muted, fontSize: 12 },
  wasteLine: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
});
