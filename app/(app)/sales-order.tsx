import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Dialog, HelperText, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { SCREEN_PROCESSES } from '@/src/features/access/screens';
import { accessColors as c } from '@/src/features/access/ui';
import { useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { useOrderDispatches } from '@/src/features/dispatch/hooks';
import { money, orderInvoiced } from '@/src/features/accounts/accounts-logic';
import { formatDateTime, formatLongDate } from '@/src/features/receiving/services/receiving-format';
import { useApproveOrder, useDecideOrder, useOrder } from '@/src/features/sales/hooks';
import {
  groupInt, kgText, lineStock, lockIsOld, overallLabel, pctLabel, perKgText, pipesText, rupees, savedRupees, sizeTitle, tenthsOf, toGrams, unknownText,
  type HistoryEntry,
} from '@/src/features/sales/order-logic';
import { ReasonDialog, StatusTag } from '@/src/features/sales/order-ui';
import { toPaise } from '@/src/features/sales/sales-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import type { Translate, TextKey } from '@/src/i18n/text';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * One order (docs/41 FR-SAL-014 to 020; SAL-ORDER-DETAIL, SAL-APPROVE, SAL-REJECTED): customer, the % once, each size with
 * pipes, kg, rate and amount, totals and the average Rs/kg. By status and key: the CEO edits, sends back, rejects or
 * approves a pending order ("If approved" counts the pipes free now); sales edits and resubmits or cancels a draft or
 * sent-back order; the CEO or Admin closes an approved order short; Admin cancels a pending one; with Orders › Delete an
 * approved order with nothing dispatched is cancelled (DEL-ORDER, FR-DEL-008). The history lists every
 * step and every CEO change.
 */
export default function SalesOrderRoute() {
  return <RequireAccess anyOf={SCREEN_PROCESSES.ORDER_SCREEN}><SalesOrderScreen /></RequireAccess>;
}

type Action = 'send_back' | 'reject' | 'close_short' | 'cancel';

function SalesOrderScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { can, access } = useAccess();
  const params = useLocalSearchParams<{ id?: string; notice?: string }>();
  const id = params.id ?? '';
  const order = useOrder(id);
  // Its dispatches (FR-SAL-020, SAL-003): once approved; hidden until the Dispatch migration is applied.
  const shipped = useOrderDispatches(id, ['approved', 'partly', 'closed', 'closed_short'].includes(order.data?.status ?? ''));
  const approve = useApproveOrder();
  const decide = useDecideOrder();
  const [toast, setToast] = useState<string | null>(null);
  // Cancel an approved order with nothing dispatched (DEL-ORDER, FR-DEL-008): sales_orders.delete, a reason.
  const del = useInventoryDelete('sales_orders', setToast, order.data);
  const [action, setAction] = useState<Action | null>(null);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!params.notice) return;
    setToast(params.notice);
    router.setParams({ notice: undefined });
  }, [params.notice, router]);

  const back = () => router.navigate({ pathname: '/sales', params: { tab: can('sales_orders.list') ? 'orders' : 'approvals' } });
  useBackTo(back);
  const data = order.data ?? null;
  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={data?.code ?? t('orders.title.one')} titleStyle={f.title} />
      {data ? <View style={s.headTag}><StatusTag status={data.status} /></View> : null}
    </Appbar.Header>
  );
  if (!data) {
    return (
      <View style={f.screen}>
        {header}
        <View style={s.content}>
          <Text style={s.info}>{order.isError ? t('orders.loadFailed') : order.isLoading ? t('orders.loading') : t('orders.gone')}</Text>
          {order.isError ? <Button mode="outlined" style={s.start} onPress={() => { void order.refetch(); }}>{t('common.retry')}</Button> : null}
        </View>
      </View>
    );
  }

  const decider = can('approvals.decide');
  // A % per size (FR-SAL-032): "per size · overall" on top and each line's % after its rate.
  const perSize = data.priceMode === 'line';
  const overall = tenthsOf(data.overallPct);
  const pending = data.status === 'pending';
  const approved = data.status === 'approved' || data.status === 'partly';
  const salesCanEdit = can('sales_orders.edit') && (data.status === 'draft' || data.status === 'sent_back');
  const canCloseShort = approved && (decider || access.isAdmin);
  const canCancel = salesCanEdit || (pending && access.isAdmin);
  const effect = data.lines.reduce((sum, line) => {
    const stock = lineStock(line.pipes, line.freePipes);
    return { locks: sum.locks + stock.locks, short: sum.short + stock.short };
  }, { locks: 0, short: 0 });
  const totalPipes = data.lines.reduce((n, line) => n + line.pipes, 0);
  const grams = toGrams(data.totalKg) ?? data.lines.reduce((n, line) => n + (toGrams(line.weightKg) ?? 0), 0);
  const avgPaise = data.avgRatePerKg ? toPaise(data.avgRatePerKg) : null;
  const onRefresh = async () => { setRefreshing(true); try { await order.refetch(); } finally { setRefreshing(false); } };
  const fail = (failure: unknown) => setError(errorText(failure) || SAVE_CONNECTION_ERROR);

  const onDecide = (reason: string) => {
    if (!action) return;
    setError(null);
    decide.mutate({ action, id: data.id, reason }, {
      onSuccess: () => {
        setAction(null);
        const notice = t(`orders.done.${action}` as TextKey, { code: data.code });
        if (action === 'send_back' || action === 'reject') router.navigate({ pathname: '/sales', params: { tab: 'approvals', notice } });
        else setToast(notice);
      },
      onError: fail,
    });
  };
  const onApprove = () => {
    setError(null);
    approve.mutate(data.id, {
      onSuccess: (result) => {
        setApproving(false);
        router.navigate({ pathname: '/sales', params: { tab: 'approvals', highlight: data.id,
          notice: t('orders.done.approve', { code: data.code, locked: groupInt(result.locked), short: groupInt(result.short) }) } });
      },
      onError: fail,
    });
  };

  return (
    <View style={f.screen}>
      {header}
      <ScrollView contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <View style={s.card}>
          <Text style={s.title}>{[data.customerName, data.customerCity, data.reference].filter(Boolean).join(' · ')}</Text>
          <Text style={s.sub}>{t('orders.salesRequired', { name: data.salespersonName ?? '–', date: formatLongDate(data.requiredOn, language) })}</Text>
          {data.submittedAt ? <Text style={s.sub}>{t('orders.submittedAt', { at: formatDateTime(data.submittedAt, language) })}</Text> : null}
          {data.approvedAt ? <Text style={s.sub}>{t('orders.approvedAt', { at: formatDateTime(data.approvedAt, language) })}</Text> : null}
        </View>

        {(data.status === 'sent_back' || data.status === 'rejected') && data.decisionReason ? (
          <View style={s.reasonRed}>
            <Text style={s.reasonTitle}>{t(data.status === 'sent_back' ? 'orders.sentBackBy' : 'orders.rejectedBy')}</Text>
            <Text style={s.reasonText}>{data.decisionReason}</Text>
          </View>
        ) : null}
        {data.status === 'closed_short' && data.closeReason ? <Note text={t('orders.closedShortReason', { reason: data.closeReason })} /> : null}
        {data.status === 'cancelled' ? <Note text={data.cancelReason ? t('orders.cancelledReason', { reason: data.cancelReason }) : t('orders.cancelledNoReason')} /> : null}
        {approved && lockIsOld({ lockedPipes: data.lines.reduce((n, line) => n + line.lockedPipes, 0), lockSince: data.lockSince }, new Date())
          ? <View style={s.amberBox}><Text style={s.amberText}>{t('orders.lockOld', { days: 10 })}</Text></View> : null}

        {perSize && overall !== null ? (
          <View style={[s.card, s.pctCard]}>
            <Text style={s.sub}>{t('orders.pctPerSize')}</Text>
            <Text style={s.pctBig}>{overallLabel(overall)}</Text>
          </View>
        ) : data.pricePct !== null ? (
          <View style={[s.card, s.pctCard]}>
            <Text style={s.sub}>{t('orders.pctOnBase')}</Text>
            <Text style={s.pctBig}>{pctLabel(data.pricePct)}</Text>
          </View>
        ) : null}

        <View style={s.card}>
          {data.lines.map((line, index) => {
            const lineKg = toGrams(line.weightKg);
            const stock = lineStock(line.pipes, line.freePipes);
            const live = data.status === 'draft' || data.status === 'pending' || data.status === 'sent_back';
            return (
              <View key={line.id} style={[s.line, index < data.lines.length - 1 ? s.lineBorder : null]}>
                <View style={s.lineTop}>
                  <Text style={[s.lineTitle, live && stock.short > 0 && line.freePipes <= 0 ? s.red : null]}>{sizeTitle(line)}</Text>
                  {line.amount ? <Text style={s.amount}>{savedRupees(line.amount)}</Text> : null}
                </View>
                <Text style={s.sub}>
                  {pipesText(line.pipes, t)} · {lineKg === null ? t('orders.kgUnknown') : kgText(lineKg)}
                  {line.ratePerLength ? ` · ${t('orders.ratePerLength', { rate: savedRupees(line.ratePerLength) })}` : ''}
                  {perSize && line.ratePerLength && line.pricePct !== null ? ` · ${pctLabel(line.pricePct)}` : ''}
                </Text>
                {live && stock.short > 0 ? (
                  <Text style={s.redSmall}>{line.freePipes <= 0 ? t('orders.line.notInStock') : t('orders.line.short', { n: groupInt(stock.short) })}</Text>
                ) : null}
                {live && stock.short === 0 ? <Text style={s.sub}>{t('orders.line.free', { n: groupInt(line.freePipes) })}</Text> : null}
                {!live && (line.lockedPipes > 0 || line.shortLeft > 0 || line.sentPipes > 0) ? (
                  <Text style={s.sub}>{t('orders.line.locks', { locked: groupInt(line.lockedPipes), sent: groupInt(line.sentPipes), short: groupInt(line.shortLeft) })}</Text>
                ) : null}
                {!live && line.releasedPipes > 0 ? (
                  <Text style={s.amberSmall}>{[t('orders.line.released', { n: groupInt(line.releasedPipes) }), line.shortCancelledPipes > 0
                    ? t('orders.line.shortCancelled', { n: groupInt(line.shortCancelledPipes) }) : null].filter(Boolean).join(' · ')}</Text>
                ) : null}
              </View>
            );
          })}
        </View>

        <View style={s.card}>
          <Row label={t('orders.totalWeight')} value={`${pipesText(totalPipes, t)} · ${kgText(grams)}${unknownText(data.kgUnknownLines, t)}`} />
          {data.subtotal ? <Row label={t('orders.totalPrice')} value={savedRupees(data.subtotal)} /> : null}
          {data.subtotal ? <Row label={t('orders.label.tax')} value={data.withTax && data.taxRatePct
            ? t('orders.taxLine', { pct: `${Number(data.taxRatePct)}%`, tax: savedRupees(data.taxAmount) }) : t('orders.tax.none')} /> : null}
          {data.total ? <Row label={t('orders.total')} value={savedRupees(data.total)} bold /> : null}
          {data.subtotal ? (
            <View style={s.band}>
              <Text style={s.sub}>{t('orders.avgPerKg')}</Text>
              <Text style={s.bandValue}>{perKgText(avgPaise, t)}{unknownText(data.kgUnknownLines, t)}</Text>
            </View>
          ) : null}
        </View>

        {pending && decider ? (
          <View style={s.effect}>
            <Text style={s.effectTitle}>{t('orders.ifApproved')}</Text>
            <Text style={s.effectText}>{t('orders.ifApproved.locks', { n: groupInt(effect.locks) })}</Text>
            {effect.short > 0 ? <Text style={[s.effectText, s.red]}>{t('orders.ifApproved.short', { n: groupInt(effect.short) })}</Text> : null}
          </View>
        ) : null}

        {pending && decider ? (
          <View style={s.actions}>
            <View style={s.buttons}>
              <Button mode="outlined" style={s.button} onPress={() => router.push({ pathname: '/order-edit', params: { id: data.id, mode: 'ceo' } })}>
                {t('orders.action.edit')}
              </Button>
              <Button mode="outlined" style={s.button} onPress={() => { setError(null); setAction('send_back'); }}>{t('orders.action.sendBack')}</Button>
            </View>
            <View style={s.buttons}>
              <Button mode="outlined" style={s.button} textColor={c.err} onPress={() => { setError(null); setAction('reject'); }}>{t('orders.action.reject')}</Button>
              <Button mode="contained" style={s.button} onPress={() => { setError(null); setApproving(true); }}>{t('orders.action.approve')}</Button>
            </View>
            <Text style={s.info}>{t('orders.approveNote')}</Text>
          </View>
        ) : null}
        {salesCanEdit ? (
          <Button mode="contained" style={s.wide} contentStyle={s.wideContent} onPress={() => router.push({ pathname: '/order-edit', params: { id: data.id } })}>
            {t(data.status === 'sent_back' ? 'orders.action.resubmit' : 'orders.action.editDraft')}
          </Button>
        ) : null}
        {canCloseShort ? (
          <Button mode="outlined" style={s.wide} textColor={c.err} onPress={() => { setError(null); setAction('close_short'); }}>{t('orders.action.closeShort')}</Button>
        ) : null}
        {canCancel ? (
          <Button mode="outlined" style={s.wide} textColor={c.err} onPress={() => { setError(null); setAction('cancel'); }}>{t('orders.action.cancel')}</Button>
        ) : null}
        {data.status === 'approved' && del.state(data.id)?.canDelete ? (
          <Button mode="outlined" style={s.wide} textColor={c.err} onPress={() => del.ask(data.id)}>{t('orders.action.cancel')}</Button>
        ) : null}

        {shipped.data && shipped.data.length > 0 ? (
          <>
            <Text style={s.section}>{t('orders.dispatches')}</Text>
            <View style={s.card}>
              {shipped.data.map((row, index) => {
                const actual = toGrams(row.actualKg);
                return (
                  <Pressable key={row.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/dispatch-detail', params: { id: row.id } })}
                    style={({ pressed }) => [s.line, index < shipped.data.length - 1 ? s.lineBorder : null, pressed ? s.pressed : null]}>
                    <Text style={[s.historyTitle, row.status === 'cancelled' ? s.struck : null]}>
                      {[row.challanCode, row.code].filter(Boolean).join(' · ')}{row.status === 'cancelled' ? ` · ${t('dispatch.status.cancelled')}` : ''}
                    </Text>
                    <Text style={s.sub}>{[row.dispatchDate ? formatLongDate(row.dispatchDate, language) : null, pipesText(row.pipes, t),
                      actual === null ? null : kgText(actual)].filter(Boolean).join(' · ')}</Text>
                    {row.releasedPipes > 0 ? (
                      <Text style={s.amberSmall}>{[t('orders.dispatch.released', { n: groupInt(row.releasedPipes) }), row.shortCancelledPipes > 0
                        ? t('orders.dispatch.shortCancelled', { n: groupInt(row.shortCancelledPipes) }) : null].filter(Boolean).join(' · ')}</Text>
                    ) : null}
                    {row.moreTrucks && row.shortPipes !== null ? <Text style={s.sub}>{t('orders.dispatch.more')}</Text> : null}
                    {/* ACT-001 (FR-ACT-008, B7): the live invoice, with Rs only where the order's money shows. */}
                    {row.invoiceCode ? <Text style={s.sub}>{data.total ? `${row.invoiceCode} · ${money(row.invoiceTotal)}` : row.invoiceCode}</Text> : null}
                    {row.challanCode ? (
                      <Button compact mode="text" icon="file-document-outline" style={s.challanButton}
                        onPress={() => router.push({ pathname: '/dispatch-challan', params: { id: row.id, from: 'order' } })}>
                        {t('orders.dispatch.challan', { code: row.challanCode })}
                      </Button>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
            {data.total ? (() => {
              const box = orderInvoiced(data.total, shipped.data);
              return (
                <View style={s.card}>
                  <Row label={t('orders.invoice.total')} value={savedRupees(data.total)} />
                  <Row label={t('orders.invoice.invoiced')} value={rupees(box.invoicedPaise)} />
                  <Row label={t('orders.invoice.left')} value={rupees(box.leftPaise)} bold />
                </View>
              );
            })() : null}
          </>
        ) : null}

        {data.history.length > 0 ? (
          <>
            <Text style={s.section}>{t('orders.history')}</Text>
            <View style={s.card}>
              {data.history.map((entry, index) => (
                <View key={`${entry.at}-${index}`} style={[s.line, index < data.history.length - 1 ? s.lineBorder : null]}>
                  <Text style={s.historyTitle}>{t(`orders.history.${entry.action}` as TextKey)}</Text>
                  <Text style={s.sub}>{[formatDateTime(entry.at, language), entry.byName].filter(Boolean).join(' · ')}</Text>
                  {historyDetail(entry, t).map((text) => <Text key={text} style={s.sub}>{text}</Text>)}
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>

      {del.dialog}
      <ReasonDialog visible={action !== null} danger={action !== 'send_back'} optional={action === 'cancel'}
        title={action ? t(`orders.dialog.${action}` as TextKey, { code: data.code }) : ''}
        body={action ? t(`orders.dialog.${action}.body` as TextKey) : undefined}
        action={action ? t(`orders.dialog.${action}.action` as TextKey) : ''} busy={decide.isPending} error={error}
        onCancel={() => setAction(null)} onConfirm={onDecide} />
      <Portal>
        <Dialog visible={approving} onDismiss={() => setApproving(false)}>
          <Dialog.Title>{t('orders.dialog.approve', { code: data.code })}</Dialog.Title>
          <Dialog.Content style={s.dialogContent}>
            <Text style={s.effectText}>{t('orders.ifApproved.locks', { n: groupInt(effect.locks) })}</Text>
            {effect.short > 0 ? <Text style={[s.effectText, s.red]}>{t('orders.ifApproved.short', { n: groupInt(effect.short) })}</Text> : null}
            <Text style={s.sub}>{t('orders.dialog.approve.body')}</Text>
            {error ? <HelperText type="error" visible>{error}</HelperText> : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setApproving(false)}>{t('common.cancel')}</Button>
            <Button mode="contained" onPress={onApprove} loading={approve.isPending} disabled={approve.isPending}>{t('orders.action.approve')}</Button>
          </Dialog.Actions>
        </Dialog>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

/** What a history step changed: the % and sizes of a CEO edit, the pipes locked by approval or production, a reason. */
function historyDetail(entry: HistoryEntry, t: Translate): string[] {
  const out: string[] = [];
  const pct = (value: number | null | undefined) => (value === null || value === undefined ? '–' : pctLabel(value));
  if (entry.action === 'ceo_edit' && entry.before && entry.after) {
    const perSize = entry.before.price_mode === 'line' || entry.after.price_mode === 'line';
    if (!perSize && entry.before.price_pct !== entry.after.price_pct) out.push(t('orders.history.pct', { before: pct(entry.before.price_pct), after: pct(entry.after.price_pct) }));
    // A % per size (FR-SAL-032): each line whose % changed, and a switch between one % and Per size.
    if (entry.before.price_mode !== entry.after.price_mode && entry.before.price_mode && entry.after.price_mode) {
      out.push(t(entry.after.price_mode === 'line' ? 'orders.history.toPerSize' : 'orders.history.toSame', { pct: pct(entry.after.price_pct) }));
    }
    if (perSize) {
      const was = new Map((entry.before.lines ?? []).map((line) => [`${line.mold_code} · ${line.gauge_name}`, line.price_pct]));
      for (const line of entry.after.lines ?? []) {
        const name = `${line.mold_code} · ${line.gauge_name}`;
        const before = was.get(name);
        if (before !== undefined && before !== line.price_pct) out.push(t('orders.history.linePct', { name, before: pct(before), after: pct(line.price_pct) }));
      }
    }
    const before = new Map((entry.before.lines ?? []).map((line) => [`${line.mold_code} · ${line.gauge_name}`, line.pipes]));
    for (const line of entry.after.lines ?? []) {
      const name = `${line.mold_code} · ${line.gauge_name}`;
      const was = before.get(name);
      if (was !== line.pipes) out.push(t('orders.history.line', { name, before: was === undefined ? '–' : groupInt(was), after: groupInt(line.pipes) }));
      before.delete(name);
    }
    for (const [name, was] of before) out.push(t('orders.history.line', { name, before: groupInt(was), after: '–' }));
  }
  if (entry.action === 'submitted' && entry.after?.price_mode === 'line') {
    out.push(t('orders.history.submittedPerSize', {
      list: (entry.after.lines ?? []).map((line) => `${line.mold_code} · ${line.gauge_name} ${pct(line.price_pct)}`).join(', '),
    }));
  } else if (entry.action === 'submitted' && entry.after?.price_pct !== undefined) out.push(t('orders.history.submittedPct', { pct: pct(entry.after.price_pct) }));
  if (entry.action === 'short_fill' && entry.after?.pipes) out.push(t('orders.history.filled', { n: groupInt(entry.after.pipes) }));
  // Dispatch (SAL-003): the dispatch and challan, pipes; pipes moved between orders' locks (FR-DSP-009).
  const after = (entry.after ?? {}) as Record<string, unknown>;
  const str = (key: string) => (after[key] === undefined || after[key] === null ? '' : String(after[key]));
  if (entry.action === 'dispatched' || entry.action === 'dispatch_cancelled') {
    out.push(t('orders.history.dispatchLine', { dispatch: str('dispatch'), challan: str('challan'), n: groupInt(Number(str('pipes') || 0)) }));
  }
  if (entry.action === 'lock_given') out.push(t('orders.history.lockGiven', { n: groupInt(Number(str('pipes') || 0)), size: `${str('mold_code')} · ${str('gauge_name')}`, code: str('to_order') }));
  if (entry.action === 'lock_taken') out.push(t('orders.history.lockTaken', { n: groupInt(Number(str('pipes') || 0)), size: `${str('mold_code')} · ${str('gauge_name')}`, code: str('from_order') }));
  if (entry.note) out.push(`“${entry.note}”`);
  return out;
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={s.sumRow}>
      <Text style={s.sub}>{label}</Text>
      <Text style={[s.sumValue, bold ? s.bold : null]}>{value}</Text>
    </View>
  );
}

function Note({ text }: { text: string }) {
  return <View style={s.note}><Text style={s.sub}>{text}</Text></View>;
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  headTag: { paddingRight: 12 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 2, overflow: 'hidden', padding: 12 },
  title: { color: c.fg, fontSize: 15, fontWeight: '600' },
  sub: { color: c.muted, fontSize: 13 },
  red: { color: c.err },
  redSmall: { color: c.err, fontSize: 13, fontWeight: '600' },
  amberSmall: { color: c.warnFg, fontSize: 13, fontWeight: '600' },
  challanButton: { alignSelf: 'flex-start', marginLeft: -8 },
  reasonRed: { backgroundColor: c.errBg, borderRadius: 10, gap: 2, padding: 12 },
  reasonTitle: { color: c.err, fontSize: 13, fontWeight: '700' },
  reasonText: { color: c.err, fontSize: 15 },
  note: { backgroundColor: c.soft, borderRadius: 10, padding: 12 },
  amberBox: { backgroundColor: c.warnBg, borderRadius: 10, padding: 12 },
  amberText: { color: c.warnFg, fontSize: 14, fontWeight: '600' },
  pctCard: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  pctBig: { color: c.fg, fontSize: 28, fontWeight: '800' },
  line: { gap: 2, paddingVertical: 8 },
  lineBorder: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  lineTop: { flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  lineTitle: { color: c.fg, flexShrink: 1, fontSize: 15, fontWeight: '600' },
  amount: { color: c.fg, fontSize: 14, fontVariant: ['tabular-nums'], fontWeight: '600' },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  sumValue: { color: c.fg, flexShrink: 1, fontSize: 14, fontVariant: ['tabular-nums'], textAlign: 'right' },
  bold: { fontWeight: '700' },
  band: { backgroundColor: c.newBg, borderRadius: 8, gap: 2, marginTop: 6, padding: 10 },
  bandValue: { color: c.fg, fontSize: 18, fontWeight: '800' },
  effect: { backgroundColor: c.tonal, borderRadius: 12, gap: 4, padding: 12 },
  effectTitle: { color: c.onTonal, fontSize: 13, fontWeight: '700' },
  effectText: { color: c.fg, fontSize: 14 },
  actions: { gap: 10 },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { borderRadius: 13, flex: 1 },
  wide: { borderRadius: 13 },
  wideContent: { minHeight: 52 },
  section: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, paddingHorizontal: 4, textTransform: 'uppercase' },
  historyTitle: { color: c.fg, fontSize: 14, fontWeight: '600' },
  struck: { color: c.muted, textDecorationLine: 'line-through' },
  pressed: { opacity: 0.7 },
  dialogContent: { gap: 6 },
});

