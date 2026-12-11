import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { inUseText } from '@/src/features/inventory-delete/delete-logic';
import { useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { changeLine, showValue } from '@/src/features/process-edit/edit-logic';
import { useRecordHistory } from '@/src/features/process-edit/hooks';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { formatDateTime, formatDecimal } from '@/src/features/receiving/services/receiving-format';
import { useRollingRuns } from '@/src/features/rolling/hooks';
import { RollingRepository } from '@/src/features/rolling/repository';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * A rolled coil (PE-CR-ENTRY; docs/45 FR-EDT-002, 007): sizes, weights, waste, times, reference and history (rolled, then
 * every edit newest first). Edit with cold_rolling.edit; Delete with cold_rolling.delete (the live DEL-002 delete: same
 * confirm, reason and rule; grey In use once small slit). Without the keys it is read only. `id`: rolling_runs.id.
 */
export default function RollingCoilRoute() {
  return <RequireAccess process="cold_rolling"><CoilScreen /></RequireAccess>;
}

function CoilScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { id, saved } = useLocalSearchParams<{ id?: string; saved?: string }>();
  const back = () => router.navigate({ pathname: '/rolling', params: { tab: 'inventory' } });
  useBackTo(back);
  const repository = useMemo(() => new RollingRepository(), []);
  const runs = useRollingRuns(repository);
  const run = (runs.data ?? []).find((item) => item.id === id) ?? null;
  const history = useRecordHistory('cold_rolling', id ?? null);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  // The edit screen comes back with its toast (FR-EDT-004).
  useEffect(() => {
    if (!saved) return;
    setToast({ text: saved, ok: true });
    router.setParams({ saved: undefined });
  }, [saved, router]);
  const del = useInventoryDelete('cold_rolling', (message, tone) => {
    if (tone === 'ok') back(); else setToast({ text: message, ok: false });
  }, runs.data);

  if (!run || run.status !== 'finished') {
    return (
      <View style={s.screen}>
        <Appbar.Header style={s.appbar} statusBarHeight={insets.top}><Appbar.BackAction onPress={back} /></Appbar.Header>
        <View style={s.center}>{runs.isLoading ? <ActivityIndicator /> : <Text style={s.muted}>{t('recEdit.gone')}</Text>}</View>
      </View>
    );
  }
  const rows: [string, string][] = [
    [t('recEdit.status'), t(run.childStatus === 'available' ? 'pedit.cr.statusRolled' : 'pedit.cr.statusUsed')],
    [t('pedit.wash.from'), run.parentCode],
    [t('pedit.cr.thicknessIn'), showValue('thickness_in_mm', run.thicknessInMm)],
    [t('pedit.field.actual_thickness_mm'), showValue('actual_thickness_mm', run.actualThicknessMm)],
    [t('pedit.field.width_out_mm'), `${formatDecimal(run.widthOutMm ?? run.widthInMm, false)} mm`],
    [t('pedit.field.weight_in_kg'), showValue('weight_in_kg', run.weightKg)],
    [t('pedit.field.weight_out_kg'), showValue('weight_out_kg', run.weightOutKg)],
    [t('pedit.field.waste_kg'), showValue('waste_kg', run.wasteKg)],
    [t('pedit.field.started_at'), showValue('started_at', run.startedAt, language)],
    [t('pedit.field.finished_at'), showValue('finished_at', run.finishedAt, language)],
    [t('pedit.field.reference'), showValue('reference', run.reference)],
    [t('pedit.field.remarks'), showValue('remarks', run.remarks)],
  ];
  const coil = { id: run.id, childCode: run.childCode };
  const state = del.state(coil.id);
  const inUse = del.allowed && !state;

  return (
    <View style={s.screen}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={coil.childCode} titleStyle={[s.title, s.mono]} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.body}>
        <View style={s.card}>
          {rows.map(([label, value]) => <View key={label} style={s.row}><Text style={s.dt}>{label}</Text><Text style={s.dd}>{value}</Text></View>)}
        </View>

        <Text style={s.section}>{t('common.history')}</Text>
        <View style={s.card}>
          {history.isLoading ? <ActivityIndicator style={s.pad} /> : null}
          {(history.data?.edits ?? []).map((edit) => (
            <View key={edit.id} style={s.event}>
              <Text style={s.eventTitle}>{t('recEdit.editedBy', { name: edit.by ?? t('receiving.savedByUnknown') })}</Text>
              {edit.changes.map((change) => <Text key={change.field} style={s.eventLine}>{changeLine(change, t, language)}</Text>)}
              <Text style={s.muted}>{`${formatDateTime(edit.at, language)} · “${edit.reason}”`}</Text>
            </View>
          ))}
          <View style={s.event}>
            <Text style={s.eventTitle}>{t('pedit.cr.savedBy', { name: history.data?.savedBy ?? t('receiving.savedByUnknown') })}</Text>
            <Text style={s.muted}>{formatDateTime(history.data?.savedAt ?? run.finishedAt ?? run.startedAt, language)}</Text>
          </View>
        </View>
      </ScrollView>

      <View style={[s.foot, { paddingBottom: 12 + insets.bottom }]}>
        <Operation op="cold_rolling.edit">
          <Button mode="contained" icon="pencil-outline" style={[s.btn, s.flex]} contentStyle={s.btnContent}
            onPress={() => router.push({ pathname: '/rolling-edit', params: { id: coil.id } })}>{t('recEdit.edit')}</Button>
        </Operation>
        {state || inUse ? (
          <View style={s.flex}>
            <Button mode="outlined" icon="trash-can-outline" style={[s.btn, state?.canDelete ? s.danger : null]} contentStyle={s.btnContent}
              textColor={state?.canDelete ? c.err : undefined} disabled={!state?.canDelete} onPress={() => del.ask(coil.id)}>
              {state?.canDelete ? t('pedit.delete') : t('recEdit.inUse')}
            </Button>
            {state?.use ? <HelperText type="info" visible>{inUseText(state.use, t)}</HelperText> : null}
          </View>
        ) : null}
      </View>
      {del.dialog}
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000} style={toast?.ok ? s.toastOk : s.toastError}
          wrapperStyle={{ bottom: insets.bottom + 72 }}>{toast?.text ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.screen },
  flex: { flex: 1 },
  appbar: { backgroundColor: c.surface, borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 18, fontWeight: '700' },
  mono: { fontFamily: Platform.select({ android: 'monospace', ios: 'Menlo' }) },
  center: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 24 },
  body: { gap: 8, padding: 14, paddingBottom: 24 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  row: { alignItems: 'center', borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 42, paddingHorizontal: 12, paddingVertical: 8 },
  dt: { color: c.muted, fontSize: 14 },
  dd: { color: c.fg, flexShrink: 1, fontSize: 14, fontWeight: '500', marginLeft: 12, textAlign: 'right' },
  section: { color: c.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, marginTop: 8, textTransform: 'uppercase' },
  pad: { margin: 12 },
  event: { borderBottomColor: c.soft, borderBottomWidth: 1, gap: 2, paddingHorizontal: 12, paddingVertical: 10 },
  eventTitle: { color: c.fg, fontSize: 14, fontWeight: '600' },
  eventLine: { color: c.body, fontSize: 14 },
  muted: { color: c.muted, fontSize: 12.5 },
  foot: { backgroundColor: c.surface, borderTopColor: c.soft, borderTopWidth: 1, flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingTop: 10 },
  btn: { borderRadius: 13 },
  btnContent: { minHeight: 48 },
  danger: { borderColor: c.err },
  toastOk: { backgroundColor: c.ok },
  toastError: { backgroundColor: '#B3261E' },
});
