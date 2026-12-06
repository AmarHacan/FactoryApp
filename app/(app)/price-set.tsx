import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Dialog, HelperText, Portal, SegmentedButtons, Switch, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { accessColors as c, SaveFooter } from '@/src/features/access/ui';
import { formatLongDate, formatShortDate, fromIsoDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { usePriceGrid, useSavePriceSet } from '@/src/features/sales/hooks';
import {
  buildPriceGrid, cellKey, cellRate, kgRange, priceSetNotice, sameStripSizes, sizeLabel, startsBeforeCurrent, type GridCell, type GridUnit,
} from '@/src/features/sales/price-grid-logic';
import { PickRow, Select } from '@/src/features/sales/price-ui';
import {
  otherRate, paiseText, perFtPaise, priceErrorPlace, rateError, ratePerLength, savedPaise, type PriceField, type RateBasis,
} from '@/src/features/sales/sales-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

registerTranslation('en', en);
registerTranslation('zh', zh);

/**
 * Prices → Grid → a cell or + Add price (docs/41 FR-SAL-027, SAL-PRICE-SET). From a cell the size and gauge are fixed;
 * from the button they are picked first. Shows the gauge's weight per length and the current price; the base rate Per ft
 * or Per length (20 ft) with the other worked out; Starts from; and "Also for … (same strip)", on by default, which saves
 * the same price for the other active sizes on the same strip width with a gauge of the same name, in one save.
 * save_pipe_price_set checks it all again; a size with a later price is skipped and named in the toast.
 */
export default function PriceSetRoute() {
  const formKey = useFreshFormKey();
  return <RequireAccess process="prices"><PriceSetScreen key={formKey} /></RequireAccess>;
}

type SetField = Extract<PriceField, 'mold' | 'gauge' | 'rate' | 'date'>;
const ORDER: SetField[] = ['mold', 'gauge', 'rate', 'date'];

function PriceSetScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const params = useLocalSearchParams<{ moldId?: string; gaugeId?: string; unit?: string }>();
  const unit: GridUnit = params.unit === 'length' ? 'length' : 'ft';
  const canEdit = useCan('prices.edit');
  const query = usePriceGrid();
  const save = useSavePriceSet();
  const grid = useMemo(() => buildPriceGrid(query.data ?? []), [query.data]);

  const fromCell = Boolean(params.moldId && params.gaugeId);
  const [moldId, setMoldId] = useState<string | null>(params.moldId ?? null);
  const [gaugeId, setGaugeId] = useState<string | null>(params.gaugeId ?? null);
  const [basis, setBasis] = useState<RateBasis>(unit);
  const [rate, setRate] = useState('');
  const [date, setDate] = useState(() => toIsoDate(new Date()));
  const [sameStrip, setSameStrip] = useState(true);
  const [filledFor, setFilledFor] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ place: PriceField; message: string } | null>(null);
  const [picking, setPicking] = useState<'mold' | 'gauge' | null>(null);
  const [dateOpen, setDateOpen] = useState(false);

  const size = grid.sizes.find((item) => item.moldId === moldId);
  const key = cellKey(size, gaugeId);
  const cell = size && key ? size.cells[key] : undefined;
  const others = size && key ? sameStripSizes(grid, size.moldId, key) : [];

  // The rate starts as the current price in the grid's unit, so a small change is quick.
  useEffect(() => {
    if (!cell || filledFor === cell.gaugeId) return;
    setFilledFor(cell.gaugeId);
    if (!cell.ratePerLength) return;
    const paise = savedPaise(cell.ratePerLength);
    setRate(paiseText(basis === 'ft' ? perFtPaise(paise) : paise));
  }, [cell, filledFor, basis]);

  const back = () => router.navigate('/price-grid');
  useBackTo(back);
  const header = (title: string) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (!canEdit) {
    return <View style={f.screen}>{header(t('prices.add'))}<View style={s.content}><Text style={s.info}>{t('prices.noAccessAdd')}</Text></View></View>;
  }
  if (!query.data || (fromCell && !cell)) {
    return (
      <View style={f.screen}>
        {header(t('prices.add'))}
        <View style={s.content}>
          {query.isError ? (
            <>
              <Text style={s.info}>{t('prices.loadFailed')}</Text>
              <Button mode="outlined" style={s.start} onPress={() => { void query.refetch(); }}>{t('common.retry')}</Button>
            </>
          ) : <Text style={s.info}>{query.data ? t('priceSet.gone') : t('prices.loading')}</Text>}
        </View>
      </View>
    );
  }

  const columnName = (gaugeKey: string) => grid.columns.find((column) => column.key === gaugeKey)?.name ?? '';
  const gaugeChoices = size ? grid.columns.filter((column) => size.cells[column.key]).map((column) => size.cells[column.key]!) : [];
  const server = (place: PriceField) => (serverError?.place === place ? serverError.message : null);
  const clearServer = (...places: PriceField[]) => {
    if (serverError && (places.includes(serverError.place) || serverError.place === 'form')) setServerError(null);
  };
  const local: Record<SetField, string | null> = {
    mold: moldId ? null : t('prices.error.mold'),
    gauge: cell ? null : t('prices.error.gauge'),
    rate: rateError(rate, t),
    date: cell && startsBeforeCurrent(date, cell.effectiveFrom) && cell.effectiveFrom
      ? t('priceSet.error.later', { date: formatLongDate(cell.effectiveFrom, language) }) : null,
  };
  const errors = Object.fromEntries(ORDER.map((field) => [field, (tried ? local[field] : null) ?? server(field)])) as typeof local;
  // A later price blocks the save at once (FR-SAL-027), not only after a tap.
  if (!errors.date && local.date) errors.date = local.date;
  const firstProblem = ORDER.find((field) => local[field]) ?? null;
  const other = otherRate(rate, basis);
  const kg = cell ? kgRange(cell.stdWeightMinKg, cell.stdWeightMaxKg) : null;
  const name = size && cell ? `${size.moldCode} · ${cell.gaugeName.trim()}` : null;
  const disabled = save.isPending;
  const gaugeSubtitle = (item: GridCell) => {
    const range = kgRange(item.stdWeightMinKg, item.stdWeightMaxKg);
    const now = cellRate(item.ratePerLength, 'ft');
    return [range ? `${range} kg` : null, now ? t('prices.perFt', { rate: now }) : null].filter(Boolean).join(' · ') || undefined;
  };

  const onSave = () => {
    setTried(true);
    setServerError(null);
    const perLength = ratePerLength(rate, basis);
    if (firstProblem || !perLength || !moldId || !cell || save.isPending) return;
    save.mutate({ moldId, gaugeId: cell.gaugeId, ratePerLength: perLength, effectiveFrom: date, sameStrip: sameStrip && others.length > 0 }, {
      onSuccess: (result) => router.navigate({
        pathname: '/price-grid',
        params: { unit, notice: priceSetNotice(result, (iso) => formatShortDate(iso, language), t) },
      }),
      onError: (error) => {
        const message = errorText(error);
        if (!message) { setServerError({ place: 'form', message: SAVE_CONNECTION_ERROR }); return; }
        setServerError({ place: priceErrorPlace(message), message });
      },
    });
  };

  const title = name ? t(cell?.priceId ? 'priceSet.title.edit' : 'priceSet.title.add', { name }) : t('prices.add');
  return (
    <View style={f.screen}>
      {header(title)}
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {fromCell ? null : (
            <>
              <Select label={t('prices.label.mold')} value={size ? sizeLabel(size) : t('prices.pick.mold')} empty={!size} disabled={disabled}
                error={errors.mold} onPress={() => setPicking('mold')} />
              <Select label={t('prices.label.gauge')} value={cell ? cell.gaugeName : t('prices.pick.gauge')} empty={!cell}
                disabled={disabled || !size} error={errors.gauge} onPress={() => setPicking('gauge')} />
            </>
          )}
          {cell ? (
            <View style={s.card}>
              <Text style={s.cardLine}>{kg ? t('priceSet.weight', { range: kg }) : t('priceSet.noWeight')}</Text>
              <Text style={s.cardStrong}>
                {cell.ratePerLength && cell.effectiveFrom
                  ? t('priceSet.now', { rate: cellRate(cell.ratePerLength, 'ft') ?? '', date: formatShortDate(cell.effectiveFrom, language) })
                  : t('priceSet.noPrice')}
              </Text>
            </View>
          ) : null}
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
          {cell && key && others.length > 0 ? (
            <View>
              <View style={s.switchRow}>
                <Text style={s.switchLabel}>
                  {t('priceSet.sameStrip', { sizes: others.map((item) => item.moldCode).join(', '), gauge: columnName(key) })}
                </Text>
                <Switch value={sameStrip} disabled={disabled} onValueChange={setSameStrip}
                  accessibilityLabel={t('priceSet.sameStrip', { sizes: others.map((item) => item.moldCode).join(', '), gauge: columnName(key) })} />
              </View>
              <HelperText type="info" visible>{t('priceSet.sameStripHint')}</HelperText>
            </View>
          ) : null}
          <Text style={s.info}>{t('priceSet.note')}</Text>
        </ScrollView>
        <SaveFooter label={firstProblem ? t(`prices.fix.${firstProblem}`) : t('prices.save')} busy={save.isPending} onPress={onSave}
          error={server('form')} />
      </KeyboardAvoidingView>

      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={fromIsoDate(date)}
        onDismiss={() => setDateOpen(false)}
        onConfirm={({ date: picked }) => { setDateOpen(false); if (picked) { setDate(toIsoDate(picked)); clearServer('date'); } }} />
      <Portal>
        <Dialog visible={picking !== null} onDismiss={() => setPicking(null)}>
          <Dialog.Title>{t(picking === 'gauge' ? 'prices.pick.gauge' : 'prices.pick.mold')}</Dialog.Title>
          <Dialog.ScrollArea style={s.pickArea}>
            <ScrollView>
              {(picking === 'gauge' ? gaugeChoices : grid.sizes).length === 0
                ? <Text style={[s.info, s.pickEmpty]}>{t(picking === 'gauge' ? 'prices.pick.noGauges' : 'prices.pick.noMolds')}</Text> : null}
              {picking === 'mold' ? grid.sizes.map((item) => (
                <PickRow key={item.moldId} title={sizeLabel(item)} selected={item.moldId === moldId}
                  onPress={() => {
                    if (item.moldId !== moldId) { setGaugeId(null); setFilledFor(null); }
                    setMoldId(item.moldId); setPicking(null); clearServer('mold', 'gauge');
                  }} />
              )) : null}
              {picking === 'gauge' ? gaugeChoices.map((item) => (
                <PickRow key={item.gaugeId} title={item.gaugeName} subtitle={gaugeSubtitle(item)} selected={item.gaugeId === gaugeId}
                  onPress={() => { setGaugeId(item.gaugeId); setPicking(null); clearServer('gauge', 'date'); }} />
              )) : null}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions><Button onPress={() => setPicking(null)}>{t('common.cancel')}</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  section: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, marginTop: 4, paddingHorizontal: 4, textTransform: 'uppercase' },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1, gap: 4, padding: 14 },
  cardLine: { color: c.muted, fontSize: 14 },
  cardStrong: { color: c.fg, fontSize: 15, fontWeight: '600' },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  worked: { backgroundColor: c.newBg, borderRadius: 4, justifyContent: 'center', marginTop: 6, paddingHorizontal: 14 },
  workedLabel: { color: c.muted, fontSize: 12 },
  workedValue: { color: c.fg, fontSize: 16, fontVariant: ['tabular-nums'] },
  switchRow: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1, flexDirection: 'row',
    gap: 12, justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 14, paddingVertical: 8 },
  switchLabel: { color: c.fg, flex: 1, fontSize: 15, fontWeight: '600' },
  pickArea: { maxHeight: 380, paddingHorizontal: 0 },
  pickEmpty: { padding: 20 },
});
