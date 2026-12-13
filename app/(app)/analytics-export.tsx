import { MaterialCommunityIcons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Checkbox, IconButton, SegmentedButtons, Snackbar, Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { accessName } from '@/src/features/access/access-logic';
import { useAccess } from '@/src/features/access/hooks';
import { useDailyReport, useProduction } from '@/src/features/analytics/hooks';
import { buildPeriodXlsx, isoDay, parseProduction, periodFileName } from '@/src/features/analytics/production-logic';
import { buildPipeStockXlsx, pipeStockFileName, pipeStockSummary, pipeStockTime, stockGauges } from '@/src/features/analytics/pipe-stock-logic';
import { madeText, ProductionState } from '@/src/features/analytics/production-ui';
import { RangeButton, RangeSheet } from '@/src/features/analytics/range-sheet';
import { useAnalyticsRange } from '@/src/features/analytics/range-store';
import {
  buildReportXlsx, processDays, REPORT_PROCESSES, reportFileName, type ProcessDay, type ReportProcess,
} from '@/src/features/analytics/report-logic';
import { reportRepository } from '@/src/features/analytics/report-repository';
import { countGroup, kgText } from '@/src/features/analytics/stock-logic';
import { analyticsStyles as a, StockHeader } from '@/src/features/analytics/ui';
import { useGauges } from '@/src/features/gauges/hooks';
import { useMolds } from '@/src/features/molds/hooks';
import { useInventory, useSizeLocks } from '@/src/features/pipe-making/hooks';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { XLSX_MIME, XLSX_UTI } from '@/src/features/sales/price-excel';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText } from '@/src/lib/errors';
import { isNotApplied } from '@/src/lib/not-applied';

/**
 * Daily production report (docs/42 FR-ANL-014, 015, 023; AN-EXPORT; ANL-003, ANL-007): Day or Period. Day: pick a day
 * (today by default); Period: the Analytics range. Then the processes, each with what it made, and Export Excel builds
 * Production_YYYY-MM-DD.xlsx (or Production_FROM_to_TO.xlsx with a Date wise sheet) and opens the share menu. Needs
 * Export Excel; the database checks it again before the file is built. Pipe stock (ANL-010, FR-ANL-037–039): nothing to
 * pick; the pipes in the yard now, from the same bundles and locks as Analytics › Pipe inventory, as
 * Pipe_stock_YYYY-MM-DD_HHmm.xlsx with Stock report (FR-XLS-007), By size and Bundles.
 */
type Mode = 'day' | 'period' | 'pipes';
const parseMode = (value: string | undefined): Mode => (value === 'period' || value === 'pipes' ? value : 'day');

export default function AnalyticsExportRoute() {
  return <RequireAccess op="analytics.export"><ExportScreen /></RequireAccess>;
}

function ExportScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string; from?: string }>();
  const [mode, setMode] = useState<Mode>(parseMode(params.mode));
  const { t, dayMonth } = useText();
  const { can, access } = useAccess();
  // Pipe stock: the bundles and the Sales locks of Pipe inventory; the locks only for someone who may read them.
  const pipes = useInventory(mode === 'pipes');
  const lockRead = can('pipe_making.inventory') || can('short_orders.list');
  const locks = useSizeLocks(mode === 'pipes' && lockRead);
  // The Stock report sheet lists every active gauge of every active size (FR-XLS-007): Analytics view reads both lists.
  const molds = useMolds(mode === 'pipes');
  const gauges = useGauges(mode === 'pipes');
  const sizeList = molds.data && gauges.data ? stockGauges(molds.data, gauges.data) : null;
  const stock = pipes.data && sizeList ? pipeStockSummary(pipes.data, sizeList) : null;
  const today = new Date();
  const range = useAnalyticsRange(today);
  const [rangeOpen, setRangeOpen] = useState(false);
  const from = isoDay(range.from);
  const to = isoDay(range.to);
  const period = useProduction(from, to);

  const [offset, setOffset] = useState(0);
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
  const day = toIsoDate(date);
  const report = useDailyReport(day);
  const fileName = mode === 'pipes' ? pipeStockFileName(today) : mode === 'period' ? periodFileName(from, to) : reportFileName(day);
  const title = t(mode === 'pipes' ? 'analytics.export.titlePipes' : mode === 'period' ? 'analytics.export.titlePeriod' : 'analytics.export.title');
  const back = () => (params.from === 'pipes' ? router.back() : router.navigate('/analytics'));
  const [skipped, setSkipped] = useState<ReportProcess[]>([]);
  const [exporting, setExporting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const picked = REPORT_PROCESSES.filter((process) => !skipped.includes(process));
  const days = report.data ? processDays(report.data) : [];
  const toggle = (process: ReportProcess) =>
    setSkipped((list) => (list.includes(process) ? list.filter((item) => item !== process) : [...list, process]));

  const onExport = async () => {
    setFailure(null);
    setExporting(true);
    try {
      await reportRepository.exportCheck();
      let bytes: Uint8Array;
      let name = fileName;
      // Row 3 of every sheet (XLS-001): when the file was made and by whom.
      const download = { at: new Date(), by: accessName(access) };
      if (mode === 'pipes') {
        // Stock at the moment of the tap (X1): fresh bundles and locks, and the file named after that moment.
        const at = download.at;
        const [fresh, freshLocks, freshMolds, freshGauges] = await Promise.all([pipes.refetch(), lockRead ? locks.refetch() : Promise.resolve(null),
          molds.refetch(), gauges.refetch()]);
        if (!fresh.data || freshLocks?.isError || !freshMolds.data || !freshGauges.data) {
          throw fresh.error ?? freshLocks?.error ?? freshMolds.error ?? freshGauges.error ?? new Error(t('analytics.loadFailed'));
        }
        bytes = buildPipeStockXlsx(fresh.data, freshLocks?.data ?? null, stockGauges(freshMolds.data, freshGauges.data), download);
        name = pipeStockFileName(at);
      } else if (mode === 'period') {
        // The whole range's entries (PROP-048), read only when the file is made: a long range is a big answer.
        const [entries, sums] = await Promise.all([reportRepository.dailyReport(from, to), period.query.refetch()]);
        if (!sums.data) throw sums.error ?? new Error(t('analytics.loadFailed'));
        bytes = buildPeriodXlsx(entries, parseProduction(sums.data), range, picked, download);
      } else {
        const fresh = await report.refetch();
        if (!fresh.data) throw fresh.error ?? new Error(t('analytics.loadFailed'));
        bytes = buildReportXlsx(fresh.data, picked, download);
      }
      const file = new File(Paths.cache, name);
      file.create({ overwrite: true });
      file.write(bytes);
      if (!(await Sharing.isAvailableAsync())) { setFailure(t('dispatch.challan.noShare')); return; }
      await Sharing.shareAsync(file.uri, { mimeType: XLSX_MIME, UTI: XLSX_UTI, dialogTitle: title });
    } catch (error) {
      setFailure(errorText(error) || t('analytics.export.failed'));
    } finally {
      setExporting(false);
    }
  };

  const made = (item: ProcessDay) => {
    if (item.entries === 0) return t('analytics.export.none');
    switch (item.process) {
      case 'big_slitting': case 'small_slitting':
        return t('analytics.export.inOut', { in: item.inCount ?? 0, out: item.outCount, unit: t(`analytics.export.unit.${item.outUnit}`) });
      case 'pipe_making': return t('analytics.export.pipes', { bundles: item.entries, pipes: item.outCount });
      default: return t('analytics.export.coils', { n: item.outCount });
    }
  };

  return (
    <View style={f.screen}>
      <StockHeader title={title} back={back} />
      <ScrollView contentContainerStyle={a.content}>
        <SegmentedButtons value={mode} onValueChange={(value) => setMode(value as Mode)} buttons={[
          { value: 'day', label: t('analytics.export.mode.day') },
          { value: 'period', label: t('analytics.export.mode.period') },
          { value: 'pipes', label: t('analytics.export.mode.pipes') },
        ]} />
        {mode === 'pipes' ? <PipeStockCard loading={pipes.isLoading || molds.isLoading || gauges.isLoading} failed={pipes.isError || molds.isError || gauges.isError}
          retry={() => { void pipes.refetch(); void molds.refetch(); void gauges.refetch(); }}
          stock={stock} time={pipeStockTime(today)} /> : null}
        {mode === 'period' ? <RangeButton range={range} onPress={() => setRangeOpen(true)} /> : null}
        {mode === 'day' ? <Text style={s.label}>{t('analytics.export.day')}</Text> : null}
        {mode === 'day' ? <View style={[f.card, s.dayRow]}>
          <IconButton icon="chevron-left" accessibilityLabel={t('analytics.export.earlier')} onPress={() => setOffset(offset + 1)} />
          <Text style={s.day}>{offset === 0 ? t('analytics.export.today', { day: dayMonth(date) }) : dayMonth(date)}</Text>
          <IconButton icon="chevron-right" accessibilityLabel={t('analytics.export.later')} disabled={offset === 0}
            onPress={() => setOffset(Math.max(0, offset - 1))} />
        </View> : null}
        {mode !== 'pipes' ? <Text style={s.label}>{t(mode === 'period' ? 'analytics.export.processesPeriod' : 'analytics.export.processes')}</Text> : null}
        {mode === 'pipes' ? null : mode === 'period' ? (
          <View style={f.card}>
            <ProductionState query={period.query}>
              {period.production.totals.map((item, index) => {
                const checked = !skipped.includes(item.process);
                const name = t(`analytics.export.process.${item.process}`);
                const line = item.entries === 0 && item.kgOut === 0 ? t('analytics.export.none') : madeText(item, t);
                return (
                  <Pressable key={item.process} onPress={() => toggle(item.process)} accessibilityRole="checkbox" accessibilityState={{ checked }}
                    accessibilityLabel={`${name}, ${line}`} style={({ pressed }) => [a.row, index < period.production.totals.length - 1 && a.line, pressed && f.rowPressed]}>
                    <Checkbox.Android status={checked ? 'checked' : 'unchecked'} onPress={() => toggle(item.process)} />
                    <Text style={[s.name, f.colMain]}>{name}</Text>
                    <Text style={a.muted}>{line}</Text>
                  </Pressable>
                );
              })}
            </ProductionState>
          </View>
        ) : <View style={f.card}>
          {report.isLoading ? <View style={f.message}><ActivityIndicator color={c.primary} /></View> : null}
          {report.isError ? (
            <View style={f.message}>
              <Text style={f.messageText}>{isNotApplied(report.error as { code?: string }) ? t('analytics.export.notApplied') : errorText(report.error) || t('analytics.loadFailed')}</Text>
              <Button mode="outlined" onPress={() => void report.refetch()}>{t('common.retry')}</Button>
            </View>
          ) : null}
          {report.data ? days.map((item, index) => {
            const checked = !skipped.includes(item.process);
            const name = t(`analytics.export.process.${item.process}`);
            return (
              <Pressable key={item.process} onPress={() => toggle(item.process)} accessibilityRole="checkbox" accessibilityState={{ checked }}
                accessibilityLabel={`${name}, ${made(item)}`} style={({ pressed }) => [a.row, index < days.length - 1 && a.line, pressed && f.rowPressed]}>
                <Checkbox.Android status={checked ? 'checked' : 'unchecked'} onPress={() => toggle(item.process)} />
                <Text style={[s.name, f.colMain]}>{name}</Text>
                <Text style={a.muted}>{made(item)}</Text>
              </Pressable>
            );
          }) : null}
        </View>}
        <Text style={f.info}>{mode === 'pipes' ? t('analytics.export.pipesFile', { file: fileName })
          : t('analytics.export.file', { file: fileName, n: picked.length + (mode === 'period' ? 2 : 1) })}</Text>
        <Button mode="contained" icon={({ color, size }) => <MaterialCommunityIcons name="microsoft-excel" color={color} size={size} />}
          loading={exporting} disabled={exporting || (mode === 'pipes' ? !stock || stock.bundles === 0 || (lockRead && locks.isPending)
            : !(mode === 'period' ? period.query.data : report.data) || picked.length === 0)}
          onPress={() => void onExport()}>
          {t('analytics.export.button')}
        </Button>
      </ScrollView>
      <RangeSheet visible={rangeOpen} range={range} now={today} onClose={() => setRangeOpen(false)} />
      <Snackbar visible={failure !== null} onDismiss={() => setFailure(null)} style={f.toastError}>{failure ?? ''}</Snackbar>
    </View>
  );
}

