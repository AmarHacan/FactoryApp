import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, TextInput as NativeInput, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatLongDate, fromIsoDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { useCompleteWithinTolerance, useSaveSlittingRecords, useSlittingContext, useSlittingTolerance } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import {
  completionOutcome, computeBalance, firstSlittingProblem, formatMilli, formatPctMilli, leftPercent, pctToMilli, suggestChildCode,
  toleranceKgMilli, toMilli, validateLines, type LineErrors, type SlittingLine, type SlittingLineType,
} from '@/src/features/slitting/slitting-math';
import { BalancePanel, CompleteToleranceDialog, flowStyles as f, mono, slittingColors as c } from '@/src/features/slitting/ui';
import { RequireAccess } from '@/src/features/access/guards';

registerTranslation('en', en);

type Line = SlittingLine & { auto: boolean; touched: boolean };
type Step = 'form' | 'review';

// Idempotency key per save attempt (FR-SLT-021). Not security-sensitive; uniqueness per attempt is what matters.
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = (Math.random() * 16) | 0;
  return (ch === 'x' ? r : (r & 3) | 8).toString(16);
});
let lineCounter = 0;
const nextKey = () => `line-${(lineCounter += 1)}`;

/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function RecordOutputsRoute() {
  return <RequireAccess op="big_slitting.slit_coil"><RecordOutputsScreen /></RequireAccess>;
}

function RecordOutputsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { parentId } = useLocalSearchParams<{ parentId?: string }>();
  const repository = useMemo(() => new SlittingRepository(), []);
  const context = useSlittingContext(repository, parentId);
  const save = useSaveSlittingRecords(repository);
  const tolerance = useSlittingTolerance(repository);
  const complete = useCompleteWithinTolerance(repository);
  const submitting = useRef(false);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);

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

  const parent = context.data?.parent;
  const operation = context.data?.operation ?? null;
  const existing = useMemo(() => operation?.children ?? [], [operation]);
  const isFirstSave = operation === null;

  const reset = useCallback(() => {
    setLines([]); setStep('form'); setDetailsOpen(false); setOperationDate(toIsoDate(new Date()));
    setReference(''); setRemarks(''); setConfirmDiscard(false); setTakenInDb(new Set());
    setSaveError(null); setConflict(null); setAttemptKey(null);
  }, []);

  // Tabs keep this screen mounted between visits, so start fresh every time it gains focus
  // (new parent, or "Add records" after a save). Leaving already asks before discarding unsaved lines.
  useFocusEffect(useCallback(() => { reset(); }, [reset]));

  const usedCodes = useCallback((current: Line[], exceptKey?: string) => [
    ...existing.map((child) => child.childCode),
    ...current.filter((line) => line.key !== exceptKey).map((line) => line.childCode),
  ], [existing]);

  // Start with one suggested coil line once the parent's current data is loaded (FR-SLT-012).
  // Waiting for !isFetching matters: right after a save the cached context is stale until refetched,
  // and a suggestion built from it would repeat an ID that was just saved.
  useEffect(() => {
    if (!parent || context.isFetching || lines.length > 0) return;
    setLines([{ key: nextKey(), type: 'coil', childCode: suggestChildCode(parent.coilId, 'coil', usedCodes([])), widthMm: '', weightKg: '', auto: true, touched: false }]);
  }, [context.isFetching, lines.length, parent, usedCodes]);

  // When saved records change (refetch after a save, or someone else saving), re-number lines whose
  // ID the operator hasn't typed over, so suggestions keep following the highest saved number.
  useEffect(() => {
    if (!parent || context.isFetching) return;
    setLines((current) => {
      const used = [...existing.map((child) => child.childCode), ...current.filter((line) => !line.auto).map((line) => line.childCode)];
      let changed = false;
      const next = current.map((line) => {
        if (!line.auto) return line;
        const childCode = suggestChildCode(parent.coilId, line.type, used);
        used.push(childCode);
        if (childCode === line.childCode) return line;
        changed = true;
        return { ...line, childCode };
      });
      return changed ? next : current;
    });
  }, [context.isFetching, existing, parent]);

  const takenCodes = useMemo(() => new Set([...existing.map((child) => child.childCode.trim().toLowerCase()), ...takenInDb]), [existing, takenInDb]);
  const lineErrors = useMemo(() => validateLines(lines, takenCodes), [lines, takenCodes]);
  const balance = useMemo(() => (parent ? computeBalance(
    { coilCode: parent.coilId, widthMm: parent.widthMm, originalWeightKg: parent.originalWeightKg }, existing, lines,
  ) : null), [existing, lines, parent]);
  // Bookkeeping only (DEC-036): the save must finish the coil, so the tolerance is needed before review.
  const toleranceForRule = tolerance.data === undefined ? undefined : pctToMilli(tolerance.data);
  const problem = !balance ? 'Loading…'
    : toleranceForRule === undefined && tolerance.isLoading ? 'Loading…'
    : firstSlittingProblem(lines, lineErrors, balance, toleranceForRule);
  const dirty = lines.some((line) => line.widthMm.trim() || line.weightKg.trim() || !line.auto) || lines.length > 1 || reference.trim() !== '' || remarks.trim() !== '';

  const leave = useCallback((target: 'list' | 'operation') => {
    const operationId = context.data?.operation?.id;
    reset();
    if (target === 'operation' && operationId) router.navigate({ pathname: '/big-slitting-operation', params: { id: operationId } });
    else router.navigate('/big-slitting');
  }, [context.data?.operation?.id, reset, router]);
  const requestClose = useCallback(() => {
    if (step === 'review') { setStep('form'); setSaveError(null); setAttemptKey(null); return; }
    if (dirty) setConfirmDiscard(true); else leave(isFirstSave ? 'list' : 'operation');
  }, [dirty, isFirstSave, leave, step]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { requestClose(); return true; });
    return () => subscription.remove();
  }, [requestClose]));

  function updateLine(key: string, patch: Partial<Line>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }
  function setType(key: string, type: SlittingLineType) {
    if (!parent) return;
    setLines((current) => current.map((line) => {
      if (line.key !== key || line.type === type) return line;
      // Re-suggest the ID only if the operator hasn't typed their own.
      const childCode = line.auto ? suggestChildCode(parent.coilId, type, usedCodes(current, key)) : line.childCode;
      return { ...line, type, childCode };
    }));
  }
  function addLine() {
    if (!parent) return;
    setLines((current) => [...current, { key: nextKey(), type: 'coil', childCode: suggestChildCode(parent.coilId, 'coil', usedCodes(current)), widthMm: '', weightKg: '', auto: true, touched: false }]);
  }
  function removeLine(key: string) { setLines((current) => current.filter((line) => line.key !== key)); }

  async function checkCodes(codes: string[]): Promise<boolean> {
    const unique = [...new Set(codes.map((code) => code.trim()).filter(Boolean))];
    const results = await Promise.all(unique.map(async (code) => [code, await repository.isCoilIdTaken(code)] as const));
    const taken = results.filter(([, isTaken]) => isTaken).map(([code]) => code.toLowerCase());
    if (taken.length) setTakenInDb((current) => new Set([...current, ...taken]));
    return taken.length === 0;
  }

  async function goToReview() {
    setChecking(true);
    try {
      // The review must describe what the database will do, so it needs the tolerance (FR-SLT-017).
      if (tolerance.data === undefined && (await tolerance.refetch()).data === undefined) {
        setConflict("Couldn't load the tolerance. Check your connection and try again.");
        return;
      }
      // Coil and waste IDs are both unique (FR-SLT-005, FR-SLT-028).
      const ok = await checkCodes(lines.map((line) => line.childCode));
      if (!ok) return;
      setAttemptKey(uuid());
      setSaveError(null);
      setConflict(null);
      setStep('review');
    } catch {
      setConflict("Couldn't check the child IDs. Check your connection and try again.");
    } finally {
      setChecking(false);
    }
  }

  async function saveRecords() {
    if (!parent || !attemptKey || submitting.current) return;
    submitting.current = true;
    setSaveError(null);
    const count = lines.length;
    try {
      const operationId = await save.mutateAsync({
        operationDate: operation?.operationDate ?? operationDate,
        reference: isFirstSave ? reference.trim() || null : operation?.reference ?? null,
        parentCoilId: parent.id,
        children: lines.map((line) => ({ childCode: line.childCode, childType: line.type, widthMm: line.widthMm, weightKg: line.weightKg })),
        remarks: isFirstSave ? remarks.trim() || null : null,
        idempotencyKey: attemptKey,
      });
      reset();
      router.navigate({ pathname: '/big-slitting-operation', params: { id: operationId, saved: String(count) } });
    } catch (error) {
      const message = error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
      const duplicateCode = /(?:Coil|Child) ID already exists:\s*(.+)$/i.exec(message)?.[1]?.trim().toLowerCase();
      if (duplicateCode) {
        setTakenInDb((current) => new Set([...current, duplicateCode]));
        setStep('form'); setAttemptKey(null);
      } else if (/more than the .*tolerance/i.test(message)) {
        setConflict('The weight left is more than the tolerance. Record the rest to finish this coil.');
        setStep('form'); setAttemptKey(null);
        void context.refetch();
      } else if (/exceeds original parent|fully consumed|already completed|Parent coil not found/i.test(message)) {
        // Someone else saved records for this parent; refresh the balance and let the operator adjust.
        setConflict('This coil changed while you were entering records. The balance has been refreshed. Check your records.');
        setStep('form'); setAttemptKey(null);
        void context.refetch();
      } else {
        setSaveError("Couldn't save. Check your connection and try again.");
      }
    } finally {
      submitting.current = false;
    }
  }

  const title = parent ? `Slit ${parent.coilId}` : 'Big Slitting';

  if (!parentId || context.isLoading || context.isError || !parent || !balance) {
    return (
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.Action icon="close" onPress={() => leave('list')} accessibilityLabel="Close" />
          <Appbar.Content title={title} titleStyle={f.title} />
        </Appbar.Header>
        <View style={[f.message, s.center]}>
          {context.isError || !parentId ? <>
            <Text style={f.messageText}>Couldn&apos;t load this coil. Check your connection.</Text>
            <Button mode="outlined" onPress={() => void context.refetch()}>Retry</Button>
          </> : <ActivityIndicator />}
        </View>
      </View>
    );
  }

  if (operation?.status === 'completed' || parent.status === 'consumed') {
    return (
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.Action icon="close" onPress={() => leave('operation')} accessibilityLabel="Close" />
          <Appbar.Content title={title} titleStyle={f.title} />
        </Appbar.Header>
        <View style={[f.message, s.center]}><Text style={f.messageText}>{parent.coilId} is fully slit. Its records can&apos;t be changed.</Text></View>
      </View>
    );
  }

  // V2 (FR-SLT-017): kg left with % of the parent; no mm totals (width is information only, FR-SLT-023).
  const afterLeft = `${formatMilli(balance.weightLeft)} kg (${leftPercent(balance.weightLeft, balance.parentWeight)}%)`;
  // Tolerance (FR-SLT-015, 025). The review is only reachable once it has loaded (goToReview).
  const toleranceMilli = tolerance.data === undefined ? null : pctToMilli(tolerance.data);
  const tolPct = toleranceMilli === null ? '' : formatPctMilli(toleranceMilli);
  const tolKg = toleranceMilli === null ? '' : formatMilli(toleranceKgMilli(balance.parentWeight, toleranceMilli));
  const outcome = completionOutcome(balance.weightLeft, balance.parentWeight, toleranceMilli ?? 0);
  const willComplete = outcome === 'complete' || outcome === 'tolerance';
  const allCodes = [...existing.map((child) => child.childCode), ...lines.map((line) => line.childCode)];
  const toleranceWasteCode = suggestChildCode(parent.coilId, 'waste', allCodes);
  // FR-SLT-027: an operation already within the tolerance (before any new line) can be completed from here.
  const savedBalance = computeBalance({ coilCode: parent.coilId, widthMm: parent.widthMm, originalWeightKg: parent.originalWeightKg }, existing, []);
  const readyToComplete = operation !== null && toleranceMilli !== null
    && completionOutcome(savedBalance.weightLeft, savedBalance.parentWeight, toleranceMilli) === 'tolerance';
  const savedLeftKg = formatMilli(savedBalance.weightLeft);
  const savedLeftPct = leftPercent(savedBalance.weightLeft, savedBalance.parentWeight);

  async function completeNow() {
    if (!operation) return;
    setCompleteError(null);
    try {
      await complete.mutateAsync(operation.id);
      setConfirmComplete(false);
      reset();
      router.navigate({ pathname: '/big-slitting-operation', params: { id: operation.id, saved: '0' } });
    } catch (error) {
      const message = error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
      if (/more than the/i.test(message)) {
        setConfirmComplete(false);
        setConflict('More than the tolerance is left now. The balance has been refreshed.');
        void context.refetch();
      } else setCompleteError("Couldn't complete. Check your connection and try again.");
    }
  }

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        {step === 'form'
          ? <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel="Close" />
          : <Appbar.BackAction onPress={requestClose} accessibilityLabel="Back to edit" />}
        <Appbar.Content title={step === 'form' ? title : 'Check before saving'} titleStyle={f.title} />
      </Appbar.Header>

      <KeyboardAvoidingView style={f.flex} behavior="padding">
        {step === 'form' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <View style={f.strip}>
              <View style={f.flex}><Text style={f.small}>Parent coil</Text><Text style={[f.id, s.stripId]} numberOfLines={1}>{parent.coilId}</Text></View>
              <Text style={f.stripMeta}>{formatDecimal(parent.thicknessMm)} × <Text style={s.strong}>{formatDecimal(parent.widthMm, false)} mm</Text>{'\n'}<Text style={s.strong}>{formatDecimal(parent.originalWeightKg)} kg</Text></Text>
            </View>
            <BalancePanel balance={balance} withinTolerance={outcome === 'tolerance'} />
            {readyToComplete ? (
              <View style={s.ready}>
                <Text style={s.readyText}>{savedLeftKg} kg ({savedLeftPct}%) is within the {tolPct}% tolerance. Complete {parent.coilId} to record it as tolerance waste, or add more records below.</Text>
                <Button mode="contained" icon="check" onPress={() => { setCompleteError(null); setConfirmComplete(true); }} style={f.btnShape}>
                  Complete {parent.coilId}
                </Button>
              </View>
            ) : null}
            {conflict ? <Text style={s.conflict} accessibilityRole="alert">{conflict}</Text> : null}

            <View style={f.card}>
              <View style={[s.lineGrid, s.lineHead]}>
                <Text style={[f.thText, s.colType]}>Type</Text>
                <Text style={[f.thText, f.colMain]}>Child ID</Text>
                <Text style={[f.thText, f.right, s.colW]}>W mm</Text>
                <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
                <View style={s.colX} />
              </View>
              {lines.map((line, index) => (
                <RecordLine key={line.key} line={line} index={index} errors={lineErrors[index] ?? {}}
                  onType={(type) => setType(line.key, type)}
                  onChange={(patch) => updateLine(line.key, patch)}
                  onBlurCode={() => { if (line.childCode.trim()) void checkCodes([line.childCode]).catch(() => undefined); }}
                  onRemove={lines.length > 1 ? () => removeLine(line.key) : undefined} />
              ))}
              <Pressable onPress={addLine} accessibilityRole="button" style={({ pressed }) => [s.add, pressed ? f.rowPressed : null]}>
                <MaterialCommunityIcons name="plus" size={18} color={c.primary} />
                <Text style={s.addText}>Add child coil or waste</Text>
              </Pressable>
            </View>

            {isFirstSave ? <>
              <Pressable onPress={() => setDetailsOpen((open) => !open)} accessibilityRole="button" accessibilityState={{ expanded: detailsOpen }}
                style={[s.fold, detailsOpen ? s.foldSolid : null]}>
                <View style={f.flex}>
                  <Text style={s.foldTitle}>Operation details</Text>
                  <Text style={f.small}>Date: {operationDate === toIsoDate(new Date()) ? 'today' : formatLongDate(operationDate)}{reference.trim() ? ` · Ref ${reference.trim()}` : ' · Reference and remarks optional'}</Text>
                </View>
                <MaterialCommunityIcons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={22} color={c.primary} />
              </Pressable>
              {detailsOpen ? <View style={s.details}>
                <Pressable onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel={`Operation date, ${formatLongDate(operationDate)}. Change`}>
                  <View pointerEvents="none">
                    <TextInput mode="outlined" label="Operation date" value={formatLongDate(operationDate)} editable={false}
                      right={<TextInput.Icon icon="calendar-month-outline" color={c.primary} />} style={s.input} />
                  </View>
                </Pressable>
                <TextInput mode="outlined" label="Reference (optional)" value={reference} onChangeText={setReference} style={s.input} autoCapitalize="characters" />
                <TextInput mode="outlined" label="Remarks (optional)" value={remarks} onChangeText={setRemarks} style={s.input} multiline />
              </View> : null}
            </> : <Text style={f.info}>Started {formatLongDate(operation.operationDate)}{operation.reference ? ` · Ref ${operation.reference}` : ''}, before every save had to finish the coil. Record the rest to finish it.</Text>}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={f.note} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-outline" size={18} color={c.warnFg} />
              <Text style={f.noteText}>Child records can&apos;t be edited or deleted after saving. Compare IDs, widths and weights with the tags.</Text>
            </View>
            <View style={f.strip}>
              <View style={f.flex}>
                <Text style={f.small}>Parent coil</Text>
                <Text style={[f.id, s.stripId]}>{parent.coilId}</Text>
                <Text style={f.small}>{formatDecimal(parent.thicknessMm)} × {formatDecimal(parent.widthMm, false)} mm · <Text style={s.strong}>{formatDecimal(parent.originalWeightKg)} kg</Text></Text>
              </View>
              <Text style={f.stripMeta}>{formatLongDate(operation?.operationDate ?? operationDate)}{(operation?.reference ?? reference.trim()) ? `\nRef ${operation?.reference ?? reference.trim()}` : ''}</Text>
            </View>
            <View>
              <View style={[f.grid, f.th]}>
                <Text style={[f.thText, f.colMain]}>Child · type</Text>
                <Text style={[f.thText, f.right, s.colW]}>W mm</Text>
                <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
              </View>
              {lines.map((line, index) => (
                <View key={line.key} style={[f.grid, f.row, index === lines.length - 1 ? f.rowLast : null]}>
                  <View style={f.colMain}>
                    <Text style={f.id} numberOfLines={1}>{line.childCode.trim()}</Text>
                    <Text style={f.small}>{line.type === 'coil' ? 'Child coil' : 'Waste'}</Text>
                  </View>
                  <Text style={[f.nv, f.right, s.colW]}>{formatMilli(toMilli(line.widthMm) ?? 0)}</Text>
                  <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatMilli(toMilli(line.weightKg) ?? 0)}</Text>
                </View>
              ))}
            </View>
            <View style={f.card}>
              <View style={f.dl}><Text style={f.dt}>This save</Text><Text style={f.dd}>{lines.length} record{lines.length === 1 ? '' : 's'} · {formatMilli(balance.saveWeight)} kg</Text></View>
              <View style={f.dl}><Text style={f.dt}>Left on {parent.coilId} after saving</Text><Text style={[f.dd, willComplete ? s.okText : s.leftText]}>{afterLeft}</Text></View>
              {outcome === 'tolerance' ? (
                <View style={f.dl}><Text style={f.dt}>Tolerance</Text><Text style={f.dd}>{tolPct}% = {tolKg} kg</Text></View>
              ) : null}
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>Operation status</Text><Text style={f.dd}>{willComplete ? 'Completes' : 'Not finished'}</Text></View>
            </View>
            <Text style={f.info}>{outcome === 'complete'
              ? `All ${formatMilli(balance.parentWeight)} kg recorded. Saving completes ${parent.coilId}.`
              : outcome === 'tolerance'
                ? `${formatMilli(balance.weightLeft)} kg is within the ${tolPct}% tolerance. Saving completes ${parent.coilId} and records it as ${toleranceWasteCode} · Tolerance waste.`
                : `${formatMilli(balance.weightLeft)} kg is more than the ${tolPct}% tolerance (${tolKg} kg). Go back and record the rest.`}</Text>
            {saveError ? <Text style={s.conflict} accessibilityRole="alert">{saveError}</Text> : null}
          </ScrollView>
        )}

        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          {step === 'form' ? (
            <Button mode="contained" disabled={problem !== null || checking} loading={checking} icon={problem ? undefined : 'chevron-right'}
              onPress={() => void goToReview()} contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {checking ? 'Checking IDs…' : problem ?? `Review ${lines.length} record${lines.length === 1 ? '' : 's'}`}
            </Button>
          ) : <>
            <Button mode="contained" icon="check" loading={save.isPending} disabled={save.isPending}
              onPress={() => void saveRecords()} contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {save.isPending ? 'Saving…' : willComplete ? `Save and complete ${parent.coilId}` : `Save ${lines.length} record${lines.length === 1 ? '' : 's'}`}
            </Button>
            <Button mode="outlined" disabled={save.isPending} onPress={() => { setStep('form'); setSaveError(null); setAttemptKey(null); }}
              contentStyle={f.btnSecondary} style={f.btnShape}>Back to edit</Button>
          </>}
        </View>
      </KeyboardAvoidingView>

      <DatePickerModal locale="en" mode="single" visible={dateOpen} date={fromIsoDate(operationDate)} label="Operation date" saveLabel="Select"
        onDismiss={() => setDateOpen(false)}
        onConfirm={({ date }) => { setDateOpen(false); if (date) setOperationDate(toIsoDate(date)); }} />

      <Portal>
        <CompleteToleranceDialog visible={confirmComplete} parentCode={parent.coilId} leftKg={savedLeftKg} leftPct={savedLeftPct}
          wasteCode={suggestChildCode(parent.coilId, 'waste', existing.map((child) => child.childCode))}
          busy={complete.isPending} error={completeError}
          onCancel={() => setConfirmComplete(false)} onConfirm={() => void completeNow()} />
        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>Discard these records?</Dialog.Title>
          <Dialog.Content><Text>The records you entered will be lost.</Text></Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>Keep editing</Button>
            <Button textColor={c.err} onPress={() => leave(isFirstSave ? 'list' : 'operation')}>Discard</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

