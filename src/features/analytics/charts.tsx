import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import type { WaitBar } from './chart-logic';
import { columnTotals, previousRange, rangeText, type Column, type DateRange } from './range-logic';
import { countGroup, kgText, share, unitText } from './stock-logic';

const CHART_HEIGHT = 96;

/**
 * Pipes made per day (FR-ANL-009, 018): a column per day of the range (per month over 62 days), the period before as a
 * dashed mark on each column, today's column lighter. Tapping a column shows it and the same span before.
 */
export function PerDayChart({ columns, range, known }: { columns: readonly Column[]; range: DateRange; known: boolean }) {
  const { t, dayMonth, language } = useText();
  const [picked, setPicked] = useState<number | null>(null);
  const totals = columnTotals(columns);
  const max = Math.max(1, ...columns.map((column) => Math.max(column.pipes, column.lastPipes ?? 0)));
  const chosen = picked === null ? null : columns[picked] ?? null;
  const month = range.preset === 'thisMonth';
  const before = rangeText(previousRange(range), language);
  const span = (from: Date | null, to: Date | null) =>
    (!from || !to ? '–' : from.getTime() === to.getTime() ? dayMonth(from) : rangeText({ from, to }, language));
  const text = (column: Column) => t('analytics.perDay.picked', {
    day: span(column.from, column.to), pipes: countGroup(column.pipes),
    lastDay: span(column.lastFrom, column.lastTo), last: column.lastPipes === null ? '–' : countGroup(column.lastPipes) });
  const first = columns[0];
  const last = columns[columns.length - 1];
  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={s.title}>{t('analytics.perDay.title')}</Text>
        <Text style={s.muted}>{!known ? '–' : month
          ? t('analytics.perDay.totals', { pipes: countGroup(totals.pipes), last: countGroup(totals.lastPipes) })
          : t('analytics.perDay.totalsBefore', { pipes: countGroup(totals.pipes), before, last: countGroup(totals.lastPipes) })}</Text>
      </View>
      <View style={s.chart}>
        {columns.map((column, index) => (
          <Pressable key={column.from.getTime()} style={s.slot} onPress={() => setPicked(index === picked ? null : index)}
            accessibilityRole="button" accessibilityLabel={text(column)}>
            <View style={[s.column, { height: `${(column.pipes / max) * 100}%` }, column.today && s.today, index === picked && s.picked]} />
            {column.lastPipes !== null ? <View style={[s.lastMark, { bottom: `${(column.lastPipes / max) * 100}%` }]} /> : null}
          </Pressable>
        ))}
      </View>
      {first && last ? (
        <View style={s.axis}>
          <Text style={s.muted}>{span(first.from, first.to)}</Text>
          {columns.length > 1 ? <Text style={s.muted}>{span(last.from, last.to)}</Text> : null}
        </View>
      ) : null}
      <View style={s.legend}>
        <View style={s.key} /><Text style={s.muted}>{month ? t('analytics.perDay.this') : rangeText(range, language)}</Text>
        <View style={s.keyLast} /><Text style={s.muted}>{month ? t('analytics.perDay.last') : before}</Text>
      </View>
      {chosen ? <Text style={s.pickedText}>{text(chosen)}</Text> : null}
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
