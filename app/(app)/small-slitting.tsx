import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Menu, Searchbar, Text } from 'react-native-paper';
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
import { WithOpeningTag } from '@/src/features/opening/ui';
import { useBackTo } from '@/src/lib/use-back-to';

type Tab = 'available' | 'inventory' | 'history';
type Sort = 'width' | 'newest';
type Stock = StripStock;
type Item =
  | { kind: 'coil'; key: string; coil: SmallCandidate }
  | { kind: 'widthGroup'; key: string; widthMm: string; count: number; kg: number }
  | { kind: 'stock'; key: string; stock: Stock }
  | { kind: 'group'; key: string; operation: SmallOperation }
  | { kind: 'output'; key: string; operation: SmallOperation; output: SmallOutput };

const dateOf = (iso: string) => formatShortDate(toIsoDate(new Date(iso)));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Small slitting V2 (docs/29): exactly like Big Slitting, with a rolled coil as the parent (FR-SSL-001).
 * - Available coils (FR-SSL-002): rolled coils not yet slit; tap to record outputs.
 * - Inventory (FR-SSL-018, 021–023): strips waiting for Pipe making; Width and Sort dropdowns; grouped by width.
 * - History (FR-SSL-003): every operation with its strips, always open.
 */
/** FR-USR-017: opens with any small_slitting view; each tab needs its own view. */
export default function SmallSlittingRoute() {
  return <RequireAccess process="small_slitting"><SmallSlittingScreen /></RequireAccess>;
}

