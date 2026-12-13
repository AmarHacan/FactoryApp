import { File, Paths } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Chip, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { accessName } from '@/src/features/access/access-logic';
import { useAccess, useCan } from '@/src/features/access/hooks';
import { accessColors as c } from '@/src/features/access/ui';
import { usePriceGrid, useTaxRate } from '@/src/features/sales/hooks';
import { buildPriceListXlsx, priceListFileName, XLSX_MIME, XLSX_UTI } from '@/src/features/sales/price-excel';
import { buildPriceGrid, cellRate, kgRange, sizeText, type GridCell, type GridUnit } from '@/src/features/sales/price-grid-logic';
import { pctText } from '@/src/features/sales/sales-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Settings → Admin → Prices → Grid (docs/41 FR-SAL-026, SAL-PRICE-GRID): one row per active pipe size by strip width
 * (sizes on one strip share a band), one column per gauge name, thinnest first. A cell is the active base rate over the
 * gauge's min–max kg per length; + Add with no price; — when the size has no such gauge. Tapping a cell or + Add price
 * opens SAL-PRICE-SET and needs Add / edit prices. The size column stays put while the gauges scroll sideways.
 * The download icon shares the grid as Price_list_YYYY-MM-DD_HHmm.xlsx (FR-SAL-028, SAL-PRICE-EXCEL); nothing is saved.
 */
export default function PriceGridRoute() {
  return <RequireAccess process="prices"><PriceGridScreen /></RequireAccess>;
}

const SIZE_WIDTH = 112;
const CELL_WIDTH = 92;
const HEAD_HEIGHT = 46;
const ROW_HEIGHT = 54;

