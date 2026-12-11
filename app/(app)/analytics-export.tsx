import { MaterialCommunityIcons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Checkbox, IconButton, SegmentedButtons, Snackbar, Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { useDailyReport, useProduction } from '@/src/features/analytics/hooks';
import { buildPeriodXlsx, isoDay, parseProduction, periodFileName } from '@/src/features/analytics/production-logic';
import { madeText, ProductionState } from '@/src/features/analytics/production-ui';
import { RangeButton, RangeSheet } from '@/src/features/analytics/range-sheet';
import { useAnalyticsRange } from '@/src/features/analytics/range-store';
import {
  buildReportXlsx, processDays, REPORT_PROCESSES, reportFileName, type ProcessDay, type ReportProcess,
} from '@/src/features/analytics/report-logic';
import { reportRepository } from '@/src/features/analytics/report-repository';
import { analyticsStyles as a, StockHeader } from '@/src/features/analytics/ui';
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
 * Export Excel; the database checks it again before the file is built.
 */
export default function AnalyticsExportRoute() {
  return <RequireAccess op="analytics.export"><ExportScreen /></RequireAccess>;
}

function ExportScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<'day' | 'period'>(params.mode === 'period' ? 'period' : 'day');
  const { t, dayMonth } = useText();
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
  const fileName = mode === 'period' ? periodFileName(from, to) : reportFileName(day);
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
      if (mode === 'period') {
        // The whole range's entries (PROP-048), read only when the file is made: a long range is a big answer.
        const [entries, sums] = await Promise.all([reportRepository.dailyReport(from, to), period.query.refetch()]);
        if (!sums.data) throw sums.error ?? new Error(t('analytics.loadFailed'));
        bytes = buildPeriodXlsx(entries, parseProduction(sums.data), range, picked);
      } else {
        const fresh = await report.refetch();
        if (!fresh.data) throw fresh.error ?? new Error(t('analytics.loadFailed'));
        bytes = buildReportXlsx(fresh.data, picked);
      }
      const file = new File(Paths.cache, fileName);
      file.create({ overwrite: true });
      file.write(bytes);
      if (!(await Sharing.isAvailableAsync())) { setFailure(t('dispatch.challan.noShare')); return; }
      await Sharing.shareAsync(file.uri, { mimeType: XLSX_MIME, UTI: XLSX_UTI, dialogTitle: t(mode === 'period' ? 'analytics.export.titlePeriod' : 'analytics.export.title') });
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
      <StockHeader title={t(mode === 'period' ? 'analytics.export.titlePeriod' : 'analytics.export.title')} back={() => router.navigate('/analytics')} />
      <ScrollView contentContainerStyle={a.content}>
        <SegmentedButtons value={mode} onValueChange={(value) => setMode(value as 'day' | 'period')} buttons={[
          { value: 'day', label: t('analytics.export.mode.day') },
          { value: 'period', label: t('analytics.export.mode.period') },
        ]} />
        {mode === 'period' ? <RangeButton range={range} onPress={() => setRangeOpen(true)} /> : null}
        {mode === 'day' ? <Text style={s.label}>{t('analytics.export.day')}</Text> : null}
        {mode === 'day' ? <View style={[f.card, s.dayRow]}>
          <IconButton icon="chevron-left" accessibilityLabel={t('analytics.export.earlier')} onPress={() => setOffset(offset + 1)} />
          <Text style={s.day}>{offset === 0 ? t('analytics.export.today', { day: dayMonth(date) }) : dayMonth(date)}</Text>
          <IconButton icon="chevron-right" accessibilityLabel={t('analytics.export.later')} disabled={offset === 0}
            onPress={() => setOffset(Math.max(0, offset - 1))} />
        </View> : null}
        <Text style={s.label}>{t(mode === 'period' ? 'analytics.export.processesPeriod' : 'analytics.export.processes')}</Text>
        {mode === 'period' ? (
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
        <Text style={f.info}>{t('analytics.export.file', { file: fileName, n: picked.length + (mode === 'period' ? 2 : 1) })}</Text>
        <Button mode="contained" icon={({ color, size }) => <MaterialCommunityIcons name="microsoft-excel" color={color} size={size} />}
          loading={exporting} disabled={exporting || !(mode === 'period' ? period.query.data : report.data) || picked.length === 0}
          onPress={() => void onExport()}>
          {t('analytics.export.button')}
        </Button>
      </ScrollView>
      <RangeSheet visible={rangeOpen} range={range} now={today} onClose={() => setRangeOpen(false)} />
      <Snackbar visible={failure !== null} onDismiss={() => setFailure(null)} style={f.toastError}>{failure ?? ''}</Snackbar>
    </View>
  );
}

const s = StyleSheet.create({
  label: { color: c.muted, fontSize: 12, fontWeight: '600', letterSpacing: 0.5, paddingHorizontal: 2, textTransform: 'uppercase' },
  dayRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  day: { color: c.fg, fontSize: 15, fontWeight: '600' },
  name: { color: c.fg, fontSize: 14 },
});
