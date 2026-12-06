import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Dialog, HelperText, Portal, SegmentedButtons, Switch, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { accessColors as c, SaveFooter } from '@/src/features/access/ui';
import { gaugeRange, gaugeTitle, sortGauges } from '@/src/features/gauges/gauges-logic';
import { useGauges } from '@/src/features/gauges/hooks';
import { useMolds } from '@/src/features/molds/hooks';
import { moldLabel, sortMolds } from '@/src/features/molds/molds-logic';
import { formatLongDate, fromIsoDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { usePrices, useSavePrice } from '@/src/features/sales/hooks';
import {
  otherRate, paiseText, priceErrorPlace, priceState, priceTitle, rateError, ratePerLength, savedPaise, type PriceField, type RateBasis,
} from '@/src/features/sales/sales-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

registerTranslation('en', en);
registerTranslation('zh', zh);

/**
 * Settings → Admin → Prices → Add price / a price (docs/41 FR-SAL-006, SAL-PRICE-EDIT): Pipe size (Molds), Gauge (that
 * size's gauges), the base rate Per ft or Per length (20 ft) with the other worked out, Starts from and Active. A saved
 * price keeps its size and gauge: a new rate or date saves a new price, which closes the active one from its date; the
 * Active switch alone changes the price itself. A replaced (Old) price is read-only. save_pipe_price checks it all again.
 */
export default function PriceEditRoute() {
  const formKey = useFreshFormKey();
  return <RequireAccess process="prices"><PriceEditScreen key={formKey} /></RequireAccess>;
}

const ORDER: Exclude<PriceField, 'form'>[] = ['mold', 'gauge', 'rate', 'date', 'active'];

function PriceEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const canEdit = useCan('prices.edit');
  const prices = usePrices();
  const molds = useMolds();
  const gauges = useGauges();
  const save = useSavePrice();

  const editing = Boolean(id);
  const price = id ? prices.data?.find((item) => item.id === id) : undefined;
  const [moldId, setMoldId] = useState<string | null>(null);
  const [gaugeId, setGaugeId] = useState<string | null>(null);
  const [basis, setBasis] = useState<RateBasis>('length');
  const [rate, setRate] = useState('');
  const [date, setDate] = useState(() => toIsoDate(new Date()));
  const [active, setActive] = useState(true);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ place: PriceField; message: string } | null>(null);
  const [picking, setPicking] = useState<'mold' | 'gauge' | null>(null);
  const [dateOpen, setDateOpen] = useState(false);

  useEffect(() => {
    if (!price || loadedFor === price.id) return;
    setMoldId(price.moldId);
    setGaugeId(price.gaugeId);
    setBasis('length');
    setRate(paiseText(savedPaise(price.ratePerLength)));
    setDate(price.effectiveFrom);
    setActive(price.isActive);
    setLoadedFor(price.id);
  }, [price, loadedFor]);

  const back = () => router.navigate('/prices');
  useBackTo(back);
  const header = (title: string) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (!editing && !canEdit) {
    return <View style={f.screen}>{header(t('prices.add'))}<View style={s.content}><Text style={s.info}>{t('prices.noAccessAdd')}</Text></View></View>;
  }
  if ((editing && !price) || molds.isError || gauges.isError) {
    return (
      <View style={f.screen}>
        {header(t('prices.title.one'))}
        <View style={s.content}>
          {prices.isError || molds.isError || gauges.isError ? (
            <>
              <Text style={s.info}>{t('prices.loadFailed')}</Text>
              <Button mode="outlined" style={s.start}
                onPress={() => { void prices.refetch(); void molds.refetch(); void gauges.refetch(); }}>{t('common.retry')}</Button>
            </>
          ) : <Text style={s.info}>{prices.data ? t('prices.gone') : t('prices.loading')}</Text>}
        </View>
      </View>
    );
  }

  const state = price ? priceState(price) : 'active';
  const ready = (!editing || loadedFor === id) && molds.data !== undefined && gauges.data !== undefined;
  // A replaced price is history: it never changes (FR-SAL-006).
  const readOnly = !canEdit || state === 'old';
  const disabled = !ready || readOnly;
  const mold = molds.data?.find((item) => item.id === moldId);
  const gauge = gauges.data?.find((item) => item.id === gaugeId);
  const moldChoices = sortMolds((molds.data ?? []).filter((item) => item.isActive));
  const gaugeChoices = sortGauges((gauges.data ?? []).filter((item) => item.isActive && item.moldId === moldId));
  const server = (place: PriceField) => (serverError?.place === place ? serverError.message : null);
  const clearServer = (...places: PriceField[]) => {
    if (serverError && (places.includes(serverError.place) || serverError.place === 'form')) setServerError(null);
  };
  const local: Record<Exclude<PriceField, 'form'>, string | null> = {
    mold: moldId ? null : t('prices.error.mold'),
    gauge: gaugeId ? null : t('prices.error.gauge'),
    rate: rateError(rate, t),
    date: null,
    active: null,
  };
  const errors = Object.fromEntries(ORDER.map((field) => [field, (tried ? local[field] : null) ?? server(field)])) as typeof local;
  const firstProblem = ORDER.find((field) => local[field]) ?? null;
  const other = otherRate(rate, basis);
  const sizeText = mold ? moldLabel(mold) : price ? moldLabel({ code: price.moldCode, widthMm: price.moldWidthMm, lengthMm: price.moldLengthMm }) : t('prices.pick.mold');
  const gaugeText = gauge ? `${gauge.name} · ${gaugeRange(gauge)}` : price ? price.gaugeName : t('prices.pick.gauge');

  const onSave = () => {
    setTried(true);
    setServerError(null);
    const perLength = ratePerLength(rate, basis);
    if (firstProblem || !perLength || !moldId || !gaugeId || save.isPending || !ready) return;
    save.mutate({ id: id ?? null, moldId, gaugeId, ratePerLength: perLength, effectiveFrom: date, isActive: active }, {
      onSuccess: (priceId) => router.navigate({
        pathname: '/prices',
        params: { highlight: priceId, notice: t('prices.saved', { name: mold && gauge ? gaugeTitle({ moldCode: mold.code, name: gauge.name }) : '' }) },
      }),
      onError: (error) => {
        const message = errorText(error);
        if (!message) { setServerError({ place: 'form', message: SAVE_CONNECTION_ERROR }); return; }
        setServerError({ place: priceErrorPlace(message), message });
      },
    });
  };

  const title = !editing ? t('prices.add') : readOnly ? (price ? priceTitle(price) : t('prices.title.one')) : t('prices.title.change');
  return (
    <View style={f.screen}>
      {header(title)}
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Select label={t('prices.label.mold')} value={sizeText} empty={!mold && !price} locked={editing} disabled={disabled}
            error={errors.mold} hint={editing ? t('prices.hint.kept') : undefined} onPress={() => setPicking('mold')} />
          <Select label={t('prices.label.gauge')} value={gaugeText} empty={!gauge && !price} locked={editing} disabled={disabled || !moldId}
            error={errors.gauge} onPress={() => setPicking('gauge')} />
          <Text style={s.section}>{t('prices.label.rate')}</Text>
          <SegmentedButtons value={basis} onValueChange={(value) => {
            // The typed number keeps its meaning: switching basis converts it, so nothing is lost.
            const next = value as RateBasis;
            if (next !== basis && other) setRate(other.replace(/,/g, ''));
            setBasis(next);
          }} buttons={[
            { value: 'ft', label: t('prices.basis.ft'), disabled },
            { value: 'length', label: t('prices.basis.length'), disabled },
          ]} />
          <View style={s.pair}>
            <View style={s.half}>
              <TextInput mode="outlined" label={t(basis === 'ft' ? 'prices.label.perFt' : 'prices.label.perLength')} value={rate}
                onChangeText={(next) => { setRate(next); clearServer('rate'); }} keyboardType="decimal-pad" maxLength={14}
                disabled={disabled} error={Boolean(errors.rate)} left={<TextInput.Affix text="Rs" />} />
            </View>
            <View style={[s.half, s.worked]}>
              <Text style={s.workedLabel}>{t(basis === 'ft' ? 'prices.label.perLength' : 'prices.label.perFt')}</Text>
              <Text style={s.workedValue}>{other ? `Rs ${other}` : '–'}</Text>
            </View>
          </View>
          <HelperText type={errors.rate ? 'error' : 'info'} visible>{errors.rate ?? t('prices.hint.rate')}</HelperText>
          <Select label={t('prices.label.from')} value={formatLongDate(date, language)} disabled={disabled} error={errors.date}
            hint={t('prices.hint.from')} icon="calendar" onPress={() => setDateOpen(true)} />
          <View>
            <View style={s.activeRow}>
              <Text style={s.activeLabel}>{t('settingsList.active')}</Text>
              <Switch value={active} disabled={disabled} onValueChange={(next) => { setActive(next); clearServer('active'); }}
                accessibilityLabel={t('settingsList.active')} />
            </View>
            {errors.active ? <HelperText type="error" visible>{errors.active}</HelperText> : null}
          </View>
          <Text style={s.info}>{t(state === 'old' ? 'prices.oldNote' : 'prices.keepNote')}</Text>
        </ScrollView>
        {readOnly ? null : (
          <SaveFooter label={firstProblem ? t(`prices.fix.${firstProblem}`) : t('prices.save')} busy={save.isPending} onPress={onSave}
            error={server('form')} />
        )}
      </KeyboardAvoidingView>

      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={fromIsoDate(date)}
        onDismiss={() => setDateOpen(false)}
        onConfirm={({ date: picked }) => { setDateOpen(false); if (picked) { setDate(toIsoDate(picked)); clearServer('date'); } }} />
      <Portal>
        <Dialog visible={picking !== null} onDismiss={() => setPicking(null)}>
          <Dialog.Title>{t(picking === 'gauge' ? 'prices.pick.gauge' : 'prices.pick.mold')}</Dialog.Title>
          <Dialog.ScrollArea style={s.pickArea}>
            <ScrollView>
              {(picking === 'gauge' ? gaugeChoices : moldChoices).length === 0
                ? <Text style={[s.info, s.pickEmpty]}>{t(picking === 'gauge' ? 'prices.pick.noGauges' : 'prices.pick.noMolds')}</Text> : null}
              {picking === 'mold' ? moldChoices.map((item) => (
                <PickRow key={item.id} title={moldLabel(item)} selected={item.id === moldId}
                  onPress={() => { if (item.id !== moldId) setGaugeId(null); setMoldId(item.id); setPicking(null); clearServer('mold', 'gauge'); }} />
              )) : null}
              {picking === 'gauge' ? gaugeChoices.map((item) => (
                <PickRow key={item.id} title={item.name} subtitle={gaugeRange(item)} selected={item.id === gaugeId}
                  onPress={() => { setGaugeId(item.id); setPicking(null); clearServer('gauge', 'active'); }} />
              )) : null}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions><Button onPress={() => setPicking(null)}>{t('common.cancel')}</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

function Select({ label, value, empty, locked, disabled, error, hint, icon, onPress }: {
  label: string; value: string; empty?: boolean; locked?: boolean; disabled?: boolean; error: string | null; hint?: string;
  icon?: 'calendar'; onPress: () => void;
}) {
  return (
    <View>
      <Pressable disabled={disabled || locked} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}, ${value}`}
        style={({ pressed }) => [s.select, error ? s.selectError : null, pressed ? s.pressed : null]}>
        <View style={s.selectMain}>
          <Text style={s.selectLabel}>{label}</Text>
          <Text style={[s.selectValue, empty ? s.placeholder : null]}>{value}</Text>
        </View>
        <MaterialCommunityIcons name={locked ? 'lock-outline' : icon ?? 'menu-down'} size={locked || icon ? 18 : 24} color={c.outline} />
      </Pressable>
      {error || hint ? <HelperText type={error ? 'error' : 'info'} visible>{error ?? hint}</HelperText> : null}
    </View>
  );
}

function PickRow({ title, subtitle, selected, onPress }: { title: string; subtitle?: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} onPress={onPress}
      style={({ pressed }) => [s.pickRow, pressed ? s.pressed : null]}>
      <MaterialCommunityIcons size={22} name={selected ? 'radiobox-marked' : 'radiobox-blank'} color={selected ? c.primary : c.outline} />
      <View style={s.pickMain}>
        <Text style={s.pickName}>{title}</Text>
        {subtitle ? <Text style={s.pickSub}>{subtitle}</Text> : null}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  section: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, marginTop: 4, paddingHorizontal: 4, textTransform: 'uppercase' },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  worked: { backgroundColor: c.newBg, borderRadius: 4, justifyContent: 'center', marginTop: 6, paddingHorizontal: 14 },
  workedLabel: { color: c.muted, fontSize: 12 },
  workedValue: { color: c.fg, fontSize: 16, fontVariant: ['tabular-nums'] },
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
  pickArea: { maxHeight: 380, paddingHorizontal: 0 },
  pickEmpty: { padding: 20 },
  pickRow: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 20, paddingVertical: 8 },
  pickMain: { flex: 1, gap: 2 },
  pickName: { color: c.fg, fontSize: 15, fontWeight: '600' },
  pickSub: { color: c.muted, fontSize: 13 },
});
