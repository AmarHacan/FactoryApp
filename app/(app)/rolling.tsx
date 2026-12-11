import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatShortDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { useRollCandidates, useRollingRuns, useRollingWeighs } from '@/src/features/rolling/hooks';
import { rollingTabs } from '@/src/features/home/process-counts';
import type { RollCandidate, RollingRun } from '@/src/features/rolling/models';
import { RollingRepository } from '@/src/features/rolling/repository';
import { formatMilli, rolledWeightKg, storedToMilli } from '@/src/features/rolling/rolling-math';
import { CountBar, flowStyles as f, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess, useProcessTabs } from '@/src/features/access/hooks';
import { SwipeRow } from '@/src/features/access/ui';
import { ActivityAction, useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { useEditedIds } from '@/src/features/process-edit/hooks';
import { useTabSwipe } from '@/src/lib/use-tab-swipe';
import { fromParent } from '@/src/features/opening/opening-logic';
import { WithOpeningTag } from '@/src/features/opening/ui';
import { useText } from '@/src/i18n/language';
import { countText, type Language } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';

type Tab = 'ready' | 'in_rolling' | 'inventory';
const TABS: readonly Tab[] = ['ready', 'in_rolling', 'inventory'];
type Item =
  | { kind: 'ready'; key: string; coil: RollCandidate }
  | { kind: 'in_rolling'; key: string; run: RollingRun }
  | { kind: 'inventory'; key: string; run: RollingRun };

const hhmm = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
/** "12:30" today, "21 Nov 12:30" on an earlier day. */
const sinceText = (date: Date, language: Language) =>
  (toIsoDate(date) === toIsoDate(new Date()) ? hhmm(date) : `${formatShortDate(toIsoDate(date), language)} ${hhmm(date)}`);
const dateOf = (iso: string, language: Language) => formatShortDate(toIsoDate(new Date(iso)), language);

/**
 * Cold rolling V2 (docs/28): one coil per rolling, three tabs counted in coils (FR-ROL-001).
 * - Ready to roll (default, FR-ROL-003, 016): washed coils never rolled, newest wash first; tap to start.
 * - In rolling (FR-ROL-014): coils on the mill, oldest first; tap to finish.
 * - Inventory (FR-ROL-017): rolled coils waiting for Small slitting, newest first. With Cold rolling's Delete tick a row
 *   swipes left to delete its rolling (docs/44 D4, DEL-ROLL); the clock icon opens Activity.
 * kg is the weight after washing on Ready to roll and In rolling, and the weight after rolling on Inventory (FR-ROL-013, 017).
 */
/** FR-USR-017: opens with any cold_rolling view; each tab needs its own view. */
export default function RollingRoute() {
  return <RequireAccess process="cold_rolling"><RollingScreen /></RequireAccess>;
}

function RollingScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const { can } = useAccess();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: Tab; notice?: string; tone?: 'ok' | 'error' }>();
  const repository = useMemo(() => new RollingRepository(), []);
  const runs = useRollingRuns(repository);
  const candidates = useRollCandidates(repository);
  const weighs = useRollingWeighs(repository).data === true;
  const [search, setSearch] = useState('');
  const [picked, setTab] = useState<Tab>('ready');
  const { tab, allowed } = useProcessTabs('cold_rolling', picked, TABS);
  const swipe = useTabSwipe(TABS.filter(allowed), tab, setTab);
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);
  const del = useInventoryDelete('cold_rolling', (message, tone) => setToast({ message, tone }), runs.data);
  const edited = useEditedIds('cold_rolling');

  useEffect(() => {
    if (!params.notice && !params.tab) return;
    if (params.tab) setTab(params.tab);
    if (params.notice) setToast({ message: params.notice, tone: params.tone === 'error' ? 'error' : 'ok' });
    router.setParams({ tab: undefined, notice: undefined, tone: undefined });
  }, [params.notice, params.tab, params.tone, router]);

  // Tab lists come from the same function as Home's figures (FR-APP-011). Inventory = rolled and not yet used by
  // Small slitting (child coil still available).
  const { ready, onMill, rolled } = useMemo(() => rollingTabs(runs.data ?? [], candidates.data ?? []), [runs.data, candidates.data]);
  const rolledKg = useMemo(() => rolled.reduce((sum, run) => sum + storedToMilli(rolledWeightKg(run)), 0), [rolled]);

  const term = search.trim().toLowerCase();
  const matches = (...texts: (string | null)[]) => !term || texts.some((value) => (value ?? '').toLowerCase().includes(term));
  const items: Item[] = tab === 'ready'
    ? ready.filter((coil) => matches(coil.childCode, coil.parentCode)).map((coil) => ({ kind: 'ready', key: coil.childId, coil }))
    : tab === 'in_rolling'
      ? onMill.filter((run) => matches(run.childCode, run.parentCode, run.reference)).map((run) => ({ kind: 'in_rolling', key: run.id, run }))
      : rolled.filter((run) => matches(run.childCode, run.reference)).map((run) => ({ kind: 'inventory', key: run.id, run }));

  const loading = tab === 'ready' ? candidates.isLoading : runs.isLoading;
  const failed = tab === 'ready' ? candidates.isError : runs.isError;
  const refetch = () => { void runs.refetch(); void candidates.refetch(); };

  const header = (
    <View style={s.header}>
      <Searchbar placeholder={t('common.searchCodeOrRef')} value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <CountBar<Tab> loading={runs.isLoading || candidates.isLoading} selected={tab} onSelect={setTab} items={[
        { key: 'ready', label: t('rolling.tab.ready'), count: ready.length },
        { key: 'in_rolling', label: t('rolling.tab.inRolling'), count: onMill.length },
        { key: 'inventory', label: t('common.inventory'), count: rolled.length },
      ]} show={allowed} />
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>{t(tab === 'ready' ? 'rolling.col.ready' : tab === 'in_rolling' ? 'rolling.col.inRolling' : 'rolling.col.inventory')}</Text>
        <Text style={[f.thText, f.right, s.colSize]}>{t('common.col.twmm')}</Text>
        <Text style={[f.thText, f.right, s.colKg]}>{t('common.col.kg')}</Text>
        {tab === 'inventory' ? null : <View style={s.colChev} />}
      </View>
    </View>
  );

  const empty = loading ? (
    <View style={f.tableBody}>{[0, 1, 2, 3].map((i) => <View key={i} style={[f.grid, s.placeholderRow]}><View style={f.placeholder} /></View>)}</View>
  ) : failed ? (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>{t('common.loadCoilsFailed')}</Text>
      <Button mode="outlined" onPress={refetch}>{t('common.retry')}</Button>
    </View>
  ) : (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>{term ? t('common.searchNoMatch')
        : t(tab === 'ready' ? 'rolling.empty.ready' : tab === 'in_rolling' ? 'rolling.empty.inRolling' : 'rolling.empty.inventory')}</Text>
    </View>
  );

  const footer = items.length === 0 || loading || failed ? null
    : tab === 'ready' ? <Text style={[f.info, s.footer]}>{t('rolling.footer.ready')}</Text>
      : tab === 'in_rolling' ? <Text style={[f.info, s.footer]}>{t(weighs ? 'rolling.footer.inRollingWeigh' : 'rolling.footer.inRolling')}</Text>
        : <Text style={[f.info, s.footer]}><Text style={s.footerStrong}>{countText(t, 'rolling.footer.inventory', rolled.length, { kg: formatMilli(rolledKg) })}</Text>{t('rolling.footer.waiting')}</Text>;

  const renderItem = ({ item, index }: { item: Item; index: number }) => {
    const last = index === items.length - 1;
    if (item.kind === 'inventory') {
      const { run } = item;
      const after = run.actualThicknessMm ?? run.thicknessInMm;
      const line = { date: dateOf(run.finishedAt ?? run.startedAt, language), from: formatDecimal(run.thicknessInMm), to: formatDecimal(after) };
      const sub = run.wasteKg === null ? t('rolling.rolledLine', line) : t('rolling.rolledLineWaste', { ...line, kg: formatDecimal(run.wasteKg) });
      const kg = formatDecimal(rolledWeightKg(run));
      return (
        <SwipeRow {...del.swipe(run.id)}>
        {/* Tap opens the rolled coil with Edit and Delete (EDT-001, FR-EDT-002). */}
        <Pressable onPress={() => router.push({ pathname: '/rolling-coil', params: { id: run.id } })} accessibilityRole="button"
          style={({ pressed }) => [f.grid, f.row, last ? f.rowLast : null, pressed ? f.rowPressed : null]}
          accessibilityLabel={t('common.label.coilRow', {
            code: run.childCode, opening: run.isOpening ? t('common.label.opening') : '', sub, kg,
            size: t('common.label.size', { thickness: formatDecimal(after), width: formatDecimal(run.widthOutMm ?? run.widthInMm, false) }),
          })}>
          <View style={f.colMain}>
            <View style={s.codeLine}>
              <Text style={f.id} numberOfLines={1}>{run.childCode}</Text>
              {edited.has(run.id) ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
            </View>
            <WithOpeningTag opening={run.isOpening}><StatusLine dot={c.ok} text={sub} /></WithOpeningTag>
          </View>
          <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{formatDecimal(after)} × {formatDecimal(run.widthOutMm ?? run.widthInMm, false)}</Text>
          <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{kg}</Text>
        </Pressable>
        </SwipeRow>
      );
    }

    const isReady = item.kind === 'ready';
    const code = isReady ? item.coil.childCode : item.run.childCode;
    const parent = isReady ? item.coil.parentCode : item.run.parentCode;
    const opening = isReady ? item.coil.isOpening : item.run.isOpening;
    const thickness = isReady ? item.coil.thicknessMm : item.run.thicknessInMm;
    const width = isReady ? item.coil.widthMm : item.run.widthInMm;
    const kg = isReady ? item.coil.weightKg : item.run.weightKg;
    const sub = fromParent(parent, opening,
      isReady ? dateOf(item.coil.washedAt, language) : t('common.since', { time: sinceText(new Date(item.run.startedAt), language) }), t);
    const open = () => (isReady
      ? router.push({ pathname: '/rolling-start', params: { childId: item.coil.childId } })
      : router.push({ pathname: '/rolling-finish', params: { id: item.run.id } }));
    return (
      <Pressable onPress={can(isReady ? 'cold_rolling.start' : 'cold_rolling.finish') ? open : undefined} accessibilityRole="button" accessibilityHint={t(isReady ? 'rolling.hint.start' : 'rolling.hint.finish')}
        accessibilityLabel={t('common.label.coilRow', {
          code, opening: opening ? t('common.label.opening') : '', sub, kg: formatDecimal(kg),
          size: t('common.label.size', { thickness: formatDecimal(thickness), width: formatDecimal(width, false) }),
        })}
        style={({ pressed }) => [f.grid, f.row, last ? f.rowLast : null, pressed ? f.rowPressed : null]}>
        <View style={f.colMain}>
          <Text style={f.id} numberOfLines={1}>{code}</Text>
          <WithOpeningTag opening={opening}><StatusLine dot={isReady ? c.ok : c.primary} text={sub} /></WithOpeningTag>
        </View>
        <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{formatDecimal(thickness)} × {formatDecimal(width, false)}</Text>
        <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(kg)}</Text>
        <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} style={s.colChev} />
      </Pressable>
    );
  };

  return (
    <View style={f.screen} {...swipe}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('rolling.title')} titleStyle={f.title} />
        <ActivityAction card="cold_rolling" />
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
        onScrollBeginDrag={del.closeOpen}
        renderItem={renderItem}
      />
      {del.dialog}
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
  codeLine: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  editedTag: { backgroundColor: c.warnBg, borderRadius: 4, color: c.warnFg, fontSize: 10.5, fontWeight: '600', overflow: 'hidden', paddingHorizontal: 5 },
  content: { padding: 14, paddingBottom: 32 },
  header: { gap: 10 },
  colSize: { width: 80 },
  colKg: { width: 60 },
  colChev: { width: 16 },
  placeholderRow: { minHeight: 52, paddingVertical: 6 },
  footer: { marginTop: 12 },
  footerStrong: { color: c.fg, fontWeight: '700' },
});
