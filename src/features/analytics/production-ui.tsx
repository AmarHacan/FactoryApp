import { useRouter, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Text } from 'react-native-paper';
import { Operation } from '@/src/features/access/guards';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import type { Translate } from '@/src/i18n/text';
import { useText } from '@/src/i18n/language';
import { isNotApplied } from '@/src/lib/not-applied';
import type { Made } from './production-logic';
import { countGroup, kgText } from './stock-logic';

/** Production report helpers shared by AN-PROD and AN-PROD-PROCESS (ANL-007). */

export const kgOf = (kg: number) => kgText(Math.round(kg * 1000));

/** Period row: "12 coils received", "10 coils → 30 coils", "2,480 pipes · 52 bundles" (FR-ANL-019). */
export function madeText(made: Made, t: Translate): string {
  switch (made.process) {
    case 'receiving': return t('analytics.prod.received', { n: countGroup(made.outCount) });
    case 'big_slitting': case 'small_slitting':
      return t('analytics.export.inOut', { in: countGroup(made.inCount), out: countGroup(made.outCount),
        unit: t(`analytics.export.unit.${made.process === 'big_slitting' ? 'coils' : 'strips'}`) });
    case 'pipe_making': return t('analytics.prod.pipesBundles', { pipes: countGroup(made.outCount), bundles: countGroup(made.bundles) });
    default: return t('analytics.export.coils', { n: countGroup(made.outCount) });
  }
}

/** Date wise line: "2 coils", "3 → 9", "420 pipes" (FR-ANL-020). */
export function shortText(made: Made, t: Translate): string {
  switch (made.process) {
    case 'big_slitting': case 'small_slitting': return t('analytics.prod.inOutShort', { in: countGroup(made.inCount), out: countGroup(made.outCount) });
    case 'pipe_making': return t('analytics.prod.pipes', { n: countGroup(made.outCount) });
    default: return t('analytics.export.coils', { n: countGroup(made.outCount) });
  }
}

/** The download icon: the Export screen on Period (P5); only with Export Excel. */
export function ExportAction() {
  const router = useRouter();
  const { t } = useText();
  return (
    <Operation op="analytics.export">
      <Appbar.Action icon="download" accessibilityLabel={t('analytics.prod.export')}
        onPress={() => router.push({ pathname: '/analytics-export', params: { mode: 'period' } } as Href)} />
    </Operation>
  );
}

/** Loading, "Update needed" before the function is applied (L-46), or the failed message with Retry. */
export function ProductionState({ query, children }: {
  query: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; children: ReactNode;
}) {
  const { t } = useText();
  if (query.isError) {
    return (
      <View style={f.message}>
        <Text style={f.messageText}>
          {isNotApplied(query.error as { code?: string }) ? t('analytics.prod.notApplied') : t('analytics.loadFailed')}
        </Text>
        <Button mode="outlined" onPress={() => void query.refetch()}>{t('common.retry')}</Button>
      </View>
    );
  }
  if (query.isLoading) return <View style={f.message}><ActivityIndicator color={c.primary} /></View>;
  return <>{children}</>;
}
