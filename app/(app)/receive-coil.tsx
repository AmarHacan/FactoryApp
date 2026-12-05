import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View, type TextInput as NativeTextInput } from 'react-native';
import { Appbar, Button, Dialog, HelperText, Portal, Snackbar, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReceiveCoil } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { formatDecimal, formatLongDate, formatShortDate, fromIsoDate, kgToTonnes, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { firstProblemLabel, validateReceivingFields, type ReceivingField } from '@/src/features/receiving/services/receiving-validation';
import { DuplicateCoilIdError, ReceivingPostError, ReceivingService } from '@/src/features/receiving/services/receiving.service';
import { RequireAccess } from '@/src/features/access/guards';
import { useText } from '@/src/i18n/language';
import { around, type TextKey } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';

registerTranslation('en', en);
registerTranslation('zh', zh);

type Form = {
  coilId: string; thicknessMm: string; widthMm: string; weightKg: string; entryDate: string;
  source: string; biltyNumber: string; certificationReference: string;
};
const emptyForm = (): Form => ({
  coilId: '', thicknessMm: '', widthMm: '', weightKg: '', entryDate: toIsoDate(new Date()),
  source: '', biltyNumber: '', certificationReference: '',
});
type ReferenceKey = 'source' | 'biltyNumber' | 'certificationReference';
/** [field, label, short label] — names in the text files (LNG-001). */
const referenceLabels: [ReferenceKey, TextKey, TextKey][] = [
  ['source', 'receiving.ref.source', 'receiving.ref.source'],
  ['biltyNumber', 'receiving.ref.bilty', 'receiving.ref.biltyShort'],
  ['certificationReference', 'receiving.ref.certificate', 'receiving.ref.certificateShort'],
];
/** Save & add next (FR-REC-023): a fresh form that keeps only the optional references entered for the last coil. */
const nextForm = (last: Form): Form => ({
  ...emptyForm(),
  source: last.source.trim(), biltyNumber: last.biltyNumber.trim(), certificationReference: last.certificationReference.trim(),
});
const clockTime = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function ReceiveCoilRoute() {
  return <RequireAccess op="receiving.receive_coil"><ReceiveCoilScreen /></RequireAccess>;
}

function ReceiveCoilScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const insets = useSafeAreaInsets();
  const service = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const mutation = useReceiveCoil(service);
  const submitting = useRef(false);

  const [form, setForm] = useState<Form>(emptyForm);
  // The form the operator started from: empty, or the references copied by Save & add next.
  const [baseForm, setBaseForm] = useState<Form>(emptyForm);
  const [copiedRefs, setCopiedRefs] = useState(false);
  const [savingMode, setSavingMode] = useState<'next' | 'close' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const coilIdInput = useRef<NativeTextInput>(null);
  // The received time shown is the save time (FR-REC-020), so it follows the clock.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  const [touched, setTouched] = useState<Partial<Record<ReceivingField, boolean>>>({});
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [refsOpen, setRefsOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [coilIdTaken, setCoilIdTaken] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const errors = useMemo(() => validateReceivingFields(form, t), [form, t]);
  const problem = coilIdTaken ? t('receiving.fixCoilId') : firstProblemLabel(form, errors, t);
  const tonnes = kgToTonnes(form.weightKg);
  const today = toIsoDate(now);
  const dirty = JSON.stringify({ ...form, entryDate: '' }) !== JSON.stringify({ ...baseForm, entryDate: '' }) || form.entryDate !== today;
  const receivedText = form.entryDate === today
    ? t('receiving.receivedToday', { date: formatShortDate(today, language), time: clockTime(now) })
    : formatLongDate(form.entryDate, language);
  const [receivedBefore, receivedAfter] = around(t('receiving.receivedLine'), 'when');
  const addedRefs = referenceLabels.filter(([key]) => form[key].trim()).map(([, , short]) => t(short));

  const set = (key: keyof Form) => (value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key === 'coilId') setCoilIdTaken(false);
  };
  const touch = (field: ReceivingField) => () => setTouched((current) => ({ ...current, [field]: true }));
  // Errors appear once the field was left, or immediately when a typed value is invalid (FR-REC-018).
  const shownError = (field: ReceivingField) => (touched[field] || form[field].trim() ? errors[field] : undefined);

  const reset = useCallback((start: Form = emptyForm()) => {
    const copied = referenceLabels.some(([key]) => start[key]);
    setForm(start); setBaseForm(start); setCopiedRefs(copied); setTouched({}); setStep('form'); setRefsOpen(copied);
    setCoilIdTaken(false); setSaveError(null); setConfirmDiscard(false);
  }, []);
  const leave = useCallback(() => { reset(); setToast(null); router.navigate('/receiving'); }, [reset, router]);
  const requestClose = useCallback(() => {
    if (step === 'review') { setStep('form'); setSaveError(null); return; }
    if (dirty) setConfirmDiscard(true); else leave();
  }, [dirty, leave, step]);

  useBackTo(requestClose);

  const latestCoilId = useRef(form.coilId);
  latestCoilId.current = form.coilId;
  async function checkCoilId() {
    const id = form.coilId.trim();
    if (!id) return;
    try {
      const taken = await service.isCoilIdTaken(id);
      // Ignore a slow reply if the operator has edited the ID since the check started.
      if (latestCoilId.current.trim() === id) setCoilIdTaken(taken);
    } catch { /* checked again on save */ }
  }

  async function save(mode: 'next' | 'close') {
    if (submitting.current) return;
    submitting.current = true;
    setSavingMode(mode);
    setSaveError(null);
    try {
      const result = await mutation.mutateAsync({
        coilId: form.coilId, thicknessMm: form.thicknessMm, widthMm: form.widthMm, weightKg: form.weightKg,
        entryDate: form.entryDate, source: form.source.trim() || null, biltyNumber: form.biltyNumber.trim() || null,
        certificationReference: form.certificationReference.trim() || null,
      });
      if (mode === 'next') {
        reset(nextForm(form));
        setToast(t('receiving.toast.next', { coil: result.draft.coilId }));
        setTimeout(() => coilIdInput.current?.focus(), 300);
      } else {
        reset();
        router.navigate({ pathname: '/receiving', params: { savedId: result.draft.id, savedCoil: result.draft.coilId, notice: 'saved' } });
      }
    } catch (error) {
      if (error instanceof DuplicateCoilIdError) { setCoilIdTaken(true); setStep('form'); }
      else if (error instanceof ReceivingPostError) {
        reset();
        router.navigate({ pathname: '/receiving', params: { savedId: error.draft.id, savedCoil: error.draft.coilId, notice: 'unposted' } });
      } else setSaveError(t('receiving.saveFailed'));
    } finally {
      submitting.current = false;
      setSavingMode(null);
    }
  }

  const unitField = (field: Exclude<ReceivingField, 'entryDate'>, labelKey: TextKey, unit: string) => {
    const label = t(labelKey);
    return (
    <View style={s.field}>
      <TextInput mode="outlined" label={label} value={form[field]} onChangeText={set(field)} onBlur={touch(field)}
        keyboardType="decimal-pad" error={Boolean(shownError(field))} right={<TextInput.Affix text={unit} />}
        style={s.input} accessibilityLabel={label} />
      <HelperText type={shownError(field) ? 'error' : 'info'} visible={Boolean(shownError(field)) || field === 'weightKg'}>
        {shownError(field) ?? (field === 'weightKg' && tonnes ? `= ${tonnes} t` : '')}
      </HelperText>
    </View>
    );
  };

  const summary: [string, string][] = [
    [t('receiving.field.thickness'), `${formatDecimal(form.thicknessMm, false)} mm`],
    [t('receiving.field.width'), `${formatDecimal(form.widthMm, false)} mm`],
    [t('receiving.field.received'), formatLongDate(form.entryDate, language)],
    ...referenceLabels.filter(([key]) => form[key].trim()).map(([key, , short]) => [t(short), form[key].trim()] as [string, string]),
  ];

  return (
    <View style={s.screen}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        {step === 'form'
          ? <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel={t('receiving.closeAction')} />
          : <Appbar.BackAction onPress={requestClose} accessibilityLabel={t('receiving.backToEdit')} />}
        <Appbar.Content title={step === 'form' ? t('receiving.receiveCoil') : t('receiving.check')} titleStyle={s.title} />
      </Appbar.Header>

      {/* SDK 54 renders Android edge-to-edge, so the window no longer resizes for the keyboard:
          padding is needed on Android as well as iOS to keep the focused field and footer visible. */}
      <KeyboardAvoidingView style={s.flex} behavior="padding">
        {step === 'form' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <View style={s.field}>
              <TextInput ref={coilIdInput} mode="outlined" label={t('receiving.coilId')} placeholder={t('receiving.coilIdPlaceholder')} value={form.coilId}
                onChangeText={set('coilId')} onBlur={() => void checkCoilId()} autoCapitalize="characters" autoCorrect={false}
                error={coilIdTaken} style={[s.input, s.mono]} accessibilityLabel={t('receiving.coilId')} />
              <HelperText type={coilIdTaken ? 'error' : 'info'}>
                {coilIdTaken ? t('receiving.coilIdTaken') : t('receiving.coilIdHint')}
              </HelperText>
            </View>

            <Text style={s.section}>{t('receiving.measurements')}</Text>
            <View style={s.two}>
              <View style={s.flex}>{unitField('thicknessMm', 'receiving.thicknessReq', 'mm')}</View>
              <View style={s.flex}>{unitField('widthMm', 'receiving.widthReq', 'mm')}</View>
            </View>
            {unitField('weightKg', 'receiving.weightReq', 'kg')}

            {/* FR-REC-020: one line. The time is the save time, shown for information; only the date is stored. */}
            <Pressable onPress={() => setDateOpen(true)} accessibilityRole="button" style={s.received}
              accessibilityLabel={t('receiving.receivedLabel', { when: receivedText })}>
              <Text style={s.receivedText}>{receivedBefore}<Text style={s.receivedValue}>{receivedText}</Text>{receivedAfter}</Text>
              <Text style={s.change}>{t('receiving.change')}</Text>
            </Pressable>

            <Pressable onPress={() => setRefsOpen((open) => !open)} accessibilityRole="button" accessibilityState={{ expanded: refsOpen }}
              style={[s.refs, refsOpen || addedRefs.length ? s.refsSolid : null]}>
              <View style={s.flex}>
                <Text style={s.refsTitle}>{copiedRefs ? t('receiving.refs.copied') : refsOpen || addedRefs.length ? t('receiving.refs.optional') : t('receiving.refs.add')}</Text>
                <Text style={s.refsSub}>{addedRefs.length ? t('receiving.refs.added', { list: addedRefs.join(', ') }) : t('receiving.refs.sub')}</Text>
              </View>
              <MaterialCommunityIcons name={refsOpen ? 'chevron-up' : 'chevron-down'} size={22} color={c.primary} />
            </Pressable>
            {refsOpen ? referenceLabels.map(([key, label]) => (
              <TextInput key={key} mode="outlined" label={t(label)} value={form[key]} onChangeText={set(key)} style={s.input} />
            )) : null}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={s.note} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-outline" size={18} color={c.warnFg} />
              <Text style={s.noteText}>{t('receiving.review.note')}</Text>
            </View>
            <View style={s.card}>
              <View style={s.cardHead}>
                <Text style={s.small}>{t('receiving.coilId')}</Text>
                <Text style={form.coilId.trim() ? s.coilId : s.cardHeadText}>{form.coilId.trim() || t('receiving.autoId')}</Text>
              </View>
              {summary.slice(0, 2).map(([label, value]) => <SummaryRow key={label} label={label} value={value} />)}
              <View style={s.row}>
                <Text style={s.dt}>{t('receiving.field.weight')}</Text>
                <View style={s.alignEnd}>
                  <Text style={s.big}>{formatDecimal(form.weightKg)} kg</Text>
                  {tonnes ? <Text style={s.small}>= {tonnes} t</Text> : null}
                </View>
              </View>
              {summary.slice(2).map(([label, value], index, list) => <SummaryRow key={label} label={label} value={value} last={index === list.length - 1} />)}
            </View>
            {saveError ? <Text style={s.error} accessibilityRole="alert">{saveError}</Text> : null}
          </ScrollView>
        )}

        <View style={[s.foot, { paddingBottom: 14 + insets.bottom }]}>
          {step === 'form' ? (
            <Button mode="contained" disabled={problem !== null} icon={problem ? undefined : 'chevron-right'}
              onPress={() => setStep('review')} contentStyle={s.btn} labelStyle={s.btnLabel} style={s.btnShape}>
              {problem ?? t('receiving.review')}
            </Button>
          ) : (
            <>
              {/* FR-REC-023: Save & add next (primary) and Back to edit, then Save & close full width. */}
              <View style={s.two}>
                <Button mode="contained" loading={savingMode === 'next'} disabled={savingMode !== null}
                  onPress={() => void save('next')} contentStyle={s.btn} labelStyle={s.btnLabel} style={[s.btnShape, s.flex]}>
                  {savingMode === 'next' ? t('common.saving') : t('receiving.saveNext')}
                </Button>
                <Button mode="outlined" disabled={savingMode !== null} onPress={() => { setStep('form'); setSaveError(null); }}
                  contentStyle={s.btn} style={[s.btnShape, s.flex]}>{t('receiving.backToEdit')}</Button>
              </View>
              <Button mode="contained-tonal" loading={savingMode === 'close'} disabled={savingMode !== null}
                onPress={() => void save('close')} contentStyle={s.btnSecondary} labelStyle={s.btnLabel} style={s.btnShape}>
                {savingMode === 'close' ? t('common.saving') : t('receiving.saveClose')}
              </Button>
            </>
          )}
        </View>
      </KeyboardAvoidingView>

      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={fromIsoDate(form.entryDate)}
        onDismiss={() => setDateOpen(false)} saveLabel={t('receiving.select')} label={t('receiving.field.entryDate')}
        onConfirm={({ date }) => { setDateOpen(false); if (date) set('entryDate')(toIsoDate(date)); }} />

      <Portal>
        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>{t('receiving.discard.title')}</Dialog.Title>
          <Dialog.Content><Text>{t('receiving.discard.body')}</Text></Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>{t('receiving.keepEditing')}</Button>
            <Button textColor={c.err} onPress={leave}>{t('receiving.discard')}</Button>
          </Dialog.Actions>
        </Dialog>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={3500}
          style={s.toast} wrapperStyle={{ bottom: insets.bottom + 80 }}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

function SummaryRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[s.row, last ? s.rowLast : null]}>
      <Text style={s.dt}>{label}</Text>
      <Text style={s.dd}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.screen },
  flex: { flex: 1 },
  appbar: { backgroundColor: c.surface, borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 20, fontWeight: '700' },
  body: { gap: 4, padding: 16, paddingBottom: 24 },
  field: { gap: 0 },
  input: { backgroundColor: c.surface },
  mono: { fontFamily: Platform.select({ android: 'monospace', ios: 'Menlo' }) },
  section: { color: c.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, marginTop: 4, marginBottom: 8, textTransform: 'uppercase' },
  two: { flexDirection: 'row', gap: 10 },
  refs: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.outline, borderRadius: 8, borderStyle: 'dashed', borderWidth: 1, flexDirection: 'row', minHeight: 52, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 8 },
  refsSolid: { borderStyle: 'solid' },
  refsTitle: { color: c.primary, fontSize: 14, fontWeight: '500' },
  refsSub: { color: c.muted, fontSize: 12 },
  note: { backgroundColor: c.warnBg, borderRadius: 10, flexDirection: 'row', gap: 8, padding: 12, marginBottom: 10 },
  noteText: { color: c.warnFg, flex: 1, fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  cardHead: { borderBottomColor: c.soft, borderBottomWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  cardHeadText: { color: c.fg, fontSize: 15, fontWeight: '600' },
  coilId: { color: c.fg, fontFamily: Platform.select({ android: 'monospace', ios: 'Menlo' }), fontSize: 16, fontWeight: '700' },
  small: { color: c.muted, fontSize: 12 },
  row: { alignItems: 'center', borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: 12, paddingVertical: 8 },
  rowLast: { borderBottomWidth: 0 },
  dt: { color: c.muted, fontSize: 14 },
  dd: { color: c.fg, flexShrink: 1, fontSize: 14, fontWeight: '500', marginLeft: 12, textAlign: 'right' },
  alignEnd: { alignItems: 'flex-end' },
  big: { color: c.fg, fontSize: 20, fontWeight: '700' },
  error: { color: c.err, fontSize: 14, marginTop: 12 },
  foot: { backgroundColor: c.surface, borderTopColor: c.soft, borderTopWidth: 1, gap: 8, paddingHorizontal: 16, paddingTop: 10 },
  btnShape: { borderRadius: 13 },
  btn: { minHeight: 52 },
  btnSecondary: { minHeight: 44 },
  btnLabel: { fontSize: 15, fontWeight: '600' },
  received: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 8, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12, minHeight: 48, paddingHorizontal: 12 },
  receivedText: { color: c.muted, flexShrink: 1, fontSize: 14 },
  receivedValue: { color: c.fg, fontWeight: '600' },
  change: { color: c.primary, fontSize: 14, fontWeight: '600', marginLeft: 12 },
  toast: { backgroundColor: c.ok },
});
