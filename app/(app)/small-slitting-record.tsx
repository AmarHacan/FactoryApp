import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, TextInput as NativeInput, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatLongDate, fromIsoDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { formatPctMilli, leftPercent, pctToMilli, toleranceKgMilli, type SlittingBalance } from '@/src/features/slitting/slitting-math';
import { BalancePanel, flowStyles as f, mono, slittingColors as c, WidthMeter } from '@/src/features/slitting/ui';
import { useSaveSmallSlitting, useSmallCandidates, useSmallTolerance } from '@/src/features/small-slitting/hooks';
import { SmallSlittingRepository } from '@/src/features/small-slitting/repository';
import {
  allocateStripWeights, completionOutcome, firstSmallProblem, formatMilli, storedToMilli, suggestOutputCode, toMilli, widthBar,
  type SmallLine, type SmallLineType,
} from '@/src/features/small-slitting/small-slitting-math';
import { RequireAccess } from '@/src/features/access/guards';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

registerTranslation('en', en);
registerTranslation('zh', zh);

type Line = SmallLine & { auto: boolean };
type Step = 'form' | 'review';

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = (Math.random() * 16) | 0;
  return (ch === 'x' ? r : (r & 3) | 8).toString(16);
});
let lineCounter = 0;
const nextKey = () => `ssl-${(lineCounter += 1)}`;
/** Milli-kg as a plain decimal string for the database ("1268", "333.167"). */
const milliText = (milli: number) => {
  const fraction = String(milli % 1000).padStart(3, '0').replace(/0+$/, '');
  return `${Math.trunc(milli / 1000)}${fraction ? `.${fraction}` : ''}`;
};
const messageOf = (e: unknown) => (e instanceof Error ? e.message
  : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '');

/**
 * Record outputs for Small slitting (docs/29, FR-SSL-004–010, 019, 020). One save records the whole rolled coil.
 * The waste is weighed first; strip weights are worked out from the widths and can be typed over.
 */
/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function SmallSlittingRecordRoute() {
  return <RequireAccess op="small_slitting.slit_coil"><SmallSlittingRecordScreen /></RequireAccess>;
}

function SmallSlittingRecordScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const insets = useSafeAreaInsets();
  const { childId } = useLocalSearchParams<{ childId?: string }>();
  const repository = useMemo(() => new SmallSlittingRepository(), []);
  const candidates = useSmallCandidates(repository);
  const tolerance = useSmallTolerance(repository);
  const save = useSaveSmallSlitting(repository);
  const submitting = useRef(false);

  const [lines, setLines] = useState<Line[]>([]);
  const [step, setStep] = useState<Step>('form');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [operationDate, setOperationDate] = useState(toIsoDate(new Date()));
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [takenInDb, setTakenInDb] = useState<Set<string>>(new Set());
  const [checking, setChecking] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [attemptKey, setAttemptKey] = useState<string | null>(null);

  const coil = (candidates.data ?? []).find((item) => item.childId === childId);

  const reset = useCallback(() => {
    setLines([]); setStep('form'); setDetailsOpen(false); setOperationDate(toIsoDate(new Date()));
    setReference(''); setRemarks(''); setConfirmDiscard(false); setTakenInDb(new Set());
    setSaveError(null); setConflict(null); setAttemptKey(null);
  }, []);
  useFocusEffect(useCallback(() => { reset(); }, [reset]));

  // Start with the waste line (weighed first) and one strip line (FR-SSL-005, 019).
  useEffect(() => {
    if (!coil || lines.length > 0) return;
    setLines([
      { key: nextKey(), type: 'waste', code: suggestOutputCode(coil.coilCode, 'waste', []), widthMm: '', weightKg: '', typed: false, auto: true },
      { key: nextKey(), type: 'strip', code: suggestOutputCode(coil.coilCode, 'strip', []), widthMm: '', weightKg: '', typed: false, auto: true },
    ]);
  }, [coil, lines.length]);

  const allocation = useMemo(() => allocateStripWeights(coil?.weightKg ?? '0', lines), [coil?.weightKg, lines]);
  const toleranceMilli = tolerance.data === undefined ? undefined : pctToMilli(tolerance.data);
  const problem = !coil ? t('common.loading')
    : toleranceMilli === undefined ? t('common.loading')
    : firstSmallProblem(lines, allocation, takenInDb, coil.weightKg, toleranceMilli, t);
  const coilMilli = coil ? storedToMilli(coil.weightKg) : 0;
  const recorded = allocation.weights.reduce<number>((sum, weight) => sum + (weight ?? 0), 0);
  const balance: SlittingBalance = {
    parentWidth: 0, parentWeight: coilMilli, widthUsed: 0, weightUsed: recorded,
    saveWidth: 0, saveWeight: recorded, widthLeft: 0, weightLeft: coilMilli - recorded,
  };
  const outcome = completionOutcome(balance.weightLeft, coilMilli, toleranceMilli ?? 0);
  // Width bar (FR-SSL-024): information only; never part of the problem check or Check and save.
  const width = widthBar(coil?.widthMm ?? '0', lines);
  const dirty = lines.some((line) => line.widthMm.trim() || line.weightKg.trim() || !line.auto) || lines.length > 2
    || reference.trim() !== '' || remarks.trim() !== '';

  const leave = useCallback(() => { reset(); router.navigate('/small-slitting'); }, [reset, router]);
  const requestClose = useCallback(() => {
    if (step === 'review') { setStep('form'); setSaveError(null); setAttemptKey(null); return; }
    if (dirty) setConfirmDiscard(true); else leave();
  }, [dirty, leave, step]);
  useBackTo(requestClose);

  const usedCodes = (current: Line[], exceptKey?: string) => current.filter((line) => line.key !== exceptKey).map((line) => line.code);
  function updateLine(key: string, patch: Partial<Line>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }
  function setType(key: string, type: SmallLineType) {
    if (!coil) return;
    setLines((current) => current.map((line) => {
      if (line.key !== key || line.type === type) return line;
      const code = line.auto ? suggestOutputCode(coil.coilCode, type, usedCodes(current, key)) : line.code;
      return { ...line, type, code, widthMm: type === 'waste' ? '' : line.widthMm, typed: false, weightKg: type === 'strip' ? '' : line.weightKg };
    }));
  }
  function addLine() {
    if (!coil) return;
    setLines((current) => [...current, { key: nextKey(), type: 'strip', code: suggestOutputCode(coil.coilCode, 'strip', usedCodes(current)), widthMm: '', weightKg: '', typed: false, auto: true }]);
  }
  function removeLine(key: string) { setLines((current) => current.filter((line) => line.key !== key)); }
  /** Typing a strip weight keeps it ("typed"); clearing it returns the strip to "from width" (FR-SSL-019). */
  function setWeight(line: Line, value: string) {
    updateLine(line.key, line.type === 'strip' ? { weightKg: value, typed: value.trim() !== '' } : { weightKg: value });
  }

  async function checkCodes(codes: string[]): Promise<boolean> {
    const unique = [...new Set(codes.map((code) => code.trim()).filter(Boolean))];
    const results = await Promise.all(unique.map(async (code) => [code, await repository.isCodeTaken(code)] as const));
    const taken = results.filter(([, isTaken]) => isTaken).map(([code]) => code.toLowerCase());
    if (taken.length) setTakenInDb((current) => new Set([...current, ...taken]));
    return taken.length === 0;
  }

  async function goToReview() {
    setChecking(true);
    try {
      const ok = await checkCodes(lines.map((line) => line.code));
      if (!ok) return;
      setAttemptKey(uuid()); setSaveError(null); setConflict(null); setStep('review');
    } catch {
      setConflict(t('smallSlitting.rec.checkFailed'));
    } finally {
      setChecking(false);
    }
  }

  async function saveRecords() {
    if (!coil || !attemptKey || submitting.current) return;
    submitting.current = true;
    setSaveError(null);
    try {
      const operationId = await save.mutateAsync({
        operationDate, reference: reference.trim() || null, childId: coil.childId, remarks: remarks.trim() || null, idempotencyKey: attemptKey,
        outputs: lines.map((line, index) => ({
          outputType: line.type, code: line.code, widthMm: line.type === 'strip' ? line.widthMm : null,
          weightKg: milliText(allocation.weights[index] ?? 0),
          weightSource: line.type === 'strip' ? (allocation.prefilled[index] ? 'width' : 'typed') : null,
        })),
      });
      reset();
      router.navigate({ pathname: '/small-slitting-operation', params: { id: operationId, saved: '1' } });
    } catch (error) {
      const message = messageOf(error);
      const duplicate = /(?:Strip|Waste|Child|Coil) ID already exists:\s*(.+)$/i.exec(message)?.[1]?.trim().toLowerCase();
      if (duplicate) {
        setTakenInDb((current) => new Set([...current, duplicate]));
        setStep('form'); setAttemptKey(null);
      } else if (/more than the .*tolerance|exceeds the coil weight/i.test(message)) {
        setConflict(t('smallSlitting.rec.notAdding'));
        setStep('form'); setAttemptKey(null);
      } else if (/already small slit|not available|not been rolled|still in rolling|Coil not found/i.test(message)) {
        setConflict(t('smallSlitting.rec.changed', { coil: coil.coilCode }));
        setStep('form'); setAttemptKey(null);
        void candidates.refetch();
      } else {
        setSaveError(t('common.saveFailedStraight'));
      }
    } finally {
      submitting.current = false;
    }
  }

  const title = coil ? t('slitting.titleSlit', { parent: coil.coilCode }) : t('smallSlitting.title');
  if (!coil) {
    return (
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.Action icon="close" onPress={leave} accessibilityLabel={t('common.closeAction')} />
          <Appbar.Content title={title} titleStyle={f.title} />
        </Appbar.Header>
        <View style={[f.message, s.center]}>
          {candidates.isLoading ? <ActivityIndicator /> : candidates.isError ? <>
            <Text style={f.messageText}>{t('common.loadCoilFailed')}</Text>
            <Button mode="outlined" onPress={() => void candidates.refetch()}>{t('common.retry')}</Button>
          </> : <>
            <Text style={f.messageText}>{t('smallSlitting.rec.gone')}</Text>
            <Button mode="outlined" onPress={leave}>{t('smallSlitting.rec.back')}</Button>
          </>}
        </View>
      </View>
    );
  }

  const tolPct = toleranceMilli === undefined ? '' : formatPctMilli(toleranceMilli);
  const tolKg = toleranceMilli === undefined ? '' : formatMilli(toleranceKgMilli(coilMilli, toleranceMilli));
  const wasteMilli = lines.reduce((sum, line, index) => sum + (line.type === 'waste' ? allocation.weights[index] ?? 0 : 0), 0);
  const strips = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.type === 'strip');
  const stripKg = strips.reduce((sum, { index }) => sum + (allocation.weights[index] ?? 0), 0);
  const toleranceWasteCode = suggestOutputCode(coil.coilCode, 'waste', lines.map((line) => line.code));
  const willComplete = outcome === 'complete' || outcome === 'tolerance';

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        {step === 'form'
          ? <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel={t('common.closeAction')} />
          : <Appbar.BackAction onPress={requestClose} accessibilityLabel={t('common.backToEdit')} />}
        <Appbar.Content title={step === 'form' ? title : t('common.checkBeforeSaving')} titleStyle={f.title} />
      </Appbar.Header>

      <KeyboardAvoidingView style={f.flex} behavior="padding">
        {step === 'form' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <View style={f.strip}>
              <View style={f.flex}><Text style={f.small}>{t('smallSlitting.rec.rolledCoil')}</Text><Text style={[f.id, s.stripId]} numberOfLines={1}>{coil.coilCode}</Text></View>
              <Text style={f.stripMeta}>{formatDecimal(coil.thicknessMm)} × <Text style={s.strong}>{formatDecimal(coil.widthMm, false)} mm</Text>{'\n'}<Text style={s.strong}>{formatDecimal(coil.weightKg)} kg</Text></Text>
            </View>
            {allocation.wasteWeighed || lines.every((line) => line.type !== 'strip' || line.typed)
              ? <BalancePanel balance={balance} withinTolerance={outcome === 'tolerance'}><WidthMeter {...width} /></BalancePanel>
              : <View style={s.hintPanel}>
                  <View style={s.hintRow}><Text style={s.hintText}>{t('smallSlitting.rec.hintWeight', { kg: formatMilli(coilMilli) })}</Text><Text style={s.hintStrong}>{t('smallSlitting.rec.hintWeigh')}</Text></View>
                  <WidthMeter {...width} />
                </View>}
            {conflict ? <Text style={s.conflict} accessibilityRole="alert">{conflict}</Text> : null}

            <View style={f.card}>
              <View style={[s.lineGrid, s.lineHead]}>
                <Text style={[f.thText, s.colType]}>{t('slitting.col.type')}</Text>
                <Text style={[f.thText, f.colMain]}>ID</Text>
                <Text style={[f.thText, f.right, s.colW]}>W mm</Text>
                <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
                <View style={s.colX} />
              </View>
              {lines.map((line, index) => {
                const weight = allocation.weights[index] ?? null;
                const prefilled = allocation.prefilled[index] === true;
                const shown = line.type === 'strip' && !line.typed ? (prefilled && weight !== null ? milliText(weight) : '') : line.weightKg;
                const placeholder = line.type === 'strip' && !line.typed ? (allocation.ratios[index] ?? 'kg') : 'kg';
                return (
                  <View key={line.key} style={s.lineWrap}>
                    <View style={s.lineGrid}>
                      <Pressable onPress={() => setType(line.key, line.type === 'strip' ? 'waste' : 'strip')} accessibilityRole="button"
                        accessibilityLabel={t('slitting.line.typeLabel', { n: index + 1, type: t(line.type === 'strip' ? 'smallSlitting.rec.typeStrip' : 'slitting.line.typeWaste') })}
                        style={[s.type, s.colType, line.type === 'waste' ? s.typeWaste : null]}>
                        <Text style={[s.typeText, line.type === 'waste' ? s.typeTextWaste : null]}>{t(line.type === 'strip' ? 'smallSlitting.rec.strip' : 'slitting.line.waste')}</Text>
                        <MaterialCommunityIcons name="swap-horizontal" size={11} color={line.type === 'waste' ? c.warnFg : c.onTonal} />
                      </Pressable>
                      <NativeInput value={line.code} onChangeText={(value) => updateLine(line.key, { code: value, auto: false })}
                        onBlur={() => { if (line.code.trim()) void checkCodes([line.code]).catch(() => undefined); }}
                        autoCapitalize="characters" autoCorrect={false} accessibilityLabel={t('smallSlitting.rec.lineId', { n: index + 1 })}
                        style={[s.in, s.mono, f.colMain, takenInDb.has(line.code.trim().toLowerCase()) ? s.inBad : null]} />
                      {line.type === 'strip' ? (
                        <NativeInput value={line.widthMm} onChangeText={(value) => updateLine(line.key, { widthMm: value })}
                          keyboardType="decimal-pad" placeholder="0" placeholderTextColor={c.outline} accessibilityLabel={t('slitting.line.width', { n: index + 1 })}
                          style={[s.in, s.inRight, s.colW, line.widthMm.trim() && toMilli(line.widthMm) === null ? s.inBad : null]} />
                      ) : <Text style={[s.noWidth, s.colW]} accessibilityLabel={t('smallSlitting.rec.noWidth')}>–</Text>}
                      <NativeInput value={shown} onChangeText={(value) => setWeight(line, value)}
                        keyboardType="decimal-pad" placeholder={placeholder} placeholderTextColor={c.outline}
                        accessibilityLabel={t('slitting.line.weight', { n: index + 1 }) + (prefilled ? t('smallSlitting.rec.fromWidth') : '')}
                        style={[s.in, s.inRight, s.colKg, prefilled ? s.inPrefilled : null, line.weightKg.trim() && toMilli(line.weightKg) === null ? s.inBad : null]} />
                      {lines.length > 1 ? (
                        <Pressable onPress={() => removeLine(line.key)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('slitting.line.remove', { n: index + 1 })} style={s.colX}>
                          <MaterialCommunityIcons name="close" size={18} color={c.outline} />
                        </Pressable>
                      ) : <View style={s.colX} />}
                    </View>
                  </View>
                );
              })}
              <Pressable onPress={addLine} accessibilityRole="button" style={({ pressed }) => [s.add, pressed ? f.rowPressed : null]}>
                <MaterialCommunityIcons name="plus" size={18} color={c.primary} />
                <Text style={s.addText}>{t('smallSlitting.rec.add')}</Text>
              </Pressable>
            </View>

            {allocation.stripWidth > 0 ? (
              <View style={s.ratioBox}>
                {allocation.shareMilli === null ? <>
                  <Text style={s.ratioTitle}>{t('smallSlitting.rec.ratioTitle', { mm: formatMilli(allocation.stripWidth) })}</Text>
                  {strips.map(({ line, index }) => allocation.ratios[index] ? (
                    <View key={line.key} style={s.ratioRow}>
                      <Text style={[s.ratioCode, f.flex]} numberOfLines={1}>{line.code.trim()}</Text>
                      <Text style={s.ratioText}>{formatMilli(toMilli(line.widthMm) ?? 0)} ÷ {formatMilli(allocation.stripWidth)}</Text>
                      <Text style={s.ratioValue}>{allocation.ratios[index]}</Text>
                    </View>
                  ) : null)}
                  <Text style={s.ratioNote}>{t('smallSlitting.rec.shareNote', { kg: formatMilli(coilMilli) })}</Text>
                </> : <>
                  <Text style={s.ratioTitle}>{t('smallSlitting.rec.shareTitle', { coil: formatMilli(coilMilli), waste: formatMilli(wasteMilli), share: formatMilli(allocation.shareMilli) })}</Text>
                  {strips.map(({ line, index }) => allocation.ratios[index] ? (
                    <View key={line.key} style={s.ratioRow}>
                      <Text style={[s.ratioCode, f.flex]} numberOfLines={1}>{line.code.trim()} · {allocation.ratios[index]}</Text>
                      <Text style={s.ratioText}>{allocation.prefilled[index] ? `× ${formatMilli(allocation.shareMilli ?? 0)}` : t('smallSlitting.rec.typed')}</Text>
                      <Text style={s.ratioValue}>{formatMilli(allocation.weights[index] ?? 0)} kg</Text>
                    </View>
                  ) : null)}
                  <Text style={s.ratioNote}>{t('smallSlitting.rec.sum', { strips: formatMilli(stripKg), waste: formatMilli(wasteMilli), total: formatMilli(stripKg + wasteMilli) })}</Text>
                  <Text style={s.ratioNote}>{t('smallSlitting.rec.dashed')}</Text>
                </>}
              </View>
            ) : null}

            <Pressable onPress={() => setDetailsOpen((open) => !open)} accessibilityRole="button" accessibilityState={{ expanded: detailsOpen }}
              style={[s.fold, detailsOpen ? s.foldSolid : null]}>
              <View style={f.flex}>
                <Text style={s.foldTitle}>{t('slitting.details')}</Text>
                <Text style={f.small}>{t('slitting.dateLine', { date: operationDate === toIsoDate(new Date()) ? t('slitting.today') : formatLongDate(operationDate, language) })}{reference.trim() ? t('common.ref', { ref: reference.trim() }) : t('slitting.refOptional')}</Text>
              </View>
              <MaterialCommunityIcons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={22} color={c.primary} />
            </Pressable>
            {detailsOpen ? <View style={s.details}>
              <Pressable onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel={t('slitting.dateLabel', { date: formatLongDate(operationDate, language) })}>
                <View pointerEvents="none">
                  <TextInput mode="outlined" label={t('slitting.date')} value={formatLongDate(operationDate, language)} editable={false}
                    right={<TextInput.Icon icon="calendar-month-outline" color={c.primary} />} style={s.input} />
                </View>
              </Pressable>
              <TextInput mode="outlined" label={t('common.referenceOptional')} value={reference} onChangeText={setReference} style={s.input} autoCapitalize="characters" />
              <TextInput mode="outlined" label={t('common.remarksOptional')} value={remarks} onChangeText={setRemarks} style={s.input} multiline />
            </View> : null}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={f.note} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-outline" size={18} color={c.warnFg} />
              <Text style={f.noteText}>{t('smallSlitting.rec.note')}</Text>
            </View>
            <View style={f.strip}>
              <View style={f.flex}>
                <Text style={f.small}>{t('smallSlitting.rec.reviewHead', { date: formatLongDate(operationDate, language) })}{reference.trim() ? t('common.ref', { ref: reference.trim() }) : ''}</Text>
                <Text style={[f.id, s.stripId]}>{coil.coilCode}</Text>
              </View>
              <Text style={f.stripMeta}>{formatDecimal(coil.thicknessMm)} × {formatDecimal(coil.widthMm, false)} mm{'\n'}<Text style={s.strong}>{formatDecimal(coil.weightKg)} kg</Text></Text>
            </View>
            <View>
              <View style={[f.grid, f.th]}>
                <Text style={[f.thText, f.colMain]}>{t('smallSlitting.rec.col.idType')}</Text>
                <Text style={[f.thText, f.right, s.colW]}>{t('common.col.wmm')}</Text>
                <Text style={[f.thText, f.right, s.colKg]}>{t('common.col.kg')}</Text>
              </View>
              {lines.map((line, index) => (
                <View key={line.key} style={[f.grid, f.row, index === lines.length - 1 ? f.rowLast : null]}>
                  <View style={f.colMain}>
                    <Text style={f.id} numberOfLines={1}>{line.code.trim()}</Text>
                    <Text style={f.small}>{t(line.type === 'waste' ? 'smallSlitting.rec.wasteWeighed' : allocation.prefilled[index] ? 'smallSlitting.rec.stripFromWidth' : 'smallSlitting.rec.stripTyped')}</Text>
                  </View>
                  <Text style={[f.nv, f.right, s.colW]}>{line.type === 'strip' ? formatMilli(toMilli(line.widthMm) ?? 0) : '–'}</Text>
                  <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatMilli(allocation.weights[index] ?? 0)}</Text>
                </View>
              ))}
            </View>
            <View style={f.card}>
              <View style={f.dl}><Text style={f.dt}>{t('slitting.thisSave')}</Text><Text style={f.dd}>{t('smallSlitting.rec.saveCount', { n: lines.length, kg: formatMilli(recorded) })}</Text></View>
              <View style={f.dl}><Text style={f.dt}>{t('smallSlitting.rec.strips')}</Text><Text style={f.dd}>{t('smallSlitting.rec.stripsValue', {
                n: strips.length, kg: formatMilli(stripKg), ratios: strips.map(({ index }) => allocation.ratios[index]?.replace('%', '') ?? '–').join(' / '),
              })}</Text></View>
              <View style={f.dl}><Text style={f.dt}>{t('slitting.leftAfter', { parent: coil.coilCode })}</Text><Text style={[f.dd, willComplete ? s.okText : null]}>{formatMilli(balance.weightLeft)} kg ({leftPercent(balance.weightLeft, coilMilli)}%)</Text></View>
              {outcome === 'tolerance' ? <View style={f.dl}><Text style={f.dt}>{t('slitting.tolerance')}</Text><Text style={f.dd}>{tolPct}% = {tolKg} kg</Text></View> : null}
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>{t('slitting.opStatus')}</Text><Text style={f.dd}>{t('slitting.completes')}</Text></View>
            </View>
            <Text style={f.info}>{outcome === 'tolerance'
              ? t('slitting.outcome.tolerance', { kg: formatMilli(balance.weightLeft), tol: tolPct, parent: coil.coilCode, waste: toleranceWasteCode })
              : t('slitting.outcome.complete', { kg: formatMilli(coilMilli), parent: coil.coilCode })}</Text>
            {saveError ? <Text style={s.conflict} accessibilityRole="alert">{saveError}</Text> : null}
          </ScrollView>
        )}

        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          {step === 'form' ? (
            <Button mode="contained" disabled={problem !== null || checking} loading={checking} icon={problem ? undefined : 'chevron-right'}
              onPress={() => void goToReview()} contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {checking ? t('slitting.checking') : problem ?? t('smallSlitting.rec.review', { n: lines.length })}
            </Button>
          ) : <>
            <Button mode="contained" icon="check" loading={save.isPending} disabled={save.isPending}
              onPress={() => void saveRecords()} contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {save.isPending ? t('common.saving') : t('slitting.saveComplete', { parent: coil.coilCode })}
            </Button>
            <Button mode="outlined" disabled={save.isPending} onPress={() => { setStep('form'); setSaveError(null); setAttemptKey(null); }}
              contentStyle={f.btnSecondary} style={f.btnShape}>{t('common.backToEdit')}</Button>
          </>}
        </View>
      </KeyboardAvoidingView>

      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={fromIsoDate(operationDate)} label={t('slitting.date')} saveLabel={t('common.select')}
        onDismiss={() => setDateOpen(false)}
        onConfirm={({ date }) => { setDateOpen(false); if (date) setOperationDate(toIsoDate(date)); }} />

      <Portal>
        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>{t('slitting.discard.title')}</Dialog.Title>
          <Dialog.Content><Text>{t('slitting.discard.body')}</Text></Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>{t('common.keepEditing')}</Button>
            <Button textColor={c.err} onPress={leave}>{t('common.discard')}</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14, paddingBottom: 24 },
  stripId: { fontSize: 14 },
  strong: { color: c.fg, fontWeight: '700' },
  conflict: { color: c.err, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
  hintPanel: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 10, padding: 12 },
  hintRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  hintText: { color: c.muted, fontSize: 12.5 },
  hintStrong: { color: c.warnFg, fontSize: 12.5, fontWeight: '700' },
  lineGrid: { alignItems: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 8 },
  lineHead: { backgroundColor: c.screen, borderBottomColor: c.soft, borderBottomWidth: 1, height: 28 },
  lineWrap: { borderBottomColor: c.soft, borderBottomWidth: 1, paddingVertical: 8 },
  colType: { width: 62 },
  colW: { width: 60 },
  colKg: { width: 76 },
  colX: { alignItems: 'center', width: 20 },
  type: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 15, flexDirection: 'row', gap: 3, height: 34, justifyContent: 'center' },
  typeWaste: { backgroundColor: c.warnBg },
  typeText: { color: c.onTonal, fontSize: 12, fontWeight: '600' },
  typeTextWaste: { color: c.warnFg },
  in: { backgroundColor: c.surface, borderColor: c.outline, borderRadius: 7, borderWidth: 1, color: c.body, fontSize: 15, height: 40, paddingHorizontal: 8, paddingVertical: 0 },
  inRight: { textAlign: 'right' },
  inBad: { borderColor: c.err, borderWidth: 2, color: c.err },
  inPrefilled: { borderStyle: 'dashed', color: c.primary },
  noWidth: { color: c.muted, fontSize: 15, textAlign: 'right' },
  mono: { fontFamily: mono, fontSize: 13 },
  add: { alignItems: 'center', flexDirection: 'row', gap: 6, height: 46, justifyContent: 'center' },
  addText: { color: c.primary, fontSize: 14, fontWeight: '600' },
  ratioBox: { backgroundColor: c.newBg, borderRadius: 12, gap: 6, padding: 12 },
  ratioTitle: { color: c.fg, fontSize: 13, fontWeight: '700' },
  ratioRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  ratioCode: { color: c.fg, fontFamily: mono, fontSize: 12.5 },
  ratioText: { color: c.muted, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  ratioValue: { color: c.fg, fontSize: 12.5, fontVariant: ['tabular-nums'], fontWeight: '700', minWidth: 64, textAlign: 'right' },
  ratioNote: { color: c.muted, fontSize: 12, lineHeight: 17 },
  fold: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.outline, borderRadius: 8, borderStyle: 'dashed', borderWidth: 1, flexDirection: 'row', minHeight: 50, paddingHorizontal: 12, paddingVertical: 6 },
  foldSolid: { borderStyle: 'solid' },
  foldTitle: { color: c.primary, fontSize: 14, fontWeight: '500' },
  details: { gap: 8 },
  input: { backgroundColor: c.surface },
  okText: { color: c.ok, fontWeight: '700' },
});
