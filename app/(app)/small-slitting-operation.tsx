import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDateTime, formatDecimal, formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { formatPctMilli, leftPercent, pctToMilli, type SlittingBalance } from '@/src/features/slitting/slitting-math';
import { BalancePanel, flowStyles as f, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';
import { useSmallOperations } from '@/src/features/small-slitting/hooks';
import type { SmallOutput } from '@/src/features/small-slitting/models';
import { outputLabel } from '@/src/features/small-slitting/output-label';
import { SmallSlittingRepository } from '@/src/features/small-slitting/repository';
import { formatMilli, storedToMilli } from '@/src/features/small-slitting/small-slitting-math';
import { RequireAccess } from '@/src/features/access/guards';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const sumKg = (outputs: SmallOutput[]) => formatMilli(outputs.reduce((sum, output) => sum + storedToMilli(output.weightKg), 0));

/** FR-SSL-011: a completed Small slitting operation, read-only (coil, weight bar, ledger, summary). */
/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function SmallSlittingOperationRoute() {
  return <RequireAccess process="small_slitting"><SmallSlittingOperationScreen /></RequireAccess>;
}

function SmallSlittingOperationScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const back = () => router.navigate('/small-slitting');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; saved?: string }>();
  const repository = useMemo(() => new SmallSlittingRepository(), []);
  const operations = useSmallOperations(repository);
  const [toast, setToast] = useState<string | null>(null);
  const operation = (operations.data ?? []).find((item) => item.id === params.id);

  // After a save: "CCC-A completed. CCC-A1 to CCC-A3 are available for Pipe making." (FR-SSL, messages).
  useEffect(() => {
    if (!params.saved || !operation) return;
    const strips = operation.outputs.filter((output) => output.outputType === 'strip');
    const toleranceWaste = operation.outputs.find((output) => output.isToleranceWaste);
    setToast(toleranceWaste
      ? t('slitting.doneTolerance', { parent: operation.coilCode, kg: formatDecimal(toleranceWaste.weightKg), waste: toleranceWaste.code })
      : t(strips.length === 1 ? 'smallSlitting.op.doneOne' : 'smallSlitting.op.doneMany', {
        coil: operation.coilCode,
        strips: strips.length === 1 ? strips[0]?.code ?? '' : t('smallSlitting.op.range', { first: strips[0]?.code ?? '', last: strips[strips.length - 1]?.code ?? '' }),
      }));
    router.setParams({ saved: undefined });
  }, [operation, params.saved, router, t]);

  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={operation?.coilCode ?? t('smallSlitting.title')} titleStyle={f.title} />
    </Appbar.Header>
  );
  if (!operation) {
    return (
      <View style={f.screen}>
        {header}
        <View style={[f.message, s.center]}>
          {operations.isLoading ? <ActivityIndicator /> : <>
            <Text style={f.messageText}>{t('slitting.op.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => void operations.refetch()}>{t('common.retry')}</Button>
          </>}
        </View>
      </View>
    );
  }

  const weightIn = storedToMilli(operation.weightInKg);
  const recorded = operation.outputs.reduce((sum, output) => sum + storedToMilli(output.weightKg), 0);
  const balance: SlittingBalance = { parentWidth: 0, parentWeight: weightIn, widthUsed: 0, weightUsed: recorded, saveWidth: 0, saveWeight: 0, widthLeft: 0, weightLeft: weightIn - recorded };
  const strips = operation.outputs.filter((output) => output.outputType === 'strip');
  const waste = operation.outputs.filter((output) => output.outputType === 'waste' && !output.isToleranceWaste);
  const toleranceWaste = operation.outputs.filter((output) => output.isToleranceWaste);

  return (
    <View style={f.screen}>
      {header}
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 24 + insets.bottom }]}>
        <View style={f.strip}>
          <View style={f.flex}>
            <Text style={f.small}>{t('slitting.slitDate', { date: formatShortDate(operation.operationDate, language) })}{operation.reference ? t('common.ref', { ref: operation.reference }) : ''}</Text>
            <Text style={s.size}>{formatDecimal(operation.thicknessMm)} × {formatDecimal(operation.widthMm, false)} mm · {formatDecimal(operation.weightInKg)} kg</Text>
          </View>
          <View style={s.pill}><Text style={s.pillText}>{t('slitting.status.completed')}</Text></View>
        </View>
        <BalancePanel balance={balance} />

        <View>
          <View style={[f.grid, f.th]}>
            <Text style={[f.thText, f.colMain]}>{t('smallSlitting.op.col')}</Text>
            <Text style={[f.thText, f.right, s.colW]}>{t('common.col.wmm')}</Text>
            <Text style={[f.thText, f.right, s.colKg]}>{t('common.col.kg')}</Text>
          </View>
          {operation.outputs.map((output, index) => {
            const status = outputLabel(output, t);
            return (
              <View key={output.id} style={[f.grid, f.row, index === operation.outputs.length - 1 ? f.rowLast : null]} accessible
                accessibilityLabel={t('smallSlitting.label.output', {
                  code: output.code, status: status.label, kg: formatDecimal(output.weightKg),
                  size: output.widthMm ? t('smallSlitting.op.label.width', { width: formatDecimal(output.widthMm, false) }) : t('slitting.noWidth'),
                }) + (output.weightSource === 'width' ? t('smallSlitting.op.label.fromWidth') : '')}>
                <View style={f.colMain}>
                  <Text style={f.id} numberOfLines={1}>{output.code}</Text>
                  <StatusLine dot={status.dot} text={`${status.label} · ${output.isToleranceWaste ? t('slitting.auto') : output.weightSource === 'width' ? t('smallSlitting.op.fromWidth', { time: hhmm(output.createdAt) }) : hhmm(output.createdAt)}`} />
                </View>
                <Text style={[f.nv, f.right, s.colW]}>{output.widthMm ? formatDecimal(output.widthMm, false) : '–'}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatDecimal(output.weightKg)}</Text>
              </View>
            );
          })}
        </View>

        <View style={f.card}>
          <View style={f.dl}><Text style={f.dt}>{t('smallSlitting.op.usable')}</Text><Text style={f.dd}>{strips.length} · {sumKg(strips)} kg</Text></View>
          {waste.length ? <View style={f.dl}><Text style={f.dt}>{t('slitting.sum.waste')}</Text><Text style={f.dd}>{waste.length} · {sumKg(waste)} kg</Text></View> : null}
          {toleranceWaste.length ? (
            <View style={f.dl}><Text style={f.dt}>{t('slitting.sum.toleranceWaste')}</Text><Text style={f.dd}>{toleranceWaste.length} · {sumKg(toleranceWaste)} kg ({leftPercent(toleranceWaste.reduce((sum, output) => sum + storedToMilli(output.weightKg), 0), weightIn)}%)</Text></View>
          ) : null}
          <View style={f.dl}><Text style={f.dt}>{t('slitting.sum.completed')}</Text><Text style={f.dd}>{formatDateTime(operation.completedAt, language)}</Text></View>
          <View style={[f.dl, f.dlLast]}><Text style={f.dt}>{t('slitting.sum.toleranceUsed')}</Text><Text style={f.dd}>{formatPctMilli(pctToMilli(operation.completionTolerancePct))}%</Text></View>
        </View>
      </ScrollView>
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4500} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14 },
  size: { color: c.fg, fontSize: 13 },
  pill: { backgroundColor: c.tonal, borderRadius: 12, height: 24, justifyContent: 'center', paddingHorizontal: 10 },
  pillText: { color: c.onTonal, fontSize: 12, fontWeight: '600' },
  colW: { width: 60 },
  colKg: { width: 70 },
});
