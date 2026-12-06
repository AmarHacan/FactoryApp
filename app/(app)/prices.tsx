import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Chip, Dialog, HelperText, Portal, Snackbar, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { accessColors as c, AdminGroup, AdminRow } from '@/src/features/access/ui';
import { formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { usePrices, useSaveTaxRate, useTaxRate } from '@/src/features/sales/hooks';
import {
  groupRupees, pctText, perFtPaise, priceState, priceTitle, savedPaise, shownPrices, taxError, type Price,
} from '@/src/features/sales/sales-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import type { Translate } from '@/src/i18n/text';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Settings → Admin → Prices (docs/41 FR-SAL-005, 007; SAL-PRICES): one active base price per pipe size × gauge, per
 * length (20 ft) and per ft; chips Active / All and Grid (FR-SAL-026); the tax rate. Add price and the tax rate need Add / edit prices.
 */
export default function PricesRoute() {
  return <RequireAccess process="prices"><PricesScreen /></RequireAccess>;
}

function priceLine(price: Price, t: Translate, language: 'en' | 'zh') {
  const state = priceState(price);
  const date = formatShortDate(state === 'old' && price.replacedFrom ? price.replacedFrom : price.effectiveFrom, language);
  const paise = savedPaise(price.ratePerLength);
  return [
    t('prices.perLength', { rate: groupRupees(paise) }), t('prices.perFt', { rate: groupRupees(perFtPaise(paise)) }),
    t(state === 'old' ? 'prices.replaced' : 'prices.from', { date }),
  ].join(' · ');
}

function PricesScreen() {
  const router = useRouter();
  const back = () => router.navigate('/settings');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const params = useLocalSearchParams<{ notice?: string; highlight?: string }>();
  const prices = usePrices();
  const tax = useTaxRate();
  const saveTax = useSaveTaxRate();
  const canEdit = useCan('prices.edit');
  const [filter, setFilter] = useState<'active' | 'all'>('active');
  const [toast, setToast] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [taxText, setTaxText] = useState<string | null>(null);
  const [taxServerError, setTaxServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!params.notice && !params.highlight) return;
    if (params.notice) setToast(params.notice);
    setHighlight(params.highlight ?? null);
    router.setParams({ notice: undefined, highlight: undefined });
  }, [params.notice, params.highlight, router]);

  const all = prices.data ?? [];
  const activeCount = all.filter((price) => price.isActive).length;
  const shown = shownPrices(all, filter);
  const taxLocal = taxText === null ? null : taxError(taxText, t);

  const onSaveTax = () => {
    if (taxText === null || taxLocal || saveTax.isPending) return;
    setTaxServerError(null);
    saveTax.mutate(taxText.trim(), {
      onSuccess: (pct) => { setTaxText(null); setToast(t('prices.tax.saved', { pct: pctText(pct) })); },
      onError: (error) => setTaxServerError(errorText(error) || SAVE_CONNECTION_ERROR),
    });
  };

  const taxSubtitle = tax.isLoading ? t('prices.tax.loading') : tax.isError || tax.data === undefined ? t('prices.tax.failed')
    : t('prices.tax.value', { pct: pctText(tax.data) });

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('settings.prices.title')} titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.info}>{t('prices.note')}</Text>
        <View style={s.chips}>
          <Chip selected={filter === 'active'} showSelectedOverlay onPress={() => setFilter('active')}>
            {prices.data ? t('prices.chip.activeCount', { n: activeCount }) : t('prices.chip.active')}
          </Chip>
          <Chip selected={filter === 'all'} showSelectedOverlay onPress={() => setFilter('all')}>{t('prices.chip.all')}</Chip>
          <Chip icon="grid" onPress={() => router.push('/price-grid')}>{t('prices.chip.grid')}</Chip>
        </View>
        {prices.isLoading ? <Text style={s.info}>{t('prices.loading')}</Text> : null}
        {prices.isError ? (
          <View style={s.message}>
            <Text style={s.info}>{t('prices.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => { void prices.refetch(); }}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {prices.data && shown.length === 0 ? <Text style={s.info}>{t(all.length === 0 ? 'prices.empty' : 'prices.noneActive')}</Text> : null}
        {shown.length > 0 ? (
          <AdminGroup>
            {shown.map((price, index) => {
              const state = priceState(price);
              return (
                <AdminRow key={price.id} title={priceTitle(price)} subtitle={priceLine(price, t, language)}
                  tag={{ label: t(`prices.state.${state}`), on: state === 'active' }} highlight={price.id === highlight}
                  last={index === shown.length - 1}
                  onPress={() => router.push({ pathname: '/price-edit', params: { id: price.id } })} />
              );
            })}
          </AdminGroup>
        ) : null}
        <Operation op="prices.edit">
          <Button mode="contained" icon="plus" onPress={() => router.push('/price-edit')} style={s.add} contentStyle={s.addContent}>
            {t('prices.add')}
          </Button>
        </Operation>
        <AdminGroup title={t('prices.tax.group')}>
          <AdminRow icon="percent-outline" title={t('prices.tax.title')} subtitle={taxSubtitle} last
            onPress={canEdit && tax.data !== undefined ? () => { setTaxServerError(null); setTaxText(String(Number(tax.data))); } : undefined} />
        </AdminGroup>
        <Text style={s.info}>{t('prices.tax.note')}</Text>
      </ScrollView>
      <Portal>
        <Dialog visible={taxText !== null} onDismiss={() => setTaxText(null)}>
          <Dialog.Title>{t('prices.tax.title')}</Dialog.Title>
          <Dialog.Content>
            <TextInput mode="outlined" label={t('prices.tax.label')} value={taxText ?? ''} onChangeText={setTaxText} keyboardType="decimal-pad"
              maxLength={6} error={Boolean(taxLocal || taxServerError)} right={<TextInput.Affix text="%" />} />
            <HelperText type="error" visible={Boolean(taxLocal || taxServerError)}>{taxLocal ?? taxServerError ?? ''}</HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setTaxText(null)}>{t('common.cancel')}</Button>
            <Button onPress={onSaveTax} loading={saveTax.isPending} disabled={Boolean(taxLocal) || saveTax.isPending}>{t('prices.tax.save')}</Button>
          </Dialog.Actions>
        </Dialog>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  chips: { flexDirection: 'row', gap: 8 },
  message: { alignItems: 'flex-start', gap: 10 },
  add: { borderRadius: 13, marginTop: 4 },
  addContent: { minHeight: 52 },
});
