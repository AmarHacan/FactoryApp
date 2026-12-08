import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Chip, Dialog, HelperText, Portal, Searchbar, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { SCREEN_PROCESSES } from '@/src/features/access/screens';
import { accessColors as c } from '@/src/features/access/ui';
import { formatLongDate, fromIsoDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { useCeoEditOrder, useOrder, useOrderOptions, useSaveOrder, useSubmitOrder } from '@/src/features/sales/hooks';
import {
  groupInt, kgText, lineErrors, lineGrams, lineStock, orderErrorPlace, orderTotals, parsePct, pctError, pipesValue, ratePaise, rupees,
  sizeKey, sizeTitle, type DraftLine, type LinePct, type PriceMode,
} from '@/src/features/sales/order-logic';
import { PctDialog, SelectBox, SizePicker } from '@/src/features/sales/order-ui';
import { groupRupees, perFtPaise, toPaise } from '@/src/features/sales/sales-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

registerTranslation('en', en);
registerTranslation('zh', zh);

/**
 * New order / Edit order (docs/41 FR-SAL-011 to 013, 017, 018; SAL-ORDER, SAL-ORDER-SIZE, SAL-SUBMIT-PCT): customer,
 * Required date, Reference; lines of size × gauge and pipes (the size picker shows free pipes from Pipe making
 * inventory); No tax / Tax; Save draft or Submit to CEO, which asks the one % in a pop-up. With mode=ceo the CEO edits a
 * pending order's lines, % and tax (the history keeps it). save_order, submit_order and ceo_edit_order check it all again.
 */
export default function OrderEditRoute() {
  const formKey = useFreshFormKey();
  return <RequireAccess anyOf={SCREEN_PROCESSES.ORDER_SCREEN}><OrderEditScreen key={formKey} /></RequireAccess>;
}

let lineSeq = 0;
const newLine = (): DraftLine => ({ key: `line-${(lineSeq += 1)}`, moldId: null, gaugeId: null, pipes: '' });
const inDays = (days: number) => { const date = new Date(); date.setDate(date.getDate() + days); return toIsoDate(date); };

function OrderEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { can } = useAccess();
  const { id, mode } = useLocalSearchParams<{ id?: string; mode?: string }>();
  const ceo = mode === 'ceo';
  const options = useOrderOptions();
  const order = useOrder(id ?? '');
  const save = useSaveOrder();
  const submit = useSubmitOrder();
  const ceoEdit = useCeoEditOrder();

  const [customerId, setCustomerId] = useState<string | null>(null);
  const [requiredOn, setRequiredOn] = useState(() => inDays(7));
  const [reference, setReference] = useState('');
  const [withTax, setWithTax] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>(() => [newLine()]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  // A new order saved by Submit keeps its number if the submit is then refused, so trying again never adds a second order.
  const [savedId, setSavedId] = useState<string | null>(null);
  const [pctText, setPctText] = useState('0');
  // Per size (FR-SAL-032): a % per size, by mold:gauge, while the mode is 'line'.
  const [priceMode, setPriceMode] = useState<PriceMode>('order');
  const [linePcts, setLinePcts] = useState<Record<string, string>>({});
  const [pctOpen, setPctOpen] = useState(false);
  const [picking, setPicking] = useState<'customer' | string | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ place: ReturnType<typeof orderErrorPlace>; message: string } | null>(null);

  const existing = order.data ?? null;
  useEffect(() => {
    if (!existing || loadedFor === existing.id) return;
    setCustomerId(existing.customerId);
    setRequiredOn(existing.requiredOn);
    setReference(existing.reference ?? '');
    setWithTax(existing.withTax);
    setLines(existing.lines.map((line) => ({ ...newLine(), moldId: line.moldId, gaugeId: line.gaugeId, pipes: String(line.pipes) })));
    setPctText(String(existing.pricePct ?? 0));
    setPriceMode(existing.priceMode);
    setLinePcts(existing.priceMode === 'line'
      ? Object.fromEntries(existing.lines.map((line) => [sizeKey(line), String(line.pricePct ?? 0)])) : {});
    setLoadedFor(existing.id);
  }, [existing, loadedFor]);

  const sizes = useMemo(() => new Map((options.data?.sizes ?? []).map((size) => [sizeKey(size), size])), [options.data]);
  const sizeOf = (line: DraftLine) => (line.moldId && line.gaugeId ? sizes.get(`${line.moldId}:${line.gaugeId}`) ?? null : null);

  const backTo = () => (id ? router.navigate({ pathname: '/sales-order', params: { id } }) : router.navigate({ pathname: '/sales', params: { tab: 'orders' } }));
  useBackTo(backTo);
  const header = (title: string) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={backTo} />
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );
  const title = ceo ? t('orders.edit.ceoTitle', { code: existing?.code ?? '' }) : existing ? t('orders.edit.title', { code: existing.code }) : t('orders.new');

  const allowed = ceo ? can('approvals.decide') : can('sales_orders.edit');
  const editable = !id || (existing !== null && (ceo ? existing.status === 'pending' : existing.status === 'draft' || existing.status === 'sent_back'));
  if (!allowed || (id && existing && !editable) || (id && order.data === null) || options.isError || order.isError) {
    const text = !allowed ? t('orders.edit.noAccess') : options.isError || order.isError ? t('orders.loadFailed')
      : order.data === null ? t('orders.gone') : t('orders.edit.locked');
    return (
      <View style={f.screen}>
        {header(title)}
        <View style={s.content}>
          <Text style={s.info}>{text}</Text>
          {options.isError || order.isError ? (
            <Button mode="outlined" style={s.start} onPress={() => { void options.refetch(); void order.refetch(); }}>{t('common.retry')}</Button>
          ) : null}
        </View>
      </View>
    );
  }
  if (!options.data || (id && loadedFor !== id)) {
    return <View style={f.screen}>{header(title)}<View style={s.content}><Text style={s.info}>{t('orders.loading')}</Text></View></View>;
  }

  const customers = options.data.customers;
  const customer = customers.find((item) => item.id === customerId) ?? null;
  const customerText = customer ? `${customer.name} · ${customer.city}` : existing && existing.customerId === customerId
    ? `${existing.customerName} · ${existing.customerCity}` : t('orders.pick.customer');
  const problems = lineErrors(lines);
  const local = {
    customer: customerId ? null : t('orders.error.customer'),
    lines: problems.some(Boolean) ? t('orders.error.lines') : null,
  };
  const server = (place: ReturnType<typeof orderErrorPlace>) => (serverError?.place === place ? serverError.message : null);
  const firstProblem = local.customer ? 'customer' : local.lines ? 'lines' : null;
  const pctProblem = pctError(pctText, t);
  // Per size only once the database prices it (PROP-042); a line keeps its own % or starts at the box value.
  const lineMode = options.data.perSize && priceMode === 'line';
  const linePctText = (line: DraftLine) => (line.moldId && line.gaugeId ? linePcts[`${line.moldId}:${line.gaugeId}`] : undefined) ?? pctText;
  const linePct = (line: DraftLine) => (lineMode && !pctError(linePctText(line), t) ? parsePct(linePctText(line)) : undefined);
  const priced = lines.map((line) => ({ pipes: pipesValue(line.pipes) ?? 0, baseRatePerLength: sizeOf(line)?.baseRatePerLength ?? null,
    avgKgPerPipe: sizeOf(line)?.avgKgPerPipe ?? null, pct: linePct(line) }));
  const totals = orderTotals(priced, pctProblem ? 0 : parsePct(pctText), withTax, options.data.taxRatePct);
  const busy = save.isPending || submit.isPending || ceoEdit.isPending;
  const input = () => ({ id: id ?? savedId, customerId: customerId ?? '', requiredOn, reference, withTax, lines });
  const setLine = (key: string, change: Partial<DraftLine>) => {
    setLines((all) => all.map((line) => (line.key === key ? { ...line, ...change } : line)));
    if (serverError?.place === 'lines' || serverError?.place === 'form') setServerError(null);
  };
  const fail = (error: unknown) => {
    const message = errorText(error);
    const next = message ? { place: orderErrorPlace(message), message } : { place: 'form' as const, message: SAVE_CONNECTION_ERROR };
    setServerError(next);
    return next.place;
  };

  const onSaveDraft = () => {
    setTried(true);
    setServerError(null);
    if (firstProblem || busy) return;
    save.mutate(input(), {
      onSuccess: (saved) => router.navigate({ pathname: '/sales-order', params: { id: saved.id, notice: t('orders.savedDraft', { code: saved.code }) } }),
      onError: fail,
    });
  };
  const onAskPct = () => {
    setTried(true);
    setServerError(null);
    if (firstProblem || busy) return;
    setPctOpen(true);
  };
  const onConfirmPct = async () => {
    if (busy || (lineMode ? lines.some((line) => pctError(linePctText(line), t)) : pctProblem)) return;
    // Per size: the database ignores the order % and prices each line at its own.
    const pct = pctProblem ? 0 : parsePct(pctText);
    const perLine: LinePct[] | null = lineMode
      ? lines.flatMap((line) => (line.moldId && line.gaugeId ? [{ moldId: line.moldId, gaugeId: line.gaugeId, pct: parsePct(linePctText(line)) }] : []))
      : null;
    try {
      if (ceo && id) {
        await ceoEdit.mutateAsync({ id, lines, pct, withTax, linePcts: perLine });
        router.navigate({ pathname: '/sales-order', params: { id, notice: t('orders.ceoSaved', { code: existing?.code ?? '' }) } });
        return;
      }
      const saved = await save.mutateAsync(input());
      setSavedId(saved.id);
      await submit.mutateAsync({ id: saved.id, pct, linePcts: perLine });
      router.navigate({ pathname: '/sales', params: { tab: 'orders', highlight: saved.id, notice: t('orders.submitted', { code: saved.code }) } });
    } catch (error) {
      if (fail(error) !== 'pct') setPctOpen(false);
    }
  };

  const pickedSize = typeof picking === 'string' && picking !== 'customer' ? lines.find((line) => line.key === picking) ?? null : null;
  const shownCustomers = customers.filter((item) => !customerSearch.trim()
    || `${item.name} ${item.city} ${item.code}`.toLowerCase().includes(customerSearch.trim().toLowerCase()));
  const pipesTotal = priced.reduce((n, line) => n + line.pipes, 0);
  const heading = t('orders.pct.heading', {
    customer: customer?.name ?? existing?.customerName ?? '', sizes: t(lines.length === 1 ? 'orders.sizes.one' : 'orders.sizes.other', { n: lines.length }),
    pipes: groupInt(pipesTotal), kg: kgText(totals.grams),
  });

  return (
    <View style={f.screen}>
      {header(title)}
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {existing?.status === 'sent_back' && existing.decisionReason ? (
            <View style={s.reason}><Text style={s.reasonText}>{t('orders.sentBackReason', { reason: existing.decisionReason })}</Text></View>
          ) : null}
          <SelectBox label={t('orders.label.customer')} value={customerText} empty={!customerId} disabled={ceo}
            error={(tried ? local.customer : null) ?? server('customer')} onPress={() => setPicking('customer')} />
          <View style={s.pair}>
            <View style={s.half}>
              <SelectBox label={t('orders.label.required')} value={formatLongDate(requiredOn, language)} icon="calendar" disabled={ceo}
                error={server('date')} onPress={() => setDateOpen(true)} />
            </View>
            <View style={s.half}>
              <TextInput mode="outlined" label={t('orders.label.reference')} value={reference} onChangeText={setReference} maxLength={40}
                disabled={ceo} error={Boolean(server('reference'))} />
            </View>
          </View>

          {lines.map((line, index) => {
            const size = sizeOf(line);
            const pipes = pipesValue(line.pipes);
            const grams = pipes && size ? lineGrams(pipes, size.avgKgPerPipe) : null;
            const stock = pipes && size ? lineStock(pipes, size.free) : null;
            const base = size?.baseRatePerLength ? toPaise(size.baseRatePerLength) : null;
            const problem = tried ? problems[index] : null;
            return (
              <View key={line.key} style={s.lineCard}>
                <View style={s.lineHead}>
                  <Text style={s.lineTitle}>{t('orders.line', { n: index + 1 })}</Text>
                  {lines.length > 1 ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('orders.line.remove', { n: index + 1 })} hitSlop={10}
                      onPress={() => setLines((all) => all.filter((item) => item.key !== line.key))}>
                      <MaterialCommunityIcons name="close" size={20} color={c.muted} />
                    </Pressable>
                  ) : null}
                </View>
                <SelectBox label={t('orders.label.size')} value={size ? sizeTitle(size) : t('orders.pick.size')} empty={!size}
                  error={problem === 'size' ? t('orders.error.size') : problem === 'duplicate' ? t('orders.error.duplicate') : null}
                  onPress={() => setPicking(line.key)} />
                {size ? (
                  <Text style={[s.small, size.inStock <= 0 ? s.red : null]}>
                    {size.inStock <= 0 ? t('orders.line.notInStock') : t('orders.line.free', { n: groupInt(size.free) })}
                  </Text>
                ) : null}
                <TextInput mode="outlined" label={t('orders.label.pipes')} value={line.pipes} keyboardType="number-pad" maxLength={5}
                  onChangeText={(next) => setLine(line.key, { pipes: next.replace(/\D/g, '') })} error={problem === 'pipes'}
                  right={<TextInput.Affix text={t('orders.pipesUnit')} />} />
                {problem === 'pipes' ? <HelperText type="error" visible>{t('orders.error.pipes')}</HelperText> : null}
                {pipes && size ? (
                  <Text style={s.small}>{grams === null ? t('orders.kgUnknown') : t('orders.line.weight', { kg: kgText(grams) })}</Text>
                ) : null}
                {stock && stock.short > 0 && size && size.inStock > 0 ? (
                  <Text style={[s.small, s.red]}>{t('orders.line.short', { n: groupInt(stock.short) })}</Text>
                ) : null}
                {base !== null ? (
                  <Text style={s.small}>{t('orders.line.base', { length: groupRupees(base), ft: groupRupees(perFtPaise(base)),
                    amount: rupees(base * (pipes ?? 0)) })}</Text>
                ) : null}
              </View>
            );
          })}
          {server('lines') ? <HelperText type="error" visible>{server('lines')}</HelperText> : null}
          <Button mode="outlined" icon="plus" onPress={() => setLines((all) => [...all, newLine()])} style={s.start}>{t('orders.addLine')}</Button>

          <Text style={s.section}>{t('orders.label.tax')}</Text>
          <View style={s.chips}>
            <Chip selected={!withTax} showSelectedOverlay onPress={() => setWithTax(false)}>{t('orders.tax.none')}</Chip>
            <Chip selected={withTax} showSelectedOverlay onPress={() => setWithTax(true)}>{t('orders.tax.with', { pct: `${Number(options.data.taxRatePct)}%` })}</Chip>
          </View>
          <Text style={s.info}>{t(ceo ? 'orders.edit.ceoNote' : 'orders.edit.note')}</Text>
        </ScrollView>
        <View style={[s.footer, { paddingBottom: 12 + insets.bottom }]}>
          {server('form') ? <HelperText type="error" visible>{server('form')}</HelperText> : null}
          {tried && firstProblem ? <HelperText type="error" visible>{local[firstProblem]}</HelperText> : null}
          <View style={s.buttons}>
            {!ceo ? (
              <Button mode="outlined" onPress={onSaveDraft} loading={save.isPending && !pctOpen} disabled={busy} style={s.button} contentStyle={s.buttonContent}>
                {t('orders.saveDraft')}
              </Button>
            ) : null}
            {ceo || can('sales_orders.submit') ? (
              <Button mode="contained" onPress={onAskPct} disabled={busy} style={s.button} contentStyle={s.buttonContent}>
                {t(ceo ? 'orders.ceoSave' : 'orders.submit')}
              </Button>
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>

      <PctDialog visible={pctOpen} heading={heading} pctText={pctText} onPctText={(next) => { setPctText(next); if (serverError?.place === 'pct') setServerError(null); }}
        totals={totals} withTax={withTax} taxRatePct={options.data.taxRatePct} action={t(ceo ? 'orders.ceoSave' : 'orders.submit')} busy={busy}
        error={server('pct')} onCancel={() => setPctOpen(false)} onConfirm={() => { void onConfirmPct(); }}
        perSize={options.data.perSize ? {
          mode: priceMode,
          onMode: (next) => {
            // Per size starts every line at the value in the box; Same for all keeps the box value (asked first).
            if (next === 'line') {
              const start = pctProblem ? '0' : String(parsePct(pctText));
              setLinePcts(Object.fromEntries(lines.flatMap((line) => (line.moldId && line.gaugeId ? [[`${line.moldId}:${line.gaugeId}`, start]] : []))));
            }
            setPriceMode(next);
            if (serverError?.place === 'pct') setServerError(null);
          },
          lines: lines.flatMap((line) => {
            const size = sizeOf(line);
            if (!size) return [];
            const base = size.baseRatePerLength ? toPaise(size.baseRatePerLength) : null;
            const pct = linePct(line);
            const rate = base === null || pct === undefined ? null : ratePaise(base, pct);
            return [{ key: sizeKey(size), title: sizeTitle(size), pctText: linePctText(line), ratePaise: rate,
              amountPaise: rate === null ? null : rate * (pipesValue(line.pipes) ?? 0) }];
          }),
          onLinePct: (key, text) => { setLinePcts((all) => ({ ...all, [key]: text })); if (serverError?.place === 'pct') setServerError(null); },
        } : null} />
      <SizePicker visible={pickedSize !== null} sizes={options.data.sizes} selected={pickedSize?.moldId && pickedSize.gaugeId ? `${pickedSize.moldId}:${pickedSize.gaugeId}` : null}
        onClose={() => setPicking(null)}
        onPick={(size) => { if (pickedSize) setLine(pickedSize.key, { moldId: size.moldId, gaugeId: size.gaugeId }); setPicking(null); }} />
      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={fromIsoDate(requiredOn)} validRange={{ startDate: new Date(new Date().setHours(0, 0, 0, 0)) }}
        onDismiss={() => setDateOpen(false)}
        onConfirm={({ date }) => { setDateOpen(false); if (date) setRequiredOn(toIsoDate(date)); }} />
      <Portal>
        <Dialog visible={picking === 'customer'} onDismiss={() => setPicking(null)}>
          <Dialog.Title>{t('orders.pick.customer')}</Dialog.Title>
          <Dialog.Content><Searchbar placeholder={t('customers.search')} value={customerSearch} onChangeText={setCustomerSearch} /></Dialog.Content>
          <Dialog.ScrollArea style={s.pickArea}>
            <ScrollView keyboardShouldPersistTaps="handled">
              {shownCustomers.length === 0 ? <Text style={[s.info, s.pickEmpty]}>{t(customers.length === 0 ? 'orders.pick.noCustomers' : 'settingsList.noMatch')}</Text> : null}
              {shownCustomers.map((item) => (
                <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ selected: item.id === customerId }}
                  onPress={() => { setCustomerId(item.id); setPicking(null); setCustomerSearch(''); if (serverError?.place === 'customer') setServerError(null); }}
                  style={({ pressed }) => [s.pickRow, pressed ? s.pressed : null]}>
                  <MaterialCommunityIcons size={22} name={item.id === customerId ? 'radiobox-marked' : 'radiobox-blank'} color={item.id === customerId ? c.primary : c.outline} />
                  <View style={s.pickMain}>
                    <Text style={s.pickName}>{item.name}</Text>
                    <Text style={s.small}>{item.code} · {item.city} · {item.phone}</Text>
                  </View>
                </Pressable>
              ))}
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
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  section: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, marginTop: 4, paddingHorizontal: 4, textTransform: 'uppercase' },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reason: { backgroundColor: c.errBg, borderRadius: 10, padding: 12 },
  reasonText: { color: c.err, fontSize: 14, fontWeight: '600' },
  lineCard: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 6, padding: 12 },
  lineHead: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  lineTitle: { color: c.fg, fontSize: 14, fontWeight: '700' },
  small: { color: c.muted, fontSize: 13, paddingHorizontal: 2 },
  red: { color: c.err, fontWeight: '600' },
  footer: { backgroundColor: c.surface, borderTopColor: c.line, borderTopWidth: 1, gap: 4, paddingHorizontal: 14, paddingTop: 10 },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { borderRadius: 13, flex: 1 },
  buttonContent: { minHeight: 52 },
  pickArea: { maxHeight: 380, paddingHorizontal: 0 },
  pickEmpty: { padding: 20 },
  pickRow: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 20, paddingVertical: 8 },
  pickMain: { flex: 1, gap: 2 },
  pickName: { color: c.fg, fontSize: 15, fontWeight: '600' },
  pressed: { backgroundColor: c.newBg },
});
