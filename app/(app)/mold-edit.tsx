import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, HelperText, Switch, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { accessColors as c, SaveFooter } from '@/src/features/access/ui';
import { useMolds, useSaveMold } from '@/src/features/molds/hooks';
import {
  addedNotice, codeError, deactivateBlocked, lengthError, mm, mmError, moldErrorPlace, moldPreview, moldUseLine, saveLabel,
  type MoldField,
} from '@/src/features/molds/molds-logic';
import { DeleteSection } from '@/src/features/settings-delete/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Settings → Molds → Add mold / a mold (docs/36 FR-PIP-031, FR-SET-001, 004): one screen for add and edit. Without
 * Add / edit molds the mold is shown read-only (SET-MOLD-VIEW). save_pipe_mold checks every rule again.
 */
export default function MoldEditRoute() {
  // A fresh form each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAccess process="molds"><MoldEditScreen key={formKey} /></RequireAccess>;
}

const ORDER: Exclude<MoldField, 'form'>[] = ['code', 'width', 'length', 'strip', 'active'];

function MoldEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const canEdit = useCan('molds.edit');
  const molds = useMolds();
  const save = useSaveMold();

  const editing = Boolean(id);
  const mold = id ? molds.data?.find((item) => item.id === id) : undefined;

  const [code, setCode] = useState('');
  const [width, setWidth] = useState('');
  const [length, setLength] = useState('');
  const [strip, setStrip] = useState('');
  const [active, setActive] = useState(true);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ place: MoldField; message: string } | null>(null);

  useEffect(() => {
    if (!mold || loadedFor === mold.id) return;
    setCode(mold.code);
    setWidth(mold.widthMm ? mm(mold.widthMm) : '');
    setLength(mold.lengthMm ? mm(mold.lengthMm) : '');
    setStrip(mm(mold.stripWidthMm));
    setActive(mold.isActive);
    setLoadedFor(mold.id);
  }, [mold, loadedFor]);

  const back = () => router.navigate('/molds');
  useBackTo(back);
  const header = (title: string) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (!editing && !canEdit) {
    return <View style={f.screen}>{header('Add mold')}<View style={s.content}><Text style={s.info}>You don&apos;t have access to add molds.</Text></View></View>;
  }
  if (editing && !mold) {
    return (
      <View style={f.screen}>
        {header('Mold')}
        <View style={s.content}>
          {molds.isError ? (
            <>
              <Text style={s.info}>Couldn&apos;t load the mold. Check your connection.</Text>
              <Button mode="outlined" onPress={() => { void molds.refetch(); }} style={s.start}>Retry</Button>
            </>
          ) : <Text style={s.info}>{molds.data ? 'This mold no longer exists.' : 'Loading mold…'}</Text>}
        </View>
      </View>
    );
  }

  const ready = (!editing || loadedFor === id) && molds.data !== undefined;
  const readOnly = !canEdit;
  const server = (place: MoldField) => (serverError?.place === place ? serverError.message : null);
  const clearServer = (place: MoldField) => { if (serverError?.place === place || serverError?.place === 'form') setServerError(null); };
  // FR-SET-001: turning an attached mold off is refused here first, in the database's words.
  const blocked = mold && mold.isActive && !active ? deactivateBlocked(mold) : null;
  const local: Record<Exclude<MoldField, 'form'>, string | null> = {
    code: codeError(code, molds.data ?? [], id ?? null),
    width: mmError(width, 'the width', false),
    length: lengthError(width, length),
    strip: mmError(strip, 'the strip width', true),
    active: blocked,
  };
  const errors = Object.fromEntries(ORDER.map((field) => [field, (tried ? local[field] : null) ?? server(field)])) as typeof local;
  const firstProblem = ORDER.find((field) => errors[field]) ?? null;
  const sizesOk = !local.width && !local.length && !local.strip && code.trim() !== '';
  const preview = sizesOk
    ? moldPreview({ code, widthMm: width.trim() || null, lengthMm: length.trim() || null, stripWidthMm: strip.trim() })
    : null;

  const onSave = () => {
    setTried(true);
    setServerError(null);
    if (ORDER.some((field) => local[field]) || save.isPending || !ready) return;
    const saved = code.trim();
    save.mutate({
      id: id ?? null, code: saved, widthMm: width.trim() || null, lengthMm: length.trim() || null, stripWidthMm: strip.trim(), isActive: active,
    }, {
      onSuccess: (moldId) => router.navigate({
        pathname: '/molds', params: { highlight: moldId, notice: editing ? `${saved} saved.` : addedNotice(saved) },
      }),
      onError: (error) => {
        const message = errorText(error);
        if (!message) { setServerError({ place: 'form', message: SAVE_CONNECTION_ERROR }); return; }
        const place = moldErrorPlace(message);
        setServerError({ place, message: message === 'This code already exists.' ? `“${saved}” is already a mold.` : message });
      },
    });
  };

  const title = !editing ? 'Add mold' : readOnly ? (mold?.code ?? 'Mold') : `Edit ${mold?.code ?? 'mold'}`;
  const disabled = !ready || readOnly;

  return (
    <View style={f.screen}>
      {header(title)}
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Field label="Code" value={code} maxLength={20} error={errors.code} hint="As on the floor, e.g. RT-4060." disabled={disabled}
            autoCapitalize="characters" onChange={(next) => { setCode(next); clearServer('code'); }} />
          <View style={s.pair}>
            <View style={s.half}>
              <Field label="Width (mm)" value={width} maxLength={10} error={errors.width} disabled={disabled} decimal
                onChange={(next) => { setWidth(next); clearServer('width'); clearServer('length'); }} />
            </View>
            <View style={s.half}>
              <Field label="Length (mm)" value={length} maxLength={10} error={errors.length} disabled={disabled} decimal
                onChange={(next) => { setLength(next); clearServer('length'); }} />
            </View>
          </View>
          <Text style={s.hint}>Optional. Round: width only (Ø).</Text>
          <Field label="Strip width (mm)" value={strip} maxLength={10} error={errors.strip} hint="The only strip width this mold takes."
            disabled={disabled} decimal onChange={(next) => { setStrip(next); clearServer('strip'); }} />
          <View>
            <View style={s.activeRow}>
              <Text style={s.activeLabel}>Active</Text>
              <Switch value={active} disabled={disabled} onValueChange={(next) => { setActive(next); clearServer('active'); }}
                accessibilityLabel="Active" />
            </View>
            {errors.active ? <HelperText type="error" visible style={s.noPad}>{errors.active}</HelperText> : null}
          </View>
          {preview ? (
            <View style={s.preview}>
              <Text style={s.previewLabel}>Preview</Text>
              <Text style={s.previewText}>{preview}</Text>
            </View>
          ) : null}
          {mold ? <Text style={s.info}>{moldUseLine(mold)}</Text> : null}
          {editing ? <Text style={s.info}>Processes already started keep the mold as it was; only new ones use a change.</Text> : null}
          {mold && canEdit ? (
            <DeleteSection kind="mold" id={mold.id} label={mold.code}
              onDeleted={(notice) => router.navigate({ pathname: '/molds', params: { notice } })} />
          ) : null}
        </ScrollView>
        {readOnly ? null
          : <SaveFooter label={saveLabel(code, firstProblem)} busy={save.isPending} onPress={onSave} error={server('form')} />}
      </KeyboardAvoidingView>
    </View>
  );
}

