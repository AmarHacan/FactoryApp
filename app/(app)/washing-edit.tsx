import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, TimePickerModal, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import {
  diffKg, isLocked, savedToast, showValue, toPayload, WASH_LOCKED, washChanges, washFormFrom, fieldName, type WashField, type WashForm,
} from '@/src/features/process-edit/edit-logic';
import { useEditWashedCoil } from '@/src/features/process-edit/hooks';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { formatDecimal } from '@/src/features/receiving/services/receiving-format';
import { useWashingRuns } from '@/src/features/washing/hooks';
import { WashingRepository } from '@/src/features/washing/repository';
import { useText } from '@/src/i18n/language';
import { errorText } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { uuid } from '@/src/lib/uuid';

registerTranslation('en', en);
registerTranslation('zh', zh);

const KG = /^\d+(\.\d{1,3})?$/;

/**
 * Edit a washed coil (PE-WA-EDIT; process-edit FRD FR-EDT-003, 004; G3): kg out and the washed time while the coil is
 * not rolled; the run's reference and remarks always. kg in comes from Big slitting and is edited there. A changed field
 * gets an amber border and "was {old}"; a reason is required. The check shows only the changes; Save changes is
 * double-tap safe (one key per attempt).
 */
export default function WashingEditRoute() {
  return <RequireAccess op="washing.edit"><EditScreen /></RequireAccess>;
}

function EditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const repository = useMemo(() => new WashingRepository(), []);
  const runs = useWashingRuns(repository);
  const found = useMemo(() => {
    for (const run of runs.data ?? []) {
      const coil = run.coils.find((item) => item.id === id);
      if (coil) return { run, coil };
    }
    return null;
  }, [runs.data, id]);
  const save = useEditWashedCoil();
  const before = useMemo(() => (found ? washFormFrom({ weightAfterKg: found.coil.weightAfterKg, outAt: found.coil.outAt,
    reference: found.run.reference, remarks: found.run.remarks }) : null), [found]);
  const [form, setForm] = useState<WashForm | null>(null);
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'form' | 'check'>('form');
  const [picker, setPicker] = useState<'date' | 'time' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editId = useRef<string | null>(null);
  const saving = useRef(false);
  useEffect(() => { if (before && !form) setForm(before); }, [before, form]);

  const close = () => router.navigate({ pathname: '/washing-coil', params: { id: id ?? '' } });
  const goBack = () => { if (step === 'check') { setStep('form'); setError(null); } else close(); };
  useBackTo(goBack);

  if (!found || !before || !form || found.coil.outAt === null) {
    return (
      <View style={s.screen}>
        <Appbar.Header style={s.appbar} statusBarHeight={insets.top}><Appbar.BackAction onPress={close} /></Appbar.Header>
        <View style={s.center}>{runs.isLoading ? <ActivityIndicator /> : <Text style={s.muted}>{t('recEdit.gone')}</Text>}</View>
      </View>
    );
  }
  const { run, coil } = found;
  const locked = coil.rolled;
  const changes = washChanges(before, form, coil.childCode);
  const kgError = form.weight_after_kg.trim() === '' ? t('receiving.error.required')
    : !KG.test(form.weight_after_kg.trim()) || Number(form.weight_after_kg) <= 0 ? t('pedit.wash.kgInvalid') : undefined;
  const out = new Date(form.out_at);
  const started = new Date(run.startedAt);
  const timeError = out < started ? t('pedit.wash.timeBeforeStart') : out.getTime() > Date.now() + 60_000 ? t('pedit.wash.timeFuture') : undefined;
  const ready = !kgError && !timeError && changes.length > 0 && reason.trim().length > 0;
  const diff = diffKg(changes, 'weight_after_kg');
  const loss = Number(coil.weightBeforeKg) - Number(form.weight_after_kg || 0);
  const changed = (field: WashField) => changes.some((change) => change.field === field);
  const set = (field: WashField) => (value: string) => setForm((current) => (current ? { ...current, [field]: value } : current));
  const was = (field: WashField) => (changed(field) ? t('recEdit.was', { old: showValue(field, before[field] || null, language) }) : null);
  const setOut = (part: { date?: Date; hours?: number; minutes?: number }) => {
    const next = new Date(form.out_at);
    if (part.date) next.setFullYear(part.date.getFullYear(), part.date.getMonth(), part.date.getDate());
    if (part.hours !== undefined) next.setHours(part.hours, part.minutes ?? 0, 0, 0);
    set('out_at')(next.toISOString());
  };

  const input = (field: WashField, label: string, fieldError?: string, extra?: string | null) => {
    const disabled = locked && WASH_LOCKED.includes(field);
    const hint = fieldError ?? [was(field), extra].filter(Boolean).join(' · ');
    return (
      <View key={field}>
        <TextInput mode="outlined" label={label} value={form[field]} onChangeText={set(field)} disabled={disabled}
          keyboardType={field === 'weight_after_kg' ? 'decimal-pad' : 'default'} error={Boolean(fieldError)}
          right={field === 'weight_after_kg' ? <TextInput.Affix text="kg" /> : undefined} multiline={field === 'remarks'}
          outlineColor={changed(field) ? c.warnFg : undefined} activeOutlineColor={changed(field) ? c.warnFg : undefined}
          style={s.input} accessibilityLabel={label} />
        {hint ? <HelperText type={fieldError ? 'error' : 'info'} visible style={changed(field) && !fieldError ? s.was : null}>{hint}</HelperText> : null}
      </View>
    );
  };

  async function submit() {
    if (saving.current || !ready) return;
    saving.current = true;
    setError(null);
    editId.current ??= uuid();
    try {
      await save.mutateAsync({ coilId: coil.id, changes: toPayload(changes), reason, editId: editId.current });
      router.navigate({ pathname: '/washing-coil', params: { id: coil.id, saved: savedToast(coil.childCode, changes, t, language) } });
    } catch (failure) {
      setError(isLocked(failure) ? t('pedit.wash.lockedNow') : errorText(failure) || t('common.saveFailedStraight'));
    } finally {
      saving.current = false;
    }
  }

  return (
    <View style={s.screen}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content title={step === 'form' ? t('pedit.wash.title') : t('recEdit.checkTitle')} titleStyle={s.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={s.flex} behavior="padding">
        {step === 'form' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <Text style={s.code}>{coil.childCode}</Text>
            {locked ? (
              <View style={s.note}>
                <MaterialCommunityIcons name="lock-outline" size={18} color={c.warnFg} />
                <Text style={s.noteText}>{t('pedit.wash.locked', { coil: coil.childCode })}</Text>
              </View>
            ) : null}
            <View style={s.fixed}>
              <Text style={s.muted}>{t('pedit.wash.kgIn')}</Text>
              <Text style={s.fixedValue}>{showValue('weight_before_kg', coil.weightBeforeKg)}</Text>
            </View>
            {input('weight_after_kg', t('pedit.wash.kgOut'), kgError,
              !kgError && !locked ? t('pedit.wash.lossNow', { kg: formatDecimal(String(Math.round(loss * 1000) / 1000)) }) : null)}
            <Pressable disabled={locked} onPress={() => setPicker('date')} accessibilityRole="button"
              style={[s.date, changed('out_at') ? s.dateChanged : null, locked ? s.dateLocked : null]}>
              <View style={s.flex}>
                <Text style={s.muted}>{t('pedit.field.out_at')}</Text>
                <Text style={s.dateValue}>{showValue('out_at', form.out_at, language)}</Text>
                {timeError ? <Text style={s.errorSmall}>{timeError}</Text> : was('out_at') ? <Text style={s.wasText}>{was('out_at')}</Text> : null}
              </View>
              {locked ? <MaterialCommunityIcons name="lock-outline" size={18} color={c.muted} /> : <Text style={s.change}>{t('receiving.change')}</Text>}
            </Pressable>
            <Text style={s.section}>{t('pedit.wash.refs')}</Text>
            {input('reference', t('pedit.field.reference'))}
            {input('remarks', t('pedit.field.remarks'))}
            <TextInput mode="outlined" label={t('recEdit.reason')} value={reason} onChangeText={setReason} maxLength={200}
              style={[s.input, s.reason]} accessibilityLabel={t('recEdit.reason')} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={s.note}>
              <MaterialCommunityIcons name="information-outline" size={18} color={c.warnFg} />
              <Text style={s.noteText}>{diff ? t('pedit.wash.checkNoteKg', { kg: `${diff > 0 ? '+' : '−'}${formatDecimal(String(Math.abs(diff)))}`,
                loss: formatDecimal(String(Math.round(loss * 1000) / 1000)) }) : t('recEdit.checkNote')}</Text>
            </View>
            <View style={s.card}>
              {changes.map((change) => (
                <View key={change.field} style={s.row}>
                  <Text style={s.dt}>{fieldName(change.field, t)}</Text>
                  <View style={s.values}>
                    <Text style={s.old}>{showValue(change.field, change.old, language)}</Text>
                    <Text style={s.dd}>{showValue(change.field, change.new, language)}</Text>
                  </View>
                </View>
              ))}
              <View style={s.row}><Text style={s.dt}>{t('recEdit.reasonShort')}</Text><Text style={s.dd}>{reason.trim()}</Text></View>
            </View>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        )}
        <View style={[s.foot, { paddingBottom: 12 + insets.bottom }]}>
          {step === 'form' ? (
            <Button mode="contained" disabled={!ready} onPress={() => { editId.current = null; setStep('check'); }}
              style={s.btn} contentStyle={s.btnContent}>
              {changes.length === 1 ? t('recEdit.review.one') : t('recEdit.review.other', { n: changes.length })}
            </Button>
          ) : (
            <View style={s.two}>
              <Button mode="contained" loading={save.isPending} disabled={save.isPending} onPress={() => void submit()}
                style={[s.btn, s.flex]} contentStyle={s.btnContent}>{t('recEdit.save')}</Button>
              <Button mode="outlined" disabled={save.isPending} onPress={() => { setStep('form'); setError(null); }}
                style={[s.btn, s.flex]} contentStyle={s.btnContent}>{t('common.backToEdit')}</Button>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
      <DatePickerModal locale={language} mode="single" visible={picker === 'date'} date={out} label={t('washing.weigh.outDate')}
        saveLabel={t('common.select')}
        validRange={{ startDate: new Date(started.getFullYear(), started.getMonth(), started.getDate()), endDate: new Date() }}
        onDismiss={() => setPicker(null)} onConfirm={({ date }) => { setPicker('time'); if (date) setOut({ date }); }} />
      <TimePickerModal locale={language} visible={picker === 'time'} hours={out.getHours()} minutes={out.getMinutes()} use24HourClock
        label={t('washing.weigh.outTime')} onDismiss={() => setPicker(null)}
        onConfirm={({ hours, minutes }) => { setPicker(null); setOut({ hours, minutes }); }} />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.screen },
  flex: { flex: 1 },
  appbar: { backgroundColor: c.surface, borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 20, fontWeight: '700' },
  center: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 24 },
  body: { gap: 4, padding: 16, paddingBottom: 24 },
  code: { color: c.fg, fontSize: 16, fontWeight: '700', marginBottom: 6 },
  input: { backgroundColor: c.surface },
  reason: { marginTop: 8 },
  two: { flexDirection: 'row', gap: 10 },
  was: { color: c.warnFg },
  wasText: { color: c.warnFg, fontSize: 12 },
  errorSmall: { color: c.err, fontSize: 12 },
  section: { color: c.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, marginTop: 8, marginBottom: 4, textTransform: 'uppercase' },
  fixed: { backgroundColor: c.screen, borderColor: c.line, borderRadius: 8, borderStyle: 'dashed', borderWidth: 1, marginBottom: 6, padding: 10 },
  fixedValue: { color: c.fg, fontSize: 15, fontWeight: '600' },
  date: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 8, borderWidth: 1, flexDirection: 'row', marginVertical: 6, minHeight: 52, paddingHorizontal: 12, paddingVertical: 6 },
  dateChanged: { borderColor: c.warnFg },
  dateLocked: { backgroundColor: c.screen, borderStyle: 'dashed' },
  dateValue: { color: c.fg, fontSize: 15, fontWeight: '600' },
  change: { color: c.primary, fontSize: 14, fontWeight: '600', marginLeft: 12 },
  muted: { color: c.muted, fontSize: 12.5 },
  note: { backgroundColor: c.warnBg, borderRadius: 10, flexDirection: 'row', gap: 8, marginBottom: 10, padding: 12 },
  noteText: { color: c.warnFg, flex: 1, fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  row: { alignItems: 'center', borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: 12, paddingVertical: 8 },
  values: { alignItems: 'flex-end', flexShrink: 1, marginLeft: 12 },
  old: { color: c.muted, fontSize: 13, textDecorationLine: 'line-through' },
  dt: { color: c.muted, fontSize: 14 },
  dd: { color: c.fg, flexShrink: 1, fontSize: 14, fontWeight: '600', textAlign: 'right' },
  error: { color: c.err, fontSize: 14, marginTop: 12 },
  foot: { backgroundColor: c.surface, borderTopColor: c.soft, borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 10 },
  btn: { borderRadius: 13 },
  btnContent: { minHeight: 50 },
});
