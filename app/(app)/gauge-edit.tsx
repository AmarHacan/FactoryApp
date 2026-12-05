import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Dialog, HelperText, Portal, Switch, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { accessColors as c, SaveFooter } from '@/src/features/access/ui';
import {
  addedNotice, deactivateBlocked, decimals, gaugeErrorPlace, gaugePreview, gaugeTitle, gaugeUseLine, nameError, overlapError, rangeErrors,
  saveLabel, toleranceErrors, type GaugeField,
} from '@/src/features/gauges/gauges-logic';
import { useGauges, useSaveGauge } from '@/src/features/gauges/hooks';
import { useMolds } from '@/src/features/molds/hooks';
import { mm, moldLabel, sortMolds } from '@/src/features/molds/molds-logic';
import { DeleteSection } from '@/src/features/settings-delete/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Settings → Gauges → Add gauge / a gauge (docs/37 FR-PIP-034, FR-SET-002, 004): one screen for add and edit. Mold
 * first (active molds); a saved gauge keeps its mold. Without Add / edit gauges the gauge is shown read-only
 * (SET-GAUGE-VIEW). save_pipe_gauge checks every rule again.
 */
export default function GaugeEditRoute() {
  // A fresh form each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAccess process="gauges"><GaugeEditScreen key={formKey} /></RequireAccess>;
}

const ORDER: Exclude<GaugeField, 'form'>[] = ['mold', 'name', 'lower', 'upper', 'std', 'min', 'max', 'active'];
const kgText = (value: string | null) => (value ? decimals(value) : '');

function GaugeEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const canEdit = useCan('gauges.edit');
  const gauges = useGauges();
  const molds = useMolds();
  const save = useSaveGauge();

  const editing = Boolean(id);
  const gauge = id ? gauges.data?.find((item) => item.id === id) : undefined;

  const [moldId, setMoldId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [lower, setLower] = useState('');
  const [upper, setUpper] = useState('');
  const [std, setStd] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [active, setActive] = useState(true);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ place: GaugeField; message: string } | null>(null);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (!gauge || loadedFor === gauge.id) return;
    setMoldId(gauge.moldId);
    setName(gauge.name);
    setLower(decimals(gauge.fromMm));
    setUpper(decimals(gauge.toMm));
    setStd(kgText(gauge.stdKg));
    setMin(kgText(gauge.minKg));
    setMax(kgText(gauge.maxKg));
    setActive(gauge.isActive);
    setLoadedFor(gauge.id);
  }, [gauge, loadedFor]);

  const back = () => router.navigate('/gauges');
  useBackTo(back);
  const header = (title: string) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (!editing && !canEdit) {
    return <View style={f.screen}>{header(t('gauges.add'))}<View style={s.content}><Text style={s.info}>{t('gauges.noAccessAdd')}</Text></View></View>;
  }
  if ((editing && !gauge) || molds.isError) {
    return (
      <View style={f.screen}>
        {header(t('gauges.title.gauge'))}
        <View style={s.content}>
          {gauges.isError || molds.isError ? (
            <>
              <Text style={s.info}>{t('gauges.loadOneFailed')}</Text>
              <Button mode="outlined" onPress={() => { void gauges.refetch(); void molds.refetch(); }} style={s.start}>{t('common.retry')}</Button>
            </>
          ) : <Text style={s.info}>{gauges.data ? t('gauges.gone') : t('gauges.loadingOne')}</Text>}
        </View>
      </View>
    );
  }

  const ready = (!editing || loadedFor === id) && gauges.data !== undefined && molds.data !== undefined;
  const readOnly = !canEdit;
  const mold = molds.data?.find((item) => item.id === moldId);
  const choosable = sortMolds((molds.data ?? []).filter((item) => item.isActive));
  const server = (place: GaugeField) => (serverError?.place === place ? serverError.message : null);
  const clearServer = (...places: GaugeField[]) => {
    if (serverError && (places.includes(serverError.place) || serverError.place === 'form')) setServerError(null);
  };
  const range = rangeErrors(lower, upper, t);
  const tolerance = toleranceErrors(std, min, max, t);
  const overlap = !range.lower && !range.upper && moldId
    ? overlapError(gauges.data ?? [], { id: id ?? null, moldId, fromMm: lower.trim(), toMm: upper.trim(), isActive: active }, t) : null;
  const local: Record<Exclude<GaugeField, 'form'>, string | null> = {
    mold: moldId ? null : t('gauges.error.chooseMold'),
    name: nameError(name, gauges.data ?? [], moldId, id ?? null, t),
    lower: range.lower,
    upper: range.upper ?? overlap,
    std: tolerance.std,
    min: tolerance.min,
    max: tolerance.max,
    // FR-SET-002: turning a gauge on a machine off is refused here first, in the database's words.
    active: gauge && gauge.isActive && !active ? deactivateBlocked(gauge, t) : null,
  };
  const errors = Object.fromEntries(ORDER.map((field) => [field, (tried ? local[field] : null) ?? server(field)])) as typeof local;
  const firstProblem = ORDER.find((field) => errors[field]) ?? null;
  const previewOk = mold && name.trim() && !local.name && !range.lower && !range.upper && !tolerance.std && !tolerance.min && !tolerance.max;
  const preview = previewOk ? gaugePreview({
    moldCode: mold.code, name, fromMm: lower.trim(), toMm: upper.trim(),
    stdKg: std.trim() || null, minKg: min.trim() || null, maxKg: max.trim() || null,
  }, t) : null;

  const onSave = () => {
    setTried(true);
    setServerError(null);
    if (ORDER.some((field) => local[field]) || save.isPending || !ready || !moldId || !mold) return;
    const saved = name.trim();
    save.mutate({
      id: id ?? null, moldId, name: saved, fromMm: lower.trim(), toMm: upper.trim(),
      stdKg: std.trim() || null, minKg: min.trim() || null, maxKg: max.trim() || null, isActive: active,
    }, {
      onSuccess: (gaugeId) => router.navigate({
        pathname: '/gauges',
        params: { highlight: gaugeId, notice: editing ? t('settingsList.saved', { name: `${mold.code} · ${saved}` }) : addedNotice(mold.code, saved, t) },
      }),
      onError: (error) => {
        const message = errorText(error);
        if (!message) { setServerError({ place: 'form', message: SAVE_CONNECTION_ERROR }); return; }
        const place = gaugeErrorPlace(message);
        setServerError({ place, message: message === 'This name already exists.' ? t('gauges.error.taken', { name: saved, mold: mold.code }) : message });
      },
    });
  };

  const title = !editing ? t('gauges.add') : readOnly ? (gauge?.name ?? t('gauges.title.gauge'))
    : gauge ? t('molds.title.edit', { code: gauge.name }) : t('gauges.title.editFallback');
  const disabled = !ready || readOnly;
  // On edit the mold can't change (FR-SET-002); it may be inactive by now, so it comes from the gauge itself.
  const moldText = mold ? moldLabel(mold) : gauge ? gauge.moldCode : t('gauges.pick.title');

  return (
    <View style={f.screen}>
      {header(title)}
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View>
            <Pressable disabled={disabled || editing} onPress={() => setPicking(true)} accessibilityRole="button"
              accessibilityLabel={`${t('molds.title.mold')}, ${moldText}`}
              style={({ pressed }) => [s.select, errors.mold ? s.selectError : null, pressed ? s.pressed : null]}>
              <View style={s.selectMain}>
                <Text style={s.selectLabel}>{t('molds.title.mold')}</Text>
                <Text style={[s.selectValue, !mold && !gauge ? s.placeholder : null]}>{moldText}</Text>
              </View>
              {editing ? <MaterialCommunityIcons name="lock-outline" size={18} color={c.outline} />
                : <MaterialCommunityIcons name="menu-down" size={24} color={c.outline} />}
            </Pressable>
            <HelperText type={errors.mold ? 'error' : 'info'} visible>
              {errors.mold ?? (editing ? t('gauges.hint.moldKept') : t('gauges.hint.mold'))}
            </HelperText>
          </View>
          <Field label={t('gauges.label.name')} value={name} maxLength={10} error={errors.name} hint={t('gauges.hint.name')} disabled={disabled}
            onChange={(next) => { setName(next); clearServer('name'); }} />
          <View style={s.pair}>
            <View style={s.half}>
              <Field label={t('gauges.label.lower')} value={lower} maxLength={8} error={errors.lower} disabled={disabled} decimal
                onChange={(next) => { setLower(next); clearServer('lower', 'upper'); }} />
            </View>
            <View style={s.half}>
              <Field label={t('gauges.label.upper')} value={upper} maxLength={8} error={errors.upper} disabled={disabled} decimal
                onChange={(next) => { setUpper(next); clearServer('lower', 'upper'); }} />
            </View>
          </View>
          <Text style={s.section}>{t('gauges.section.std')}</Text>
          <Field label={t('gauges.label.std')} value={std} maxLength={12} error={errors.std} disabled={disabled} decimal
            onChange={(next) => { setStd(next); clearServer('std', 'min', 'max'); }} />
          <View style={s.pair}>
            <View style={s.half}>
              <Field label={t('gauges.label.min')} value={min} maxLength={12} error={errors.min} disabled={disabled} decimal
                onChange={(next) => { setMin(next); clearServer('min'); }} />
            </View>
            <View style={s.half}>
              <Field label={t('gauges.label.max')} value={max} maxLength={12} error={errors.max} disabled={disabled} decimal
                onChange={(next) => { setMax(next); clearServer('max'); }} />
            </View>
          </View>
          <View>
            <View style={s.activeRow}>
              <Text style={s.activeLabel}>{t('settingsList.active')}</Text>
              <Switch value={active} disabled={disabled} onValueChange={(next) => { setActive(next); clearServer('active', 'upper'); }}
                accessibilityLabel={t('settingsList.active')} />
            </View>
            {errors.active ? <HelperText type="error" visible style={s.noPad}>{errors.active}</HelperText> : null}
          </View>
          {preview ? (
            <View style={s.preview}>
              <Text style={s.previewLabel}>{t('settingsList.preview')}</Text>
              <Text style={s.previewText}>{preview}</Text>
            </View>
          ) : null}
          {gauge ? <Text style={s.info}>{gaugeUseLine(gauge, t)}</Text> : null}
          {editing ? <Text style={s.info}>{t('gauges.keepNote')}</Text> : null}
          {gauge && canEdit ? (
            <DeleteSection kind="gauge" id={gauge.id} label={gaugeTitle(gauge)}
              onDeleted={(notice) => router.navigate({ pathname: '/gauges', params: { notice } })} />
          ) : null}
        </ScrollView>
        {readOnly ? null
          : <SaveFooter label={saveLabel(name, Boolean(moldId), firstProblem, t)} busy={save.isPending} onPress={onSave} error={server('form')} />}
      </KeyboardAvoidingView>

      <Portal>
        <Dialog visible={picking} onDismiss={() => setPicking(false)}>
          <Dialog.Title>{t('gauges.pick.title')}</Dialog.Title>
          <Dialog.ScrollArea style={s.pickArea}>
            <ScrollView>
              {choosable.length === 0 ? <Text style={[s.info, s.pickEmpty]}>{t('gauges.pick.none')}</Text> : null}
              {choosable.map((item) => (
                <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ selected: item.id === moldId }}
                  onPress={() => { setMoldId(item.id); setPicking(false); clearServer('mold', 'name', 'upper'); }}
                  style={({ pressed }) => [s.pickRow, pressed ? s.pressed : null]}>
                  <MaterialCommunityIcons size={22} name={item.id === moldId ? 'radiobox-marked' : 'radiobox-blank'}
                    color={item.id === moldId ? c.primary : c.outline} />
                  <View style={s.pickMain}>
                    <Text style={s.pickName}>{moldLabel(item)}</Text>
                    <Text style={s.pickSub}>{t('molds.forStrips', { width: mm(item.stripWidthMm) })}</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions><Button onPress={() => setPicking(false)}>{t('common.cancel')}</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

function Field({ label, value, onChange, error, hint, maxLength, disabled, decimal }: {
  label: string; value: string; onChange: (text: string) => void; error: string | null; hint?: string; maxLength: number;
  disabled?: boolean; decimal?: boolean;
}) {
  return (
    <View>
      <TextInput mode="outlined" label={label} value={value} maxLength={maxLength} disabled={disabled} error={Boolean(error)}
        keyboardType={decimal ? 'decimal-pad' : 'default'} autoCapitalize={decimal ? 'none' : 'characters'} autoCorrect={false}
        onChangeText={onChange} />
      {error || hint ? <HelperText type={error ? 'error' : 'info'} visible>{error ?? hint}</HelperText> : null}
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  section: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, marginTop: 4, paddingHorizontal: 4, textTransform: 'uppercase' },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  select: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.outline, borderRadius: 4, borderWidth: 1,
    flexDirection: 'row', minHeight: 56, paddingHorizontal: 14 },
  selectError: { borderColor: c.err, borderWidth: 2 },
  selectMain: { flex: 1, gap: 2 },
  selectLabel: { color: c.muted, fontSize: 12 },
  selectValue: { color: c.fg, fontSize: 16 },
  placeholder: { color: c.muted },
  pressed: { backgroundColor: c.newBg },
  activeRow: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1,
    flexDirection: 'row', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 14 },
  activeLabel: { color: c.fg, fontSize: 15, fontWeight: '600' },
  noPad: { paddingHorizontal: 4 },
  preview: { backgroundColor: c.newBg, borderRadius: 10, gap: 2, padding: 12 },
  previewLabel: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  previewText: { color: c.onTonal, fontSize: 15, fontWeight: '600' },
  pickArea: { maxHeight: 380, paddingHorizontal: 0 },
  pickEmpty: { padding: 20 },
  pickRow: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 20, paddingVertical: 8 },
  pickMain: { flex: 1, gap: 2 },
  pickName: { color: c.fg, fontSize: 15, fontWeight: '600' },
  pickSub: { color: c.muted, fontSize: 13 },
});
