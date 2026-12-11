import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { inUseText } from '@/src/features/inventory-delete/delete-logic';
import { useCoilHistory, useReceivingRegister } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { receivingColors as c, receivingStatusDisplay } from '@/src/features/receiving/receiving-colors';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { changeLine, showValue } from '@/src/features/receiving/services/receiving-edit';
import { formatDateTime, formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * A received coil (REC-COIL, REC-COIL-HISTORY; docs/25 FR-REC-026, 030): its values, references, status and history
 * (received, then every edit newest first). Edit with receiving.edit; Delete coil with receiving.delete (the live DEL-002
 * delete: same confirm, reason and rule; grey In use once big slit). Without the keys it is read only. `id`: the receiving entry.
 */
export default function ReceivingCoilRoute() {
  return <RequireAccess process="receiving"><CoilScreen /></RequireAccess>;
}

function CoilScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { id, saved } = useLocalSearchParams<{ id?: string; saved?: string }>();
  const back = () => router.navigate('/receiving');
  useBackTo(back);
  const service = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const register = useReceivingRegister(service);
  const entry = register.data?.find((item) => item.id === id) ?? null;
  const history = useCoilHistory(entry?.parentCoilId ?? null);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  // The edit screen comes back with its toast (FR-REC-028).
  useEffect(() => {
    if (!saved) return;
    setToast({ text: saved, ok: true });
    router.setParams({ saved: undefined });
  }, [saved, router]);
  const del = useInventoryDelete('receiving', (message, tone) => {
    if (tone === 'ok') router.navigate('/receiving'); else setToast({ text: message, ok: false });
  }, register.data);

  if (!entry) {
    return (
      <View style={s.screen}>
        <Appbar.Header style={s.appbar} statusBarHeight={insets.top}><Appbar.BackAction onPress={back} /></Appbar.Header>
        <View style={s.center}>{register.isLoading ? <ActivityIndicator /> : <Text style={s.muted}>{t('recEdit.gone')}</Text>}</View>
      </View>
    );
  }
  const status = receivingStatusDisplay[entry.status];
  const slitOn = history.data?.slitOn;
  const rows: [string, string][] = [
    [t('receiving.field.thickness'), showValue('thicknessMm', entry.thicknessMm)],
    [t('receiving.field.width'), showValue('widthMm', entry.widthMm)],
    [t('receiving.field.weight'), showValue('weightKg', entry.weightKg)],
    [t('receiving.field.received'), showValue('entryDate', entry.entryDate, language)],
    ...([['source', 'receiving.ref.source'], ['biltyNumber', 'receiving.ref.biltyShort'], ['certificationReference', 'receiving.ref.certificateShort']] as const)
      .filter(([key]) => entry[key]).map(([key, label]) => [t(label), String(entry[key])] as [string, string]),
  ];
  const state = entry.parentCoilId ? del.state(entry.parentCoilId) : undefined;
  // Delete: the live state while Available; once big slit the grey In use (delete_states lists Available coils only).
  const inUse = del.allowed && entry.status !== 'available';

  return (
    <View style={s.screen}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={entry.coilId} titleStyle={[s.title, s.mono]} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.body}>
        <View style={s.card}>
          <View style={s.row}>
            <Text style={s.dt}>{t('recEdit.status')}</Text>
            <View style={s.statusBox}>
              <View style={[s.dot, { backgroundColor: status.dot }]} />
              <Text style={s.dd}>{slitOn ? t('recEdit.statusSlit', { status: t(status.label), date: formatShortDate(slitOn, language) }) : t(status.label)}</Text>
            </View>
          </View>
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
            <Text style={s.eventTitle}>{t('recEdit.receivedBy', { name: history.data?.receivedBy ?? t('receiving.savedByUnknown') })}</Text>
            <Text style={s.muted}>{formatDateTime(history.data?.receivedAt ?? entry.createdAt, language)}</Text>
          </View>
        </View>
      </ScrollView>

      <View style={[s.foot, { paddingBottom: 12 + insets.bottom }]}>
        <Operation op="receiving.edit">
          <Button mode="contained" icon="pencil-outline" style={[s.btn, s.flex]} contentStyle={s.btnContent} disabled={!entry.parentCoilId}
            onPress={() => router.push({ pathname: '/receiving-edit', params: { id: entry.id } })}>{t('recEdit.edit')}</Button>
        </Operation>
        {state || inUse ? (
          <View style={s.flex}>
            <Button mode="outlined" icon="trash-can-outline" style={[s.btn, state?.canDelete ? s.danger : null]} contentStyle={s.btnContent}
              textColor={state?.canDelete ? c.err : undefined} disabled={!state?.canDelete}
              onPress={() => entry.parentCoilId && del.ask(entry.parentCoilId)}>
              {state?.canDelete ? t('recEdit.delete') : t('recEdit.inUse')}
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
  statusBox: { alignItems: 'center', flexDirection: 'row', flexShrink: 1, gap: 6 },
  dot: { borderRadius: 4, height: 8, width: 8 },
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
