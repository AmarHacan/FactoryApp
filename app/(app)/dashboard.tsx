import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRouter, type Href } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Banner, Snackbar, Text } from 'react-native-paper';
import {
  bigSlittingAvailable, bigSlittingToday, formatNow, formatToday, localDay, pipeMakingToday, receivingAvailable, receivingToday, rollingTabs,
  rollingToday, smallSlittingAvailable, smallSlittingToday, washingTabs, washingToday, type NowCounts, type NowPart, type Today,
} from '@/src/features/home/process-counts';
import type { AccessKey, ProcessId } from '@/src/features/access/catalog';
import { useAccess } from '@/src/features/access/hooks';
import { useInventory, useMachineDays, useMyMachines, useReadyStrips } from '@/src/features/pipe-making/hooks';
import { landsOnMyMachines, runningDays } from '@/src/features/pipe-making/pipe-logic';
import { MyMachines } from '@/src/features/pipe-making/ui';
import { useReceivingRegister } from '@/src/features/receiving/hooks/use-receiving-drafts';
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

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const hhmm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** Query state shared by a row: a row is loading or failed if any of its queries is (FR-APP-008, 010). */
type Q = { isLoading: boolean; isError: boolean; dataUpdatedAt: number; refetch: () => unknown };

interface Row {
  n: number;
  name: string;
  /** FR-USR-017 c: the row shows when the user has any view of this process. */
  process: ProcessId;
  /** Route of the process screen, or null when the user has no screen for it (Pipe making without its views). */
  href: Href | null;
  queries: Q[];
  /** Null when the figures aren't available (not built yet). */
  now: NowCounts | null;
  today: Today | null;
  unit: 'coil' | 'strip' | 'pipe';
}

/** Home's Pipe making row: supervision with On machine or Inventory, else My machines, else not yet (FR-PIP-001, 016c). */
function pipeMakingHref(can: (key: AccessKey) => boolean): Href | null {
  if (can('pipe_making.on_machine') || can('pipe_making.inventory')) return '/pipe-making';
  return can('pipe_making.my_machines') ? '/my-machines' : null;
}

/**
 * The Home tab. A person who lands on My machines (FR-USR-010, FR-PIP-016c; readings a and b: not Admin, Pipe making
 * is the only process they can view, and they have Load strip) gets My machines here, at sign-in and when the app opens
 * with a saved session, since both open Home; with one machine, that machine's screen with no back arrow. Everyone
 * else gets the process list.
 */
export default function HomeScreen() {
  const access = useAccess();
  return access.ready && landsOnMyMachines(access.access) ? <OperatorHome /> : <ProcessHome />;
}

function OperatorHome() {
  const router = useRouter();
  const navigation = useNavigation();
  const machines = useMyMachines();
  const solo = machines.data?.length === 1;
  useLayoutEffect(() => { navigation.setOptions({ title: solo ? 'Pipe making' : 'My machines' }); }, [navigation, solo]);
  return <MyMachines landing onOpen={(id) => router.push({ pathname: '/pipe-machine', params: { id } })} />;
}

/**
 * Home V2 (docs/03 §2a, FR-APP-002–012; DEC-045): one row per process in route order with the now line (the
 * process's first-tab counts, from the same functions as its tabs) and today's output. Anything that can't load
 * shows "–", never 0. Pipe making (PIP-025): "{a} ready · {b} running" from its first two tabs, and today's pipes and kg.
 */
