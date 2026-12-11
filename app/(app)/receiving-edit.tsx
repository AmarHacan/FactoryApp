import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Text, TextInput } from 'react-native-paper';
import { DatePickerModal } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useCoilHistory, useEditCoil, useReceivingRegister } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import {
  changesOf, type EditField, type EditForm, FIELD_NAME, formFrom, isIdTaken, isSizeLocked, savedToast, showValue, SIZE_FIELDS, stockDiffKg,
  toChanges,
} from '@/src/features/receiving/services/receiving-edit';
import { formatDecimal, formatShortDate, fromIsoDate, kgToTonnes, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { validateReceivingFields } from '@/src/features/receiving/services/receiving-validation';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';
import { useText } from '@/src/i18n/language';
import { errorText } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { uuid } from '@/src/lib/uuid';

/**
 * Edit a received coil (REC-EDIT, REC-EDIT-CHECK, REC-EDIT-USED; docs/25 FR-REC-027, 028): the receive form filled in;
 * changed fields get an amber border and "was {old}"; a reason is required. Once the coil is big slit its ID, size and
 * weight are locked (E2). The check shows only the changes; Save changes is double-tap safe (one key per attempt).
 */
export default function ReceivingEditRoute() {
  return <RequireAccess op="receiving.edit"><EditScreen /></RequireAccess>;
}

function EditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const service = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const register = useReceivingRegister(service);
  const entry = register.data?.find((item) => item.id === id) ?? null;
  const history = useCoilHistory(entry?.parentCoilId ?? null);
  const save = useEditCoil();
  const before = useMemo(() => (entry ? formFrom(entry) : null), [entry]);
  const [form, setForm] = useState<EditForm | null>(null);
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'form' | 'check'>('form');
  const [dateOpen, setDateOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idTaken, setIdTaken] = useState(false);
  const editId = useRef<string | null>(null);
  const saving = useRef(false);
  useEffect(() => { if (before && !form) setForm(before); }, [before, form]);

  const close = () => router.navigate({ pathname: '/receiving-coil', params: { id: id ?? '' } });
  const goBack = () => { if (step === 'check') { setStep('form'); setError(null); } else close(); };
  useBackTo(goBack);

  if (!entry || !before || !form || !entry.parentCoilId) {
    return (
      <View style={s.screen}>
        <Appbar.Header style={s.appbar} statusBarHeight={insets.top}><Appbar.BackAction onPress={close} /></Appbar.Header>
        <View style={s.center}>{register.isLoading ? <ActivityIndicator /> : <Text style={s.muted}>{t('recEdit.gone')}</Text>}</View>
      </View>
    );
  }
  const parentCoilId = entry.parentCoilId;
  const locked = entry.status !== 'available';
  const changes = changesOf(before, form);
  const errors = validateReceivingFields(form, t);
  const coilIdEmpty = !form.coilId.trim();
  const valid = Object.keys(errors).length === 0 && !coilIdEmpty && !idTaken;
  const ready = valid && changes.length > 0 && reason.trim().length > 0;
  const diff = stockDiffKg(changes);
  const changed = (field: EditField) => changes.some((change) => change.field === field);
  const set = (field: EditField) => (value: string) => {
    setForm((current) => (current ? { ...current, [field]: value } : current));
    if (field === 'coilId') setIdTaken(false);
  };
  const was = (field: EditField) => (changed(field) ? t('recEdit.was', { old: showValue(field, before[field], language) }) : null);

  const input = (field: EditField, label: string, unit?: string) => {
    const fieldError = field === 'coilId' ? (idTaken ? t('receiving.coilIdTaken') : coilIdEmpty ? t('receiving.error.required') : undefined)
      : (errors as Record<string, string | undefined>)[field];
    const disabled = locked && SIZE_FIELDS.includes(field);
    const hint = fieldError ?? [was(field), field === 'weightKg' && kgToTonnes(form.weightKg) ? `= ${kgToTonnes(form.weightKg)} t` : null]
      .filter(Boolean).join(' · ');
    return (
      <View key={field}>
        <TextInput mode="outlined" label={label} value={form[field]} onChangeText={set(field)} disabled={disabled}
          keyboardType={unit ? 'decimal-pad' : 'default'} autoCapitalize={field === 'coilId' ? 'characters' : 'sentences'}
          error={Boolean(fieldError)} right={unit ? <TextInput.Affix text={unit} /> : undefined}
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
      await save.mutateAsync({ parentCoilId, changes: toChanges(changes), reason, editId: editId.current });
      router.navigate({ pathname: '/receiving-coil', params: { id: id ?? '', saved: savedToast(form?.coilId.trim() ?? '', changes, t, language) } });
    } catch (failure) {
      if (isIdTaken(failure)) { setIdTaken(true); setStep('form'); }
      else if (isSizeLocked(failure)) setError(t('recEdit.lockedNow'));
      else setError(errorText(failure) || t('common.saveFailedStraight'));
    } finally {
      saving.current = false;
    }
  }

  return (
    <View style={s.screen}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content title={step === 'form' ? t('recEdit.title') : t('recEdit.checkTitle')} titleStyle={s.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={s.flex} behavior="padding">
        {step === 'form' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            {locked ? (
              <View style={s.note}>
                <MaterialCommunityIcons name="lock-outline" size={18} color={c.warnFg} />
                <Text style={s.noteText}>{t('recEdit.locked', { coil: entry.coilId,
                  date: history.data?.slitOn ? formatShortDate(history.data.slitOn, language) : '—' })}</Text>
              </View>
            ) : null}
            {input('coilId', t('receiving.coilId'))}
            <View style={s.two}>
              <View style={s.flex}>{input('thicknessMm', t('receiving.thicknessReq'), 'mm')}</View>
              <View style={s.flex}>{input('widthMm', t('receiving.widthReq'), 'mm')}</View>
            </View>
            {input('weightKg', t('receiving.weightReq'), 'kg')}
            <Pressable onPress={() => setDateOpen(true)} accessibilityRole="button" style={[s.date, changed('entryDate') ? s.dateChanged : null]}>
              <View style={s.flex}>
                <Text style={s.muted}>{t('receiving.field.received')}</Text>
                <Text style={s.dateValue}>{showValue('entryDate', form.entryDate, language)}</Text>
                {was('entryDate') ? <Text style={s.wasText}>{was('entryDate')}</Text> : null}
              </View>
              <Text style={s.change}>{t('receiving.change')}</Text>
            </Pressable>
            <Text style={s.section}>{t('receiving.refs.optional')}</Text>
            {input('source', t('receiving.ref.source'))}
            {input('biltyNumber', t('receiving.ref.bilty'))}
            {input('certificationReference', t('receiving.ref.certificate'))}
            <TextInput mode="outlined" label={t('recEdit.reason')} value={reason} onChangeText={setReason} maxLength={200}
              style={[s.input, s.reason]} accessibilityLabel={t('recEdit.reason')} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={s.note}>
              <MaterialCommunityIcons name="information-outline" size={18} color={c.warnFg} />
              <Text style={s.noteText}>{diff ? t('recEdit.checkNoteKg', { kg: `${diff > 0 ? '+' : '−'}${formatDecimal(String(Math.abs(diff)))}` })
                : t('recEdit.checkNote')}</Text>
            </View>
            <View style={s.card}>
              {changes.map((change) => (
                <View key={change.field} style={s.row}>
                  <Text style={s.dt}>{t(FIELD_NAME[change.field])}</Text>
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
      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={fromIsoDate(form.entryDate)}
        onDismiss={() => setDateOpen(false)} saveLabel={t('common.select')} label={t('receiving.field.entryDate')}
        onConfirm={({ date }) => { setDateOpen(false); if (date) set('entryDate')(toIsoDate(date)); }} />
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
  input: { backgroundColor: c.surface },
  reason: { marginTop: 8 },
  two: { flexDirection: 'row', gap: 10 },
  was: { color: c.warnFg },
  wasText: { color: c.warnFg, fontSize: 12 },
  section: { color: c.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, marginTop: 8, marginBottom: 4, textTransform: 'uppercase' },
  date: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 8, borderWidth: 1, flexDirection: 'row', marginVertical: 6, minHeight: 52, paddingHorizontal: 12, paddingVertical: 6 },
  dateChanged: { borderColor: c.warnFg },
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
