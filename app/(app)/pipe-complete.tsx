import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Chip, HelperText, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { ConfirmDialog } from '@/src/features/access/ui';
import { useCancelRun, useFinishRun, useMachineDays } from '@/src/features/pipe-making/hooks';
import { DiscardDialog } from '@/src/features/pipe-making/parts';
import {
  CANCEL_ACTIONS, cancelBody, cancelledNotice, cancelTitle, COMPLETE_WARNING, completedNotice, completeProblem, completeSummary, emptyCompleteForm,
  formTouched, NOTE_MAX, reasonText, REJECT_REASONS, rejectedLine, staysLoaded, typedKg, type CompleteForm,
} from '@/src/features/pipe-making/pipe-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { formatMilli } from '@/src/features/slitting/slitting-math';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';
import { uuid } from '@/src/lib/uuid';

/**
 * End & complete (docs/35 FR-PIP-009, 011–013, 015, 029; flow steps 8, 9): the day in one card, the waste weight,
 * optional rejected pipes with one reason, reference and remarks; what stays loaded on the machine; then Check before
 * completing with Complete process / Back to edit. With no bundle only Cancel process is offered (FR-PIP-008).
 * × with anything typed asks "Discard this entry?" (FR-PIP-017). finish_pipe_run and cancel_pipe_run check it all again.
 */
export default function PipeCompleteRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <RequireAccess op="pipe_making.end_complete"><PipeCompleteScreen key={id ?? ''} /></RequireAccess>;
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return <View style={[f.dl, last ? f.dlLast : null]}><Text style={f.dt}>{label}</Text><Text style={f.dd}>{value}</Text></View>;
}

