import * as Print from 'expo-print';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, HelperText, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { accessColors as c } from '@/src/features/access/ui';
import {
  invoiceHtml, issuedToast, money, taxLabel, VOID_REASON_MAX, voidReasonOk, type InvoiceLine,
} from '@/src/features/accounts/accounts-logic';
import { useInvoice, useInvoiceDraft, useIssueInvoice, useVoidInvoice } from '@/src/features/accounts/hooks';
import { formatLongDate } from '@/src/features/receiving/services/receiving-format';
import { groupInt, sizeTitle } from '@/src/features/sales/order-logic';
import { ReasonDialog } from '@/src/features/sales/order-ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Invoice (ACT-001, accounts-frd FR-ACT-004–006). Opened with dispatchId: the draft worked out by the server (loaded sizes ×
 * the order line's rate, the order's tax; nothing typed), View challan and Issue invoice. Opened with id, or once the
 * dispatch has a live invoice: the stored invoice, Share as PDF and Void (reason 1–200). No weight anywhere (B9); the
 * issued toast sits above the bottom buttons (L-58).
 */
export default function InvoiceRoute() {
  return <RequireAccess process="accounts"><InvoiceScreen /></RequireAccess>;
}

const BAR_HEIGHT = 80;

function InvoiceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { can } = useAccess();
  const params = useLocalSearchParams<{ id?: string; dispatchId?: string }>();
  const [issuedId, setIssuedId] = useState<string | null>(null);
  const draft = useInvoiceDraft(params.id || issuedId ? '' : params.dispatchId ?? '');
  const invoiceId = issuedId ?? params.id ?? draft.data?.liveInvoiceId ?? '';
  const invoice = useInvoice(invoiceId);
  const issue = useIssueInvoice();
  const voiding = useVoidInvoice();
  const [askVoid, setAskVoid] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const back = () => router.navigate({ pathname: '/accounts', params: { tab: invoiceId ? 'invoices' : 'to_invoice' } });
  useBackTo(back);

  const doc = invoice.data ?? null;
  const d = invoiceId ? null : draft.data ?? null;
  const loading = invoiceId ? invoice.isLoading : draft.isLoading;
  const failed = invoiceId ? invoice.isError : draft.isError;
  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={doc ? doc.code : t('accounts.draft.title')} titleStyle={f.title} />
    </Appbar.Header>
  );
  const view = doc ?? d;
  if (!view) {
    return (
      <View style={f.screen}>
        {header}
        <View style={s.content}><Text style={s.info}>{t(failed ? 'accounts.loadFailed' : loading ? 'accounts.loading' : 'accounts.gone')}</Text></View>
      </View>
    );
  }

  const dateText = doc ? formatLongDate(doc.issuedAt.slice(0, 10), language) : view.dispatchDate ? formatLongDate(view.dispatchDate, language) : '';
  const dispatchId = doc ? doc.dispatchId : d?.dispatchId ?? '';
  const onIssue = () => {
    if (!d) return;
    setError(null);
    issue.mutate(d.dispatchId, {
      onSuccess: (result) => { setIssuedId(result.id); setToast(issuedToast(result, t)); },
      onError: (failure) => setError(errorText(failure) || SAVE_CONNECTION_ERROR),
    });
  };
  const onVoid = (reason: string) => {
    if (!doc) return;
    if (!voidReasonOk(reason)) { setError(t('accounts.void.reason', { max: VOID_REASON_MAX })); return; }
    setError(null);
    voiding.mutate({ id: doc.id, reason }, {
      onSuccess: (result) => { setAskVoid(false); setToast(t('accounts.voided', { code: result.code })); },
      onError: (failure) => setError(errorText(failure) || SAVE_CONNECTION_ERROR),
    });
  };
  const onShare = async () => {
    if (!doc) return;
    setError(null);
    setSharing(true);
    try {
      const { uri } = await Print.printToFileAsync({ html: invoiceHtml(doc, dateText, t) });
      if (!(await Sharing.isAvailableAsync())) { setError(t('dispatch.challan.noShare')); return; }
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: doc.code });
    } catch (failure) {
      setError(errorText(failure) || t('dispatch.challan.shareFailed'));
    } finally {
      setSharing(false);
    }
  };
  const openChallan = () => router.push({ pathname: '/dispatch-challan', params: { id: dispatchId } });
  const canIssue = !doc && d !== null && d.status === 'posted' && !d.unpriced && can('accounts.issue');
  const canVoid = doc !== null && doc.status === 'issued' && can('accounts.void');

  return (
    <View style={f.screen}>
      {header}
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: BAR_HEIGHT + insets.bottom + 16 }]}>
        <View style={s.paper}>
          <View style={s.top}>
            <View style={s.flex}>
              <Text style={s.company}>{t('dispatch.challan.company')}</Text>
              <Text style={s.heading}>{t(doc ? 'accounts.invoice.heading' : 'accounts.draft.heading')}</Text>
            </View>
            <View style={s.right}>
              <Text style={s.number}>{doc ? doc.code : t('accounts.draft.next', { code: d?.nextInvoice ?? '' })}</Text>
              <Text style={s.sub}>{dateText}</Text>
            </View>
          </View>
          {doc?.status === 'void' ? (
            <Text style={s.void}>{[t('accounts.invoice.void', { reason: doc.voidReason ?? '' }),
              doc.replacedBy ? t('accounts.invoices.replaced', { code: doc.replacedBy }) : null].filter(Boolean).join(' · ')}</Text>
          ) : null}
          <Meta label={t('accounts.invoice.billTo')} value={[view.customerName, view.customerCity].filter(Boolean).join(', ')} />
          {view.customerAddress ? <Meta label="" value={view.customerAddress} /> : null}
          {view.customerPhone ? <Meta label={t('dispatch.challan.phone')} value={view.customerPhone} /> : null}
          <Meta label={t('dispatch.challan.order')} value={[view.orderCode, view.reference ? t('accounts.invoice.po', { po: view.reference }) : null].filter(Boolean).join(' · ')} />
          <Meta label={t('accounts.invoice.challan')} value={`${view.challanCode ?? '–'} · ${doc ? doc.dispatchCode : d?.code ?? ''}`} />
          <Meta label={t('dispatch.challan.vehicle')} value={`${view.vehicleNo ?? '–'} · ${t('dispatch.challan.driver')}: ${view.driver ?? '–'}`} />
          <View style={s.table}>
            <View style={[s.tr, s.th]}>
              <Text style={[s.cell, s.flex, s.bold]}>{t('dispatch.challan.size')}</Text>
              <Text style={[s.cell, s.num, s.bold]}>{t('dispatch.challan.pipes')}</Text>
              <Text style={[s.cell, s.rate, s.bold]}>{t('accounts.invoice.rate')}</Text>
              <Text style={[s.cell, s.amount, s.bold]}>{t('accounts.invoice.amount')}</Text>
            </View>
            {view.lines.map((line: InvoiceLine) => (
              <View key={line.lineId} style={s.tr}>
                <Text style={[s.cell, s.flex]}>{sizeTitle(line)}</Text>
                <Text style={[s.cell, s.num]}>{groupInt(line.pipes)}</Text>
                <Text style={[s.cell, s.rate]}>{line.ratePerLength ? money(line.ratePerLength) : '–'}</Text>
                <Text style={[s.cell, s.amount]}>{line.amount ? money(line.amount) : '–'}</Text>
              </View>
            ))}
            <Total label={t('accounts.invoice.subtotal')} value={money(view.subtotal)} />
            <Total label={taxLabel(view.withTax, view.taxRatePct, t)} value={money(view.taxAmount)} />
            <Total label={t('accounts.invoice.total')} value={money(view.total)} bold />
          </View>
        </View>
        {d?.unpriced ? <HelperText type="error" visible>{t('accounts.draft.unpriced')}</HelperText> : null}
        {d && d.status !== 'posted' ? <HelperText type="error" visible>{t('accounts.draft.notPosted')}</HelperText> : null}
        {doc ? <Text style={s.info}>{t('accounts.invoice.issuedBy', { name: doc.issuedByName ?? '–' })}</Text> : <Text style={s.info}>{t('accounts.draft.note')}</Text>}
        {error && !askVoid ? <HelperText type="error" visible>{error}</HelperText> : null}
      </ScrollView>

      <View style={[s.bar, { paddingBottom: insets.bottom + 12 }]}>
        <Button mode="outlined" icon="file-document-outline" style={s.barButton} contentStyle={s.barContent} onPress={openChallan}>
          {t('accounts.viewChallan')}
        </Button>
        {doc ? (
          <Button mode="contained" icon="share-variant" style={s.barButton} contentStyle={s.barContent} loading={sharing} disabled={sharing}
            onPress={() => { void onShare(); }}>
            {t('accounts.share')}
          </Button>
        ) : canIssue ? (
          <Button mode="contained" style={s.barButton} contentStyle={s.barContent} loading={issue.isPending} disabled={issue.isPending} onPress={onIssue}>
            {t('accounts.issue')}
          </Button>
        ) : null}
        {canVoid ? (
          <Button mode="text" textColor={c.err} style={s.voidButton} onPress={() => { setError(null); setAskVoid(true); }}>{t('accounts.void')}</Button>
        ) : null}
      </View>

      <ReasonDialog visible={askVoid} danger title={t('accounts.void.title', { code: doc?.code ?? '' })} body={t('accounts.void.body')}
        action={t('accounts.void')} busy={voiding.isPending} error={error}
        onCancel={() => setAskVoid(false)} onConfirm={onVoid} />
      <Portal>
        {/* L-58: above the bottom buttons, so they stay visible. */}
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}
          wrapperStyle={{ bottom: BAR_HEIGHT + insets.bottom + 8 }}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.meta}>
      <Text style={s.metaLabel}>{label}</Text>
      <Text style={s.metaValue}>{value}</Text>
    </View>
  );
}

