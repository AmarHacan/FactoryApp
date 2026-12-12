import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SegmentedButtons } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { FutureList, FutureState, LiveList } from '@/src/features/analytics/future-ui';
import { useFutureInventory, useLiveInventory } from '@/src/features/analytics/hooks';
import { analyticsStyles as a, StockHeader } from '@/src/features/analytics/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

type InventoryView = 'live' | 'future';

/**
 * Sales › Inventory (docs/42 FR-ANL-033–035; SI-LIVE, SI-FUTURE): Live is the pipes in stock now with Free, Future the
 * pipes the strips can make. Opens on Live. Read only; everyone with the Sales Orders view (no Analytics view needed).
 */
export default function SalesInventoryRoute() {
  return <RequireAccess process="sales_orders"><SalesInventoryScreen /></RequireAccess>;
}

function SalesInventoryScreen() {
  const router = useRouter();
  const { t } = useText();
  const params = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState<InventoryView>(params.view === 'future' ? 'future' : 'live');
  useEffect(() => { if (params.view === 'future' || params.view === 'live') setView(params.view); }, [params.view]);
  const live = useLiveInventory();
  const future = useFutureInventory();
  const query = view === 'live' ? live.query : future.query;
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await query.refetch(); } finally { setRefreshing(false); } };
  return (
    <View style={f.screen}>
      <StockHeader title={t('live.title')} back={() => router.navigate('/sales')} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <SegmentedButtons value={view} onValueChange={(value) => setView(value as InventoryView)} buttons={[
          { value: 'live', label: t('live.tab.live') },
          { value: 'future', label: t('live.tab.future') },
        ]} />
        <FutureState query={query}>
          {view === 'live' ? <LiveList sizes={live.sizes} /> : (
            <FutureList future={future.future} note={t('future.salesNote')}
              onLine={(line) => router.push({ pathname: '/future-strips', params: { mold: line.mold.id, gauge: line.gauge.id, from: 'sales' } } as Href)} />
          )}
        </FutureState>
      </ScrollView>
    </View>
  );
}
