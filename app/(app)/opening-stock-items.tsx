import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Portal, Snackbar, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAdmin } from '@/src/features/access/guards';
import { accessColors as c, AdminGroup, AdminRow, ConfirmDialog, SaveFooter } from '@/src/features/access/ui';
import { useOpeningDelete, useOpeningItems, useOpeningUpdate } from '@/src/features/opening/hooks';
import {
  deleteBody, deleteTitle, editProblems, itemLine, lineChanged, lineFromItem, stageById,
  type Line, type LineField, type LineProblem, type Stage,
} from '@/src/features/opening/opening-logic';
import type { OpeningItem } from '@/src/features/opening/repository';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { factoryDate } from '@/src/lib/factory-time';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Opening stock → a stage → See {n} (docs/39 FR-OPN-009; OS-…-SEE, EDIT, DELETE): the stage's opening items. Tapping one
 * opens it in the single form, with Delete (asks first). An item normal work has used is locked. Admin only.
 */
export default function OpeningStockItemsRoute() {
  // Fresh each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAdmin><OpeningStockItemsScreen key={formKey} /></RequireAdmin>;
}

const CONNECTION = 'Couldn’t save. Check your connection and try again.';
const messageOf = (error: unknown) => (error as { message?: string } | null)?.message || CONNECTION;

function OpeningStockItemsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { stage: stageId } = useLocalSearchParams<{ stage?: string }>();
  const stage = stageById(stageId ?? '');
  const items = useOpeningItems(stage?.id);
  const [editing, setEditing] = useState<OpeningItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const back = useCallback(() => {
    if (editing) setEditing(null);
    else if (stage) router.navigate({ pathname: '/opening-stock-add', params: { stage: stage.id } });
    else router.navigate('/opening-stock');
  }, [editing, stage, router]);
  useBackTo(back);

  if (!stage) {
    return (
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.BackAction onPress={back} />
          <Appbar.Content title="Opening stock" titleStyle={f.title} />
        </Appbar.Header>
        <View style={s.content}><Text style={s.info}>This stage isn&apos;t in the app yet.</Text></View>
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
        <Appbar.Content title={`${stage.title} · ${list.length}`} titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.info}>Tap one to fix or delete it. Items normal work has used are locked.</Text>
        {items.isPending ? <ActivityIndicator style={s.loading} /> : null}
        {items.isError ? (
          <View style={s.message}>
            <Text style={s.info}>Couldn&apos;t load the items. Check your connection.</Text>
            <Button mode="outlined" onPress={() => { void items.refetch(); }}>Retry</Button>
          </View>
        ) : null}
        {items.data === null ? <Text style={s.info}>See needs a database update first.</Text> : null}
        {items.isSuccess && list.length === 0 && items.data !== null ? <Text style={s.info}>Nothing entered here yet.</Text> : null}
        {list.length > 0 ? (
          <AdminGroup>
            {list.map((item, index) => (
              <AdminRow key={item.id} title={item.code} last={index === list.length - 1}
                tag={{ label: item.inUse ? 'In use' : 'Opening', on: false, busy: item.inUse }}
                subtitle={item.inUse ? 'Already used by normal work · can’t be changed' : itemLine(item, stage)}
                locked={item.inUse} onPress={item.inUse ? undefined : () => setEditing(item)} />
            ))}
          </AdminGroup>
        ) : null}
      </ScrollView>
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

/** OS-…-EDIT / DELETE: one saved item in the single form; Save keeps the change, Delete asks first. */
function EditItem({ stage, item, onBack, onDone }: {
  stage: Stage; item: OpeningItem; onBack: () => void; onDone: (notice: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const update = useOpeningUpdate();
  const remove = useOpeningDelete();
  const saved = lineFromItem(item);
  const [line, setLine] = useState<Line>(saved);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<LineProblem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const busy = update.isPending || remove.isPending;

  // The machine, or a bundle's mold and gauge, is fixed on an edit (the database keeps it and checks the rest again).
  const bundle = stage.id === 'bundles';
  const problems = editProblems(line, saved, stage, factoryDate(new Date()));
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
        onDone(`${line.code.trim() || item.code} saved. It is live now.`);
      },
      onError: (error) => setFormError(messageOf(error)),
    });
  };

  const onDelete = () => {
    setDeleteError(null);
    remove.mutate(item.id, {
      onSuccess: () => { setConfirmOpen(false); onDone(`${item.code} deleted.`); },
      onError: (error) => setDeleteError(messageOf(error)),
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
        <Appbar.Content title={`Edit ${item.code}`} titleStyle={f.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {item.machineName ? (
            <View>
              <Text style={s.label}>Machine</Text>
              <Text style={s.value}>{item.machineName}</Text>
              {errorFor('machine_id') ? <HelperText type="error" visible style={s.noPad}>{errorFor('machine_id')}</HelperText> : null}
            </View>
          ) : null}
          {bundle ? (
            <View>
              <Text style={s.label}>Mold and gauge</Text>
              <Text style={s.value}>{[item.moldCode, item.gaugeName].filter(Boolean).join(' · ')}</Text>
            </View>
          ) : null}
          <View>
            <TextInput mode="outlined" label={bundle ? 'Bundle ID' : 'ID'} value={line.code} maxLength={40} autoCapitalize="characters" autoCorrect={false}
              error={Boolean(errorFor('code'))} onChangeText={(text) => change({ code: text })} />
            <HelperText type={errorFor('code') ? 'error' : 'info'} visible style={s.noPad}>
              {errorFor('code') ?? (bundle ? 'Empty keeps this ID.' : 'Type what is written on the tag today.')}
            </HelperText>
          </View>
          {bundle ? field('pipes', 'pipes_qty', 'Pipes') : null}
          {bundle ? null : field('thicknessMm', 'thickness_mm', 'Thickness (mm)')}
          {bundle ? null : field('widthMm', 'width_mm', 'Width (mm)')}
          {field('weightKg', 'weight_kg', `${stage.weightLabel} (kg)`, 'Weigh it now.')}
          <Button mode="outlined" icon="delete-outline" textColor={c.err} disabled={busy} style={s.delete}
            onPress={() => { setDeleteError(null); setConfirmOpen(true); }}>
            Delete
          </Button>
        </ScrollView>
        <SaveFooter label="Save" busy={update.isPending} disabled={!changed || remove.isPending} onPress={onSave} error={formError} />
      </KeyboardAvoidingView>
      <ConfirmDialog visible={confirmOpen} title={deleteTitle(item.code)} body={deleteBody(stage)} action="Delete"
        busy={remove.isPending} error={deleteError} onCancel={() => setConfirmOpen(false)} onConfirm={onDelete} />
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
