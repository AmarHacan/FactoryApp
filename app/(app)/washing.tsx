import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatShortDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { washingTabs } from '@/src/features/home/process-counts';
import { CountBar, flowStyles as f, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';
import { useWashCandidates, useWashingRuns } from '@/src/features/washing/hooks';
import type { WashCandidate, WashingRun, WashingRunCoil } from '@/src/features/washing/models';
import { WashingRepository } from '@/src/features/washing/repository';
import { formatDiff, formatMilli, hhmm, storedToMilli } from '@/src/features/washing/washing-math';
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

type Tab = 'ready' | 'in_washing' | 'inventory';
const TABS: readonly Tab[] = ['ready', 'in_washing', 'inventory'];
type Item =
  | { kind: 'ready'; key: string; coil: WashCandidate }
  | { kind: 'in_washing'; key: string; run: WashingRun; coil: WashingRunCoil }
  | { kind: 'inventory'; key: string; run: WashingRun; coil: WashingRunCoil };

const isToday = (date: Date) => toIsoDate(date) === toIsoDate(new Date());
/** "10:30" today, "21 Nov 10:30" on an earlier day. */
const sinceText = (date: Date, language: Language) => (isToday(date) ? hhmm(date) : `${formatShortDate(toIsoDate(date), language)} ${hhmm(date)}`);
const diffMilliOf = (coil: WashingRunCoil) => storedToMilli(coil.weightAfterKg ?? coil.weightBeforeKg) - storedToMilli(coil.weightBeforeKg);

/**
 * Acid pickling / washing V2 (docs/27): one coil per wash, three tabs counted in coils (FR-WSH-001).
 * - Ready to wash (default, FR-WSH-003, 016): never-washed child coils, newest first; tap to start washing that coil.
 * - In washing (FR-WSH-019): coils in the tank, oldest first; tap to weigh it out.
 * - Inventory (FR-WSH-020): washed coils waiting for Cold rolling, newest wash first. With Washing's Delete tick a row
 *   swipes left to delete its washing (docs/44 D3, DEL-WASH); the clock icon opens Activity.
 */
/** FR-USR-017: opens with any washing view; each tab needs its own view. */
export default function WashingRoute() {
  return <RequireAccess process="washing"><WashingScreen /></RequireAccess>;
}

function WashingScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const { can } = useAccess();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: Tab; notice?: string; tone?: 'ok' | 'error' }>();
  const repository = useMemo(() => new WashingRepository(), []);
  const runs = useWashingRuns(repository);
  const candidates = useWashCandidates(repository);
  const [search, setSearch] = useState('');
  const [picked, setTab] = useState<Tab>('ready');
  const { tab, allowed } = useProcessTabs('washing', picked, TABS);
  const swipe = useTabSwipe(TABS.filter(allowed), tab, setTab);
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);
  const del = useInventoryDelete('washing', (message, tone) => setToast({ message, tone }), runs.data);
  const edited = useEditedIds('washing');

  // A start or save arrives as params: switch to the tab it names and show the toast.
  useEffect(() => {
    if (!params.notice && !params.tab) return;
    if (params.tab) setTab(params.tab);
    if (params.notice) setToast({ message: params.notice, tone: params.tone === 'error' ? 'error' : 'ok' });
    router.setParams({ tab: undefined, notice: undefined, tone: undefined });
  }, [params.notice, params.tab, params.tone, router]);

  // Tab lists come from the same function as Home's figures (FR-APP-011). Inventory = washed and not yet used by a
  // later stage; a coil washed twice before the wash-once rule shows its latest wash only.
  const { ready, inTank, washed } = useMemo(() => washingTabs(runs.data ?? [], candidates.data ?? []), [runs.data, candidates.data]);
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
      <Searchbar placeholder={t('common.searchCodeOrRef')} value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <CountBar<Tab> loading={runs.isLoading || candidates.isLoading} selected={tab} onSelect={setTab} items={[
        { key: 'ready', label: t('washing.tab.ready'), count: ready.length },
        { key: 'in_washing', label: t('washing.tab.inWashing'), count: inTank.length },
        { key: 'inventory', label: t('common.inventory'), count: washed.length },
      ]} show={allowed} />
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>{t(tab === 'ready' ? 'washing.col.ready' : tab === 'in_washing' ? 'washing.col.inWashing' : 'washing.col.inventory')}</Text>
        <Text style={[f.thText, f.right, s.colSize]}>{t('common.col.twmm')}</Text>
        <Text style={[f.thText, f.right, s.colKg]}>{t(tab === 'inventory' ? 'washing.col.kgAfter' : 'common.col.kg')}</Text>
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
        : t(tab === 'ready' ? 'washing.empty.ready' : tab === 'in_washing' ? 'washing.empty.inWashing' : 'washing.empty.inventory')}</Text>
    </View>
  );

  const footer = items.length === 0 || loading || failed ? null
    : tab === 'ready' ? <Text style={[f.info, s.footer]}>{t('washing.footer.ready')}</Text>
      : tab === 'in_washing' ? <Text style={[f.info, s.footer]}>{t('washing.footer.inWashing')}</Text>
        : <Text style={[f.info, s.footer]}><Text style={s.footerStrong}>{countText(t, 'washing.footer.inventory', washed.length, { kg: formatMilli(washedKg) })}</Text>{t('washing.footer.waiting')}</Text>;

  const renderItem = ({ item, index }: { item: Item; index: number }) => {
    const last = index === items.length - 1;
    const { coil } = item;
    const size = `${formatDecimal(coil.thicknessMm)} × ${formatDecimal(coil.widthMm, false)}`;
    const sizeSpoken = t('common.label.size', { thickness: formatDecimal(coil.thicknessMm), width: formatDecimal(coil.widthMm, false) });
    const openingSpoken = coil.isOpening ? t('common.label.opening') : '';

    if (item.kind === 'inventory') {
      const washedOn = formatShortDate(toIsoDate(new Date(item.coil.outAt ?? item.run.startedAt)), language);
      const diff = formatDiff(diffMilliOf(item.coil));
      return (
        <SwipeRow {...del.swipe(item.coil.id)}>
        {/* Tap opens the washed coil with Edit and Delete (EDT-001, FR-EDT-002). */}
        <Pressable onPress={() => router.push({ pathname: '/washing-coil', params: { id: item.coil.id } })} accessibilityRole="button"
          style={({ pressed }) => [f.grid, f.row, last ? f.rowLast : null, pressed ? f.rowPressed : null]}
          accessibilityLabel={[t('washing.label.inventory', {
            code: coil.childCode, opening: openingSpoken, date: washedOn, diff, size: sizeSpoken, kg: formatDecimal(item.coil.weightAfterKg ?? '0'),
          }), edited.has(item.coil.id) ? t('recEdit.tag') : ''].filter(Boolean).join(', ')}>
          <View style={f.colMain}>
            <View style={s.codeLine}>
              <Text style={f.id} numberOfLines={1}>{coil.childCode}</Text>
              {edited.has(item.coil.id) ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
            </View>
            <WithOpeningTag opening={coil.isOpening}><StatusLine dot={c.ok} text={t('washing.washedLine', { date: washedOn, diff })} /></WithOpeningTag>
          </View>
          <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{size}</Text>
          <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(item.coil.weightAfterKg ?? '0')}</Text>
        </Pressable>
        </SwipeRow>
      );
    }

    const isReady = item.kind === 'ready';
    const sub = fromParent(coil.parentCode, coil.isOpening,
      isReady ? t('washing.notWashed') : t('washing.inTankSince', { time: sinceText(new Date(item.run.startedAt), language) }), t);
    const open = () => (isReady
      ? router.push({ pathname: '/washing-start', params: { childId: item.coil.childId } })
      : router.push({ pathname: '/washing-weigh', params: { id: item.run.id, childId: item.coil.childId } }));
    return (
      <Pressable onPress={can(isReady ? 'washing.start' : 'washing.weigh_out') ? open : undefined} accessibilityRole="button" accessibilityHint={t(isReady ? 'washing.hint.start' : 'washing.hint.weigh')}
        accessibilityLabel={t('common.label.coilRow', { code: coil.childCode, opening: openingSpoken, sub, size: sizeSpoken, kg: formatDecimal(coil.weightBeforeKg) })}
        style={({ pressed }) => [f.grid, f.row, last ? f.rowLast : null, pressed ? f.rowPressed : null]}>
        <View style={f.colMain}>
          <Text style={f.id} numberOfLines={1}>{coil.childCode}</Text>
          <WithOpeningTag opening={coil.isOpening}><StatusLine dot={isReady ? c.ok : c.primary} text={sub} /></WithOpeningTag>
        </View>
        <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{size}</Text>
        <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(coil.weightBeforeKg)}</Text>
        <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} style={s.colChev} />
      </Pressable>
    );
  };

  return (
    <View style={f.screen} {...swipe}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('washing.title')} titleStyle={f.title} />
        <ActivityAction card="washing" />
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
  colSize: { width: 76 },
  colKg: { width: 60 },
  colChev: { width: 16 },
  placeholderRow: { minHeight: 52, paddingVertical: 6 },
  footer: { marginTop: 12 },
  footerStrong: { color: c.fg, fontWeight: '700' },
});
