import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { useBigSlittingOperations, useReadyParentCoils, useSlittingInventory } from '@/src/features/slitting/hooks';
import { bigSlittingAvailable } from '@/src/features/home/process-counts';
import type { BigSlittingChild, BigSlittingOperation, InventoryCoil, ParentCoil } from '@/src/features/slitting/models';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { completedWithoutCheck, differenceText, formatMilli, operationBalance, storedToMilli, weightDifference } from '@/src/features/slitting/slitting-math';
import { childLabel, CountBar, flowStyles as f, operationStatusDisplay, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess, useProcessTabs } from '@/src/features/access/hooks';
import { SwipeRow } from '@/src/features/access/ui';
import { ActivityAction, useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { useEditedIds } from '@/src/features/process-edit/hooks';
import { useTabSwipe } from '@/src/lib/use-tab-swipe';
import { useText } from '@/src/i18n/language';
import { countText } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';

type Tab = 'available' | 'inventory' | 'history';
const TABS: readonly Tab[] = ['available', 'inventory', 'history'];
type Item =
  | { kind: 'inProgress'; key: string; operation: BigSlittingOperation }
  | { kind: 'ready'; key: string; parent: ParentCoil }
  | { kind: 'stock'; key: string; coil: InventoryCoil }
  | { kind: 'group'; key: string; operation: BigSlittingOperation }
  | { kind: 'child'; key: string; operation: BigSlittingOperation; child: BigSlittingChild };

const weightLeftMilli = (operation: BigSlittingOperation) => operationBalance(operation).weightLeft;
const byChildCode = (a: BigSlittingChild, b: BigSlittingChild) => a.childCode.localeCompare(b.childCode, undefined, { numeric: true });

/**
 * Big Slitting V2 (docs/26): three tabs.
 * - Available coils (FR-SLT-009/010): work list. Unfinished parents saved before DEC-036 first (kg left), then received parents
 *   with no operation. Tapping a coil opens Record outputs. No New slitting button, no Choose parent screen.
 * - Inventory (FR-SLT-031): slit coils not yet acid washed, newest slit first. With Big slitting's Delete tick a coil
 *   swipes left to delete its whole slitting (docs/44 D2, DEL-BS); the clock icon opens Activity.
 * - History (FR-SLT-024): every operation grouped with its slit coils, always open. Child rows show the status only.
 */
/** FR-USR-017: opens with any big_slitting view; each tab needs its own view. */
export default function BigSlittingRoute() {
  return <RequireAccess process="big_slitting"><BigSlittingScreen /></RequireAccess>;
}

function BigSlittingScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const { can } = useAccess();
  const canSlit = can('big_slitting.slit_coil');
  const insets = useSafeAreaInsets();
  const repository = useMemo(() => new SlittingRepository(), []);
  const operations = useBigSlittingOperations(repository);
  const ready = useReadyParentCoils(repository);
  const inventory = useSlittingInventory(repository);
  const [search, setSearch] = useState('');
  const [picked, setTab] = useState<Tab>('available');
  const { tab, allowed } = useProcessTabs('big_slitting', picked, TABS);
  const swipe = useTabSwipe(TABS.filter(allowed), tab, setTab);
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);
  const del = useInventoryDelete('big_slitting', (message, tone) => setToast({ message, tone }), inventory.data);
  const edited = useEditedIds('big_slitting');

  const allOps = useMemo(() => operations.data ?? [], [operations.data]);
  // Available coils = not-finished operations + coils ready to slit, the same function as Home's figure (FR-APP-011).
  const { inProgress, ready: readyParents } = useMemo(() => bigSlittingAvailable(allOps, ready.data ?? []), [allOps, ready.data]);
  const stock = useMemo(() => inventory.data ?? [], [inventory.data]);
  const loading = tab === 'inventory' ? inventory.isLoading : operations.isLoading || (tab === 'available' && ready.isLoading);
  const failed = tab === 'inventory' ? inventory.isError : operations.isError || (tab === 'available' && ready.isError);
  const stockKg = useMemo(() => stock.reduce((sum, coil) => sum + storedToMilli(coil.weightKg), 0), [stock]);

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
    if (tab === 'inventory') {
      return stock.filter((coil) => matches(coil.childCode) || matches(coil.parentCode))
        .map((coil) => ({ kind: 'stock' as const, key: `s-${coil.id}`, coil }));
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
  }, [allOps, inProgress, readyParents, search, stock, tab]);

  const record = (parentId: string) => router.push({ pathname: '/slitting-record', params: { parentId } });
  const openOperation = (operation: BigSlittingOperation) => router.push({ pathname: '/big-slitting-operation', params: { id: operation.id } });
  const refetch = () => { void operations.refetch(); void ready.refetch(); void inventory.refetch(); };

  const header = (
    <View style={s.header}>
      <CountBar<Tab> loading={operations.isLoading || ready.isLoading || inventory.isLoading} selected={tab} onSelect={setTab} items={[
        { key: 'available', label: t('slitting.tab.available'), count: inProgress.length + readyParents.length },
        { key: 'inventory', label: t('common.inventory'), count: stock.length },
        { key: 'history', label: t('common.history'), count: allOps.length },
      ]} show={allowed} />
      <Searchbar placeholder={t('bigSlitting.search')} value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>{t(tab === 'available' ? 'bigSlitting.col.available' : tab === 'inventory' ? 'bigSlitting.col.inventory' : 'bigSlitting.col.history')}</Text>
        <Text style={[f.thText, f.right, s.colSize]}>{t('common.col.twmm')}</Text>
        <Text style={[f.thText, f.right, s.colKg]}>{t('common.col.kg')}</Text>
        {tab === 'available' ? <View style={s.colChev} /> : null}
      </View>
    </View>
  );

  const empty = loading ? (
    <View style={f.tableBody}>{[0, 1, 2, 3, 4].map((i) => <View key={i} style={[f.grid, s.placeholderRow]}><View style={f.placeholder} /></View>)}</View>
  ) : failed ? (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>{t('common.loadCoilsFailed')}</Text>
      <Button mode="outlined" onPress={refetch}>{t('common.retry')}</Button>
    </View>
  ) : (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>{search.trim()
        ? t('common.searchNoMatch')
        : t(tab === 'available' ? 'bigSlitting.empty.available' : tab === 'inventory' ? 'bigSlitting.empty.inventory' : 'bigSlitting.empty.history')}</Text>
    </View>
  );

  // FR-SLT-010 hint and FR-SLT-031 total, shown under a non-empty list.
  const footer = items.length === 0 || loading || failed ? null
    : tab === 'available' ? <Text style={[f.info, s.footer]}>{t('bigSlitting.footer.available')}</Text>
    : tab === 'inventory' ? <Text style={[f.info, s.footer]}><Text style={s.footerStrong}>{countText(t, 'bigSlitting.footer.inventory', stock.length, { kg: formatMilli(stockKg) })}</Text>{t('bigSlitting.footer.waiting')}</Text>
    : null;

  const renderItem = ({ item, index }: { item: Item; index: number }) => {
    const isLastRow = index === items.length - 1;

    if (item.kind === 'inProgress' || item.kind === 'ready') {
      const isOp = item.kind === 'inProgress';
      const code = isOp ? item.operation.parentCoilCode : item.parent.coilId;
      const thickness = isOp ? item.operation.parentThicknessMm : item.parent.thicknessMm;
      const width = isOp ? item.operation.parentWidthMm : item.parent.widthMm;
      const kg = isOp ? formatMilli(weightLeftMilli(item.operation)) : formatDecimal(item.parent.originalWeightKg);
      const sub = isOp
        ? t('bigSlitting.sub.open')
        : t('bigSlitting.sub.received', { date: formatShortDate(item.parent.receivedDate, language) });
      const parentId = isOp ? item.operation.parentCoilId : item.parent.id;
      return (
        <Pressable onPress={canSlit ? () => record(parentId) : isOp ? () => openOperation(item.operation) : undefined}
          accessibilityRole="button" accessibilityHint={canSlit ? t('slitting.hint.record') : isOp ? t('slitting.hint.operation') : undefined}
          accessibilityLabel={isOp
            ? t('bigSlitting.label.open', { code, kg, thickness: formatDecimal(thickness), width: formatDecimal(width, false) })
            : t('bigSlitting.label.ready', { code, kg, date: formatShortDate(item.parent.receivedDate, language), thickness: formatDecimal(thickness), width: formatDecimal(width, false) })}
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

    if (item.kind === 'stock') {
      const { coil } = item;
      return (
        <SwipeRow {...del.swipe(coil.id)}>
        {/* Tap opens the slitting with Edit and Delete (EDT-001, FR-EDT-002). */}
        <Pressable onPress={() => { const op = allOps.find((item) => item.children.some((child) => child.id === coil.id)); if (op) openOperation(op); }}
          accessibilityRole="button" style={({ pressed }) => [f.grid, f.row, isLastRow ? f.rowLast : null, pressed ? f.rowPressed : null]}
          accessibilityLabel={t('bigSlitting.label.stock', {
            code: coil.childCode, date: formatShortDate(coil.slitDate, language), thickness: formatDecimal(coil.thicknessMm),
            width: formatDecimal(coil.widthMm, false), kg: formatDecimal(coil.weightKg),
          })}>
          <View style={f.colMain}>
            <View style={s.codeLine}>
              <Text style={f.id} numberOfLines={1}>{coil.childCode}</Text>
              {edited.has(coil.id) ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
            </View>
            <StatusLine dot={c.ok} text={t('slitting.slitDate', { date: formatShortDate(coil.slitDate, language) })} />
          </View>
          <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{formatDecimal(coil.thicknessMm)} × {formatDecimal(coil.widthMm, false)}</Text>
          <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(coil.weightKg)}</Text>
        </Pressable>
        </SwipeRow>
      );
    }

    const { operation } = item;
    if (item.kind === 'group') {
      const left = weightLeftMilli(operation);
      const open = operation.status === 'in_progress';
      const status = operationStatusDisplay[operation.status];
      // SLT-003 (FR-SLT-034): a completion with no weight check shows its difference; older ones look as before.
      const balance = operationBalance(operation);
      const diff = completedWithoutCheck(operation) ? differenceText(weightDifference(balance), balance.parentWeight, t) : null;
      const date = formatShortDate(operation.operationDate, language);
      return (
        <Pressable onPress={() => openOperation(operation)} accessibilityRole="button" accessibilityHint={t('slitting.hint.operation')}
          accessibilityLabel={t('bigSlitting.label.group', {
            code: operation.parentCoilCode, date: formatShortDate(operation.operationDate, language),
            state: open ? t('bigSlitting.label.groupOpen', { kg: formatMilli(left) }) : t('bigSlitting.label.groupDone') + (diff ? `, ${diff}` : ''),
          })}
          style={({ pressed }) => [s.group, index > 0 ? s.groupGap : null, isLastRow ? f.rowLast : null, pressed ? f.rowPressed : null]}>
          <Text style={[f.id, s.groupId]} numberOfLines={1}>{operation.parentCoilCode}</Text>
          {edited.has(operation.id) ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
          <View style={s.groupSub}><StatusLine dot={status.dot} text={open ? t('bigSlitting.group.open', { date }) : diff ? `${date} · ${diff}` : date} /></View>
          <Text style={[s.groupRight, open ? f.nvLeft : null]}>{open ? t('slitting.left', { kg: formatMilli(left) }) : t('slitting.status.completed')}</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} />
        </Pressable>
      );
    }

    const { child } = item;
    const childStatus = childLabel(child);
    const size = child.isToleranceWaste ? `${formatDecimal(operation.parentThicknessMm)} × –` : `${formatDecimal(operation.parentThicknessMm)} × ${formatDecimal(child.widthMm, false)}`;
    return (
      <Pressable onPress={() => openOperation(operation)} accessibilityRole="button" accessibilityHint={t('bigSlitting.hint.parent')}
        accessibilityLabel={t('bigSlitting.label.child', {
          code: child.childCode, status: t(childStatus.label), kg: formatDecimal(child.weightKg),
          size: child.isToleranceWaste ? t('slitting.noWidth')
            : t('bigSlitting.label.size', { thickness: formatDecimal(operation.parentThicknessMm), width: formatDecimal(child.widthMm, false) }),
        })}
        style={({ pressed }) => [f.grid, f.row, s.child, isLastRow ? f.rowLast : null, pressed ? f.rowPressed : null]}>
        <View style={f.colMain}>
          <View style={s.codeLine}>
            <Text style={f.id} numberOfLines={1}>{child.childCode}</Text>
            {edited.has(child.id) ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
          </View>
          <StatusLine dot={childStatus.dot} text={t(childStatus.label)} />
        </View>
        <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{size}</Text>
        <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(child.weightKg)}</Text>
      </Pressable>
    );
  };

  return (
    <View style={f.screen} {...swipe}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('bigSlitting.title')} titleStyle={f.title} />
        <ActivityAction card="big_slitting" />
      </Appbar.Header>
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshing={operations.isRefetching || ready.isRefetching || inventory.isRefetching}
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
  editedTag: { backgroundColor: c.warnBg, borderRadius: 4, color: c.warnFg, fontSize: 10.5, fontWeight: '600', marginRight: 6, overflow: 'hidden', paddingHorizontal: 5 },
  content: { padding: 14, paddingBottom: 32 },
  footer: { marginTop: 10 },
  footerStrong: { color: c.fg, fontWeight: '700' },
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