function Total({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={[s.tr, bold ? s.th : null]}>
      <Text style={[s.cell, s.flex, bold ? s.bold : null]}>{label}</Text>
      <Text style={[s.cell, s.amount, bold ? s.bold : null]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  paper: { backgroundColor: '#ffffff', borderColor: c.line, borderRadius: 8, borderWidth: 1, gap: 6, padding: 14 },
  top: { borderBottomColor: '#1b1b1f', borderBottomWidth: 2, flexDirection: 'row', gap: 8, paddingBottom: 8 },
  flex: { flex: 1 },
  right: { alignItems: 'flex-end' },
  company: { color: '#1b1b1f', fontSize: 18, fontWeight: '800' },
  heading: { color: '#555', fontSize: 13, fontWeight: '600' },
  number: { color: '#1b1b1f', fontSize: 15, fontWeight: '800' },
  sub: { color: '#555', fontSize: 12 },
  void: { color: '#b3261e', fontSize: 14, fontWeight: '800' },
  meta: { flexDirection: 'row', gap: 8 },
  metaLabel: { color: '#555', fontSize: 12, width: 80 },
  metaValue: { color: '#1b1b1f', flex: 1, fontSize: 12.5 },
  table: { borderColor: '#bbb', borderWidth: 1, marginTop: 6 },
  tr: { borderBottomColor: '#ddd', borderBottomWidth: 1, flexDirection: 'row' },
  th: { backgroundColor: '#f1f1f4' },
  cell: { color: '#1b1b1f', fontSize: 12, padding: 5 },
  num: { textAlign: 'right', width: 48 },
  rate: { textAlign: 'right', width: 76 },
  amount: { textAlign: 'right', width: 96 },
  bold: { fontWeight: '700' },
  bar: { backgroundColor: c.surface, borderTopColor: c.line, borderTopWidth: 1, bottom: 0, flexDirection: 'row', flexWrap: 'wrap', gap: 10,
    left: 0, paddingHorizontal: 14, paddingTop: 12, position: 'absolute', right: 0 },
  barButton: { borderRadius: 13, flex: 1 },
  barContent: { minHeight: 52 },
  voidButton: { flexBasis: '100%' },
});
