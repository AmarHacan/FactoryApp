import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, HelperText, Switch, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { accessColors as c, SaveFooter } from '@/src/features/access/ui';
import { useMachines, useSaveMachine } from '@/src/features/machines/hooks';
import {
  deactivateBlocked, machineAddedNotice, machineErrorPlace, machineSaveLabel, nameError, NAME_MAX, noteError, type MachineField,
} from '@/src/features/machines/machines-logic';
import { machineStyles as m } from '@/src/features/machines/ui';
import { DeleteSection } from '@/src/features/settings-delete/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Manage machines → Add machine / Edit machine (docs/38 FR-PIP-022, FR-SET-004): name, note, Active. Mold, gauge and
 * operators are set on the machine's setup screen. Needs Add / edit machines; save_pipe_machine checks every rule again.
 */
export default function MachineEditRoute() {
  // A fresh form each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAccess process="machines"><MachineEditScreen key={formKey} /></RequireAccess>;
}

const ORDER: Exclude<MachineField, 'form'>[] = ['name', 'note', 'active'];

function MachineEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const canEdit = useCan('machines.edit');
  const machines = useMachines();
  const save = useSaveMachine();

  const editing = Boolean(id);
  const machine = id ? machines.data?.find((item) => item.id === id) : undefined;

  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [active, setActive] = useState(true);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ place: MachineField; message: string } | null>(null);

  useEffect(() => {
    if (!machine || loadedFor === machine.id) return;
    setName(machine.name);
    setNote(machine.note ?? '');
    setActive(machine.isActive);
    setLoadedFor(machine.id);
  }, [machine, loadedFor]);

  const back = () => (id ? router.navigate({ pathname: '/machine-setup', params: { id } }) : router.navigate('/manage-machines'));
  useBackTo(back);
  const header = (title: string) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (!canEdit) {
    return (
      <View style={f.screen}>
        {header(editing ? 'Edit machine' : 'Add machine')}
        <View style={s.content}><Text style={m.muted}>You don&apos;t have access to add or edit machines.</Text></View>
      </View>
    );
  }
  if (editing && !machine) {
    return (
      <View style={f.screen}>
        {header('Edit machine')}
        <View style={s.content}>
          {machines.isError ? (
            <>
              <Text style={m.muted}>Couldn&apos;t load the machine. Check your connection.</Text>
              <Button mode="outlined" onPress={() => { void machines.refetch(); }} style={s.start}>Retry</Button>
            </>
          ) : <Text style={m.muted}>{machines.data ? 'This machine no longer exists.' : 'Loading machine…'}</Text>}
        </View>
      </View>
    );
  }

  const ready = (!editing || loadedFor === id) && machines.data !== undefined;
  const server = (place: MachineField) => (serverError?.place === place ? serverError.message : null);
  const clearServer = (place: MachineField) => { if (serverError?.place === place || serverError?.place === 'form') setServerError(null); };
  const local: Record<Exclude<MachineField, 'form'>, string | null> = {
    name: nameError(name, machines.data ?? [], id ?? null),
    note: noteError(note),
    // FR-PIP-022: a busy machine can't be turned off; said here first, in the database's words.
    active: deactivateBlocked(machine, active),
  };
  const errors = Object.fromEntries(ORDER.map((field) => [field, (tried ? local[field] : null) ?? server(field)])) as typeof local;
  const firstProblem = ORDER.find((field) => errors[field]) ?? null;

  const onSave = () => {
    setTried(true);
    setServerError(null);
    if (ORDER.some((field) => local[field]) || save.isPending || !ready) return;
    const saved = name.trim();
    save.mutate({ id: id ?? null, name: saved, note: note.trim() || null, isActive: active }, {
      onSuccess: (machineId) => (editing
        ? router.navigate({ pathname: '/machine-setup', params: { id: machineId, notice: `${saved} saved.` } })
        : router.navigate({ pathname: '/manage-machines', params: { highlight: machineId, notice: machineAddedNotice(saved) } })),
      onError: (error) => {
        const message = errorText(error);
        if (!message) { setServerError({ place: 'form', message: SAVE_CONNECTION_ERROR }); return; }
        setServerError({ place: machineErrorPlace(message), message: message === 'This name already exists.' ? `“${saved}” is already a machine.` : message });
      },
    });
  };

  return (
    <View style={f.screen}>
      {header(editing ? `Edit ${machine?.name ?? 'machine'}` : 'Add machine')}
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View>
            <TextInput mode="outlined" label="Name" value={name} maxLength={NAME_MAX} disabled={!ready} error={Boolean(errors.name)}
              autoCapitalize="characters" autoCorrect={false} onChangeText={(next) => { setName(next); clearServer('name'); }} />
            <HelperText type={errors.name ? 'error' : 'info'} visible>{errors.name ?? 'As written on the machine, e.g. M6.'}</HelperText>
          </View>
          <View>
            <TextInput mode="outlined" label="Note (optional)" value={note} disabled={!ready} error={Boolean(errors.note)}
              autoCorrect={false} onChangeText={(next) => { setNote(next); clearServer('note'); }} />
            <HelperText type={errors.note ? 'error' : 'info'} visible>{errors.note ?? 'Where it stands or anything useful.'}</HelperText>
          </View>
          <View>
            <View style={s.activeRow}>
              <Text style={s.activeLabel}>Active</Text>
              <Switch value={active} disabled={!ready} onValueChange={(next) => { setActive(next); clearServer('active'); }} accessibilityLabel="Active" />
            </View>
            {errors.active ? <HelperText type="error" visible style={s.noPad}>{errors.active}</HelperText> : null}
          </View>
          {machine ? (
            <DeleteSection kind="machine" id={machine.id} label={machine.name}
              onDeleted={(notice) => router.navigate({ pathname: '/manage-machines', params: { notice } })} />
          ) : null}
        </ScrollView>
        <SaveFooter label={machineSaveLabel(name, firstProblem)} busy={save.isPending} onPress={onSave} error={server('form')} />
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 14, paddingBottom: 32 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  activeRow: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1,
    flexDirection: 'row', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 14 },
  activeLabel: { color: c.fg, fontSize: 15, fontWeight: '600' },
  noPad: { paddingHorizontal: 4 },
});
