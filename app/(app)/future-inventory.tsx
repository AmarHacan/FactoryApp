import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { RequireAccess } from '@/src/features/access/guards';
import { FutureList, FutureState } from '@/src/features/analytics/future-ui';
import { useFutureInventory } from '@/src/features/analytics/hooks';
import { analyticsStyles as a, StockHeader } from '@/src/features/analytics/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

/**
 * Future inventory (docs/42 FR-ANL-025–030; FI-SIZES, FI-NOSIZE), row 8 of the Stock report: the pipes the ready strips
 * and the strips on machines can make, by size and gauge, then the strips that can't make one yet. Now only; read only.
 */
export default function FutureInventoryRoute() {
  return <RequireAccess process="analytics"><FutureInventoryScreen /></RequireAccess>;
}

function FutureInventoryScreen() {
  const router = useRouter();
  const { t } = useText();
  const { future, query } = useFutureInventory();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await query.refetch(); } finally { setRefreshing(false); } };
  return (
    <View style={f.screen}>
      <StockHeader title={t('future.title')} back={() => router.navigate('/stock-report')} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <FutureState query={query}>
          <FutureList future={future} note={t('future.note')}
            onLine={(line) => router.push({ pathname: '/future-strips', params: { mold: line.mold.id, gauge: line.gauge.id, from: 'analytics' } } as Href)} />
        </FutureState>
      </ScrollView>
    </View>
  );
}