function ProcessHome() {
  const router = useRouter();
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

  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const day = localDay(new Date());

  const ops = operations.data ?? [];
  const big = bigSlittingAvailable(ops, readyParents.data ?? []);
  const wash = washingTabs(washRuns.data ?? [], washCandidates.data ?? []);
  const roll = rollingTabs(rollRuns.data ?? [], rollCandidates.data ?? []);
  const entries = register.data ?? [];
  const rows: Row[] = [
      { n: 1, name: 'Raw coil receiving', process: 'receiving', href: '/receiving', queries: [register], unit: 'coil',
        now: { process: 'receiving', available: receivingAvailable(entries).length }, today: receivingToday(entries, day) },
      { n: 2, name: 'Big slitting', process: 'big_slitting', href: '/big-slitting', queries: [operations, readyParents], unit: 'coil',
        now: { process: 'big-slitting', toSlit: big.ready.length, notFinished: big.inProgress.length }, today: bigSlittingToday(ops, day) },
      { n: 3, name: 'Washing', process: 'washing', href: '/washing', queries: [washRuns, washCandidates], unit: 'coil',
        now: { process: 'washing', ready: wash.ready.length, inProcess: wash.inTank.length }, today: washingToday(washRuns.data ?? [], day) },
      { n: 4, name: 'Cold rolling', process: 'cold_rolling', href: '/rolling', queries: [rollRuns, rollCandidates], unit: 'coil',
        now: { process: 'rolling', ready: roll.ready.length, inProcess: roll.onMill.length }, today: rollingToday(rollRuns.data ?? [], day) },
      { n: 5, name: 'Small slitting', process: 'small_slitting', href: '/small-slitting', queries: [smallCandidates, smallOperations], unit: 'strip',
        now: { process: 'small-slitting', toSlit: smallSlittingAvailable(smallCandidates.data ?? []).length },
        today: smallSlittingToday(smallOperations.data ?? [], day) },
      { n: 6, name: 'Pipe making', process: 'pipe_making', href: pipeMakingHref(access.can), queries: [pipeReady, pipeMachines, pipeBundles],
        unit: 'pipe', now: { process: 'pipe-making', ready: (pipeReady.data ?? []).length, running: runningDays(pipeMachines.data ?? []).length },
        today: pipeMakingToday(pipeBundles.data ?? [], day) },
  ];

  const all: Q[] = [register, operations, readyParents, washRuns, washCandidates, rollRuns, rollCandidates, smallCandidates, smallOperations,
    pipeReady, pipeMachines, pipeBundles];
  // Home's queries are the process screens' own (same keys), so refetching the active ones refreshes every row and
  // saves elsewhere already invalidate them. Stable callback: the focus effect must not re-run on every render.
  const client = useQueryClient();
  const refetchAll = useCallback(() => client.refetchQueries({ type: 'active' }), [client]);
  // Refresh when Home opens (FR-APP-007).
  useFocusEffect(useCallback(() => { void refetchAll(); }, [refetchAll]));
  const onRefresh = async () => { setRefreshing(true); try { await refetchAll(); } finally { setRefreshing(false); } };

  // Rows wait for access so nothing flashes (FR-USR-017 e).
  const shown = access.ready ? rows.filter((row) => access.canProcess(row.process)) : [];
  const built = shown.filter((row) => row.queries.length > 0);
  const allFailed = built.length > 0 && built.every((row) => row.queries.some((query) => query.isError));
  const updatedMs = Math.max(0, ...all.filter((query) => !query.isError).map((query) => query.dataUpdatedAt));

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
      <Banner visible={allFailed} icon="wifi-off" actions={[{ label: 'Retry', onPress: () => void refetchAll() }]}>
        Couldn&apos;t load today&apos;s figures. Check your connection.
      </Banner>
      <Banner visible={access.failed} icon="wifi-off" actions={[{ label: 'Retry', onPress: access.refetch }]}>
        Couldn&apos;t load your access. Check your connection.
      </Banner>
      <View style={s.dayLine}>
        <Text style={s.dayText}>Today, {new Date().getDate()} {months[new Date().getMonth()]}</Text>
        <Text style={s.updated}>{updatedMs > 0 ? `Updated ${hhmm(updatedMs)}` : 'Updated –'}</Text>
      </View>
      {access.ready && !access.access.isActive ? <Text style={s.info}>This account is disabled. Ask your admin.</Text>
        : access.ready && shown.length === 0 ? <Text style={s.info}>No access yet. Ask your admin.</Text> : null}
      {shown.length > 0 ? <View style={s.list}>
        <View style={s.head}>
          <Text style={[s.headText, s.headMain]}>Process · now</Text>
          <Text style={[s.headText, s.headToday]}>Today</Text>
          <View style={s.chevSpace} />
        </View>
        {shown.map((row, index) => (
          <ProcessRow key={row.n} row={row} last={index === shown.length - 1}
            onPress={() => (row.href ? router.push(row.href) : setNotice(`${row.name} isn't in the app yet.`))} />
        ))}
      </View> : null}
      <Snackbar visible={notice !== null} onDismiss={() => setNotice(null)} duration={3000}>{notice ?? ''}</Snackbar>
    </ScrollView>
  );
}