function RecordLine({ line, index, errors, onType, onChange, onBlurCode, onRemove }: {
  line: Line; index: number; errors: LineErrors;
  onType: (type: SlittingLineType) => void; onChange: (patch: Partial<Line>) => void;
  onBlurCode: () => void; onRemove?: () => void;
}) {
  const show = (field: 'childCode' | 'widthMm' | 'weightKg') => {
    const message = errors[field];
    if (!message) return undefined;
    // "Required" appears once the line has been touched; other problems show as soon as they're typed.
    return message === 'Required' && !line.touched ? undefined : message;
  };
  const message = show('childCode') ?? show('widthMm') ?? show('weightKg');
  const touch = () => { if (!line.touched) onChange({ touched: true }); };
  return (
    <View style={s.lineWrap}>
      <View style={s.lineGrid}>
        <Pressable onPress={() => onType(line.type === 'coil' ? 'waste' : 'coil')} accessibilityRole="button"
          accessibilityLabel={`Record ${index + 1} type ${line.type === 'coil' ? 'child coil' : 'waste'}. Tap to switch`}
          style={[s.type, s.colType, line.type === 'waste' ? s.typeWaste : null]}>
          <Text style={[s.typeText, line.type === 'waste' ? s.typeTextWaste : null]}>{line.type === 'coil' ? 'Coil' : 'Waste'}</Text>
          <MaterialCommunityIcons name="swap-horizontal" size={11} color={line.type === 'waste' ? c.warnFg : c.onTonal} />
        </Pressable>
        <NativeInput value={line.childCode} onChangeText={(value) => onChange({ childCode: value, auto: false })} onBlur={() => { touch(); onBlurCode(); }}
          autoCapitalize="characters" autoCorrect={false} accessibilityLabel={`Record ${index + 1} child ID`}
          style={[s.in, s.mono, f.colMain, show('childCode') ? s.inBad : null]} />
        <NativeInput value={line.widthMm} onChangeText={(value) => onChange({ widthMm: value })} onBlur={touch}
          keyboardType="decimal-pad" placeholder="0" placeholderTextColor={c.outline} accessibilityLabel={`Record ${index + 1} width in millimetres`}
          style={[s.in, s.inRight, s.colW, show('widthMm') ? s.inBad : null]} />
        <NativeInput value={line.weightKg} onChangeText={(value) => onChange({ weightKg: value })} onBlur={touch}
          keyboardType="decimal-pad" placeholder="0" placeholderTextColor={c.outline} accessibilityLabel={`Record ${index + 1} weight in kilograms`}
          style={[s.in, s.inRight, s.colKg, show('weightKg') ? s.inBad : null]} />
        {onRemove ? (
          <Pressable onPress={onRemove} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove record ${index + 1}`} style={s.colX}>
            <MaterialCommunityIcons name="close" size={18} color={c.outline} />
          </Pressable>
        ) : <View style={s.colX} />}
      </View>
      {message ? <HelperText type="error" style={s.lineError}>{message}</HelperText> : null}
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14, paddingBottom: 24 },
  stripId: { fontSize: 14 },
  strong: { color: c.fg, fontWeight: '700' },
  conflict: { color: c.err, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
  lineGrid: { alignItems: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 8 },
  lineHead: { backgroundColor: c.screen, borderBottomColor: c.soft, borderBottomWidth: 1, height: 28 },
  lineWrap: { borderBottomColor: c.soft, borderBottomWidth: 1, paddingVertical: 8 },
  colType: { width: 62 },
  colW: { width: 60 },
  colKg: { width: 72 },
  colX: { alignItems: 'center', width: 20 },
  type: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 15, flexDirection: 'row', gap: 3, height: 34, justifyContent: 'center' },
  typeWaste: { backgroundColor: c.warnBg },
  typeText: { color: c.onTonal, fontSize: 12, fontWeight: '600' },
  typeTextWaste: { color: c.warnFg },
  in: { backgroundColor: c.surface, borderColor: c.outline, borderRadius: 7, borderWidth: 1, color: c.body, fontSize: 15, height: 40, paddingHorizontal: 8, paddingVertical: 0 },
  inRight: { textAlign: 'right' },
  inBad: { borderColor: c.err, borderWidth: 2, color: c.err },
  mono: { fontFamily: mono, fontSize: 13 },
  lineError: { paddingBottom: 0, paddingHorizontal: 8 },
  add: { alignItems: 'center', flexDirection: 'row', gap: 6, height: 46, justifyContent: 'center' },
  addText: { color: c.primary, fontSize: 14, fontWeight: '600' },
  fold: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.outline, borderRadius: 8, borderStyle: 'dashed', borderWidth: 1, flexDirection: 'row', minHeight: 50, paddingHorizontal: 12, paddingVertical: 6 },
  foldSolid: { borderStyle: 'solid' },
  foldTitle: { color: c.primary, fontSize: 14, fontWeight: '500' },
  details: { gap: 8 },
  input: { backgroundColor: c.surface },
  okText: { color: c.ok, fontWeight: '700' },
  ready: { backgroundColor: c.tonal, borderRadius: 12, gap: 10, padding: 12 },
  readyText: { color: c.onTonal, fontSize: 13.5, lineHeight: 19 },
  leftText: { color: c.warnFg, fontWeight: '700' },
});
