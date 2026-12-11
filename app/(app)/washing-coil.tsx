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
import { useWashingRuns } from '@/src/features/washing/hooks';
import { WashingRepository } from '@/src/features/washing/repository';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * A washed coil (PE-WA-ENTRY; process-edit FRD FR-EDT-002, 007): its weights, times, reference and history (weighed out,
 * then every edit newest first). Edit with washing.edit; Delete with washing.delete (the live DEL-002 delete: same
 * confirm, reason and rule; grey In use once rolled). Without the keys it is read only. `id`: washing_run_coils.id.
 */
export default function WashingCoilRoute() {
  return <RequireAccess process="washing"><CoilScreen /></RequireAccess>;
}

function CoilScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { id, saved } = useLocalSearchParams<{ id?: string; saved?: string }>();
  const back = () => router.navigate({ pathname: '/washing', params: { tab: 'inventory' } });
  useBackTo(back);
  const repository = useMemo(() => new WashingRepository(), []);
  const runs = useWashingRuns(repository);
  const found = useMemo(() => {
    for (const run of runs.data ?? []) {
      const coil = run.coils.find((item) => item.id === id);
      if (coil) return { run, coil };
    }
    return null;
  }, [runs.data, id]);
  const history = useRecordHistory('washing', id ?? null);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  // The edit screen comes back with its toast (FR-EDT-004).
  useEffect(() => {
    if (!saved) return;
    setToast({ text: saved, ok: true });
    router.setParams({ saved: undefined });
  }, [saved, router]);
  const del = useInventoryDelete('washing', (message, tone) => {
    if (tone === 'ok') back(); else setToast({ text: message, ok: false });
  }, runs.data);

  if (!found || found.coil.outAt === null) {
    return (
      <View style={s.screen}>
        <Appbar.Header style={s.appbar} statusBarHeight={insets.top}><Appbar.BackAction onPress={back} /></Appbar.Header>
        <View style={s.center}>{runs.isLoading ? <ActivityIndicator /> : <Text style={s.muted}>{t('recEdit.gone')}</Text>}</View>
      </View>
    );
  }
  const { run, coil } = found;
  const loss = Number(coil.weightBeforeKg) - Number(coil.weightAfterKg ?? 0);
  const rows: [string, string][] = [
    [t('recEdit.status'), t(coil.rolled ? 'pedit.wash.statusRolled' : 'pedit.wash.statusWashed')],
    [t('pedit.wash.from'), coil.parentCode],
    [t('pedit.field.weight_before_kg'), showValue('weight_before_kg', coil.weightBeforeKg)],
    [t('pedit.field.weight_after_kg'), showValue('weight_after_kg', coil.weightAfterKg)],
    [t('pedit.wash.loss'), `${formatDecimal(String(Math.round(loss * 1000) / 1000))} kg`],
    [t('pedit.wash.started'), formatDateTime(run.startedAt, language)],
    [t('pedit.field.out_at'), showValue('out_at', coil.outAt, language)],
    [t('pedit.field.reference'), showValue('reference', run.reference)],
    [t('pedit.field.remarks'), showValue('remarks', run.remarks)],
  ];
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
            <Text style={s.eventTitle}>{t('pedit.wash.savedBy', { name: history.data?.savedBy ?? t('receiving.savedByUnknown') })}</Text>
            <Text style={s.muted}>{formatDateTime(history.data?.savedAt ?? coil.weighedAt ?? coil.outAt ?? run.startedAt, language)}</Text>
          </View>
        </View>
      </ScrollView>

      <View style={[s.foot, { paddingBottom: 12 + insets.bottom }]}>
        <Operation op="washing.edit">
          <Button mode="contained" icon="pencil-outline" style={[s.btn, s.flex]} contentStyle={s.btnContent}
            onPress={() => router.push({ pathname: '/washing-edit', params: { id: coil.id } })}>{t('recEdit.edit')}</Button>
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
