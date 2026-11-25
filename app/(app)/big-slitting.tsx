import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Searchbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { useBigSlittingOperations, useReadyParentCoils, useSlittingTolerance } from '@/src/features/slitting/hooks';
import type { BigSlittingChild, BigSlittingOperation, ParentCoil } from '@/src/features/slitting/models';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { completionOutcome, formatMilli, operationBalance, pctToMilli } from '@/src/features/slitting/slitting-math';
import { childLabel, CountBar, flowStyles as f, operationStatusDisplay, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';

type Tab = 'available' | 'history';
type Item =
  | { kind: 'inProgress'; key: string; operation: BigSlittingOperation }
  | { kind: 'ready'; key: string; parent: ParentCoil }
  | { kind: 'group'; key: string; operation: BigSlittingOperation }
  | { kind: 'child'; key: string; operation: BigSlittingOperation; child: BigSlittingChild };

const weightLeftMilli = (operation: BigSlittingOperation) => operationBalance(operation).weightLeft;
const byChildCode = (a: BigSlittingChild, b: BigSlittingChild) => a.childCode.localeCompare(b.childCode, undefined, { numeric: true });

/**
 * Big Slitting V2 (docs/26): two tabs.
 * - Available coils (FR-SLT-009/010): work list. Unfinished parents saved before DEC-036 first (kg left), then received parents
 *   with no operation. Tapping a coil opens Record outputs. No New slitting button, no Choose parent screen.
 * - History (FR-SLT-024): every operation grouped with its slit coils, always open.
 */
export default function BigSlittingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const repository = useMemo(() => new SlittingRepository(), []);
  const operations = useBigSlittingOperations(repository);
  const ready = useReadyParentCoils(repository);
  const tolerance = useSlittingTolerance(repository);
  const toleranceMilli = tolerance.data === undefined ? null : pctToMilli(tolerance.data);
  // FR-SLT-027: an operation already within the tolerance is marked ready to complete.
  const isReadyToComplete = (operation: BigSlittingOperation) => {
    if (toleranceMilli === null) return false;
    const balance = operationBalance(operation);
    return completionOutcome(balance.weightLeft, balance.parentWeight, toleranceMilli) === 'tolerance';
  };
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<Tab>('available');

  const allOps = useMemo(() => operations.data ?? [], [operations.data]);
  const inProgress = useMemo(() => allOps.filter((operation) => operation.status === 'in_progress'), [allOps]);
  const readyParents = useMemo(() => ready.data ?? [], [ready.data]);
  const loading = operations.isLoading || (tab === 'available' && ready.isLoading);
  const failed = operations.isError || (tab === 'available' && ready.isError);

  const items = useMemo<Item[]>(() => {
    const term = search.trim().toLowerCase();
    const matches = (code: string) => !term || code.toLowerCase().includes(term);
    if (tab === 'available') {
      return [
        ...inProgress
          .filter((operation) => matches(operation.parentCoilCode) || operation.children.some((child) => matches(child.childCode)))
          .map((operation) => ({ kind: 'inProgress' as const, key: `op-${operation.id}`, operation })),
        ...readyParents.filter((parent) => matches(parent.coilId)).map((parent) => ({ kind: 'ready' as const, key: `p-${parent.id}`, parent })),
      ];
    }
    // History: parent header then its slit coils. A search on a child ID shows only the matching children.
    return allOps.flatMap((operation) => {
      const parentMatches = matches(operation.parentCoilCode);
      const children = [...operation.children].sort(byChildCode).filter((child) => parentMatches || matches(child.childCode));
      if (!parentMatches && children.length === 0) return [];
      return [
        { kind: 'group' as const, key: `g-${operation.id}`, operation },
        ...children.map((child) => ({ kind: 'child' as const, key: child.id, operation, child })),
      ];
    });
  }, [allOps, inProgress, readyParents, search, tab]);

  const record = (parentId: string) => router.push({ pathname: '/slitting-record', params: { parentId } });
  const openOperation = (operation: BigSlittingOperation) => router.push({ pathname: '/big-slitting-operation', params: { id: operation.id } });
  const refetch = () => { void operations.refetch(); void ready.refetch(); };

  const header = (
    <View style={s.header}>
      <CountBar<Tab> loading={operations.isLoading || ready.isLoading} selected={tab} onSelect={setTab} items={[
        { key: 'available', label: 'Available coils', count: inProgress.length + readyParents.length },
        { key: 'history', label: 'History', count: allOps.length },
      ]} />
      <Searchbar placeholder="Search parent or child coil ID" value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>{tab === 'available' ? 'Coil · status' : 'Slit coil · parent'}</Text>
        <Text style={[f.thText, f.right, s.colSize]}>T × W mm</Text>
        <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
        {tab === 'available' ? <View style={s.colChev} /> : null}
      </View>
    </View>
  );

  const empty = loading ? (
    <View style={f.tableBody}>{[0, 1, 2, 3, 4].map((i) => <View key={i} style={[f.grid, s.placeholderRow]}><View style={f.placeholder} /></View>)}</View>
  ) : failed ? (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>Couldn&apos;t load coils. Check your connection.</Text>
      <Button mode="outlined" onPress={refetch}>Retry</Button>
    </View>
  ) : (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>{search.trim()
        ? 'No coils match. Clear the search.'
        : tab === 'available' ? 'No coils are ready to slit. Receive a coil first.' : 'No slitting yet. Slit a coil from Available coils.'}</Text>
    </View>
  );

  const renderItem = ({ item, index }: { item: Item; index: number }) => {
    const isLastRow = index === items.length - 1;

    if (item.kind === 'inProgress' || item.kind === 'ready') {
      const isOp = item.kind === 'inProgress';
      const code = isOp ? item.operation.parentCoilCode : item.parent.coilId;
      const thickness = isOp ? item.operation.parentThicknessMm : item.parent.thicknessMm;
      const width = isOp ? item.operation.parentWidthMm : item.parent.widthMm;
      const kg = isOp ? formatMilli(weightLeftMilli(item.operation)) : formatDecimal(item.parent.originalWeightKg);
      const sub = isOp
        ? isReadyToComplete(item.operation) ? 'Within tolerance · ready to complete' : 'Not finished · kg left'
        : `Received ${formatShortDate(item.parent.receivedDate)}`;
      const parentId = isOp ? item.operation.parentCoilId : item.parent.id;
      return (
        <Pressable onPress={() => record(parentId)} accessibilityRole="button" accessibilityHint="Opens Record outputs"
          accessibilityLabel={`${code}, ${isOp ? `not finished, ${kg} kilograms left` : `received ${formatShortDate(item.parent.receivedDate)}, ${kg} kilograms`}, ${formatDecimal(thickness)} by ${formatDecimal(width, false)} millimetres`}
          style={({ pressed }) => [f.grid, f.row, isLastRow ? f.rowLast : null, pressed ? f.rowPressed : null]}>
          <View style={f.colMain}>
            <Text style={f.id} numberOfLines={1}>{code}</Text>
            <StatusLine dot={isOp ? c.primary : c.ok} text={sub} />
          </View>
          <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{formatDecimal(thickness)} × {formatDecimal(width, false)}</Text>
          <Text style={[f.nv, f.right, s.colKg, isOp ? f.nvLeft : f.nvBold]} numberOfLines={1}>{kg}</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} style={s.colChev} />
        </Pressable>
      );
    }

    const { operation } = item;
    if (item.kind === 'group') {
      const left = weightLeftMilli(operation);
      const open = operation.status === 'in_progress';
      const status = operationStatusDisplay[operation.status];
      return (
        <Pressable onPress={() => openOperation(operation)} accessibilityRole="button" accessibilityHint="Opens the operation"
          accessibilityLabel={`Parent ${operation.parentCoilCode}, ${open ? `not finished, ${formatMilli(left)} kilograms left` : 'completed'}, ${formatShortDate(operation.operationDate)}`}
          style={({ pressed }) => [s.group, index > 0 ? s.groupGap : null, isLastRow ? f.rowLast : null, pressed ? f.rowPressed : null]}>
          <Text style={[f.id, s.groupId]} numberOfLines={1}>{operation.parentCoilCode}</Text>
          <View style={s.groupSub}><StatusLine dot={status.dot} text={open ? `Not finished · ${formatShortDate(operation.operationDate)}` : formatShortDate(operation.operationDate)} /></View>
          <Text style={[s.groupRight, open ? f.nvLeft : null]}>{open ? `${formatMilli(left)} kg left` : 'Completed'}</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} />
        </Pressable>
      );
    }

    const { child } = item;
    const childStatus = childLabel(child);
    const size = child.isToleranceWaste ? `${formatDecimal(operation.parentThicknessMm)} × –` : `${formatDecimal(operation.parentThicknessMm)} × ${formatDecimal(child.widthMm, false)}`;
    return (
      <Pressable onPress={() => openOperation(operation)} accessibilityRole="button" accessibilityHint="Opens the parent operation"
        accessibilityLabel={`${child.childCode}, from ${operation.parentCoilCode}, ${childStatus.label}, ${child.isToleranceWaste ? 'no width' : `${formatDecimal(operation.parentThicknessMm)} by ${formatDecimal(child.widthMm, false)} millimetres`}, ${formatDecimal(child.weightKg)} kilograms`}
        style={({ pressed }) => [f.grid, f.row, s.child, isLastRow ? f.rowLast : null, pressed ? f.rowPressed : null]}>
        <View style={f.colMain}>
          <Text style={f.id} numberOfLines={1}>{child.childCode}</Text>
          <StatusLine dot={childStatus.dot} text={`From ${operation.parentCoilCode} · ${childStatus.label}`} />
        </View>
        <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{size}</Text>
        <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(child.weightKg)}</Text>
      </Pressable>
    );
  };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={() => router.navigate('/dashboard')} />
        <Appbar.Content title="Big Slitting" titleStyle={f.title} />
      </Appbar.Header>
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshing={operations.isRefetching || ready.isRefetching}
        onRefresh={refetch}
        renderItem={renderItem}
      />
    </View>
  );
}

const s = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  header: { gap: 10 },
  colSize: { width: 84 },
  colKg: { width: 60 },
  colChev: { width: 16 },
  placeholderRow: { minHeight: 52, paddingVertical: 6 },
  group: {
    alignItems: 'center', backgroundColor: c.screen, borderBottomColor: c.soft, borderBottomWidth: 1,
    borderLeftColor: c.line, borderLeftWidth: 1, borderRightColor: c.line, borderRightWidth: 1,
    flexDirection: 'row', gap: 8, minHeight: 40, paddingHorizontal: 10,
  },
  groupGap: { borderTopColor: c.line, borderTopWidth: 1 },
  groupId: { flexShrink: 0 },
  groupSub: { flex: 1, minWidth: 0 },
  groupRight: { color: c.body, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  child: { minHeight: 42, paddingLeft: 22 },
});
