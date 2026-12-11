import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDateTime, formatDecimal, formatLongDate, formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { useBigSlittingOperations, useCompleteOperation } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import {
  completedWithoutCheck, differenceText, formatMilli, leftPercent, operationBalance, storedToMilli, toleranceUsedLabel, weightDifference,
} from '@/src/features/slitting/slitting-math';
import {
  BalancePanel, childLabel, CompleteDialog, flowStyles as f, operationStatusDisplay, slittingColors as c, StatusLine,
} from '@/src/features/slitting/ui';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { inUseText } from '@/src/features/inventory-delete/delete-logic';
import { useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { changeLine } from '@/src/features/process-edit/edit-logic';
import { useEditedIds, useRecordHistory } from '@/src/features/process-edit/hooks';
import { useText } from '@/src/i18n/language';
import { countText, type Translate } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';

function timeOf(timestamp: string): string {
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
function joinNames(names: string[], t: Translate): string {
  if (names.length <= 1) return names[0] ?? '';
  return t('bigSlitting.op.and', { list: names.slice(0, -1).join(', '), last: names[names.length - 1] ?? '' });
}

/**
 * FR-SLT-019: parent, balance and child ledger. Every save completes the operation (FR-SLT-032); the only Complete
 * button is for a Not finished coil saved before 25 Nov, whatever is left (FR-SLT-036). Completed operations show the
 * difference against the received weight (FR-SLT-034); those completed under the tolerance look as before.
 */
/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function OperationRoute() {
  return <RequireAccess process="big_slitting"><OperationScreen /></RequireAccess>;
}

function OperationScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const canSlit = useCan('big_slitting.slit_coil');
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; saved?: string; edited?: string }>();
  const repository = useMemo(() => new SlittingRepository(), []);
  const operations = useBigSlittingOperations(repository);
  const complete = useCompleteOperation(repository);
  const [toast, setToast] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);

  const operation = (operations.data ?? []).find((item) => item.id === params.id);
  // EDT-001 (PE-BS-REC, PE-BS-HISTORY): history, Edited tags, Edit and Delete (the live DEL-002 delete of the slitting).
  const history = useRecordHistory('big_slitting', params.id ?? null);
  const edited = useEditedIds('big_slitting');
  const del = useInventoryDelete('big_slitting', (message, tone) => {
    if (tone === 'ok') router.navigate('/big-slitting'); else setToast(message);
  }, operations.data);
  useEffect(() => {
    if (!params.edited) return;
    setToast(params.edited);
    router.setParams({ edited: undefined });
  }, [params.edited, router]);

  // Capture the "saved" signal, then build the toast once the refreshed operation has loaded.
  useEffect(() => {
    if (!params.saved) return;
    setSavedCount(Number(params.saved));
    router.setParams({ saved: undefined });
  }, [params.saved, router]);
  useEffect(() => {
    if (savedCount === null || !operation || operations.isFetching) return;
    const left = operationBalance(operation).weightLeft;
    const coils = operation.children.filter((child) => child.childType === 'coil' && child.status === 'available').map((child) => child.childCode);
    const toleranceWaste = operation.children.find((child) => child.isToleranceWaste);
    const parent = operation.parentCoilCode;
    setToast(operation.status === 'completed'
      ? toleranceWaste
        ? t('slitting.doneTolerance', { parent, kg: formatDecimal(toleranceWaste.weightKg), waste: toleranceWaste.childCode })
        : t('bigSlitting.op.done', { parent })
          + (coils.length ? t(coils.length === 1 ? 'bigSlitting.op.availableOne' : 'bigSlitting.op.availableMany', { names: joinNames(coils, t) }) : '')
      : countText(t, 'bigSlitting.op.saved', savedCount, { kg: formatMilli(left), parent }));
    setSavedCount(null);
  }, [operation, operations.isFetching, savedCount, t]);

  const back = () => router.navigate('/big-slitting');
  useBackTo(back);
  const header = (title: string, status?: keyof typeof operationStatusDisplay) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={[f.title, s.mono]} />
      {status ? <View style={s.pill}><StatusLine dot={operationStatusDisplay[status].dot} text={t(operationStatusDisplay[status].label)} /></View> : null}
    </Appbar.Header>
  );

  if (operations.isLoading || operations.isError || !operation) {
    return (
      <View style={f.screen}>
        {header(t('bigSlitting.op.title'))}
        <View style={[f.message, s.center]}>
          {operations.isLoading ? <ActivityIndicator /> : <>
            <Text style={f.messageText}>{t('slitting.op.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => void operations.refetch()}>{t('common.retry')}</Button>
          </>}
        </View>
      </View>
    );
  }

  const balance = operationBalance(operation);
  const completed = operation.status === 'completed';
  const coils = operation.children.filter((child) => child.childType === 'coil');
  const waste = operation.children.filter((child) => child.childType === 'waste' && !child.isToleranceWaste);
  const toleranceWaste = operation.children.filter((child) => child.isToleranceWaste);
  // SLT-003: completions with no weight check show the difference; older ones keep their tolerance rows (FR-SLT-036).
  const noCheck = completedWithoutCheck(operation);
  const diffText = differenceText(weightDifference(balance), balance.parentWeight, t);

  async function completeNow() {
    if (!operation) return;
    setCompleteError(null);
    try {
      await complete.mutateAsync(operation.id);
      setConfirmComplete(false);
      setSavedCount(0);
    } catch {
      setCompleteError(t('common.completeFailed'));
    }
  }
  // Delete takes any line of the slitting (D2); the live state of its first coil, else grey In use.
  const deleteFrom = coils.find((child) => del.state(child.id))?.id ?? coils[0]?.id ?? null;
  const deleteState = deleteFrom ? del.state(deleteFrom) : undefined;
  const sumKg = (list: typeof coils) => formatMilli(list.reduce((sum, child) => sum + storedToMilli(child.weightKg), 0));

  return (
    <View style={f.screen}>
      {header(operation.parentCoilCode, operation.status)}
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 24 + (completed ? insets.bottom : 0) }]}>
        <View style={f.strip}>
          <View style={f.flex}>
            <Text style={f.small}>{t('bigSlitting.op.started', { date: formatShortDate(operation.operationDate, language) })}{operation.reference ? t('common.ref', { ref: operation.reference }) : ''}</Text>
            <Text style={s.size}>{formatDecimal(operation.parentThicknessMm)} × {formatDecimal(operation.parentWidthMm, false)} mm · {formatDecimal(operation.originalWeightKg)} kg</Text>
          </View>
        </View>
        <BalancePanel balance={balance} info={noCheck || !completed} />

        <View>
          <View style={[f.grid, f.th]}>
            <Text style={[f.thText, f.colMain]}>{t('bigSlitting.op.col.child')}</Text>
            <Text style={[f.thText, f.right, s.colW]}>{t('common.col.wmm')}</Text>
            <Text style={[f.thText, f.right, s.colKg]}>{t('common.col.kg')}</Text>
          </View>
          {operation.children.length === 0 ? (
            <View style={[f.tableBody, f.message]}><Text style={f.messageText}>{t('bigSlitting.op.noRecords')}</Text></View>
          ) : operation.children.map((child, index) => {
            const status = childLabel(child);
            return (
              <View key={child.id} style={[f.grid, f.row, index === operation.children.length - 1 ? f.rowLast : null]}
                accessible accessibilityLabel={t('bigSlitting.op.label', {
                  code: child.childCode, status: t(status.label), kg: formatDecimal(child.weightKg),
                  size: child.isToleranceWaste ? t('bigSlitting.op.label.auto') : t('bigSlitting.op.label.width', { width: formatDecimal(child.widthMm, false) }),
                })}>
                <View style={f.colMain}>
                  <View style={s.codeLine}>
                    <Text style={f.id} numberOfLines={1}>{child.childCode}</Text>
                    {edited.has(child.id) ? <Text style={s.editedTag}>{t('recEdit.tag')}</Text> : null}
                  </View>
                  <StatusLine dot={status.dot} text={`${t(status.label)} · ${child.isToleranceWaste ? t('slitting.auto') : timeOf(child.createdAt)}`} />
                </View>
                <Text style={[f.nv, f.right, s.colW]}>{child.isToleranceWaste ? '–' : formatDecimal(child.widthMm, false)}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatDecimal(child.weightKg)}</Text>
              </View>
            );
          })}
        </View>

        {completed ? (
          <View style={f.card}>
            <View style={f.dl}><Text style={f.dt}>{t('bigSlitting.op.usable')}</Text><Text style={f.dd}>{coils.length} · {sumKg(coils)} kg</Text></View>
            <View style={f.dl}><Text style={f.dt}>{t('slitting.sum.waste')}</Text><Text style={f.dd}>{waste.length} · {sumKg(waste)} kg</Text></View>
            {toleranceWaste.length ? (
              <View style={f.dl}><Text style={f.dt}>{t('slitting.sum.toleranceWaste')}</Text><Text style={f.dd}>{toleranceWaste.length} · {sumKg(toleranceWaste)} kg ({leftPercent(toleranceWaste.reduce((sum, child) => sum + storedToMilli(child.weightKg), 0), balance.parentWeight)}%)</Text></View>
            ) : null}
            {noCheck ? (
              <View style={f.dl}><Text style={f.dt}>{t('slitting.difference')}</Text><Text style={f.dd}>{diffText}</Text></View>
            ) : (
              <View style={f.dl}><Text style={f.dt}>{t('slitting.sum.toleranceUsed')}</Text><Text style={f.dd}>{toleranceUsedLabel(operation.completionTolerancePct, operation.completedAt)}</Text></View>
            )}
            <View style={[f.dl, f.dlLast]}><Text style={f.dt}>{t('slitting.sum.completed')}</Text><Text style={f.dd}>{operation.completedAt ? formatDateTime(operation.completedAt, language) : formatLongDate(operation.operationDate, language)}</Text></View>
          </View>
        ) : (
          <Text style={f.info}>{t('bigSlitting.notFinished', { diff: diffText, parent: operation.parentCoilCode })}</Text>
        )}

        <Text style={s.section}>{t('common.history')}</Text>
        <View style={f.card}>
          {(history.data?.edits ?? []).map((edit) => (
            <View key={edit.id} style={s.event}>
              <Text style={s.eventTitle}>{t('recEdit.editedBy', { name: edit.by ?? t('receiving.savedByUnknown') })}</Text>
              {edit.changes.map((change) => <Text key={`${change.lineId ?? 'op'}-${change.field}`} style={s.eventLine}>{changeLine(change, t, language)}</Text>)}
              <Text style={f.small}>{`${formatDateTime(edit.at, language)} · “${edit.reason}”`}</Text>
            </View>
          ))}
          <View style={s.event}>
            <Text style={s.eventTitle}>{t('pedit.bs.savedBy', { name: history.data?.savedBy ?? t('receiving.savedByUnknown') })}</Text>
            <Text style={f.small}>{formatDateTime(history.data?.savedAt ?? operation.createdAt, language)}</Text>
          </View>
        </View>
      </ScrollView>

      {completed ? (
        <View style={[f.foot, s.footRow, { paddingBottom: 14 + insets.bottom }]}>
          <Operation op="big_slitting.edit">
            <Button mode="contained" icon="pencil-outline" contentStyle={f.btn} style={[f.btnShape, f.flex]}
              onPress={() => router.push({ pathname: '/big-slitting-edit', params: { id: operation.id } })}>{t('recEdit.edit')}</Button>
          </Operation>
          {del.allowed ? (
            <View style={f.flex}>
              <Button mode="outlined" icon="trash-can-outline" contentStyle={f.btn} style={[f.btnShape, deleteState?.canDelete ? s.danger : null]}
                textColor={deleteState?.canDelete ? c.err : undefined} disabled={!deleteState?.canDelete}
                onPress={() => deleteFrom && del.ask(deleteFrom)}>
                {deleteState?.canDelete ? t('pedit.bs.deleteSlitting') : t('recEdit.inUse')}
              </Button>
              {deleteState?.use ? <Text style={f.small}>{inUseText(deleteState.use, t)}</Text> : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {!completed && canSlit ? (
        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          <Button mode="contained" icon="check" contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}
            onPress={() => { setCompleteError(null); setConfirmComplete(true); }}>
            {t('slitting.complete.action', { parent: operation.parentCoilCode })}
          </Button>
          <Button mode="outlined" icon="plus" contentStyle={f.btnSecondary} style={f.btnShape}
            onPress={() => router.push({ pathname: '/slitting-record', params: { parentId: operation.parentCoilId } })}>
            {t('bigSlitting.op.recordRest')}
          </Button>
        </View>
      ) : null}

      {del.dialog}
      <Portal>
        <CompleteDialog visible={confirmComplete} parentCode={operation.parentCoilCode} difference={diffText}
          busy={complete.isPending} error={completeError}
          onCancel={() => setConfirmComplete(false)} onConfirm={() => void completeNow()} />
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4500} style={f.toastOk}
          wrapperStyle={{ bottom: (completed ? 80 : canSlit ? 140 : 8) + insets.bottom }}>
          {toast ?? ''}
        </Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14 },
  mono: { fontFamily: undefined },
  pill: { backgroundColor: c.tonal, borderRadius: 12, marginRight: 10, paddingHorizontal: 10, paddingVertical: 2 },
  size: { color: c.fg, fontSize: 13, fontVariant: ['tabular-nums'], marginTop: 2 },
  colW: { width: 60 },
  colKg: { width: 72 },
  codeLine: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  editedTag: { backgroundColor: c.warnBg, borderRadius: 4, color: c.warnFg, fontSize: 10.5, fontWeight: '600', overflow: 'hidden', paddingHorizontal: 5 },
  section: { color: c.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, marginTop: 6, textTransform: 'uppercase' },
  event: { borderBottomColor: c.soft, borderBottomWidth: 1, gap: 2, paddingHorizontal: 12, paddingVertical: 10 },
  eventTitle: { color: c.fg, fontSize: 14, fontWeight: '600' },
  eventLine: { color: c.fg, fontSize: 14 },
  footRow: { flexDirection: 'row', gap: 10 },
  danger: { borderColor: c.err },
});