function Field({ label, value, onChange, error, hint, maxLength, disabled, decimal, autoCapitalize }: {
  label: string; value: string; onChange: (text: string) => void; error: string | null; hint?: string; maxLength: number;
  disabled?: boolean; decimal?: boolean; autoCapitalize?: 'none' | 'characters';
}) {
  return (
    <View>
      <TextInput mode="outlined" label={label} value={value} maxLength={maxLength} disabled={disabled} error={Boolean(error)}
        keyboardType={decimal ? 'decimal-pad' : 'default'} autoCapitalize={autoCapitalize ?? 'none'} autoCorrect={false}
        onChangeText={onChange} />
      {error || hint ? <HelperText type={error ? 'error' : 'info'} visible>{error ?? hint}</HelperText> : null}
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  hint: { color: c.muted, fontSize: 12, marginTop: -6, paddingHorizontal: 12 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  activeRow: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1,
    flexDirection: 'row', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 14 },
  activeLabel: { color: c.fg, fontSize: 15, fontWeight: '600' },
  noPad: { paddingHorizontal: 4 },
  preview: { backgroundColor: c.newBg, borderRadius: 10, gap: 2, padding: 12 },
  previewLabel: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  previewText: { color: c.onTonal, fontSize: 15, fontWeight: '600' },
});
