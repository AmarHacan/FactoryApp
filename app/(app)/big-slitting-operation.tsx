import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDateTime, formatDecimal, formatLongDate, formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { useBigSlittingOperations, useCompleteWithinTolerance, useSlittingTolerance } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import {
  completionOutcome, formatMilli, formatPctMilli, leftPercent, operationBalance, pctToMilli, storedToMilli, suggestChildCode, toleranceKgMilli, toleranceUsedLabel,
} from '@/src/features/slitting/slitting-math';
import {
  BalancePanel, childLabel, CompleteToleranceDialog, flowStyles as f, operationStatusDisplay, slittingColors as c, StatusLine,
} from '@/src/features/slitting/ui';
import { RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { useBackTo } from '@/src/lib/use-back-to';

function timeOf(timestamp: string): string {
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * FR-SLT-019: parent, balance and child ledger. The only Complete button is for an operation already within the
 * tolerance (FR-SLT-027); otherwise completion happens on the save that reaches 0 kg or the tolerance (FR-SLT-016).
 */
/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function OperationRoute() {
  return <RequireAccess process="big_slitting"><OperationScreen /></RequireAccess>;
}

function OperationScreen() {
  const router = useRouter();
  const canSlit = useCan('big_slitting.slit_coil');
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; saved?: string }>();
  const repository = useMemo(() => new SlittingRepository(), []);
  const operations = useBigSlittingOperations(repository);
  const tolerance = useSlittingTolerance(repository);
  const complete = useCompleteWithinTolerance(repository);
  const [toast, setToast] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);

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
    const toleranceWaste = operation.children.find((child) => child.isToleranceWaste);
    setToast(operation.status === 'completed'
      ? toleranceWaste
        ? `${operation.parentCoilCode} completed within tolerance. ${formatDecimal(toleranceWaste.weightKg)} kg recorded as ${toleranceWaste.childCode}.`
        : `${operation.parentCoilCode} completed.${coils.length ? ` ${joinNames(coils)} ${coils.length === 1 ? 'is' : 'are'} available for the next stage.` : ''}`
      : `${savedCount} record${savedCount === 1 ? '' : 's'} saved. ${formatMilli(left)} kg left on ${operation.parentCoilCode}.`);
    setSavedCount(null);
  }, [operation, operations.isFetching, savedCount]);

  const back = () => router.navigate('/big-slitting');
  useBackTo(back);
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
  const waste = operation.children.filter((child) => child.childType === 'waste' && !child.isToleranceWaste);
  const toleranceWaste = operation.children.filter((child) => child.isToleranceWaste);
  // Tolerance (FR-SLT-015, 027). Until it has loaded, nothing offers Complete.
  const toleranceMilli = tolerance.data === undefined ? null : pctToMilli(tolerance.data);
  const withinTolerance = !completed && toleranceMilli !== null
    && completionOutcome(balance.weightLeft, balance.parentWeight, toleranceMilli) === 'tolerance';
  const tolPct = toleranceMilli === null ? '' : formatPctMilli(toleranceMilli);
  const tolKg = toleranceMilli === null ? '' : formatMilli(toleranceKgMilli(balance.parentWeight, toleranceMilli));
  const leftKg = formatMilli(balance.weightLeft);
  const leftPct = leftPercent(balance.weightLeft, balance.parentWeight);
  const nextWaste = suggestChildCode(operation.parentCoilCode, 'waste', operation.children.map((child) => child.childCode));

  async function completeNow() {
    if (!operation) return;
    setCompleteError(null);
    try {
      await complete.mutateAsync(operation.id);
      setConfirmComplete(false);
      setSavedCount(0);
    } catch (error) {
      const message = error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
      if (/more than the/i.test(message)) {
        setConfirmComplete(false);
        setToast('More than the tolerance is left now. Record the rest to finish this coil.');
      } else setCompleteError("Couldn't complete. Check your connection and try again.");
    }
  }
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
        <BalancePanel balance={balance} withinTolerance={withinTolerance} />

        <View>
          <View style={[f.grid, f.th]}>
            <Text style={[f.thText, f.colMain]}>Child · status</Text>
            <Text style={[f.thText, f.right, s.colW]}>W mm</Text>
            <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
          </View>
          {operation.children.length === 0 ? (
            <View style={[f.tableBody, f.message]}><Text style={f.messageText}>No records yet.</Text></View>
          ) : operation.children.map((child, index) => {
            const status = childLabel(child);
            return (
              <View key={child.id} style={[f.grid, f.row, index === operation.children.length - 1 ? f.rowLast : null]}
                accessible accessibilityLabel={`${child.childCode}, ${status.label}${child.isToleranceWaste ? ', automatic, no width' : `, ${formatDecimal(child.widthMm, false)} millimetres`}, ${formatDecimal(child.weightKg)} kilograms`}>
                <View style={f.colMain}>
                  <Text style={f.id} numberOfLines={1}>{child.childCode}</Text>
                  <StatusLine dot={status.dot} text={`${status.label} · ${child.isToleranceWaste ? 'auto' : timeOf(child.createdAt)}`} />
                </View>
                <Text style={[f.nv, f.right, s.colW]}>{child.isToleranceWaste ? '–' : formatDecimal(child.widthMm, false)}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatDecimal(child.weightKg)}</Text>
              </View>
            );
          })}
        </View>

        {completed ? (
          <View style={f.card}>
            <View style={f.dl}><Text style={f.dt}>Usable child coils</Text><Text style={f.dd}>{coils.length} · {sumKg(coils)} kg</Text></View>
            <View style={f.dl}><Text style={f.dt}>Waste</Text><Text style={f.dd}>{waste.length} · {sumKg(waste)} kg</Text></View>
            {toleranceWaste.length ? (
              <View style={f.dl}><Text style={f.dt}>Tolerance waste</Text><Text style={f.dd}>{toleranceWaste.length} · {sumKg(toleranceWaste)} kg ({leftPercent(toleranceWaste.reduce((sum, child) => sum + storedToMilli(child.weightKg), 0), balance.parentWeight)}%)</Text></View>
            ) : null}
            <View style={f.dl}><Text style={f.dt}>Tolerance used</Text><Text style={f.dd}>{toleranceUsedLabel(operation.completionTolerancePct, operation.completedAt)}</Text></View>
            <View style={[f.dl, f.dlLast]}><Text style={f.dt}>Completed</Text><Text style={f.dd}>{operation.completedAt ? formatDateTime(operation.completedAt) : formatLongDate(operation.operationDate)}</Text></View>
          </View>
        ) : (
          <Text style={f.info}>{withinTolerance
            ? `${leftKg} kg (${leftPct}%) is within the ${tolPct}% tolerance. Complete ${operation.parentCoilCode} to record it as tolerance waste, or add more records.`
            : toleranceMilli === null
              ? `This coil was saved before every save had to finish it. Record the last ${leftKg} kg to finish it.`
              : `This coil was saved before every save had to finish it. Record the last ${leftKg} kg (or all but ${tolKg} kg, ${tolPct}%) as child coils or waste to finish it.`}</Text>
        )}
      </ScrollView>

      {!completed && canSlit ? (
        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          {withinTolerance ? (
            <Button mode="contained" icon="check" contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}
              onPress={() => { setCompleteError(null); setConfirmComplete(true); }}>
              Complete {operation.parentCoilCode}
            </Button>
          ) : null}
          <Button mode={withinTolerance ? 'outlined' : 'contained'} icon="plus" contentStyle={withinTolerance ? f.btnSecondary : f.btn}
            labelStyle={withinTolerance ? undefined : f.btnLabel} style={f.btnShape}
            onPress={() => router.push({ pathname: '/slitting-record', params: { parentId: operation.parentCoilId } })}>
            Record the rest
          </Button>
        </View>
      ) : null}

      <Portal>
        <CompleteToleranceDialog visible={confirmComplete} parentCode={operation.parentCoilCode} leftKg={leftKg} leftPct={leftPct}
          wasteCode={nextWaste} busy={complete.isPending} error={completeError}
          onCancel={() => setConfirmComplete(false)} onConfirm={() => void completeNow()} />
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4500} style={f.toastOk}
          wrapperStyle={{ bottom: (completed ? 8 : withinTolerance ? 140 : 84) + insets.bottom }}>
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
