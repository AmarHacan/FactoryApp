import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Portal, Snackbar, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { accessColors as c, AdminGroup, AdminRow, SaveFooter, SwipeRow } from '@/src/features/access/ui';
import { ActivityAction, useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { useOpeningItems, useOpeningUpdate } from '@/src/features/opening/hooks';
import {
  editProblems, itemLine, lineChanged, lineFromItem, stageById, stageText,
  type Line, type LineField, type LineProblem, type Stage,
} from '@/src/features/opening/opening-logic';
import type { OpeningItem } from '@/src/features/opening/repository';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { factoryDate } from '@/src/lib/factory-time';
import { useText } from '@/src/i18n/language';
import type { Translate } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Opening stock → a stage → See {n} (docs/39 FR-OPN-009; OS-…-SEE, EDIT, DELETE): the stage's opening items. Tapping one
 * opens it in the single form. An item normal work has used is locked. Without Enter opening stock the list is read-only
 * and Back goes to Opening stock (FR-ACC-007). Delete needs Opening stock's Delete tick (docs/44 D7, DEL-OPEN): a row
 * swipes left (red Delete with a reason, or grey In use naming what used it), and the form has Delete too.
 */
export default function OpeningStockItemsRoute() {
  // Fresh each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAccess process="opening_stock"><OpeningStockItemsScreen key={formKey} /></RequireAccess>;
}

const messageOf = (error: unknown, t: Translate) => (error as { message?: string } | null)?.message || t('roles.saveOffline');

function OpeningStockItemsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const { stage: stageId } = useLocalSearchParams<{ stage?: string }>();
  const stage = stageById(stageId ?? '');
  const items = useOpeningItems(stage?.id);
  const canEnter = useAccess().can('opening_stock.enter');
  const [editing, setEditing] = useState<OpeningItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const del = useInventoryDelete('opening_stock', (message) => setToast(message), items.data);

  const back = useCallback(() => {
    if (editing) setEditing(null);
    else if (stage && canEnter) router.navigate({ pathname: '/opening-stock-add', params: { stage: stage.id } });
    else router.navigate('/opening-stock');
  }, [editing, stage, canEnter, router]);
  useBackTo(back);

  if (!stage) {
    return (
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.BackAction onPress={back} />
          <Appbar.Content title={t('settings.opening.title')} titleStyle={f.title} />
        </Appbar.Header>
        <View style={s.content}><Text style={s.info}>{t('opening.notBuilt')}</Text></View>
      </View>
    );
  }

  if (editing) {
    return (
      <EditItem key={editing.id} stage={stage} item={editing} onBack={back}
        onDone={(notice) => { setEditing(null); setToast(notice); }} />
    );
  }

  const list = items.data ?? [];
  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={`${stageText(stage, t).title} · ${list.length}`} titleStyle={f.title} />
        <ActivityAction card="opening_stock" />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content} onScrollBeginDrag={del.closeOpen}>
        <Text style={s.info}>{t('opening.seeHint')}</Text>
        {items.isPending ? <ActivityIndicator style={s.loading} /> : null}
        {items.isError ? (
          <View style={s.message}>
            <Text style={s.info}>{t('opening.itemsFailed')}</Text>
            <Button mode="outlined" onPress={() => { void items.refetch(); }}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {items.data === null ? <Text style={s.info}>{t('opening.seeNeedsUpdate')}</Text> : null}
        {items.isSuccess && list.length === 0 && items.data !== null ? <Text style={s.info}>{t('opening.nothingHere')}</Text> : null}
        {list.length > 0 ? (
          <AdminGroup>
            {list.map((item, index) => (
              <SwipeRow key={item.id} {...del.swipe(item.id)}>
                <AdminRow title={item.code} last={index === list.length - 1}
                  tag={{ label: item.inUse ? t('delete.inUseBin') : t('opening.tag'), on: false, busy: item.inUse }}
                  subtitle={item.inUse ? t('opening.usedLine') : itemLine(item, stage, t)}
                  locked={item.inUse} onPress={item.inUse || !canEnter ? undefined : () => { if (!del.closeOpen()) setEditing(item); }} />
              </SwipeRow>
            ))}
          </AdminGroup>
        ) : null}
      </ScrollView>
      {del.dialog}
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

/** OS-…-EDIT / DELETE: one saved item in the single form; Save keeps the change; Delete (its own tick) asks for a reason. */
function EditItem({ stage, item, onBack, onDone }: {
  stage: Stage; item: OpeningItem; onBack: () => void; onDone: (notice: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const update = useOpeningUpdate();
  const del = useInventoryDelete('opening_stock', (message, tone) => { if (tone === 'ok') onDone(message); else setFormError(message); });
  const saved = lineFromItem(item);
  const [line, setLine] = useState<Line>(saved);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<LineProblem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const busy = update.isPending;

  // The machine, or a bundle's mold and gauge, is fixed on an edit (the database keeps it and checks the rest again).
  const bundle = stage.id === 'bundles';
  const problems = editProblems(line, saved, stage, factoryDate(new Date()), t);
  const shown = [...(tried ? problems : []), ...serverErrors];
  const errorFor = (field: LineField) => shown.find((problem) => problem.field === field)?.message;
  const changed = lineChanged(line, saved);

  const change = (patch: Partial<Line>) => {
    setLine((current) => ({ ...current, ...patch }));
    setServerErrors([]);
    setFormError(null);
  };

  const onSave = () => {
    setTried(true);
    setFormError(null);
    if (problems.length > 0 || busy || !changed) return;
    update.mutate({ id: item.id, line, bundle }, {
      onSuccess: (result) => {
        if (!result.ok) { setServerErrors(result.errors); return; }
        onDone(t('opening.itemSaved', { code: line.code.trim() || item.code }));
      },
      onError: (error) => setFormError(messageOf(error, t)),
    });
  };

  const field = (key: 'thicknessMm' | 'widthMm' | 'weightKg' | 'pipes', name: LineField, label: string, hint?: string) => (
    <View>
      <TextInput mode="outlined" label={label} value={line[key]} keyboardType={key === 'pipes' ? 'number-pad' : 'decimal-pad'} maxLength={12}
        error={Boolean(errorFor(name))} onChangeText={(text) => change({ [key]: text })} />
      {errorFor(name) ? <HelperText type="error" visible style={s.noPad}>{errorFor(name)}</HelperText>
        : hint ? <HelperText type="info" visible style={s.noPad}>{hint}</HelperText> : null}
    </View>
  );

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={onBack} disabled={busy} />
        <Appbar.Content title={t('molds.title.edit', { code: item.code })} titleStyle={f.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {item.machineName ? (
            <View>
              <Text style={s.label}>{t('opening.machine')}</Text>
              <Text style={s.value}>{item.machineName}</Text>
              {errorFor('machine_id') ? <HelperText type="error" visible style={s.noPad}>{errorFor('machine_id')}</HelperText> : null}
            </View>
          ) : null}
          {bundle ? (
            <View>
              <Text style={s.label}>{t('opening.moldGauge')}</Text>
              <Text style={s.value}>{[item.moldCode, item.gaugeName].filter(Boolean).join(' · ')}</Text>
            </View>
          ) : null}
          <View>
            <TextInput mode="outlined" label={bundle ? t('opening.label.bundleIdEdit') : t('opening.label.id')} value={line.code} maxLength={40} autoCapitalize="characters" autoCorrect={false}
              error={Boolean(errorFor('code'))} onChangeText={(text) => change({ code: text })} />
            <HelperText type={errorFor('code') ? 'error' : 'info'} visible style={s.noPad}>
              {errorFor('code') ?? (bundle ? t('opening.hint.keepId') : t('opening.hint.tag'))}
            </HelperText>
          </View>
          {bundle ? field('pipes', 'pipes_qty', t('opening.label.pipes')) : null}
          {bundle ? null : field('thicknessMm', 'thickness_mm', t('opening.label.thickness'))}
          {bundle ? null : field('widthMm', 'width_mm', t('molds.label.width'))}
          {field('weightKg', 'weight_kg', `${stageText(stage, t).weightLabel} (kg)`, t('opening.hint.weigh'))}
          {del.allowed ? (
            <Button mode="outlined" icon="delete-outline" textColor={c.err} disabled={busy || !del.ready(item.id)} style={s.delete}
              onPress={() => del.ask(item.id)}>
              {t('del.action')}
            </Button>
          ) : null}
        </ScrollView>
        <SaveFooter label={t('machines.action.save')} busy={update.isPending} disabled={!changed} onPress={onSave} error={formError} />
      </KeyboardAvoidingView>
      {del.dialog}
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  message: { alignItems: 'flex-start', gap: 10 },
  loading: { marginTop: 24 },
  label: { color: c.muted, fontSize: 13, paddingHorizontal: 4 },
  value: { color: c.fg, fontSize: 15, fontWeight: '600', paddingHorizontal: 4 },
  noPad: { paddingHorizontal: 0, paddingVertical: 0 },
  delete: { alignSelf: 'flex-start', borderColor: c.err, borderRadius: 13, marginTop: 8 },
});