function SmallSlittingScreen() {
  const router = useRouter();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const { can } = useAccess();
  const insets = useSafeAreaInsets();
  const repository = useMemo(() => new SmallSlittingRepository(), []);
  const candidates = useSmallCandidates(repository);
  const operations = useSmallOperations(repository);
  const [search, setSearch] = useState('');
  const [picked, setTab] = useState<Tab>('available');
  const { tab, allowed } = useProcessTabs('small_slitting', picked, ['available', 'inventory', 'history']);
  const [width, setWidth] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('width');
  const [widthOpen, setWidthOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);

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
      <Searchbar placeholder="Search coil or strip ID" value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <CountBar<Tab> loading={candidates.isLoading || operations.isLoading} selected={tab} onSelect={setTab} items={[
        { key: 'available', label: 'Available coils', count: coils.length },
        { key: 'inventory', label: 'Inventory', count: stock.length },
        { key: 'history', label: 'History', count: ops.length },
      ]} show={allowed} />
      {tab === 'inventory' ? (
        <View style={s.filters}>
          <Menu visible={widthOpen} onDismiss={() => setWidthOpen(false)} anchor={
            <Pressable onPress={() => setWidthOpen(true)} accessibilityRole="button" style={[s.select, s.selectWide]}
              accessibilityLabel={`Width filter: ${selected === null ? 'all widths' : `${formatMilli(Number(selected))} millimetres`}. Change`}>
              <Text style={s.selectLabel}>Width</Text>
              <Text style={s.selectValue} numberOfLines={1}>{selected === null ? `All widths · ${stock.length}` : `${formatMilli(Number(selected))} mm · ${filteredStock.length}`}</Text>
              <MaterialCommunityIcons name="chevron-down" size={18} color={c.primary} />
            </Pressable>}>
            <Menu.Item onPress={() => { setWidth(null); setWidthOpen(false); }} title={`All widths · ${plural(stock.length, 'strip')}`}
              leadingIcon={selected === null ? 'check' : undefined} />
            {widthOptions.map((option) => (
              <Menu.Item key={option.milli} onPress={() => { setWidth(String(option.milli)); setWidthOpen(false); }}
                title={`${formatDecimal(option.widthMm, false)} mm · ${plural(option.count, 'strip')}`}
                leadingIcon={selected === String(option.milli) ? 'check' : undefined} />
            ))}
          </Menu>
          <Menu visible={sortOpen} onDismiss={() => setSortOpen(false)} anchor={
            <Pressable onPress={() => setSortOpen(true)} accessibilityRole="button" style={s.select}
              accessibilityLabel={`Sort: ${sort === 'width' ? 'width, then thickness' : 'newest first'}. Change`}>
              <Text style={s.selectLabel}>Sort</Text>
              <Text style={s.selectValue} numberOfLines={1}>{sort === 'width' ? 'Width, thickness' : 'Newest first'}</Text>
              <MaterialCommunityIcons name="chevron-down" size={18} color={c.primary} />
            </Pressable>}>
            <Menu.Item onPress={() => { setSort('width'); setSortOpen(false); }} title="Width, then thickness" leadingIcon={sort === 'width' ? 'check' : undefined} />
            <Menu.Item onPress={() => { setSort('newest'); setSortOpen(false); }} title="Newest first" leadingIcon={sort === 'newest' ? 'check' : undefined} />
          </Menu>
        </View>
      ) : null}
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>{tab === 'available' ? 'Coil · status' : tab === 'inventory' ? 'Strip · slit' : 'Strip · status'}</Text>
        <Text style={[f.thText, f.right, s.colSize]}>T × W mm</Text>
        <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
        {tab === 'available' ? <View style={s.colChev} /> : null}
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
      <Text style={f.messageText}>{term || selected !== null ? 'Nothing matches. Clear the search.'
        : tab === 'available' ? 'No rolled coils are ready to slit. Roll a coil first.'
          : tab === 'inventory' ? 'No strips waiting for Pipe making.' : 'No small slitting yet.'}</Text>
    </View>
  );

  const widthCount = widthOptions.length;
  const footer = items.length === 0 || loading || failed ? null
    : tab === 'available' ? <Text style={[f.info, s.footer]}>Tap a coil to slit it. kg is the weight after washing (rolling doesn&apos;t re-weigh).</Text>
      : tab === 'inventory'
        ? selected === null
          ? <Text style={[f.info, s.footer]}><Text style={s.strong}>Inventory: {plural(stock.length, 'strip')} · {formatMilli(stockKg)} kg</Text> in {plural(widthCount, 'width')}, waiting for Pipe making.</Text>
          : <Text style={[f.info, s.footer]}><Text style={s.strong}>{formatMilli(Number(selected))} mm: {plural(filteredStock.length, 'strip')} · {formatMilli(filteredKg)} kg</Text> · Inventory {plural(stock.length, 'strip')} · {formatMilli(stockKg)} kg.</Text>
        : null;

  const renderItem = ({ item, index }: { item: Item; index: number }) => {
    const last = index === items.length - 1;
    if (item.kind === 'coil') {
      const { coil } = item;
      return (
        <Pressable onPress={can('small_slitting.slit_coil') ? () => router.push({ pathname: '/small-slitting-record', params: { childId: coil.childId } }) : undefined}
          accessibilityRole="button" accessibilityHint="Opens Record outputs"
          accessibilityLabel={`${coil.coilCode}, ${coil.isOpening ? 'opening stock, ' : ''}rolled ${dateOf(coil.rolledAt)}, ${formatDecimal(coil.thicknessMm)} by ${formatDecimal(coil.widthMm, false)} millimetres, ${formatDecimal(coil.weightKg)} kilograms`}
          style={({ pressed }) => [f.grid, f.row, last ? f.rowLast : null, pressed ? f.rowPressed : null]}>
          <View style={f.colMain}>
            <Text style={f.id} numberOfLines={1}>{coil.coilCode}</Text>
            <WithOpeningTag opening={coil.isOpening}><StatusLine dot={c.ok} text={`Rolled ${dateOf(coil.rolledAt)}`} /></WithOpeningTag>
          </View>
          <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{formatDecimal(coil.thicknessMm)} × {formatDecimal(coil.widthMm, false)}</Text>
          <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(coil.weightKg)}</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} style={s.colChev} />
        </Pressable>
      );
    }
    if (item.kind === 'widthGroup') {
      return (
        <View style={[s.group, index > 0 ? s.groupGap : null]} accessible accessibilityLabel={`${formatDecimal(item.widthMm, false)} millimetres, ${plural(item.count, 'strip')}, ${formatMilli(item.kg)} kilograms`}>
          <Text style={[f.id, s.groupId]}>{formatDecimal(item.widthMm, false)} mm</Text>
          <Text style={[f.small, f.flex]}>{plural(item.count, 'strip')}</Text>
          <Text style={s.groupRight}>{formatMilli(item.kg)} kg</Text>
        </View>
      );
    }
    if (item.kind === 'stock') {
      const { strip, operation } = item.stock;
      return (
        <View accessible style={[f.grid, f.row, sort === 'width' ? s.child : null, last ? f.rowLast : null]}
          accessibilityLabel={`${strip.code}, slit ${formatShortDate(operation.operationDate)}, ${formatDecimal(strip.thicknessMm)} by ${formatDecimal(strip.widthMm ?? '0', false)} millimetres, ${formatDecimal(strip.weightKg)} kilograms`}>
          <View style={f.colMain}>
            <Text style={f.id} numberOfLines={1}>{strip.code}</Text>
            <StatusLine dot={c.ok} text={`Slit ${formatShortDate(operation.operationDate)}`} />
          </View>
          <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{formatDecimal(strip.thicknessMm)} × {formatDecimal(strip.widthMm ?? '0', false)}</Text>
          <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(strip.weightKg)}</Text>
        </View>
      );
    }
    if (item.kind === 'group') {
      const { operation } = item;
      return (
        <Pressable onPress={() => router.push({ pathname: '/small-slitting-operation', params: { id: operation.id } })}
          accessibilityRole="button" accessibilityHint="Opens the operation"
          accessibilityLabel={`Coil ${operation.coilCode}, completed, ${formatShortDate(operation.operationDate)}`}
          style={({ pressed }) => [s.group, index > 0 ? s.groupGap : null, pressed ? f.rowPressed : null]}>
          <Text style={[f.id, s.groupId]} numberOfLines={1}>{operation.coilCode}</Text>
          <View style={f.flex}><StatusLine dot={c.outline} text={formatShortDate(operation.operationDate)} /></View>
          <Text style={s.groupRight}>Completed</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} />
        </Pressable>
      );
    }
    const { output, operation } = item;
    const status = outputLabel(output);
    return (
      <Pressable onPress={() => router.push({ pathname: '/small-slitting-operation', params: { id: operation.id } })}
        accessibilityRole="button" accessibilityHint="Opens the operation"
        accessibilityLabel={`${output.code}, ${status.label}, ${output.widthMm ? `${formatDecimal(output.thicknessMm)} by ${formatDecimal(output.widthMm, false)} millimetres` : 'no width'}, ${formatDecimal(output.weightKg)} kilograms`}
        style={({ pressed }) => [f.grid, f.row, s.child, last ? f.rowLast : null, pressed ? f.rowPressed : null]}>
        <View style={f.colMain}>
          <Text style={f.id} numberOfLines={1}>{output.code}</Text>
          <StatusLine dot={status.dot} text={status.label} />
        </View>
        <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{output.widthMm ? `${formatDecimal(output.thicknessMm)} × ${formatDecimal(output.widthMm, false)}` : '–'}</Text>
        <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(output.weightKg)}</Text>
      </Pressable>
    );
  };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title="Small slitting" titleStyle={f.title} />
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
        renderItem={renderItem}
      />
    </View>
  );
}

const s = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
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
