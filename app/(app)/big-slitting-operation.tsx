import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDateTime, formatDecimal, formatLongDate, formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { useBigSlittingOperations } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { formatMilli, operationBalance, storedToMilli } from '@/src/features/slitting/slitting-math';
import { BalancePanel, childStatusDisplay, flowStyles as f, operationStatusDisplay, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';

function timeOf(timestamp: string): string {
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** FR-SLT-019: parent, balance and child ledger. No Complete button (FR-SLT-016); completion happens at 0 kg. */
export default function OperationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; saved?: string }>();
  const repository = useMemo(() => new SlittingRepository(), []);
  const operations = useBigSlittingOperations(repository);
  const [toast, setToast] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);

  const operation = (operations.data ?? []).find((item) => item.id === params.id);

  // Capture the "saved" signal, then build the toast once the refreshed operation has loaded.
  useEffect(() => {
    if (!params.saved) return;
    setSavedCount(Number(params.saved));
    router.setParams({ saved: undefined });
  }, [params.saved, router]);
  useEffect(() => {
    if (savedCount === null || !operation || operations.isFetching) return;
    const left = operationBalance(operation).weightLeft;
    const coils = operation.children.filter((child) => child.childType === 'coil' && child.status === 'available').map((child) => child.childCode);
    setToast(operation.status === 'completed'
      ? `${operation.parentCoilCode} completed.${coils.length ? ` ${joinNames(coils)} ${coils.length === 1 ? 'is' : 'are'} available for the next stage.` : ''}`
      : `${savedCount} record${savedCount === 1 ? '' : 's'} saved. ${formatMilli(left)} kg left on ${operation.parentCoilCode}.`);
    setSavedCount(null);
  }, [operation, operations.isFetching, savedCount]);

  const back = () => router.navigate('/big-slitting');
  const header = (title: string, status?: keyof typeof operationStatusDisplay) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={[f.title, s.mono]} />
      {status ? <View style={s.pill}><StatusLine dot={operationStatusDisplay[status].dot} text={operationStatusDisplay[status].label} /></View> : null}
    </Appbar.Header>
  );

  if (operations.isLoading || operations.isError || !operation) {
    return (
      <View style={f.screen}>
        {header('Operation')}
        <View style={[f.message, s.center]}>
          {operations.isLoading ? <ActivityIndicator /> : <>
            <Text style={f.messageText}>Couldn&apos;t load this operation. Check your connection.</Text>
            <Button mode="outlined" onPress={() => void operations.refetch()}>Retry</Button>
          </>}
        </View>
      </View>
    );
  }

  const balance = operationBalance(operation);
  const completed = operation.status === 'completed';
  const coils = operation.children.filter((child) => child.childType === 'coil');
  const waste = operation.children.filter((child) => child.childType === 'waste');
  const sumKg = (list: typeof coils) => formatMilli(list.reduce((sum, child) => sum + storedToMilli(child.weightKg), 0));

  return (
    <View style={f.screen}>
      {header(operation.parentCoilCode, operation.status)}
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 24 + (completed ? insets.bottom : 0) }]}>
        <View style={f.strip}>
          <View style={f.flex}>
            <Text style={f.small}>Started {formatShortDate(operation.operationDate)}{operation.reference ? ` · Ref ${operation.reference}` : ''}</Text>
            <Text style={s.size}>{formatDecimal(operation.parentThicknessMm)} × {formatDecimal(operation.parentWidthMm, false)} mm · {formatDecimal(operation.originalWeightKg)} kg</Text>
          </View>
        </View>
        <BalancePanel balance={balance} />

        <View>
          <View style={[f.grid, f.th]}>
            <Text style={[f.thText, f.colMain]}>Child · status</Text>
            <Text style={[f.thText, f.right, s.colW]}>W mm</Text>
            <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
          </View>
          {operation.children.length === 0 ? (
            <View style={[f.tableBody, f.message]}><Text style={f.messageText}>No records yet.</Text></View>
          ) : operation.children.map((child, index) => {
            const status = child.childType === 'waste' ? childStatusDisplay.recorded : childStatusDisplay[child.status];
            return (
              <View key={child.id} style={[f.grid, f.row, index === operation.children.length - 1 ? f.rowLast : null]}
                accessible accessibilityLabel={`${child.childCode}, ${status.label}, ${formatDecimal(child.widthMm, false)} millimetres, ${formatDecimal(child.weightKg)} kilograms`}>
                <View style={f.colMain}>
                  <Text style={f.id} numberOfLines={1}>{child.childCode}</Text>
                  <StatusLine dot={status.dot} text={`${status.label} · ${timeOf(child.createdAt)}`} />
                </View>
                <Text style={[f.nv, f.right, s.colW]}>{formatDecimal(child.widthMm, false)}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatDecimal(child.weightKg)}</Text>
              </View>
            );
          })}
        </View>

        {completed ? (
          <View style={f.card}>
            <View style={f.dl}><Text style={f.dt}>Usable child coils</Text><Text style={f.dd}>{coils.length} · {sumKg(coils)} kg</Text></View>
            <View style={f.dl}><Text style={f.dt}>Waste</Text><Text style={f.dd}>{waste.length} · {sumKg(waste)} kg</Text></View>
            <View style={[f.dl, f.dlLast]}><Text style={f.dt}>Completed</Text><Text style={f.dd}>{operation.completedAt ? formatDateTime(operation.completedAt) : formatLongDate(operation.operationDate)}</Text></View>
          </View>
        ) : (
          <Text style={f.info}>Record the last {formatMilli(balance.weightLeft)} kg as another child coil or as waste. The operation completes automatically when 0 kg is left.</Text>
        )}
      </ScrollView>

      {!completed ? (
        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          <Button mode="contained" icon="plus" contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}
            onPress={() => router.push({ pathname: '/slitting-record', params: { parentId: operation.parentCoilId } })}>
            Add records
          </Button>
        </View>
      ) : null}

      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4500} style={f.toastOk}
          wrapperStyle={{ bottom: (completed ? 8 : 84) + insets.bottom }}>
          {toast ?? ''}
        </Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14 },
  mono: { fontFamily: undefined },
  pill: { backgroundColor: c.tonal, borderRadius: 12, marginRight: 10, paddingHorizontal: 10, paddingVertical: 2 },
  size: { color: c.fg, fontSize: 13, fontVariant: ['tabular-nums'], marginTop: 2 },
  colW: { width: 60 },
  colKg: { width: 72 },
});