function ProcessRow({ row, last, onPress }: { row: Row; last: boolean; onPress: () => void }) {
  const loading = row.queries.some((query) => query.isLoading);
  const failed = row.queries.some((query) => query.isError);
  // "–", never 0, for anything not loaded, failed or not built yet (FR-APP-008, 010).
  const known = !loading && !failed && row.now !== null && row.today !== null;
  const now: NowPart[] | null = known && row.now ? formatNow(row.now) : null;
  const today = known && row.today ? formatToday(row.today, row.unit) : { main: '–', sub: '' };
  const waiting = now !== null && !(now.length === 1 && now[0]?.text === 'Nothing waiting');
  const nowText = now === null ? '–' : now.map((part) => part.text).join(' · ');
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={`${row.n} ${row.name}. ${nowText}. Today ${today.main === '–' ? (today.sub || 'not available') : `${today.main}, ${today.sub}`}`}
      style={({ pressed }) => [s.row, !last && s.rowLine, pressed && s.pressed]}>
      <View style={s.badge}><Text style={s.badgeText}>{row.n}</Text></View>
      <View style={s.main}>
        <Text style={s.name} numberOfLines={1}>{row.name}</Text>
        <View style={s.nowLine}>
          {waiting ? <View style={s.dot} /> : null}
          <Text style={s.nowText} numberOfLines={1}>
            {now === null ? '–' : now.map((part, i) => (
              <Text key={part.text} style={part.amber ? s.amber : undefined}>{i > 0 ? ' · ' : ''}{part.text}</Text>
            ))}
          </Text>
        </View>
      </View>
      <View style={s.today}>
        <Text style={s.todayMain}>{today.main}</Text>
        {today.sub ? <Text style={s.todaySub}>{today.sub}</Text> : null}
      </View>
      <MaterialCommunityIcons name="chevron-right" size={20} color={c.outline} />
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
  list: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  head: { alignItems: 'center', borderBottomColor: c.line, borderBottomWidth: 1, flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 8 },
  headText: { color: c.muted, fontSize: 10.5, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase' },
  headMain: { flex: 1, paddingLeft: 36 },
  headToday: { textAlign: 'right', width: 92 },
  chevSpace: { width: 20 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 64, paddingHorizontal: 12, paddingVertical: 10 },
  rowLine: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  pressed: { backgroundColor: c.newBg },
  badge: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 13, height: 26, justifyContent: 'center', width: 26 },
  badgeText: { color: c.onTonal, fontSize: 13, fontWeight: '700' },
  main: { flex: 1, gap: 3, minWidth: 0 },
  name: { color: c.fg, fontSize: 15, fontWeight: '600' },
  nowLine: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  dot: { backgroundColor: c.ok, borderRadius: 4, height: 8, width: 8 },
  nowText: { color: c.muted, flexShrink: 1, fontSize: 13 },
  amber: { color: c.warnFg, fontWeight: '600' },
  today: { alignItems: 'flex-end', width: 92 },
  todayMain: { color: c.fg, fontSize: 14, fontVariant: ['tabular-nums'], fontWeight: '600' },
  todaySub: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
});
