import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Chip, Dialog, HelperText, Portal, Searchbar, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accessColors as c } from '@/src/features/access/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import {
  groupInt, kgText, lineGrams, lockIsOld, orderSummary, overallLabel, overallTenths, parsePct, pctError, pctLabel, perKgText, pipesText,
  rupees, savedRupees, sizeKey, sizeTitle, statusKey, stepPct, tenthsOf, toGrams, unknownText, type OrderRow, type OrderStatus,
  type OrderTotals, type PriceMode, type SizeOption,
} from './order-logic';

/**
 * Pieces shared by the Sales order screens (docs/41 FR-SAL-010 to FR-SAL-021; design rev 15 SAL-ORDERS, SAL-APPROVALS,
 * SAL-ORDER-SIZE, SAL-SUBMIT-PCT).
 */

const TONE: Record<OrderStatus, 'ok' | 'warn' | 'err' | 'muted' | 'info'> = {
  draft: 'muted', pending: 'warn', sent_back: 'err', rejected: 'err', approved: 'ok', partly: 'info', closed: 'muted',
  closed_short: 'muted', cancelled: 'muted',
};

export function StatusTag({ status }: { status: OrderStatus }) {
  const { t } = useText();
  const tone = TONE[status];
  return <Text style={[s.tag, s[`tag_${tone}`]]}>{t(statusKey(status))}</Text>;
}

/** Orders tab row (SAL-ORDERS): SO and customer, sizes · pipes · kg, a not-in-stock size in red, status and amount. */
export function OrderListRow({ order, last, highlight, onPress }: { order: OrderRow; last: boolean; highlight?: boolean; onPress: () => void }) {
  const { t } = useText();
  const approved = order.status === 'approved' || order.status === 'partly';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${order.code}, ${order.customerName}, ${t(statusKey(order.status))}`}
      style={({ pressed }) => [s.row, !last && s.rowLine, highlight ? s.highlight : null, pressed ? s.pressed : null]}>
      <View style={s.main}>
        <Text style={s.title} numberOfLines={1}>{order.code} · {order.customerName}</Text>
        <Text style={s.sub}>{orderSummary(order, t)}</Text>
        {order.shortSizes > 0 ? (
          <Text style={s.red}>{t(approved ? 'orders.shortSizes' : 'orders.notInStock', { n: order.shortSizes })}</Text>
        ) : null}
        {approved && order.lockedPipes > 0 ? <Text style={s.sub}>{t('orders.lockedPipes', { n: groupInt(order.lockedPipes) })}</Text> : null}
      </View>
      <View style={s.side}>
        <StatusTag status={order.status} />
        {order.total ? <Text style={s.amount}>{savedRupees(order.total)}</Text> : null}
      </View>
    </Pressable>
  );
}

/**
 * CEO Approvals row (SAL-APPROVALS): customer, salesperson and SO; pipes big, kg; the % big (a per-size order: its overall % with
 * "per size" under it, FR-SAL-032) and the average Rs/kg bold;
 * "1 size not in stock" in red. On Approved, locks older than 10 days show amber (FR-SAL-015).
 */
export function ApprovalRow({ order, last, now, onPress }: { order: OrderRow; last: boolean; now: Date; onPress: () => void }) {
  const { t } = useText();
  const old = lockIsOld(order, now);
  const approved = order.status !== 'pending';
  const grams = toGrams(order.totalKg);
  const kg = grams ? kgText(grams) : null;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${order.customerName}, ${order.code}`}
      style={({ pressed }) => [s.row, !last && s.rowLine, old ? s.amberRow : null, pressed ? s.pressed : null]}>
      <View style={s.main}>
        <Text style={s.title} numberOfLines={1}>{order.customerName}</Text>
        <Text style={s.sub}>{t('orders.salesBy', { name: order.salespersonName ?? '–', code: order.code })}</Text>
        <Text style={s.sub}>
          <Text style={s.big}>{pipesText(order.pipes, t)}</Text>
          {kg ? ` · ${kg}` : ''}{unknownText(order.kgUnknownLines, t)}
        </Text>
        {order.shortSizes > 0 ? (
          <Text style={s.red}>{t(approved ? 'orders.shortSizes' : 'orders.notInStock', { n: order.shortSizes })}</Text>
        ) : <Text style={s.sub}>{approved ? '' : t('orders.allInStock')}</Text>}
        {old ? <Text style={s.amber}>{t('orders.lockOld', { days: 10 })}</Text> : null}
      </View>
      <View style={s.side}>
        {order.priceMode === 'line' && tenthsOf(order.overallPct) !== null ? (
          <>
            <Text style={s.pct}>{overallLabel(tenthsOf(order.overallPct) ?? 0)}</Text>
            <Text style={s.sub}>{t('orders.perSize')}</Text>
          </>
        ) : order.pricePct !== null ? <Text style={s.pct}>{pctLabel(order.pricePct)}</Text> : null}
        <Text style={s.perKg}>{order.avgRatePerKg ? perKgText(Math.round(Number(order.avgRatePerKg) * 100), t) : '–'}</Text>
        <StatusTag status={order.status} />
      </View>
    </Pressable>
  );
}

