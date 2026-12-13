import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { Appbar, Text } from 'react-native-paper';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { useStock } from '@/src/features/analytics/hooks';
import { NO_PIPE_FILTER, pipeView, type PipeFilter } from '@/src/features/analytics/pipe-filter';
import { PipeChips, PipeInventoryList } from '@/src/features/analytics/pipe-inventory-ui';
import { analyticsStyles as a, StockHeader, StockState } from '@/src/features/analytics/ui';
import { useSizeLocks } from '@/src/features/pipe-making/hooks';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

/**
 * Pipe inventory by pipe size (docs/42 FR-ANL-006, 011; AN-STOCK-PIPES; PIP-040 FR-ANL-036): the same view as Pipe
 * making › Inventory, from the shared pipe-inventory-ui: the filter chips, the grand total on top, then each size (largest
 * kg first) with its bar and its gauges under it. Tapping a gauge shows its bundles in place, read-only. The Sales locks
 * (and Free to sell) show only to someone who may read them (Pipe making Inventory or Short orders). ANL-010
 * (FR-ANL-037): with Export Excel, a download icon opens the export screen on Pipe stock.
 */
export default function StockPipesRoute() {
  return <RequireAccess process="analytics"><StockPipesScreen /></RequireAccess>;
}

function StockPipesScreen() {
  const router = useRouter();
  const { t } = useText();
  const { can } = useAccess();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const back = () => router.navigate(from === 'dashboard' ? '/analytics' : '/stock-report');
  const stock = useStock();
  const locks = useSizeLocks(can('pipe_making.inventory') || can('short_orders.list'));
  // PIP-040: kept here only, so the chips reset when the screen is left (FR-PIP-045).
  const [filter, setFilter] = useState<PipeFilter>(NO_PIPE_FILTER);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await Promise.all([stock.refetch(), locks.refetch()]); } finally { setRefreshing(false); } };
  const view = pipeView(stock.input.bundles, filter, locks.data, t);

  return (
    <View style={f.screen}>
      <StockHeader title={t('analytics.stage.pipes')} back={back} action={(
        <Operation op="analytics.export">
          <Appbar.Action icon="download" accessibilityLabel={t('analytics.pipes.export')}
            onPress={() => router.push({ pathname: '/analytics-export', params: { mode: 'pipes', from: 'pipes' } } as Href)} />
        </Operation>
      )} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <StockState loading={stock.loading} failed={stock.failed} retry={() => void stock.refetch()}>
          {view.yard.length === 0 ? <View style={f.message}><Text style={f.messageText}>{t('analytics.empty')}</Text></View> : <>
            <PipeChips view={view} filter={filter} onChange={setFilter} canFree={Boolean(locks.data)} />
            <PipeInventoryList view={view} filter={filter} locks={locks.data} onClear={() => setFilter(NO_PIPE_FILTER)} />
          </>}
        </StockState>
      </ScrollView>
    </View>
  );
}