/** Pipe stock (PX-EXPORT): the stock now and the three sheets with their rows. */
function PipeStockCard({ loading, failed, retry, stock, time }: {
  loading: boolean; failed: boolean; retry: () => void; stock: ReturnType<typeof pipeStockSummary> | null; time: string;
}) {
  const { t } = useText();
  if (failed) {
    return (
      <View style={[f.card, f.message]}>
        <Text style={f.messageText}>{t('analytics.loadFailed')}</Text>
        <Button mode="outlined" onPress={retry}>{t('common.retry')}</Button>
      </View>
    );
  }
  if (loading || !stock) return <View style={[f.card, f.message]}><ActivityIndicator color={c.primary} /></View>;
  if (stock.bundles === 0) return <View style={[f.card, f.message]}><Text style={f.messageText}>{t('analytics.empty')}</Text></View>;
  const sheets = ['stockReport', 'bySize', 'bundles'] as const;
  return (
    <>
      <View style={[f.card, s.stock]} accessible>
        <Text style={a.muted}>{t('analytics.export.pipesNow', { time })}</Text>
        <Text style={s.kg}>{kgText(stock.kgMilli)} kg</Text>
        <Text style={a.muted}>{t('analytics.export.pipesCounts', { bundles: countGroup(stock.bundles), pipes: countGroup(stock.pipes), sizes: stock.sizes })}</Text>
      </View>
      <Text style={s.label}>{t('analytics.export.inFile')}</Text>
      <View style={f.card}>
        {sheets.map((sheet, index) => (
          <View key={sheet} style={[a.row, index < sheets.length - 1 && a.line]}>
            <Text style={[s.name, f.colMain]}>{t(`analytics.export.sheet.${sheet}`)}</Text>
            <Text style={a.muted}>{t('analytics.export.sheetRows', { n: countGroup(stock.rows[index] ?? 0) })}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  stock: { gap: 2, paddingHorizontal: 14, paddingVertical: 12 },
  kg: { color: c.fg, fontSize: 20, fontVariant: ['tabular-nums'], fontWeight: '700' },
  label: { color: c.muted, fontSize: 12, fontWeight: '600', letterSpacing: 0.5, paddingHorizontal: 2, textTransform: 'uppercase' },
  dayRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  day: { color: c.fg, fontSize: 15, fontWeight: '600' },
  name: { color: c.fg, fontSize: 14 },
});