/** A reason for Send back, Reject, Close short or Cancel (required unless `optional`). */
export function ReasonDialog({ visible, title, body, action, optional, busy, error, onCancel, onConfirm, danger }: {
  visible: boolean; title: string; body?: string; action: string; optional?: boolean; busy: boolean; error: string | null; danger?: boolean;
  onCancel: () => void; onConfirm: (reason: string) => void;
}) {
  const { t } = useText();
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const missing = !optional && !reason.trim();
  useEffect(() => { if (!visible) { setReason(''); setTried(false); } }, [visible]);
  const close = onCancel;
  return (
    <Portal>
      <Dialog visible={visible} onDismiss={close}>
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.Content style={s.dialogContent}>
          {body ? <Text style={s.sub}>{body}</Text> : null}
          <TextInput mode="outlined" label={t(optional ? 'orders.reason.optional' : 'orders.reason.label')} value={reason} onChangeText={setReason}
            maxLength={200} multiline error={tried && missing} />
          <HelperText type="error" visible={(tried && missing) || Boolean(error)}>{tried && missing ? t('orders.reason.enter') : error ?? ''}</HelperText>
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={close}>{t('common.cancel')}</Button>
          <Button onPress={() => { setTried(true); if (!missing) onConfirm(reason); }} loading={busy} disabled={busy}
            textColor={danger ? c.err : undefined}>{action}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

/** One line of the Per size list (SAL-SUBMIT-PCT-SIZE): the size, its typed %, and its rate and amount at that %. */
export interface PctLine { key: string; title: string; pctText: string; ratePaise: number | null; amountPaise: number | null }

/**
 * Submit pop-up (SAL-SUBMIT-PCT, FR-SAL-013, 032): chips Same for all (one % for the order, as before) and Per size (a % per
 * line, each −20 … +15 with − / +, its rate per length and amount). Base → total, tax (or No tax), the overall % (Per size)
 * and the average Rs/kg in bold. With many lines the list scrolls; the totals and buttons stay. Going back to Same for all
 * asks first; Cancel keeps the line values. `totals` is worked out by the caller for the %s shown. Without `perSize` (before
 * PROP-042) there are no chips.
 */
export function PctDialog({ visible, heading, pctText, onPctText, totals, withTax, taxRatePct, action, busy, error, onCancel, onConfirm, perSize }: {
  visible: boolean; heading: string; pctText: string; onPctText: (text: string) => void; totals: OrderTotals | null; withTax: boolean;
  taxRatePct: string; action: string; busy: boolean; error: string | null; onCancel: () => void; onConfirm: () => void;
  perSize?: { mode: PriceMode; onMode: (mode: PriceMode) => void; lines: PctLine[]; onLinePct: (key: string, text: string) => void } | null;
}) {
  const { t } = useText();
  const [askSame, setAskSame] = useState(false);
  useEffect(() => { if (!visible) setAskSame(false); }, [visible]);
  const lineMode = perSize?.mode === 'line';
  const pctProblem = pctError(pctText, t);
  const current = pctProblem ? 0 : parsePct(pctText);
  const lineProblems = lineMode ? perSize.lines.map((line) => pctError(line.pctText, t)) : [];
  const blocked = lineMode ? lineProblems.some(Boolean) : Boolean(pctProblem);
  const overall = totals ? overallTenths(totals.basePaise, totals.subtotalPaise) : null;
  const stepper = (value: string, onChange: (text: string) => void, problem: string | null, label?: string) => {
    const now = problem ? 0 : parsePct(value);
    return (
      <View style={s.pctRow}>
        <Button mode="outlined" compact onPress={() => onChange(String(stepPct(now, -1)))} accessibilityLabel={`${label ?? ''} ${t('orders.pct.down')}`.trim()}>−</Button>
        <TextInput mode="outlined" value={value} onChangeText={onChange} keyboardType="numbers-and-punctuation" maxLength={4}
          style={s.pctInput} error={Boolean(problem)} right={<TextInput.Affix text="%" />} accessibilityLabel={label} />
        <Button mode="outlined" compact onPress={() => onChange(String(stepPct(now, 1)))} accessibilityLabel={`${label ?? ''} ${t('orders.pct.up')}`.trim()}>+</Button>
      </View>
    );
  };
  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onCancel}>
        <Dialog.Title>{t('orders.pct.title')}</Dialog.Title>
        <Dialog.Content style={s.dialogContent}>
          <Text style={s.sub}>{heading}</Text>
          {perSize ? (
            <View style={s.chips}>
              <Chip selected={!lineMode} showSelectedOverlay onPress={() => { if (lineMode) setAskSame(true); }}>{t('orders.pct.same')}</Chip>
              <Chip selected={lineMode} showSelectedOverlay onPress={() => { if (!lineMode) perSize.onMode('line'); }}>{t('orders.pct.perSize')}</Chip>
            </View>
          ) : null}
          {lineMode ? null : (
            <>
              <Text style={s.label}>{t('orders.pct.label')}</Text>
              {stepper(pctText, onPctText, pctProblem)}
              <HelperText type="error" visible={Boolean(pctProblem)}>{pctProblem ?? ''}</HelperText>
            </>
          )}
        </Dialog.Content>
        {lineMode ? (
          <Dialog.ScrollArea style={s.lineArea}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.lineList}>
              {perSize.lines.map((line, index) => (
                <View key={line.key} style={s.pctLine}>
                  <Text style={[s.title, lineProblems[index] ? s.redText : null]}>{line.title}</Text>
                  {stepper(line.pctText, (text) => perSize.onLinePct(line.key, text), lineProblems[index] ?? null, line.title)}
                  {lineProblems[index] ? <Text style={s.red}>{lineProblems[index]}</Text>
                    : <Text style={s.sub}>{line.ratePaise === null || line.amountPaise === null ? '–'
                      : t('orders.pct.lineRate', { rate: rupees(line.ratePaise), amount: rupees(line.amountPaise) })}</Text>}
                </View>
              ))}
            </ScrollView>
          </Dialog.ScrollArea>
        ) : null}
        <Dialog.Content style={s.dialogContent}>
          {totals && !blocked ? (
            <View style={s.sums}>
              <Text style={s.sub}>{t('orders.pct.base', { base: rupees(totals.basePaise), total: rupees(totals.subtotalPaise) })}</Text>
              {lineMode && overall !== null ? <Text style={s.sub}>{t('orders.pct.overall', { pct: overallLabel(overall) })}</Text> : null}
              <Text style={s.sub}>{withTax ? t('orders.pct.tax', { pct: `${Number(taxRatePct)}%`, tax: rupees(totals.taxPaise), total: rupees(totals.totalPaise) })
                : t('orders.pct.noTax', { total: rupees(totals.totalPaise) })}</Text>
              <View style={s.band}>
                <Text style={s.bandLabel}>{t('orders.avgPerKg')}</Text>
                <Text style={s.bandValue}>{perKgText(totals.avgPerKgPaise, t)}{unknownText(totals.unknownLines, t)}</Text>
              </View>
            </View>
          ) : null}
          {error ? <HelperText type="error" visible>{error}</HelperText> : null}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onCancel}>{t('orders.pct.back')}</Button>
          <Button mode="contained" onPress={onConfirm} loading={busy} disabled={busy || blocked}>{action}</Button>
        </Dialog.Actions>
      </Dialog>
      <Dialog visible={askSame} onDismiss={() => setAskSame(false)}>
        <Dialog.Title>{t('orders.pct.useForAll', { pct: pctLabel(current) })}</Dialog.Title>
        <Dialog.Content><Text style={s.sub}>{t('orders.pct.useForAll.body')}</Text></Dialog.Content>
        <Dialog.Actions>
          <Button onPress={() => setAskSame(false)}>{t('common.cancel')}</Button>
          <Button onPress={() => { setAskSame(false); perSize?.onMode('order'); }}>{t('orders.pct.useForAll.action')}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

