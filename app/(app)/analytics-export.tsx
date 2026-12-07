import { MaterialCommunityIcons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Checkbox, IconButton, Snackbar, Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { useDailyReport } from '@/src/features/analytics/hooks';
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
 * Daily production report (docs/42 FR-ANL-014, 015; AN-EXPORT; ANL-003): pick a day (today by default) and the
 * processes, each with what it made that day, then Export Excel builds Production_YYYY-MM-DD.xlsx and opens the share
 * menu. Needs Export Excel; the database checks it again before the file is built.
 */
export default function AnalyticsExportRoute() {
  return <RequireAccess op="analytics.export"><ExportScreen /></RequireAccess>;
}

function ExportScreen() {
  const router = useRouter();
  const { t, dayMonth } = useText();
  const today = new Date();
  const [offset, setOffset] = useState(0);
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
  const day = toIsoDate(date);
  const report = useDailyReport(day);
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
      const fresh = await report.refetch();
      if (!fresh.data) throw fresh.error ?? new Error(t('analytics.loadFailed'));
      const file = new File(Paths.cache, reportFileName(day));
      file.create({ overwrite: true });
      file.write(buildReportXlsx(fresh.data, picked));
      if (!(await Sharing.isAvailableAsync())) { setFailure(t('dispatch.challan.noShare')); return; }
      await Sharing.shareAsync(file.uri, { mimeType: XLSX_MIME, UTI: XLSX_UTI, dialogTitle: t('analytics.export.title') });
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
      <StockHeader title={t('analytics.export.title')} back={() => router.navigate('/analytics')} />
      <ScrollView contentContainerStyle={a.content}>
        <Text style={s.label}>{t('analytics.export.day')}</Text>
        <View style={[f.card, s.dayRow]}>
          <IconButton icon="chevron-left" accessibilityLabel={t('analytics.export.earlier')} onPress={() => setOffset(offset + 1)} />
          <Text style={s.day}>{offset === 0 ? t('analytics.export.today', { day: dayMonth(date) }) : dayMonth(date)}</Text>
          <IconButton icon="chevron-right" accessibilityLabel={t('analytics.export.later')} disabled={offset === 0}
            onPress={() => setOffset(Math.max(0, offset - 1))} />
        </View>
        <Text style={s.label}>{t('analytics.export.processes')}</Text>
        <View style={f.card}>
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
        </View>
        <Text style={f.info}>{t('analytics.export.file', { file: reportFileName(day), n: picked.length + 1 })}</Text>
        <Button mode="contained" icon={({ color, size }) => <MaterialCommunityIcons name="microsoft-excel" color={color} size={size} />}
          loading={exporting} disabled={exporting || !report.data || picked.length === 0} onPress={() => void onExport()}>
          {t('analytics.export.button')}
        </Button>
      </ScrollView>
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
