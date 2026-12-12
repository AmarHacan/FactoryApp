import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Menu, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatShortDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { CountBar, flowStyles as f, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';
import { useSmallCandidates, useSmallOperations } from '@/src/features/small-slitting/hooks';
import { smallSlittingAvailable, smallSlittingStock, type StripStock } from '@/src/features/home/process-counts';
import type { SmallCandidate, SmallOperation, SmallOutput } from '@/src/features/small-slitting/models';
import { outputLabel } from '@/src/features/small-slitting/output-label';
import { SmallSlittingRepository } from '@/src/features/small-slitting/repository';
import { formatMilli, storedToMilli } from '@/src/features/small-slitting/small-slitting-math';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess, useProcessTabs } from '@/src/features/access/hooks';
import { SwipeRow } from '@/src/features/access/ui';
import { ActivityAction, useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { useEditedIds } from '@/src/features/process-edit/hooks';
import { useTabSwipe } from '@/src/lib/use-tab-swipe';
import { WithOpeningTag } from '@/src/features/opening/ui';
import { useRollingWeighs } from '@/src/features/rolling/hooks';
import { RollingRepository } from '@/src/features/rolling/repository';
import { useText } from '@/src/i18n/language';
import { countText, type Language } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';

type Tab = 'available' | 'inventory' | 'history';
const TABS: readonly Tab[] = ['available', 'inventory', 'history'];
type Sort = 'width' | 'newest';
type Stock = StripStock;
type Item =
  | { kind: 'coil'; key: string; coil: SmallCandidate }
  | { kind: 'widthGroup'; key: string; widthMm: string; count: number; kg: number }
  | { kind: 'stock'; key: string; stock: Stock }
  | { kind: 'group'; key: string; operation: SmallOperation }
  | { kind: 'output'; key: string; operation: SmallOperation; output: SmallOutput };

const dateOf = (iso: string, language: Language) => formatShortDate(toIsoDate(new Date(iso)), language);

/**
 * Small slitting V2 (docs/29): exactly like Big Slitting, with a rolled coil as the parent (FR-SSL-001).
 * - Available coils (FR-SSL-002): rolled coils not yet slit; tap to record outputs.
 * - Inventory (FR-SSL-018, 021–023): strips waiting for Pipe making; Width and Sort dropdowns; grouped by width. With
 *   Small slitting's Delete tick a strip swipes left to delete its whole small slitting (docs/44 D5, DEL-SS).
 * - History (FR-SSL-003): every operation with its strips, always open.
 */
/** FR-USR-017: opens with any small_slitting view; each tab needs its own view. */
export default function SmallSlittingRoute() {
  return <RequireAccess process="small_slitting"><SmallSlittingScreen /></RequireAccess>;
}

function SmallSlittingScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const strips = (n: number) => countText(t, 'smallSlitting.strips', n);
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const { can } = useAccess();
  const insets = useSafeAreaInsets();
  const repository = useMemo(() => new SmallSlittingRepository(), []);
  const candidates = useSmallCandidates(repository);
  const operations = useSmallOperations(repository);
  // kg is the weight after rolling once PROP-025 is applied (FR-ROL-008); the wash weight before that.
  const rollingRepository = useMemo(() => new RollingRepository(), []);
  const weighs = useRollingWeighs(rollingRepository).data === true;
  const [search, setSearch] = useState('');
  const [picked, setTab] = useState<Tab>('available');
  const { tab, allowed } = useProcessTabs('small_slitting', picked, TABS);
  const swipe = useTabSwipe(TABS.filter(allowed), tab, setTab);
  const [width, setWidth] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('width');
  const [widthOpen, setWidthOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);
  const del = useInventoryDelete('small_slitting', (message, tone) => setToast({ message, tone }), operations.data);
  const edited = useEditedIds('small_slitting');
  const openOperation = (id: string) => router.push({ pathname: '/small-slitting-operation', params: { id } });

  const coils = useMemo(() => smallSlittingAvailable(candidates.data ?? []), [candidates.data]);
  const ops = useMemo(() => operations.data ?? [], [operations.data]);
  // Inventory strips and Available coils come from the same functions as Home's figures (FR-APP-011).
  const stock = useMemo<Stock[]>(() => smallSlittingStock(ops), [ops]);
  const stockKg = stock.reduce((sum, item) => sum + storedToMilli(item.strip.weightKg), 0);
  // Width options: every strip width in Inventory, narrowest first, with counts (FR-SSL-021).
  const widthOptions = useMemo(() => {
    const counts = new Map<number, { widthMm: string; count: number }>();
    for (const item of stock) {
      const milli = storedToMilli(item.strip.widthMm ?? '0');
      const entry = counts.get(milli) ?? { widthMm: item.strip.widthMm ?? '0', count: 0 };
      entry.count += 1;
      counts.set(milli, entry);
    }
    return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([milli, entry]) => ({ milli, ...entry }));
  }, [stock]);
  // If the chosen width disappears, return to All widths.
  const selected = width !== null && widthOptions.some((option) => String(option.milli) === width) ? width : null;

  const term = search.trim().toLowerCase();
  const matches = (...texts: string[]) => !term || texts.some((value) => value.toLowerCase().includes(term));
  const filteredStock = stock
    .filter((item) => selected === null || String(storedToMilli(item.strip.widthMm ?? '0')) === selected)
    .filter((item) => matches(item.strip.code, item.operation.coilCode, item.operation.reference ?? ''));
  const filteredKg = filteredStock.reduce((sum, item) => sum + storedToMilli(item.strip.weightKg), 0);

  const items: Item[] = (() => {
    if (tab === 'available') {
      return coils.filter((coil) => matches(coil.coilCode)).map((coil) => ({ kind: 'coil' as const, key: coil.childId, coil }));
    }
    if (tab === 'inventory') {
      if (sort === 'newest') {
        return [...filteredStock].sort((a, b) => b.strip.createdAt.localeCompare(a.strip.createdAt) || a.strip.code.localeCompare(b.strip.code, undefined, { numeric: true }))
          .map((item) => ({ kind: 'stock' as const, key: item.strip.id, stock: item }));
      }
      // Width, then thickness (FR-SSL-022, 023): groups narrowest first; thinnest first, then newest, inside each.
      const groups = new Map<number, Stock[]>();
      for (const item of filteredStock) {
        const milli = storedToMilli(item.strip.widthMm ?? '0');
        groups.set(milli, [...(groups.get(milli) ?? []), item]);
      }
      return [...groups.entries()].sort((a, b) => a[0] - b[0]).flatMap(([milli, list]) => {
        const sorted = [...list].sort((a, b) => storedToMilli(a.strip.thicknessMm) - storedToMilli(b.strip.thicknessMm)
          || b.strip.createdAt.localeCompare(a.strip.createdAt) || a.strip.code.localeCompare(b.strip.code, undefined, { numeric: true }));
        return [
          { kind: 'widthGroup' as const, key: `w-${milli}`, widthMm: list[0]?.strip.widthMm ?? '0', count: list.length, kg: list.reduce((sum, item) => sum + storedToMilli(item.strip.weightKg), 0) },
          ...sorted.map((item) => ({ kind: 'stock' as const, key: item.strip.id, stock: item })),
        ];
      });
    }
    return ops.flatMap((operation) => {
      const coilMatches = matches(operation.coilCode, operation.reference ?? '');
      const outputs = operation.outputs.filter((output) => coilMatches || matches(output.code));
      if (!coilMatches && outputs.length === 0) return [];
      return [
        { kind: 'group' as const, key: `g-${operation.id}`, operation },
        ...outputs.map((output) => ({ kind: 'output' as const, key: output.id, operation, output })),
      ];
    });
  })();

  const loading = tab === 'available' ? candidates.isLoading : operations.isLoading;
  const failed = tab === 'available' ? candidates.isError : operations.isError;
  const refetch = () => { void candidates.refetch(); void operations.refetch(); };

  const header = (
    <View style={s.header}>
      <Searchbar placeholder={t('smallSlitting.search')} value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <CountBar<Tab> loading={candidates.isLoading || operations.isLoading} selected={tab} onSelect={setTab} items={[
        { key: 'available', label: t('slitting.tab.available'), count: coils.length },
        { key: 'inventory', label: t('common.inventory'), count: stock.length },
        { key: 'history', label: t('common.history'), count: ops.length },
      ]} show={allowed} />
      {tab === 'inventory' ? (
        <View style={s.filters}>
          <Menu visible={widthOpen} onDismiss={() => setWidthOpen(false)} anchor={
            <Pressable onPress={() => setWidthOpen(true)} accessibilityRole="button" style={[s.select, s.selectWide]}
              accessibilityLabel={t('smallSlitting.width.label', {
                value: selected === null ? t('smallSlitting.width.all') : t('smallSlitting.width.mm', { mm: formatMilli(Number(selected)) }),
              })}>
              <Text style={s.selectLabel}>{t('smallSlitting.width')}</Text>
              <Text style={s.selectValue} numberOfLines={1}>{selected === null ? t('smallSlitting.width.allCount', { n: stock.length }) : `${formatMilli(Number(selected))} mm · ${filteredStock.length}`}</Text>
              <MaterialCommunityIcons name="chevron-down" size={18} color={c.primary} />
            </Pressable>}>
            <Menu.Item onPress={() => { setWidth(null); setWidthOpen(false); }} title={countText(t, 'smallSlitting.width.allStrips', stock.length)}
              leadingIcon={selected === null ? 'check' : undefined} />
            {widthOptions.map((option) => (
              <Menu.Item key={option.milli} onPress={() => { setWidth(String(option.milli)); setWidthOpen(false); }}
                title={countText(t, 'smallSlitting.width.option', option.count, { mm: formatDecimal(option.widthMm, false) })}
                leadingIcon={selected === String(option.milli) ? 'check' : undefined} />
            ))}
          </Menu>
          <Menu visible={sortOpen} onDismiss={() => setSortOpen(false)} anchor={
            <Pressable onPress={() => setSortOpen(true)} accessibilityRole="button" style={s.select}
              accessibilityLabel={t('smallSlitting.sort.label', { value: t(sort === 'width' ? 'smallSlitting.sort.widthSpoken' : 'smallSlitting.sort.newestSpoken') })}>
              <Text style={s.selectLabel}>{t('smallSlitting.sort')}</Text>
              <Text style={s.selectValue} numberOfLines={1}>{t(sort === 'width' ? 'smallSlitting.sort.widthShort' : 'smallSlitting.sort.newest')}</Text>
              <MaterialCommunityIcons name="chevron-down" size={18} color={c.primary} />
            </Pressable>}>
            <Menu.Item onPress={() => { setSort('width'); setSortOpen(false); }} title={t('smallSlitting.sort.width')} leadingIcon={sort === 'width' ? 'check' : undefined} />
            <Menu.Item onPress={() => { setSort('newest'); setSortOpen(false); }} title={t('smallSlitting.sort.newest')} leadingIcon={sort === 'newest' ? 'check' : undefined} />
          </Menu>
        </View>
      ) : null}
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>{t(tab === 'available' ? 'smallSlitting.col.available' : tab === 'inventory' ? 'smallSlitting.col.inventory' : 'smallSlitting.col.history')}</Text>
        <Text style={[f.thText, f.right, s.colSize]}>{t('common.col.twmm')}</Text>
        <Text style={[f.thText, f.right, s.colKg]}>{t('common.col.kg')}</Text>
        {tab === 'available' ? <View style={s.colChev} /> : null}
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
      <Text style={f.messageText}>{term || selected !== null ? t('common.searchNoMatch')
        : t(tab === 'available' ? 'smallSlitting.empty.available' : tab === 'inventory' ? 'smallSlitting.empty.inventory' : 'smallSlitting.empty.history')}</Text>
    </View>
  );

  const widthCount = widthOptions.length;
  const footer = items.length === 0 || loading || failed ? null
    : tab === 'available' ? <Text style={[f.info, s.footer]}>{t(weighs ? 'smallSlitting.footer.availableRolled' : 'smallSlitting.footer.available')}</Text>
      : tab === 'inventory'
        ? selected === null
          ? <Text style={[f.info, s.footer]}><Text style={s.strong}>{t('smallSlitting.footer.all', { strips: strips(stock.length), kg: formatMilli(stockKg) })}</Text>{t('smallSlitting.footer.allRest', { widths: countText(t, 'smallSlitting.widths', widthCount) })}</Text>
          : <Text style={[f.info, s.footer]}><Text style={s.strong}>{t('smallSlitting.footer.width', { mm: formatMilli(Number(selected)), strips: strips(filteredStock.length), kg: formatMilli(filteredKg) })}</Text>{t('smallSlitting.footer.widthRest', { strips: strips(stock.length), kg: formatMilli(stockKg) })}</Text>
        : null;

  const renderItem = ({ item, index }: { item: Item; index: number }) => {
    const last = index === items.length - 1;
    if (item.kind === 'coil') {
      const { coil } = item;
      return (
        <Pressable onPress={can('small_slitting.slit_coil') ? () => router.push({ pathname: '/small-slitting-record', params: { childId: coil.childId } }) : undefined}
          accessibilityRole="button" accessibilityHint={t('slitting.hint.record')}
          accessibilityLabel={t('smallSlitting.label.coil', {
            code: coil.coilCode, opening: coil.isOpening ? t('common.label.opening') : '', date: dateOf(coil.rolledAt, language), kg: formatDecimal(coil.weightKg),
            size: t('common.label.size', { thickness: formatDecimal(coil.thicknessMm), width: formatDecimal(coil.widthMm, false) }),
          })}
          style={({ pressed }) => [f.grid, f.row, last ? f.rowLast : null, pressed ? f.rowPressed : null]}>
          <View style={f.colMain}>
            <Text style={f.id} numberOfLines={1}>{coil.coilCode}</Text>
            <WithOpeningTag opening={coil.isOpening}><StatusLine dot={c.ok} text={t('smallSlitting.rolledDate', { date: dateOf(coil.rolledAt, language) })} /></WithOpeningTag>
          </View>
          <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{formatDecimal(coil.thicknessMm)} × {formatDecimal(coil.widthMm, false)}</Text>
          <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(coil.weightKg)}</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} style={s.colChev} />
        </Pressable>
      );
    }
    if (item.kind === 'widthGroup') {
      return (
        <View style={[s.group, index > 0 ? s.groupGap : null]} accessible accessibilityLabel={t('smallSlitting.label.widthGroup', { mm: formatDecimal(item.widthMm, false), strips: strips(item.count), kg: formatMilli(item.kg) })}>
          <Text style={[f.id, s.groupId]}>{formatDecimal(item.widthMm, false)} mm</Text>
          <Text style={[f.small, f.flex]}>{strips(item.count)}</Text>
          <Text style={s.groupRight}>{formatMilli(item.kg)} kg</Text>
        </View>
      );
    }
    if (item.kind === 'stock') {
      const { strip, operation } = item.stock;
      return (
        <SwipeRow {...del.swipe(strip.id)}>
        {/* Tap opens the slitting with Edit and Delete (EDT-001, FR-EDT-002). */}
        <Pressable onPress={() => openOperation(operation.id)} accessibilityRole="button" accessibilityHint={t('slitting.hint.operation')}
          style={({ pressed }) => [f.grid, f.row, sort === 'width' ? s.child : null, last ? f.rowLast : null, pressed ? f.rowPressed : null]}
          accessibilityLabel={t('smallSlitting.label.strip', {
            code: strip.code, date: formatShortDate(operation.operationDate, language), kg: formatDecimal(strip.weightKg),
            size: t('common.label.size', { thickness: formatDecimal(strip.thicknessMm), width: formatDecimal(strip.widthMm ?? '0', false) }),
          })}>
          <View style={f.colMain}>
            <View style={s.codeLine}>
              <Text style={f.id} numberOfLines={1}>{strip.code}</Text>
              {edited.has(strip.id) ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
            </View>
            <StatusLine dot={c.ok} text={t('slitting.slitDate', { date: formatShortDate(operation.operationDate, language) })} />
          </View>
          <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{formatDecimal(strip.thicknessMm)} × {formatDecimal(strip.widthMm ?? '0', false)}</Text>
          <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(strip.weightKg)}</Text>
        </Pressable>
        </SwipeRow>
      );
    }
    if (item.kind === 'group') {
      const { operation } = item;
      return (
        <Pressable onPress={() => openOperation(operation.id)}
          accessibilityRole="button" accessibilityHint={t('slitting.hint.operation')}
          accessibilityLabel={t('smallSlitting.label.group', { code: operation.coilCode, date: formatShortDate(operation.operationDate, language) })}
          style={({ pressed }) => [s.group, index > 0 ? s.groupGap : null, pressed ? f.rowPressed : null]}>
          <Text style={[f.id, s.groupId]} numberOfLines={1}>{operation.coilCode}</Text>
          {edited.has(operation.id) ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
          <View style={f.flex}><StatusLine dot={c.outline} text={formatShortDate(operation.operationDate, language)} /></View>
          <Text style={s.groupRight}>{t('slitting.status.completed')}</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} />
        </Pressable>
      );
    }
    const { output, operation } = item;
    const status = outputLabel(output, t);
    return (
      <Pressable onPress={() => openOperation(operation.id)}
        accessibilityRole="button" accessibilityHint={t('slitting.hint.operation')}
        accessibilityLabel={t('smallSlitting.label.output', {
          code: output.code, status: status.label, kg: formatDecimal(output.weightKg),
          size: output.widthMm ? t('common.label.size', { thickness: formatDecimal(output.thicknessMm), width: formatDecimal(output.widthMm, false) }) : t('slitting.noWidth'),
        })}
        style={({ pressed }) => [f.grid, f.row, s.child, last ? f.rowLast : null, pressed ? f.rowPressed : null]}>
        <View style={f.colMain}>
          <View style={s.codeLine}>
            <Text style={f.id} numberOfLines={1}>{output.code}</Text>
            {edited.has(output.id) ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
          </View>
          <StatusLine dot={status.dot} text={status.label} />
        </View>
        <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{output.widthMm ? `${formatDecimal(output.thicknessMm)} × ${formatDecimal(output.widthMm, false)}` : '–'}</Text>
        <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(output.weightKg)}</Text>
      </Pressable>
    );
  };

  return (
    <View style={f.screen} {...swipe}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('smallSlitting.title')} titleStyle={f.title} />
        <ActivityAction card="small_slitting" />
      </Appbar.Header>
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshing={candidates.isRefetching || operations.isRefetching}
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
  content: { padding: 14, paddingBottom: 32 },
  codeLine: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  editedTag: { backgroundColor: c.warnBg, borderRadius: 4, color: c.warnFg, fontSize: 10.5, fontWeight: '600', marginRight: 6, overflow: 'hidden', paddingHorizontal: 5 },
  header: { gap: 10 },
  filters: { flexDirection: 'row', gap: 8 },
  select: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.outline, borderRadius: 10, borderWidth: 1, flexDirection: 'row', gap: 6, height: 42, paddingHorizontal: 10 },
  selectWide: { flexGrow: 1 },
  selectLabel: { color: c.muted, fontSize: 12 },
  selectValue: { color: c.fg, flexShrink: 1, fontSize: 13.5, fontWeight: '600' },
  colSize: { width: 80 },
  colKg: { width: 60 },
  colChev: { width: 16 },
  placeholderRow: { minHeight: 52, paddingVertical: 6 },
  footer: { marginTop: 12 },
  strong: { color: c.fg, fontWeight: '700' },
  group: { alignItems: 'center', backgroundColor: c.screen, borderColor: c.line, borderWidth: 1, flexDirection: 'row', gap: 8, minHeight: 40, paddingHorizontal: 10 },
  groupGap: { marginTop: 8 },
  groupId: { flexShrink: 0 },
  groupRight: { color: c.fg, fontSize: 12.5, fontVariant: ['tabular-nums'], fontWeight: '600' },
  child: { paddingLeft: 20 },
});