/**
 * Pick size (SAL-ORDER-SIZE, FR-SAL-012): In stock = sizes in Pipe making inventory with free pipes big and bold and the
 * free kg under; Not in stock = every other priced size, in red. A size without a price today or inactive can't be picked.
 */
export function SizePicker({ visible, sizes, selected, onPick, onClose }: {
  visible: boolean; sizes: readonly SizeOption[]; selected: string | null; onPick: (size: SizeOption) => void; onClose: () => void;
}) {
  const { t } = useText();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const shown = sizes.filter((size) => !query || sizeTitle(size).toLowerCase().includes(query));
  const inStock = shown.filter((size) => size.inStock > 0);
  const notInStock = shown.filter((size) => size.inStock <= 0);
  const row = (size: SizeOption, index: number, list: readonly SizeOption[]) => {
    const usable = size.active && size.baseRatePerLength !== null;
    const freeGrams = lineGrams(size.free, size.avgKgPerPipe);
    const sub = !size.active ? t('orders.size.inactive') : size.baseRatePerLength === null ? t('orders.size.noPrice')
      : size.inStock <= 0 ? t('orders.size.notInStock')
        : size.locked > 0 ? t('orders.size.locked', { inStock: groupInt(size.inStock), locked: groupInt(size.locked) }) : t('orders.size.allFree');
    return (
      <Pressable key={sizeKey(size)} disabled={!usable} onPress={() => { onPick(size); setSearch(''); }} accessibilityRole="radio"
        accessibilityState={{ selected: selected === sizeKey(size), disabled: !usable }}
        style={({ pressed }) => [s.row, index < list.length - 1 && s.rowLine, selected === sizeKey(size) ? s.highlight : null, pressed ? s.pressed : null]}>
        <View style={s.main}>
          <Text style={[s.title, !usable ? s.muted : size.inStock <= 0 ? s.redTitle : null]}>{sizeTitle(size)}</Text>
          <Text style={[s.sub, size.inStock <= 0 && usable ? s.redText : null]}>{sub}</Text>
        </View>
        {size.inStock > 0 ? (
          <View style={s.side}>
            <Text style={s.freeBig}>{pipesText(size.free, t)}</Text>
            <Text style={s.sub}>{freeGrams === null ? t('orders.kgUnknown') : t('orders.size.freeKg', { kg: kgText(freeGrams) })}</Text>
          </View>
        ) : null}
      </Pressable>
    );
  };
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[f.screen, { paddingBottom: insets.bottom }]}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.BackAction onPress={onClose} />
          <Appbar.Content title={t('orders.size.title')} titleStyle={f.title} />
        </Appbar.Header>
        <ScrollView contentContainerStyle={s.pickContent} keyboardShouldPersistTaps="handled">
          <Searchbar placeholder={t('orders.size.search')} value={search} onChangeText={setSearch} style={f.search} inputStyle={f.searchInput} />
          <Text style={s.section}>{t('orders.size.inStockHead')}</Text>
          <View style={s.card}>
            {inStock.length === 0 ? <Text style={[s.sub, s.pad]}>{t('orders.size.noneInStock')}</Text> : inStock.map(row)}
          </View>
          <Text style={[s.section, s.redText]}>{t('orders.size.notInStockHead')}</Text>
          <View style={s.card}>
            {notInStock.length === 0 ? <Text style={[s.sub, s.pad]}>{t('orders.size.noneOther')}</Text> : notInStock.map(row)}
          </View>
          <Text style={s.note}>{t('orders.size.note')}</Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

