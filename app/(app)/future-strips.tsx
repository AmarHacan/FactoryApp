import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { SCREEN_PROCESSES } from '@/src/features/access/screens';
import { futureLine } from '@/src/features/analytics/future-logic';
import { FutureState, FutureStrips } from '@/src/features/analytics/future-ui';
import { useFutureInventory } from '@/src/features/analytics/hooks';
import { analyticsStyles as a, StockHeader } from '@/src/features/analytics/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

/**
 * One size × gauge of the Future inventory (docs/42 FR-ANL-028, 035; FI-STRIPS, SI-FUTURE-SIZE): the mold's strip
 * width and the gauge's range and standard weight, then each strip with its sum. Opened from Analytics or from Sales.
 */
export default function FutureStripsRoute() {
  return <RequireAccess anyOf={SCREEN_PROCESSES.INVENTORY_SCREEN}><FutureStripsScreen /></RequireAccess>;
}

function FutureStripsScreen() {
  const router = useRouter();
  const { t } = useText();
  const params = useLocalSearchParams<{ mold?: string; gauge?: string; from?: string }>();
  const back = () => router.navigate((params.from === 'sales'
    ? { pathname: '/sales-inventory', params: { view: 'future' } } : '/future-inventory') as Href);
  const { future, query } = useFutureInventory();
  const line = params.mold && params.gauge ? futureLine(future, params.mold, params.gauge) : null;
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await query.refetch(); } finally { setRefreshing(false); } };
  return (
    <View style={f.screen}>
      <StockHeader title={line ? `${line.mold.code} · ${line.gauge.name}` : t('future.title')} back={back} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <FutureState query={query}>
          {line ? <FutureStrips line={line} /> : <View style={f.message}><Text style={f.messageText}>{t('future.lineGone')}</Text></View>}
        </FutureState>
      </ScrollView>
    </View>
  );
}
