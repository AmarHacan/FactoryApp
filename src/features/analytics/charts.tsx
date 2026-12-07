import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import { perDayTotals, type PerDay, type WaitBar } from './chart-logic';
import { countGroup, kgText, share, unitText } from './stock-logic';

const CHART_HEIGHT = 96;

/**
 * Pipes made per day (FR-ANL-009): a column per day this month, last month's figure as a dashed mark on the same day,
 * today's column lighter. Tapping a column shows that day and the same day last month.
 */
export function PerDayChart({ days, now, known }: { days: readonly PerDay[]; now: Date; known: boolean }) {
  const { t, dayMonth } = useText();
  const [picked, setPicked] = useState<number | null>(null);
  const totals = perDayTotals(days);
  const max = Math.max(1, ...days.map((day) => Math.max(day.pipes, day.lastPipes ?? 0)));
  const chosen = days.find((day) => day.day === picked) ?? null;
  const lastDate = (day: number) => new Date(now.getFullYear(), now.getMonth() - 1, day);
  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={s.title}>{t('analytics.perDay.title')}</Text>
        <Text style={s.muted}>{known ? t('analytics.perDay.totals', { pipes: countGroup(totals.pipes), last: countGroup(totals.lastPipes) }) : '–'}</Text>
      </View>
      <View style={s.chart}>
        {days.map((day) => {
          const today = day.day === now.getDate();
          return (
            <Pressable key={day.day} style={s.slot} onPress={() => setPicked(day.day === picked ? null : day.day)}
              accessibilityRole="button" accessibilityLabel={t('analytics.perDay.day', {
                day: dayMonth(new Date(now.getFullYear(), now.getMonth(), day.day)), pipes: countGroup(day.pipes),
                last: day.lastPipes === null ? '–' : countGroup(day.lastPipes) })}>
              <View style={[s.column, { height: `${(day.pipes / max) * 100}%` }, today && s.today, day.day === picked && s.picked]} />
              {day.lastPipes !== null ? <View style={[s.lastMark, { bottom: `${(day.lastPipes / max) * 100}%` }]} /> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={s.axis}>
        <Text style={s.muted}>1</Text>
        <Text style={s.muted}>{now.getDate()}</Text>
      </View>
      <View style={s.legend}>
        <View style={s.key} /><Text style={s.muted}>{t('analytics.perDay.this')}</Text>
        <View style={s.keyLast} /><Text style={s.muted}>{t('analytics.perDay.last')}</Text>
      </View>
      {chosen ? (
        <Text style={s.pickedText}>{t('analytics.perDay.picked', {
          day: dayMonth(new Date(now.getFullYear(), now.getMonth(), chosen.day)), pipes: countGroup(chosen.pipes),
          lastDay: dayMonth(lastDate(chosen.day)), last: chosen.lastPipes === null ? '–' : countGroup(chosen.lastPipes) })}</Text>
      ) : null}
    </View>
  );
}

/** How long HR coils wait (FR-ANL-010): kg bars for 0–7, 8–30 and over 30 days, each with its coil count; over 30 amber. */
export function WaitBars({ bars }: { bars: readonly WaitBar[] }) {
  const { t } = useText();
  const max = Math.max(0, ...bars.map((bar) => bar.kgMilli));
  return (
    <View style={s.card}>
      <Text style={s.title}>{t('analytics.wait.title')}</Text>
      {bars.map((bar) => {
        const label = t(`analytics.wait.${bar.band}`);
        const count = unitText('coil', bar.count, t);
        return (
          <View key={bar.band} style={s.waitRow} accessible accessibilityLabel={`${label}, ${count}, ${t('analytics.kg', { kg: kgText(bar.kgMilli) })}`}>
            <Text style={s.waitLabel}>{label}</Text>
            <View style={s.track}><View style={[s.fill, bar.band === 'older' && s.amber, { width: `${share(bar.kgMilli, max)}%` }]} /></View>
            <Text style={s.waitValue}>{`${kgText(bar.kgMilli)} kg · ${count}`}</Text>
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 8, padding: 12 },
  head: { alignItems: 'baseline', flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between' },
  title: { color: c.fg, fontSize: 14, fontWeight: '600' },
  muted: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  chart: { alignItems: 'flex-end', flexDirection: 'row', gap: 2, height: CHART_HEIGHT },
  slot: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  column: { backgroundColor: c.primary, borderTopLeftRadius: 2, borderTopRightRadius: 2, minHeight: 1 },
  today: { opacity: 0.45 },
  picked: { backgroundColor: c.onTonal },
  lastMark: { borderColor: c.outline, borderStyle: 'dashed', borderTopWidth: 1.5, left: -1, position: 'absolute', right: -1 },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  legend: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  key: { backgroundColor: c.primary, borderRadius: 2, height: 10, width: 10 },
  keyLast: { borderColor: c.outline, borderStyle: 'dashed', borderTopWidth: 1.5, marginLeft: 8, width: 14 },
  pickedText: { color: c.fg, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  waitRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  waitLabel: { color: c.fg, fontSize: 12.5, width: 92 },
  track: { backgroundColor: c.soft, borderRadius: 3, flex: 1, height: 10, overflow: 'hidden' },
  fill: { backgroundColor: c.primary, height: '100%' },
  amber: { backgroundColor: c.warnFg },
  waitValue: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'], textAlign: 'right', width: 120 },
});
