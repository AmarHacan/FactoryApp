import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import {
  bsChanges, bsDuplicateIds, bsFormFrom, bsPayload, bsStockDiffKg, fieldName, isIdTaken, isLocked, savedToast, showValue,
  type BsField, type BsForm, type BsLine, type BsLineField,
} from '@/src/features/process-edit/edit-logic';
import { useEditBigSlitting } from '@/src/features/process-edit/hooks';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { formatDecimal, fromIsoDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { useBigSlittingOperations } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { differenceText, operationBalance, weightDifference } from '@/src/features/slitting/slitting-math';
import { childLabel } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { uuid } from '@/src/lib/uuid';

registerTranslation('en', en);
registerTranslation('zh', zh);

const NUMBER = /^\d+(\.\d{1,3})?$/;

/**
 * Edit a big slitting (PE-BS-EDIT, PE-BS-CHECK; docs/45 FR-EDT-003, 004; G3, G4): the saved lines in the Record outputs
 * layout (ID, width, kg; coil and waste lines) and the slitting's date, reference and remarks. A coil already washed or
 * used later is locked with the reason. Values only: no line is added or removed. A reason is required; the check shows
 * only the changes with the stock difference and the new difference against the parent. Double-tap safe.
 */
export default function BigSlittingEditRoute() {
  return <RequireAccess op="big_slitting.edit"><EditScreen /></RequireAccess>;
}

function EditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const repository = useMemo(() => new SlittingRepository(), []);
  const operations = useBigSlittingOperations(repository);
  const operation = (operations.data ?? []).find((item) => item.id === id) ?? null;
  const save = useEditBigSlitting();
  const before = useMemo(() => (operation ? bsFormFrom({
    operationDate: operation.operationDate, reference: operation.reference, remarks: operation.remarks,
    children: operation.children.map((child) => ({ id: child.id, childCode: child.childCode, childType: child.childType,
      widthMm: child.widthMm, weightKg: child.weightKg,
      locked: child.childType === 'coil' && (child.washState !== 'none' || child.status !== 'available') })),
  }) : null), [operation]);
  const [form, setForm] = useState<BsForm | null>(null);
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'form' | 'check'>('form');
  const [dateOpen, setDateOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const editId = useRef<string | null>(null);
  const saving = useRef(false);
  useEffect(() => { if (before && !form) setForm(before); }, [before, form]);

  const close = () => router.navigate({ pathname: '/big-slitting-operation', params: { id: id ?? '' } });
  const goBack = () => { if (step === 'check') { setStep('form'); setError(null); } else close(); };
  useBackTo(goBack);

  if (!operation || !before || !form) {
    return (
      <View style={s.screen}>
        <Appbar.Header style={s.appbar} statusBarHeight={insets.top}><Appbar.BackAction onPress={close} /></Appbar.Header>
        <View style={s.center}>{operations.isLoading ? <ActivityIndicator /> : <Text style={s.muted}>{t('recEdit.gone')}</Text>}</View>
      </View>
    );
  }
  const changes = bsChanges(before, form, operation.parentCoilCode);
  const duplicates = bsDuplicateIds(form);
  const lineError = (line: BsLine, field: BsLineField): string | undefined => {
    const value = line[field].trim();
    if (field === 'child_code') {
      if (!value) return t('receiving.error.required');
      if (duplicates.has(value.toLowerCase())) return t('pedit.bs.idTwice');
      return undefined;
    }
    return !NUMBER.test(value) || Number(value) <= 0 ? t('pedit.bs.invalid') : undefined;
  };
  const invalid = form.lines.some((line) => (['child_code', 'width_mm', 'weight_kg'] as const).some((field) => lineError(line, field)));
  const ready = !invalid && !taken && changes.length > 0 && reason.trim().length > 0;
  const stockDiff = bsStockDiffKg(before, changes);
  const weights = new Map(form.lines.map((line) => [line.id, line.weight_kg]));
  const balance = operationBalance({ ...operation, children: operation.children.map((child) => ({ ...child, weightKg: weights.get(child.id) || child.weightKg })) });
  const diff = differenceText(weightDifference(balance), balance.parentWeight, t);
  const lockedLines = operation.children.filter((child) => before.lines.find((line) => line.id === child.id)?.locked);

  const lineChanged = (lineId: string, field: BsLineField) => changes.some((change) => change.lineId === lineId && change.field === field);
  const changed = (field: BsField) => changes.some((change) => !change.lineId && change.field === field);
  const setField = (field: BsField) => (value: string) => setForm((current) => (current ? { ...current, [field]: value } : current));
  const setLine = (lineId: string, field: BsLineField) => (value: string) => {
    setForm((current) => (current ? { ...current, lines: current.lines.map((line) => (line.id === lineId ? { ...line, [field]: value } : line)) } : current));
    if (field === 'child_code') setTaken(false);
  };
  const was = (old: string) => t('recEdit.was', { old });

  async function submit() {
    if (saving.current || !ready || !operation) return;
    saving.current = true;
    setError(null);
    editId.current ??= uuid();
    try {
      await save.mutateAsync({ operationId: operation.id, changes: bsPayload(changes), reason, editId: editId.current });
      router.navigate({ pathname: '/big-slitting-operation', params: { id: operation.id, edited: savedToast(operation.parentCoilCode, changes, t, language) } });
    } catch (failure) {
      if (isIdTaken(failure)) { setTaken(true); setStep('form'); }
      setError(isIdTaken(failure) ? t('pedit.bs.idTaken') : isLocked(failure) ? t('pedit.bs.lockedNow') : errorText(failure) || t('common.saveFailedStraight'));
    } finally {
      saving.current = false;
    }
  }

  const lineField = (line: BsLine, field: BsLineField, label: string, style: object, numeric: boolean) => {
    const old = before.lines.find((item) => item.id === line.id)?.[field] ?? '';
    const fieldError = line.locked ? undefined : lineError(line, field);
    const isChanged = lineChanged(line.id, field);
    return (
      <View style={style}>
        <TextInput mode="outlined" dense label={label} value={line[field]} onChangeText={setLine(line.id, field)} disabled={line.locked}
          keyboardType={numeric ? 'decimal-pad' : 'default'} autoCapitalize="characters" error={Boolean(fieldError)}
          outlineColor={isChanged ? c.warnFg : undefined} activeOutlineColor={isChanged ? c.warnFg : undefined}
          style={s.input} accessibilityLabel={`${line.child_code}, ${label}`} />
        {fieldError ? <HelperText type="error" visible>{fieldError}</HelperText>
          : isChanged ? <HelperText type="info" visible style={s.was}>{was(numeric ? formatDecimal(old) : old)}</HelperText> : null}
      </View>
    );
  };

  return (
    <View style={s.screen}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content title={step === 'form' ? t('pedit.bs.title', { parent: operation.parentCoilCode }) : t('recEdit.checkTitle')} titleStyle={s.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={s.flex} behavior="padding">
        {step === 'form' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            {lockedLines.map((child) => (
              <View key={child.id} style={s.note}>
                <MaterialCommunityIcons name="lock-outline" size={18} color={c.warnFg} />
                <Text style={s.noteText}>{t('pedit.bs.locked', { coil: child.childCode, state: t(childLabel(child).label) })}</Text>
              </View>
            ))}
            {form.lines.map((line) => (
              <View key={line.id} style={[s.line, line.locked ? s.lineLocked : null]}>
                {lineField(line, 'child_code', t(line.type === 'coil' ? 'pedit.bs.childId' : 'pedit.bs.wasteId'), s.colId, false)}
                {lineField(line, 'width_mm', t('pedit.bs.width'), s.colNum, true)}
                {lineField(line, 'weight_kg', t('pedit.bs.kg'), s.colNum, true)}
                {line.locked ? <MaterialCommunityIcons name="lock-outline" size={18} color={c.muted} style={s.lock} /> : null}
              </View>
            ))}
            {taken ? <Text style={s.error}>{t('pedit.bs.idTaken')}</Text> : null}
            <Pressable onPress={() => setDateOpen(true)} accessibilityRole="button" style={[s.date, changed('operation_date') ? s.dateChanged : null]}>
              <View style={s.flex}>
                <Text style={s.muted}>{t('pedit.bs.date')}</Text>
                <Text style={s.dateValue}>{showValue('operation_date', form.operation_date, language)}</Text>
                {changed('operation_date') ? <Text style={s.wasText}>{was(showValue('operation_date', before.operation_date, language))}</Text> : null}
              </View>
              <Text style={s.change}>{t('receiving.change')}</Text>
            </Pressable>
            {(['reference', 'remarks'] as const).map((field) => (
              <View key={field}>
                <TextInput mode="outlined" label={fieldName(field, t)} value={form[field]} onChangeText={setField(field)} multiline={field === 'remarks'}
                  outlineColor={changed(field) ? c.warnFg : undefined} activeOutlineColor={changed(field) ? c.warnFg : undefined}
                  style={s.input} accessibilityLabel={fieldName(field, t)} />
                {changed(field) ? <HelperText type="info" visible style={s.was}>{was(before[field] || '—')}</HelperText> : null}
              </View>
            ))}
            <TextInput mode="outlined" label={t('recEdit.reason')} value={reason} onChangeText={setReason} maxLength={200}
              style={[s.input, s.reason]} accessibilityLabel={t('recEdit.reason')} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={s.note}>
              <MaterialCommunityIcons name="information-outline" size={18} color={c.warnFg} />
              <Text style={s.noteText}>{stockDiff
                ? t('pedit.bs.checkNoteKg', { kg: `${stockDiff > 0 ? '+' : '−'}${formatDecimal(String(Math.abs(stockDiff)))}`, parent: operation.parentCoilCode, diff })
                : t('pedit.bs.checkNote')}</Text>
            </View>
            <View style={s.card}>
              {changes.map((change) => (
                <View key={`${change.lineId ?? 'op'}-${change.field}`} style={s.row}>
                  <Text style={s.dt}>{change.lineId ? `${change.code} · ${fieldName(change.field, t)}` : fieldName(change.field, t)}</Text>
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
            <Button mode="contained" disabled={!ready} onPress={() => { editId.current = null; setError(null); setStep('check'); }}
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
      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={fromIsoDate(form.operation_date)}
        validRange={{ endDate: new Date() }} onDismiss={() => setDateOpen(false)} saveLabel={t('common.select')} label={t('pedit.bs.date')}
        onConfirm={({ date }) => { setDateOpen(false); if (date) setField('operation_date')(toIsoDate(date)); }} />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.screen },
  flex: { flex: 1 },
  appbar: { backgroundColor: c.surface, borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 20, fontWeight: '700' },
  center: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 24 },
  body: { gap: 6, padding: 16, paddingBottom: 24 },
  input: { backgroundColor: c.surface },
  reason: { marginTop: 8 },
  two: { flexDirection: 'row', gap: 10 },
  line: { alignItems: 'flex-start', flexDirection: 'row', gap: 6 },
  lineLocked: { borderColor: c.line, borderRadius: 8, borderStyle: 'dashed', borderWidth: 1, padding: 4 },
  colId: { flex: 2 },
  colNum: { flex: 1 },
  lock: { marginTop: 14 },
  was: { color: c.warnFg },
  wasText: { color: c.warnFg, fontSize: 12 },
  date: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 8, borderWidth: 1, flexDirection: 'row', marginVertical: 6, minHeight: 52, paddingHorizontal: 12, paddingVertical: 6 },
  dateChanged: { borderColor: c.warnFg },
  dateValue: { color: c.fg, fontSize: 15, fontWeight: '600' },
  change: { color: c.primary, fontSize: 14, fontWeight: '600', marginLeft: 12 },
  muted: { color: c.muted, fontSize: 12.5 },
  note: { backgroundColor: c.warnBg, borderRadius: 10, flexDirection: 'row', gap: 8, marginBottom: 6, padding: 12 },
  noteText: { color: c.warnFg, flex: 1, fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  row: { alignItems: 'center', borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: 12, paddingVertical: 8 },
  values: { alignItems: 'flex-end', flexShrink: 1, marginLeft: 12 },
  old: { color: c.muted, fontSize: 13, textDecorationLine: 'line-through' },
  dt: { color: c.muted, flexShrink: 1, fontSize: 14 },
  dd: { color: c.fg, flexShrink: 1, fontSize: 14, fontWeight: '600', textAlign: 'right' },
  error: { color: c.err, fontSize: 14, marginTop: 8 },
  foot: { backgroundColor: c.surface, borderTopColor: c.soft, borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 10 },
  btn: { borderRadius: 13 },
  btnContent: { minHeight: 50 },
});
