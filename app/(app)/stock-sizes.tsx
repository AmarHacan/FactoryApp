import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { useStock } from '@/src/features/analytics/hooks';
import {
  isStage, kgText, machineStock, sinceDate, sizeGroups, sizeTitle, stageItems, STAGE_UNIT, stockStages, stripMachines, unitText,
  type CoilStage, type StageId, type StockItem,
} from '@/src/features/analytics/stock-logic';
import { hrWait } from '@/src/features/analytics/chart-logic';
import { WaitBars } from '@/src/features/analytics/charts';
import { analyticsStyles as a, StockHeader, StockState } from '@/src/features/analytics/ui';
import { WithOpeningTag } from '@/src/features/opening/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { formatDecimal } from '@/src/features/receiving/services/receiving-format';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { countText } from '@/src/i18n/text';
import { useText } from '@/src/i18n/language';

/**
 * A stage of the Stock report (docs/42 FR-ANL-004, 005; AN-STOCK-COILS, AN-STOCK-STRIPS). Coils and ready strips by
 * width × thickness, largest kg first, with count and kg; coils show the oldest date, strips the machines whose mold and
 * gauge take them ("No machine for {w} mm" in red). On machines lists each machine with the kg left on it. Tapping a row
 * shows its coil or strip IDs in place, so the list needs only the Analytics view.
 */
export default function StockSizesRoute() {
  const { stage } = useLocalSearchParams<{ stage?: string }>();
  return <RequireAccess process="analytics"><StockSizesScreen key={stage ?? ''} /></RequireAccess>;
}

function StockSizesScreen() {
  const router = useRouter();
  const { t, dayMonth } = useText();
  const shortDate = (value: string) => dayMonth(sinceDate(value));
  const params = useLocalSearchParams<{ stage?: string; from?: string }>();
  const stageId: StageId = isStage(params.stage) && params.stage !== 'pipes' ? params.stage : 'hr';
  const back = () => router.navigate(params.from === 'dashboard' ? '/analytics' : '/stock-report');
  const stock = useStock();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await stock.refetch(); } finally { setRefreshing(false); } };
  const stage = stockStages(stock.input).find((item) => item.id === stageId);
  const name = t(`analytics.stage.${stageId}`);
  const known = !stock.loading && !stock.failed;
  const title = known && stage ? t('analytics.sizes.title', { stage: name, kg: kgText(stage.kgMilli) }) : name;

  return (
    <View style={f.screen}>
      <StockHeader title={title} back={back} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <StockState loading={stock.loading} failed={stock.failed} retry={() => void stock.refetch()}>
          {stageId === 'hr' && stage && stage.count > 0 ? <WaitBars bars={hrWait(stageItems('hr', stock.input), new Date())} /> : null}
          {stage && stage.count === 0 ? <View style={f.message}><Text style={f.messageText}>{t('analytics.empty')}</Text></View>
            : stageId === 'on_machines' ? machineList() : sizeList(stageId as CoilStage | 'strips')}
          {stage && stage.count > 0 ? (
            <Text style={f.info}>{t('analytics.footer', { count: unitText(STAGE_UNIT[stageId], stage.count, t), kg: kgText(stage.kgMilli) })}</Text>
          ) : null}
        </StockState>
      </ScrollView>
    </View>
  );

  function sizeList(id: CoilStage | 'strips') {
    const groups = sizeGroups(stageItems(id, stock.input));
    return (
      <View style={f.card}>
        <Head first={t('analytics.col.size')} count={t(id === 'strips' ? 'analytics.col.strips' : 'analytics.col.coils')} />
        {groups.map((group, index) => {
          let sub: ReactNode;
          if (id === 'strips') {
            const machines = stripMachines(group, stock.input.machines);
            sub = machines.length > 0 ? <Text style={a.muted}>{machines.join(' · ')}</Text>
              : <Text style={a.red}>{t('pipe.noMachineFor', { mm: formatDecimal(group.widthMm) })}</Text>;
          } else {
            sub = <Text style={a.muted}>{countText(t, `analytics.date.${id}`, group.items.length, { date: shortDate(group.oldest) })}</Text>;
          }
          return (
            <Group key={group.key} title={sizeTitle(group)} sub={sub} count={String(group.items.length)} kg={kgText(group.kgMilli)}
              last={index === groups.length - 1} mono
              items={group.items.map((item) => <ItemRow key={item.id} item={item} sub={shortDate(item.since)} />)} />
          );
        })}
      </View>
    );
  }

  function machineList() {
    const machines = machineStock(stock.input.machines);
    return (
      <View style={f.card}>
        <Head first={t('analytics.col.machine')} count={t('analytics.col.strips')} />
        {machines.map((machine, index) => (
          <Group key={machine.machineId} title={machine.name} count={String(machine.strips.length)} kg={kgText(machine.kgMilli)}
            last={index === machines.length - 1}
            sub={<Text style={a.muted}>{[machine.mold, machine.gauge].filter(Boolean).join(' · ')}</Text>}
            items={machine.strips.map((strip) => (
              <ItemRow key={strip.stripId} item={{ code: strip.code, kgMilli: strip.leftMilli, isOpening: strip.isOpening }} sub="" />
            ))} />
        ))}
      </View>
    );
  }

}

/** Column heads: the first column, the count column and kg. */
function Head({ first, count }: { first: string; count: string }) {
  const { t } = useText();
  return (
    <View style={a.head}>
      <Text style={[f.thText, f.colMain]}>{first}</Text>
      <Text style={[f.thText, a.count]}>{count}</Text>
      <Text style={[f.thText, a.kg]}>{t('common.col.kg')}</Text>
      <View style={a.chevron} />
    </View>
  );
}

/** A size or machine row; tapping it shows or hides its coils or strips under it. */
function Group({ title, sub, count, kg, items, last, mono = false }: {
  title: string; sub: ReactNode; count: string; kg: string; items: ReactNode[]; last: boolean; mono?: boolean;
}) {
  const { t } = useText();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        accessibilityLabel={t('analytics.toggle', { label: `${title}, ${count}, ${kg} kg` })}
        style={({ pressed }) => [a.row, (!last || open) && a.line, pressed && f.rowPressed]}>
        <View style={f.colMain}>
          <Text style={mono ? f.id : { color: c.fg, fontSize: 14, fontWeight: '600' }}>{title}</Text>
          {sub}
        </View>
        <Text style={[f.nv, a.count]}>{count}</Text>
        <Text style={[f.nv, f.nvBold, a.kg]}>{kg}</Text>
        <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.outline} />
      </Pressable>
      {open ? items : null}
    </>
  );
}

/** One coil or strip under its size or machine: ID (with the Opening tag), its date and kg. */
function ItemRow({ item, sub }: { item: Pick<StockItem, 'code' | 'kgMilli' | 'isOpening'>; sub: string }) {
  return (
    <View style={[a.row, a.line, a.child]}>
      <View style={f.colMain}>
        <WithOpeningTag opening={item.isOpening}><Text style={f.id}>{item.code}</Text></WithOpeningTag>
        {sub ? <Text style={a.muted}>{sub}</Text> : null}
      </View>
      <Text style={[f.nv, a.kg]}>{kgText(item.kgMilli)}</Text>
      <View style={a.chevron} />
    </View>
  );
}