function PriceGridScreen() {
  const router = useRouter();
  const back = () => router.navigate('/prices');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const params = useLocalSearchParams<{ notice?: string; unit?: string }>();
  const query = usePriceGrid();
  const tax = useTaxRate();
  const canEdit = useCan('prices.edit');
  const { access } = useAccess();
  const [unit, setUnit] = useState<GridUnit>('ft');
  const [toast, setToast] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const grid = useMemo(() => buildPriceGrid(query.data ?? []), [query.data]);

  useEffect(() => {
    if (!params.notice && !params.unit) return;
    if (params.notice) setToast(params.notice);
    if (params.unit === 'ft' || params.unit === 'length') setUnit(params.unit);
    router.setParams({ notice: undefined, unit: undefined });
  }, [params.notice, params.unit, router]);

  const onExcel = async () => {
    setFailure(null);
    setExporting(true);
    try {
      // The file's time is the tap (XLS-001): its name, "Prices as of" and the Downloaded line.
      const download = { at: new Date(), by: accessName(access) };
      const file = new File(Paths.cache, priceListFileName(download.at));
      file.create({ overwrite: true });
      file.write(buildPriceListXlsx(grid, unit, download));
      if (!(await Sharing.isAvailableAsync())) { setFailure(t('dispatch.challan.noShare')); return; }
      await Sharing.shareAsync(file.uri, { mimeType: XLSX_MIME, UTI: XLSX_UTI, dialogTitle: t('priceGrid.excel') });
    } catch (error) {
      setFailure(errorText(error) || t('priceGrid.excelFailed'));
    } finally {
      setExporting(false);
    }
  };

  const open = (moldId?: string, gaugeId?: string) => router.push({ pathname: '/price-set', params: { moldId, gaugeId, unit } });

  const cell = (moldId: string, key: string, item: GridCell | undefined) => {
    if (!item) return <View key={key} style={[s.cell, s.center]}><Text style={s.none}>—</Text></View>;
    const rate = cellRate(item.ratePerLength, unit);
    const kg = kgRange(item.stdWeightMinKg, item.stdWeightMaxKg);
    const label = rate ?? (canEdit ? t('priceGrid.add') : t('priceGrid.noPrice'));
    return (
      <Pressable key={key} disabled={!canEdit} onPress={() => open(moldId, item.gaugeId)} accessibilityRole="button"
        accessibilityLabel={[item.gaugeName, label, kg ? `${kg} kg` : null].filter(Boolean).join(', ')}
        style={({ pressed }) => [s.cell, pressed ? s.pressed : null]}>
        <Text style={rate ? s.rate : canEdit ? s.add : s.none}>{label}</Text>
        {kg ? <Text style={s.kg}>{kg}</Text> : null}
      </Pressable>
    );
  };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('priceGrid.title')} titleStyle={f.title} />
        <Appbar.Action icon="download" accessibilityLabel={t('priceGrid.excel')}
          disabled={exporting || grid.sizes.length === 0 || grid.columns.length === 0} onPress={() => { void onExcel(); }} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.chips}>
          <Chip selected={unit === 'ft'} showSelectedOverlay onPress={() => setUnit('ft')}>{t('priceGrid.unit.ft')}</Chip>
          <Chip selected={unit === 'length'} showSelectedOverlay onPress={() => setUnit('length')}>{t('priceGrid.unit.length')}</Chip>
          {tax.data !== undefined ? (
            <Chip icon="percent-outline" onPress={() => router.navigate('/prices')}>{t('priceGrid.tax', { pct: pctText(tax.data) })}</Chip>
          ) : null}
        </View>
        {query.isLoading ? <Text style={s.info}>{t('prices.loading')}</Text> : null}
        {query.isError ? (
          <View style={s.message}>
            <Text style={s.info}>{t('prices.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => { void query.refetch(); }}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {query.data && grid.sizes.length === 0 ? <Text style={s.info}>{t('prices.pick.noMolds')}</Text> : null}
        {query.data && grid.sizes.length > 0 && grid.columns.length === 0 ? <Text style={s.info}>{t('priceGrid.noGauges')}</Text> : null}
        {grid.sizes.length > 0 && grid.columns.length > 0 ? (
          <View style={s.grid}>
            <View style={s.sizeColumn}>
              <View style={[s.head, s.sizeCell]}><Text style={s.headName}>{t('priceGrid.size')}</Text></View>
              {grid.sizes.map((size) => (
                <View key={size.moldId} style={[s.sizeCell, s.row, size.band ? s.band : null]}>
                  <Text style={s.sizeCode} numberOfLines={1}>{size.moldCode}</Text>
                  {sizeText(size) ? <Text style={s.sizeText} numberOfLines={1}>{sizeText(size)}</Text> : null}
                </View>
              ))}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View>
                <View style={[s.head, s.line]}>
                  {grid.columns.map((column) => (
                    <View key={column.key} style={[s.cell, s.center]}>
                      <Text style={s.headName} numberOfLines={1}>{column.name}</Text>
                      <Text style={s.headUnit}>{t(unit === 'ft' ? 'priceGrid.col.ft' : 'priceGrid.col.length')}</Text>
                    </View>
                  ))}
                </View>
                {grid.sizes.map((size) => (
                  <View key={size.moldId} style={[s.line, s.row, size.band ? s.band : null]}>
                    {grid.columns.map((column) => cell(size.moldId, column.key, size.cells[column.key]))}
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        ) : null}
        {canEdit && grid.columns.length > 0 ? <Text style={s.info}>{t('priceGrid.hint')}</Text> : null}
        <Operation op="prices.edit">
          <Button mode="contained" icon="plus" onPress={() => open()} style={s.addButton} contentStyle={s.addContent}>{t('prices.add')}</Button>
        </Operation>
        <Text style={s.info}>{t('priceGrid.kgNote')}</Text>
        <Text style={s.info}>{t('prices.note')}</Text>
      </ScrollView>
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={6000} style={f.toastOk}>{toast ?? ''}</Snackbar>
        <Snackbar visible={failure !== null} onDismiss={() => setFailure(null)} duration={6000} style={f.toastError}>{failure ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  message: { alignItems: 'flex-start', gap: 10 },
  grid: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1, flexDirection: 'row', overflow: 'hidden' },
  sizeColumn: { borderRightColor: c.line, borderRightWidth: 1, width: SIZE_WIDTH },
  head: { backgroundColor: c.soft, borderBottomColor: c.line, borderBottomWidth: 1, height: HEAD_HEIGHT },
  line: { flexDirection: 'row' },
  row: { borderBottomColor: c.soft, borderBottomWidth: 1, height: ROW_HEIGHT },
  band: { backgroundColor: c.screen },
  sizeCell: { justifyContent: 'center', paddingHorizontal: 10 },
  sizeCode: { color: c.fg, fontSize: 14, fontWeight: '700' },
  sizeText: { color: c.muted, fontSize: 12 },
  cell: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, width: CELL_WIDTH },
  center: { alignItems: 'center', justifyContent: 'center' },
  headName: { color: c.fg, fontSize: 13, fontWeight: '700' },
  headUnit: { color: c.muted, fontSize: 11 },
  rate: { color: c.fg, fontSize: 15, fontVariant: ['tabular-nums'], fontWeight: '700' },
  add: { color: c.primary, fontSize: 14, fontWeight: '600' },
  none: { color: c.outline, fontSize: 13 },
  kg: { color: c.muted, fontSize: 11, fontVariant: ['tabular-nums'] },
  pressed: { backgroundColor: c.newBg },
  addButton: { borderRadius: 13, marginTop: 4 },
  addContent: { minHeight: 52 },
});
