import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAdmin } from '@/src/features/access/guards';
import { accessColors as c, AdminGroup, AdminRow } from '@/src/features/access/ui';
import { useOpeningSummary } from '@/src/features/opening/hooks';
import { formatKg, shippedStages, STAGES } from '@/src/features/opening/opening-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Settings → Opening stock (docs/39 FR-OPN-002, 003, 010; OS-ALL-STAGES): the stages by process in factory order, each
 * with where its items show up and what has been entered. Tapping a stage opens its Add screen. Admin only.
 * Only the stages whose database part is applied are listed (owner 30 Nov: step by step; PM: no row opens an unbuilt screen).
 */
export default function OpeningStockRoute() {
  return <RequireAdmin><OpeningStockScreen /></RequireAdmin>;
}

function OpeningStockScreen() {
  const router = useRouter();
  const back = () => router.navigate('/settings');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const summary = useOpeningSummary(true);
  const shipped = shippedStages(summary.data?.part ?? 0);
  const stages = STAGES.filter((stage) => shipped.includes(stage.id));
  const processes = [...new Set(stages.map((stage) => stage.process))];
  const totals = Object.values(summary.data?.items ?? {}).reduce((sum, item) => ({ count: sum.count + item.count, kg: sum.kg + item.kg }), { count: 0, kg: 0 });

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title="Opening stock" titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.intro}>
          Count what is on the floor today. Tap the stage an item is in and enter it. You don&apos;t need to know where it came from.
        </Text>
        {summary.isError ? (
          <View style={s.message}>
            <Text style={s.info}>Couldn&apos;t load opening stock. Check your connection.</Text>
            <Button mode="outlined" onPress={() => { void summary.refetch(); }}>Retry</Button>
          </View>
        ) : null}
        {summary.data === null ? <Text style={s.info}>Opening stock needs a database update first.</Text> : null}
        {summary.data ? (
          <>
            <View style={s.header}>
              <Text style={s.total}>{totals.count === 0 ? 'Nothing entered yet' : `${totals.count} item${totals.count === 1 ? '' : 's'} · ${formatKg(totals.kg)} kg`}</Text>
              <Text style={s.info}>Live as saved</Text>
            </View>
            {processes.map((process) => (
              <AdminGroup key={process} title={process}>
                {stages.filter((stage) => stage.process === process).map((stage, index, list) => {
                  const item = summary.data?.items[stage.id];
                  return (
                    <AdminRow key={stage.id} title={stage.title} subtitle={`Shows in ${stage.joins}`} last={index === list.length - 1}
                      right={item ? `${item.count} · ${formatKg(item.kg)} kg` : '0'}
                      onPress={() => router.push({ pathname: '/opening-stock-add', params: { stage: stage.id } })} />
                  );
                })}
              </AdminGroup>
            ))}
            {stages.length < STAGES.length ? <Text style={s.info}>More stages come in the next updates.</Text> : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 14, padding: 14, paddingBottom: 32 },
  intro: { color: c.body, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  header: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  total: { color: c.fg, fontSize: 15, fontWeight: '700' },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  message: { alignItems: 'flex-start', gap: 10 },
});
