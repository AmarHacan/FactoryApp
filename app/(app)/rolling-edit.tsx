import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, TimePickerModal, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import {
  CR_LOCKED, crChanges, crFormFrom, diffKg, fieldName, isLocked, savedToast, showValue, toPayload, type CrField, type CrForm,
} from '@/src/features/process-edit/edit-logic';
import { useEditRolledCoil } from '@/src/features/process-edit/hooks';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { formatDecimal } from '@/src/features/receiving/services/receiving-format';
import { useRollingRuns } from '@/src/features/rolling/hooks';
import { RollingRepository } from '@/src/features/rolling/repository';
import { useText } from '@/src/i18n/language';
import { errorText } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { uuid } from '@/src/lib/uuid';

registerTranslation('en', en);
registerTranslation('zh', zh);

const NUMBER = /^\d+(\.\d{1,3})?$/;
type TimeField = 'started_at' | 'finished_at';

/**
 * Edit a rolled coil (PE-CR-EDIT; docs/45 FR-EDT-003, 004; G3): actual thickness, width out, kg out, start and finish while
 * the coil is not small slit; reference and remarks always. kg in comes from Washing and is edited there. Waste is kg in −
 * kg out, so it follows. A reason is required; the check shows only the changes; Save changes is double-tap safe.
 */
export default function RollingEditRoute() {
  return <RequireAccess op="cold_rolling.edit"><EditScreen /></RequireAccess>;
}

function EditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const repository = useMemo(() => new RollingRepository(), []);
  const runs = useRollingRuns(repository);
  const run = (runs.data ?? []).find((item) => item.id === id) ?? null;
  const save = useEditRolledCoil();
  const before = useMemo(() => (run && run.status === 'finished' ? crFormFrom(run) : null), [run]);
  const [form, setForm] = useState<CrForm | null>(null);
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'form' | 'check'>('form');
  const [picker, setPicker] = useState<{ field: TimeField; part: 'date' | 'time' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editId = useRef<string | null>(null);
  const saving = useRef(false);
  useEffect(() => { if (before && !form) setForm(before); }, [before, form]);

  const close = () => router.navigate({ pathname: '/rolling-coil', params: { id: id ?? '' } });
  const goBack = () => { if (step === 'check') { setStep('form'); setError(null); } else close(); };
  useBackTo(goBack);

  if (!run || !before || !form) {
    return (
      <View style={s.screen}>
        <Appbar.Header style={s.appbar} statusBarHeight={insets.top}><Appbar.BackAction onPress={close} /></Appbar.Header>
        <View style={s.center}>{runs.isLoading ? <ActivityIndicator /> : <Text style={s.muted}>{t('recEdit.gone')}</Text>}</View>
      </View>
    );
  }
  const locked = run.childStatus !== 'available';
  const changes = crChanges(before, form, run.childCode);
  const kgIn = Number(run.weightKg);
  const bad = (value: string) => !NUMBER.test(value.trim()) || Number(value) <= 0;
  const errors: Partial<Record<CrField, string>> = {};
  if (bad(form.actual_thickness_mm)) errors.actual_thickness_mm = t('pedit.bs.invalid');
  else if (Number(form.actual_thickness_mm) >= Number(run.thicknessInMm)) errors.actual_thickness_mm = t('pedit.cr.thinner', { mm: formatDecimal(run.thicknessInMm) });
  if (bad(form.width_out_mm)) errors.width_out_mm = t('pedit.bs.invalid');
  if (bad(form.weight_out_kg)) errors.weight_out_kg = t('pedit.bs.invalid');
  else if (Number(form.weight_out_kg) > kgIn) errors.weight_out_kg = t('pedit.cr.tooHeavy', { kg: formatDecimal(run.weightKg) });
  const start = new Date(form.started_at);
  const finish = new Date(form.finished_at);
  const timeError = finish < start ? t('pedit.cr.finishBeforeStart') : finish.getTime() > Date.now() + 60_000 ? t('pedit.cr.finishFuture') : undefined;
  const ready = Object.keys(errors).length === 0 && !timeError && changes.length > 0 && reason.trim().length > 0;
  const diff = diffKg(changes, 'weight_out_kg');
  const waste = Math.round((kgIn - Number(form.weight_out_kg || 0)) * 1000) / 1000;
  const changed = (field: CrField) => changes.some((change) => change.field === field);
  const set = (field: CrField) => (value: string) => setForm((current) => (current ? { ...current, [field]: value } : current));
  const was = (field: CrField) => (changed(field) ? t('recEdit.was', { old: showValue(field, before[field] || null, language) }) : null);
  const setTime = (field: TimeField, part: { date?: Date; hours?: number; minutes?: number }) => {
    const next = new Date(form[field]);
    if (part.date) next.setFullYear(part.date.getFullYear(), part.date.getMonth(), part.date.getDate());
    if (part.hours !== undefined) next.setHours(part.hours, part.minutes ?? 0, 0, 0);
    set(field)(next.toISOString());
  };

  const input = (field: CrField, label: string, unit?: string, extra?: string | null) => {
    const disabled = locked && CR_LOCKED.includes(field);
    const fieldError = disabled ? undefined : errors[field];
    const hint = fieldError ?? [was(field), extra].filter(Boolean).join(' · ');
    return (
      <View key={field}>
        <TextInput mode="outlined" label={label} value={form[field]} onChangeText={set(field)} disabled={disabled}
          keyboardType={unit ? 'decimal-pad' : 'default'} error={Boolean(fieldError)} multiline={field === 'remarks'}
          right={unit ? <TextInput.Affix text={unit} /> : undefined}
          outlineColor={changed(field) ? c.warnFg : undefined} activeOutlineColor={changed(field) ? c.warnFg : undefined}
          style={s.input} accessibilityLabel={label} />
        {hint ? <HelperText type={fieldError ? 'error' : 'info'} visible style={changed(field) && !fieldError ? s.was : null}>{hint}</HelperText> : null}
      </View>
    );
  };
  const timeRow = (field: TimeField, label: string) => (
    <Pressable key={field} disabled={locked} onPress={() => setPicker({ field, part: 'date' })} accessibilityRole="button"
      style={[s.date, changed(field) ? s.dateChanged : null, locked ? s.dateLocked : null]}>
      <View style={s.flex}>
        <Text style={s.muted}>{label}</Text>
        <Text style={s.dateValue}>{showValue(field, form[field], language)}</Text>
        {was(field) ? <Text style={s.wasText}>{was(field)}</Text> : null}
      </View>
      {locked ? <MaterialCommunityIcons name="lock-outline" size={18} color={c.muted} /> : <Text style={s.change}>{t('receiving.change')}</Text>}
    </Pressable>
  );

  async function submit() {
    if (saving.current || !ready || !run) return;
    saving.current = true;
    setError(null);
    editId.current ??= uuid();
    try {
      await save.mutateAsync({ runId: run.id, changes: toPayload(changes), reason, editId: editId.current });
      router.navigate({ pathname: '/rolling-coil', params: { id: run.id, saved: savedToast(run.childCode, changes, t, language) } });
    } catch (failure) {
      setError(isLocked(failure) ? t('pedit.cr.lockedNow') : errorText(failure) || t('common.saveFailedStraight'));
    } finally {
      saving.current = false;
    }
  }

  const pickerDate = picker ? new Date(form[picker.field]) : new Date();
  return (
    <View style={s.screen}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content title={step === 'form' ? t('pedit.cr.title') : t('recEdit.checkTitle')} titleStyle={s.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={s.flex} behavior="padding">
        {step === 'form' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <Text style={s.code}>{run.childCode}</Text>
            {locked ? (
              <View style={s.note}>
                <MaterialCommunityIcons name="lock-outline" size={18} color={c.warnFg} />
                <Text style={s.noteText}>{t('pedit.cr.locked', { coil: run.childCode })}</Text>
              </View>
            ) : null}
            {input('actual_thickness_mm', t('pedit.cr.thickness'), 'mm', t('pedit.cr.thicknessIn') + ' ' + formatDecimal(run.thicknessInMm) + ' mm')}
            {input('width_out_mm', t('pedit.cr.width'), 'mm')}
            <View style={s.fixed}>
              <Text style={s.muted}>{t('pedit.cr.kgIn')}</Text>
              <Text style={s.fixedValue}>{showValue('weight_in_kg', run.weightKg)}</Text>
            </View>
            {input('weight_out_kg', t('pedit.cr.kgOut'), 'kg', !errors.weight_out_kg && !locked ? t('pedit.cr.wasteNow', { kg: formatDecimal(String(waste)) }) : null)}
            <Text style={s.section}>{t('pedit.cr.times')}</Text>
            {timeRow('started_at', t('pedit.cr.start'))}
            {timeRow('finished_at', t('pedit.cr.finish'))}
            {timeError ? <Text style={s.error}>{timeError}</Text> : null}
            <Text style={s.section}>{t('pedit.wash.refs')}</Text>
            {input('reference', fieldName('reference', t))}
            {input('remarks', fieldName('remarks', t))}
            <TextInput mode="outlined" label={t('recEdit.reason')} value={reason} onChangeText={setReason} maxLength={200}
              style={[s.input, s.reason]} accessibilityLabel={t('recEdit.reason')} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={s.note}>
              <MaterialCommunityIcons name="information-outline" size={18} color={c.warnFg} />
              <Text style={s.noteText}>{diff ? t('pedit.cr.checkNoteKg', { kg: `${diff > 0 ? '+' : '−'}${formatDecimal(String(Math.abs(diff)))}`,
                waste: formatDecimal(String(waste)) }) : t('recEdit.checkNote')}</Text>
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
      <DatePickerModal locale={language} mode="single" visible={picker?.part === 'date'} date={pickerDate}
        label={picker ? fieldName(picker.field, t) : ''} saveLabel={t('common.select')} validRange={{ endDate: new Date() }}
        onDismiss={() => setPicker(null)}
        onConfirm={({ date }) => { if (picker && date) setTime(picker.field, { date }); setPicker(picker ? { field: picker.field, part: 'time' } : null); }} />
      <TimePickerModal locale={language} visible={picker?.part === 'time'} hours={pickerDate.getHours()} minutes={pickerDate.getMinutes()}
        use24HourClock label={picker ? fieldName(picker.field, t) : ''} onDismiss={() => setPicker(null)}
        onConfirm={({ hours, minutes }) => { if (picker) setTime(picker.field, { hours, minutes }); setPicker(null); }} />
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
  section: { color: c.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, marginTop: 8, marginBottom: 4, textTransform: 'uppercase' },
  fixed: { backgroundColor: c.screen, borderColor: c.line, borderRadius: 8, borderStyle: 'dashed', borderWidth: 1, marginVertical: 6, padding: 10 },
  fixedValue: { color: c.fg, fontSize: 15, fontWeight: '600' },
  date: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 8, borderWidth: 1, flexDirection: 'row', marginVertical: 4, minHeight: 52, paddingHorizontal: 12, paddingVertical: 6 },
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
  error: { color: c.err, fontSize: 14, marginTop: 8 },
  foot: { backgroundColor: c.surface, borderTopColor: c.soft, borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 10 },
  btn: { borderRadius: 13 },
  btnContent: { minHeight: 50 },
});