function PipeCompleteScreen() {
  const router = useRouter();
  const { t } = useText();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; from?: string }>();
  const machines = useMachineDays(params.id ? [params.id] : [], Boolean(params.id));
  const finish = useFinishRun();
  const cancel = useCancelRun();
  const [form, setForm] = useState<CompleteForm>(emptyCompleteForm);
  const [step, setStep] = useState<'form' | 'check'>('form');
  const [discard, setDiscard] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per Complete attempt: a retry after a lost answer can't complete twice.
  const key = useRef(uuid());

  const day = machines.data?.[0];
  const run = day?.run?.status === 'in_process' ? day.run : null;

  const back = useCallback((notice?: string) => {
    const extra = notice ? { notice } : {};
    if (params.from === 'run') router.navigate({ pathname: '/pipe-run', params: { id: params.id ?? '', ...extra } });
    else router.navigate({ pathname: '/pipe-machine', params: { id: params.id ?? '', ...extra } });
  }, [params.from, params.id, router]);
  const requestClose = useCallback(() => {
    if (step === 'check') { setStep('form'); setError(null); return; }
    if (formTouched(form)) setDiscard(true); else back();
  }, [back, form, step]);
  useBackTo(requestClose);

  const header = (title: string, icon: 'close' | 'back') => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      {icon === 'close'
        ? <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel={t('common.closeAction')} />
        : <Appbar.BackAction onPress={requestClose} accessibilityLabel={t('common.backToEdit')} />}
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (!day || !run) {
    return (
      <View style={f.screen}>
        {header(t('pipe.ui.endComplete'), 'close')}
        <View style={[f.message, s.center]}>
          {machines.isError ? <>
            <Text style={f.messageText}>{t('pipe.complete.failed')}</Text>
            <Button mode="outlined" onPress={() => void machines.refetch()}>{t('common.retry')}</Button>
          </> : !machines.data ? <ActivityIndicator /> : <>
            <Text style={f.messageText}>{t('pipe.complete.none')}</Text>
            <Button mode="outlined" onPress={() => back()}>{t('pipe.complete.back')}</Button>
          </>}
        </View>
      </View>
    );
  }

  const summary = completeSummary(day.machine, run, new Date(), t);
  const problem = completeProblem(form, summary.leftMilli, t);
  const waste = typedKg(form.waste) ?? 0;
  const stays = staysLoaded(run.strips, problem ? 0 : waste);
  const set = (patch: Partial<CompleteForm>) => { setForm((old) => ({ ...old, ...patch })); setError(null); };
  const rejected = form.rejected.trim() ? Number(form.rejected.trim()) : 0;

  const complete = async () => {
    if (problem || finish.isPending) return;
    try {
      await finish.mutateAsync({
        runId: run.id, rejected, reason: rejected > 0 ? form.reason : null, note: rejected > 0 && form.note.trim() ? form.note.trim() : null,
        wasteKg: form.waste.trim(), reference: form.reference.trim() || null, remarks: form.remarks.trim() || null, key: key.current,
      });
      back(completedNotice(day.machine.name, summary.bundleCount, summary.pipeCount, t));
    } catch (e) {
      key.current = uuid();
      setError(errorText(e) || SAVE_CONNECTION_ERROR);
    }
  };

  const cancelRun = async () => {
    try {
      await cancel.mutateAsync(run.id);
      setConfirmCancel(false);
      back(cancelledNotice(day.machine.name, t));
    } catch (e) {
      setError(errorText(e) || SAVE_CONNECTION_ERROR);
    }
  };

  const staysText = stays.length > 0 ? stays.map((line) => line.text).join(' · ') : t('pipe.complete.nothing');
  return (
    <View style={f.screen}>
      {step === 'form' ? header(t('pipe.ui.endComplete'), 'close') : header(t('pipe.complete.check'), 'back')}
      <KeyboardAvoidingView style={f.flex} behavior="padding">
        {step === 'form' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <View style={f.card}>
              <Row label={t('pipe.complete.machineMold')} value={summary.machine} />
              <Row label={t('pipe.complete.running')} value={summary.running} />
              <Row label={t('pipe.complete.stripsLoaded')} value={summary.strips} />
              <Row label={t('pipe.complete.bundles')} value={t('pipe.complete.inInventory', { bundles: summary.bundles })} />
              <Row label={t('pipe.complete.left')} value={summary.left} last />
            </View>
            {summary.bundleCount === 0 ? (
              <>
                <Text style={f.info}>No bundle was saved, so this process can&apos;t be completed. Cancel it to free {day.machine.name}.</Text>
                {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
              </>
            ) : (
              <>
                <TextInput mode="outlined" label={t('pipe.complete.wasteWeight')} value={form.waste} onChangeText={(waste) => set({ waste })} keyboardType="decimal-pad"
                  style={s.input} right={<TextInput.Affix text="kg" />} />
                <HelperText type="info">{t('pipe.complete.wasteHint')}</HelperText>
                <TextInput mode="outlined" label={t('pipe.complete.rejected')} value={form.rejected} onChangeText={(value) => set({ rejected: value })}
                  keyboardType="number-pad" style={s.input} right={<TextInput.Affix text={t('pipe.ui.pcs')} />} />
                {rejected > 0 ? (
                  <View style={s.chips}>
                    {REJECT_REASONS.map((reason) => (
                      <Chip key={reason} selected={form.reason === reason} showSelectedOverlay onPress={() => set({ reason })}>{reasonText(reason, t)}</Chip>
                    ))}
                  </View>
                ) : null}
                {rejected > 0 && form.reason === 'Other' ? (
                  <TextInput mode="outlined" label={t('pipe.complete.reasonField')} value={form.note} onChangeText={(note) => set({ note })} maxLength={NOTE_MAX} style={s.input} />
                ) : null}
                <TextInput mode="outlined" label={t('common.referenceOptional')} value={form.reference} onChangeText={(reference) => set({ reference })} style={s.input} />
                <TextInput mode="outlined" label={t('common.remarksOptional')} value={form.remarks} onChangeText={(remarks) => set({ remarks })} multiline style={s.input} />
                {stays.length > 0 ? (
                  <View style={f.card}>
                    {stays.map((line, i) => (
                      <Row key={line.code} label={t('pipe.complete.staysLoaded', { machine: day.machine.name })} value={t('pipe.complete.usedFirst', { line: line.text })} last={i === stays.length - 1} />
                    ))}
                  </View>
                ) : null}
                {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
              </>
            )}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={f.note} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-outline" size={18} color={c.warnFg} />
              <Text style={f.noteText}>{t(COMPLETE_WARNING)}</Text>
            </View>
            <View style={f.card}>
              <Row label={t('pipe.complete.strips')} value={summary.stripCount} />
              <Row label={t('pipe.complete.bundles')} value={summary.bundleRange} />
              <Row label={t('pipe.ui.pipes')} value={summary.pipes} />
              <Row label={t('pipe.complete.rejectedRow')} value={rejectedLine(form, t)} />
              <Row label={t('slitting.sum.waste')} value={`${formatMilli(waste)} kg`} />
              <Row label={t('pipe.complete.staysLoaded', { machine: day.machine.name })} value={staysText} />
              <Row label={t('common.time')} value={summary.time} last />
            </View>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        )}

        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          {summary.bundleCount === 0 ? (
            <Button mode="outlined" textColor={c.err} onPress={() => { setError(null); setConfirmCancel(true); }}
              contentStyle={f.btn} style={f.btnShape}>{t(CANCEL_ACTIONS.cancel)}</Button>
          ) : step === 'form' ? (
            <Button mode="contained" disabled={problem !== null} onPress={() => { setError(null); setStep('check'); }}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>{problem ?? t('pipe.complete.review')}</Button>
          ) : <>
            <Button mode="contained" icon="check" loading={finish.isPending} disabled={finish.isPending} onPress={() => void complete()}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>{t('pipe.complete.action')}</Button>
            <Button mode="outlined" disabled={finish.isPending} onPress={() => { setStep('form'); setError(null); }}
              contentStyle={f.btnSecondary} style={f.btnShape}>{t('common.backToEdit')}</Button>
          </>}
        </View>
      </KeyboardAvoidingView>

      <ConfirmDialog visible={confirmCancel} title={cancelTitle(day.machine.name, t)} body={cancelBody(day.machine.name, run.strips, t)}
        action={t(CANCEL_ACTIONS.cancel)} cancel={t(CANCEL_ACTIONS.keep)} busy={cancel.isPending} error={error}
        onCancel={() => setConfirmCancel(false)} onConfirm={() => void cancelRun()} />
      <DiscardDialog visible={discard} body={t('pipe.ui.keepsRunning')} onKeep={() => setDiscard(false)}
        onDiscard={() => { setDiscard(false); back(); }} />
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14, paddingBottom: 24 },
  input: { backgroundColor: c.surface },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  error: { color: c.err, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
});