/** One labelled box that opens a picker (customer, required date, size). */
export function SelectBox({ label, value, empty, error, icon, disabled, onPress }: {
  label: string; value: string; empty?: boolean; error?: string | null; icon?: 'calendar' | 'lock-outline'; disabled?: boolean; onPress: () => void;
}) {
  return (
    <View>
      <Pressable disabled={disabled} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}, ${value}`}
        style={({ pressed }) => [s.select, error ? s.selectError : null, pressed ? s.pressed : null]}>
        <View style={s.main}>
          <Text style={s.label}>{label}</Text>
          <Text style={[s.selectValue, empty ? s.muted : null]}>{value}</Text>
        </View>
        <MaterialCommunityIcons name={disabled ? 'lock-outline' : icon ?? 'menu-down'} size={icon || disabled ? 18 : 24} color={c.outline} />
      </Pressable>
      {error ? <HelperText type="error" visible>{error}</HelperText> : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 60, paddingHorizontal: 14, paddingVertical: 10 },
  rowLine: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  pressed: { backgroundColor: c.newBg },
  highlight: { backgroundColor: c.newBg },
  amberRow: { backgroundColor: c.warnBg },
  main: { flex: 1, gap: 2 },
  side: { alignItems: 'flex-end', gap: 4 },
  title: { color: c.fg, fontSize: 15, fontWeight: '600' },
  redTitle: { color: c.err },
  sub: { color: c.muted, fontSize: 13 },
  muted: { color: c.muted },
  red: { color: c.err, fontSize: 13, fontWeight: '600' },
  redText: { color: c.err },
  amber: { color: c.warnFg, fontSize: 13, fontWeight: '600' },
  big: { color: c.fg, fontSize: 16, fontWeight: '700' },
  amount: { color: c.fg, fontSize: 14, fontVariant: ['tabular-nums'], fontWeight: '600' },
  pct: { color: c.fg, fontSize: 20, fontWeight: '700' },
  perKg: { color: c.fg, fontSize: 14, fontWeight: '700' },
  tag: { borderRadius: 6, fontSize: 11, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1 },
  tag_ok: { backgroundColor: c.okBg, color: c.ok },
  tag_warn: { backgroundColor: c.warnBg, color: c.warnFg },
  tag_err: { backgroundColor: c.errBg, color: c.err },
  tag_muted: { backgroundColor: c.soft, color: c.muted },
  tag_info: { backgroundColor: c.tonal, color: c.onTonal },
  dialogContent: { gap: 6 },
  label: { color: c.muted, fontSize: 12 },
  pctRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  pctInput: { flex: 1, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  lineArea: { maxHeight: 300, paddingHorizontal: 0 },
  lineList: { gap: 12, paddingHorizontal: 24, paddingVertical: 8 },
  pctLine: { gap: 4 },
  sums: { gap: 4 },
  band: { backgroundColor: c.newBg, borderRadius: 8, gap: 2, marginTop: 4, padding: 10 },
  bandLabel: { color: c.muted, fontSize: 12 },
  bandValue: { color: c.fg, fontSize: 18, fontWeight: '700' },
  pickContent: { gap: 10, padding: 14, paddingBottom: 32 },
  section: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, paddingHorizontal: 4, textTransform: 'uppercase' },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  pad: { padding: 14 },
  freeBig: { color: c.fg, fontSize: 18, fontWeight: '800' },
  note: { color: c.muted, fontSize: 13, lineHeight: 19, paddingHorizontal: 4 },
  select: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.outline, borderRadius: 4, borderWidth: 1,
    flexDirection: 'row', minHeight: 56, paddingHorizontal: 14 },
  selectError: { borderColor: c.err, borderWidth: 2 },
  selectValue: { color: c.fg, fontSize: 16 },
});
