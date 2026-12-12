import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Text } from 'react-native-paper';
import { WithOpeningTag } from '@/src/features/opening/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { formatDecimal } from '@/src/features/receiving/services/receiving-format';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { countText } from '@/src/i18n/text';
import { isNotApplied } from '@/src/lib/not-applied';
import {
  blockedGroups, blockedReason, count, futureSizes, futureSummary, gaugeRange, lineSub, liveSummary, moldSize, stripSize, stripSum,
  type Future, type FutureLine, type LiveGauge, type LiveSize,
} from './future-logic';
import { kgText } from './stock-logic';
import { analyticsStyles as a, ShareBar } from './ui';

type Query = { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };

/** Loading, "Update needed" before PROP-055 is applied (L-46), or the failed message with Retry. */
export function FutureState({ query, children }: { query: Query; children: ReactNode }) {
  const { t } = useText();
  if (query.isError) {
    return (
      <View style={f.message}>
        <Text style={f.messageText}>{isNotApplied(query.error as { code?: string }) ? t('future.notApplied') : t('analytics.loadFailed')}</Text>
        <Button mode="outlined" onPress={() => void query.refetch()}>{t('common.retry')}</Button>
      </View>
    );
  }
  if (query.isLoading) return <View style={f.message}><ActivityIndicator color={c.primary} /></View>;
  return <>{children}</>;
}

/** A row of figures on top of a list; the last one shaded. */
export function SumBar({ items }: { items: { value: string; label: string }[] }) {
  return (
    <View style={s.sum} accessible>
      {items.map((item, index) => (
        <View key={item.label} style={[s.sumCell, index === items.length - 1 && s.sumOn]}>
          <Text style={s.sumValue}>{item.value}</Text>
          <Text style={s.sumLabel}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * Future inventory by size (FI-SIZES, FR-ANL-026; SI-FUTURE, FR-ANL-035): the summary, each size with its total and bar
 * and its gauge lines, then the strips that can't make a pipe yet (FI-NOSIZE, FR-ANL-029). `note` sits under the sizes.
 */
export function FutureList({ future, onLine, note }: { future: Future; onLine: (line: FutureLine) => void; note: string }) {
  const { t } = useText();
  const sizes = futureSizes(future);
  const summary = futureSummary(future);
  const blocked = blockedGroups(future);
  const blockedKg = blocked.reduce((n, group) => n + group.kgMilli, 0);
  if (summary.strips === 0) return <View style={f.message}><Text style={f.messageText}>{t('future.empty')}</Text></View>;
  return (
    <>
      <SumBar items={[
        { value: count(summary.strips), label: t('future.sum.strips') },
        { value: kgText(summary.kgMilli), label: t('analytics.sum.kg') },
        { value: count(summary.sizes), label: t('future.sum.sizes') },
      ]} />
      {sizes.length > 0 ? (
        <View style={f.card}>
          <View style={a.head}>
            <Text style={[f.thText, f.colMain]}>{t('future.col.line')}</Text>
            <Text style={[f.thText, a.count]}>{t('pipe.ui.pipes')}</Text>
            <Text style={[f.thText, a.kg]}>{t('common.col.kg')}</Text>
            <View style={a.chevron} />
          </View>
          {sizes.map((size, sizeIndex) => (
            <View key={size.mold.id}>
              <View style={[a.row, a.line, s.sizeRow]} accessible
                accessibilityLabel={t('future.sizeLabel', { size: size.mold.code, pipes: size.pipes, kg: kgText(size.kgMilli) })}>
                <View style={f.colMain}>
                  <Text style={f.id}>{size.mold.code}
                    <Text style={a.muted}> {[moldSize(size.mold), countText(t, 'future.gaugeCount', size.lines.length)].filter(Boolean).join(' · ')}</Text>
                  </Text>
                  <ShareBar pct={size.bar} />
                </View>
                <Text style={[f.nv, f.nvBold, a.count]}>{count(size.pipes)}</Text>
                <View style={a.kg} />
                <View style={a.chevron} />
              </View>
              {size.lines.map((line, index) => {
                const last = sizeIndex === sizes.length - 1 && index === size.lines.length - 1;
                const also = line.alsoFits.map((other) => other.mold.code).filter((code, i, all) => all.indexOf(code) === i);
                return (
                  <Pressable key={line.key} accessibilityRole="button" onPress={() => onLine(line)}
                    accessibilityLabel={t('future.lineLabel', { size: line.mold.code, gauge: line.gauge.name, pipes: line.pipes, kg: kgText(line.kgMilli) })}
                    style={({ pressed }) => [a.row, !last && a.line, s.gauge, pressed && f.rowPressed]}>
                    <Text style={[s.gaugeName, f.colMain]} numberOfLines={2}>
                      {line.gauge.name}<Text style={a.muted}> · {lineSub(line, t)}</Text>
                      {also.length > 0 ? <Text style={s.or}>  {t('future.or', { size: also.join(', ') })}</Text> : null}
                    </Text>
                    <Text style={[f.nv, a.count]}>{count(line.pipes)}</Text>
                    <Text style={[f.nv, a.kg]}>{kgText(line.kgMilli)}</Text>
                    <MaterialCommunityIcons name="chevron-right" size={18} color={c.outline} />
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      ) : null}
      <Text style={s.note}>{note}{blockedKg > 0 ? ` ${t('future.blockedNote', { kg: kgText(blockedKg) })}` : ''}</Text>
      {blocked.length > 0 ? (
        <>
          <Text style={s.section}>{t('future.blocked')}</Text>
          <View style={f.card}>
            <View style={a.head}>
              <Text style={[f.thText, f.colMain]}>{t('future.col.blocked')}</Text>
              <Text style={[f.thText, a.count]}>{t('future.col.strips')}</Text>
              <Text style={[f.thText, a.kg]}>{t('common.col.kg')}</Text>
            </View>
            {blocked.map((group, index) => (
              <View key={group.key} style={[a.row, index < blocked.length - 1 && a.line]} accessible>
                <View style={f.colMain}>
                  <Text style={f.id}>{stripSize(group)}</Text>
                  <Text style={a.muted}>{blockedReason(group, t)}</Text>
                </View>
                <Text style={[f.nv, a.count]}>{count(group.strips)}</Text>
                <Text style={[f.nv, a.kg]}>{kgText(group.kgMilli)}</Text>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </>
  );
}

/** One size × gauge (FI-STRIPS, FR-ANL-028; SI-FUTURE-SIZE): where the numbers come from, then each strip and its sum. */
export function FutureStrips({ line }: { line: FutureLine }) {
  const { t } = useText();
  return (
    <>
      <View style={s.kpi} accessible>
        <View style={s.kpiMain}>
          <Text style={s.kpiLabel}>{t('future.canMake')}</Text>
          <Text style={s.kpiValue}>{count(line.pipes)}</Text>
        </View>
        <Text style={s.kpiSide}>
          {t('future.stripsKg', { strips: count(line.strips.length), kg: kgText(line.kgMilli) })}{'\n'}{t('future.leftOver', { kg: kgText(line.leftMilli) })}
        </Text>
      </View>
      <View style={[f.card, s.source]}>
        <Text style={s.sourceText}>{t('future.source', { mold: line.mold.code, width: formatDecimal(line.mold.stripWidthMm), gauge: line.gauge.name,
          range: gaugeRange(line.gauge), std: line.gauge.stdKg ? formatDecimal(line.gauge.stdKg) : '—' })}</Text>
      </View>
      <View style={f.card}>
        <View style={a.head}>
          <Text style={[f.thText, f.colMain]}>{t('future.col.strip')}</Text>
          <Text style={[f.thText, s.pipesCol]}>{t('pipe.ui.pipes')}</Text>
        </View>
        {line.strips.map((row, index) => (
          <View key={row.strip.id + (row.strip.machine ?? '')} style={[a.row, index < line.strips.length - 1 && a.line]} accessible>
            <View style={f.colMain}>
              <Text style={f.id}>{row.strip.code}
                <Text style={a.muted}> {stripSize(row.strip)} · {row.strip.machine ? t('future.onMachine', { machine: row.strip.machine }) : t('analytics.stage.strips')}</Text>
              </Text>
              <Text style={a.muted}>{stripSum(row, line.gauge, t)}</Text>
            </View>
            <Text style={[f.nv, f.nvBold, s.pipesCol]}>{countText(t, 'future.pipesCount', row.pipes, { n: count(row.pipes) })}</Text>
          </View>
        ))}
      </View>
      {line.alsoFits.map((other) => (
        <Text key={other.key} style={s.note}>{t('future.alsoFits', { size: other.mold.code, gauge: other.gauge.name, pipes: count(other.pipes) })}</Text>
      ))}
    </>
  );
}

/** Sales › Inventory › Live (SI-LIVE, FR-ANL-034): the summary, then each size with its gauges; a gauge opens its bundles. */
export function LiveList({ sizes }: { sizes: LiveSize[] }) {
  const { t } = useText();
  const summary = liveSummary(sizes);
  if (sizes.length === 0) return <View style={f.message}><Text style={f.messageText}>{t('analytics.empty')}</Text></View>;
  return (
    <>
      <SumBar items={[
        { value: count(summary.pipes), label: t('analytics.sum.pipes') },
        { value: count(summary.free), label: t('live.sum.free') },
        { value: count(summary.bundles), label: t('analytics.sum.bundles') },
      ]} />
      <View style={f.card}>
        <View style={a.head}>
          <Text style={[f.thText, f.colMain]}>{t('analytics.col.sizeGauge')}</Text>
          <Text style={[f.thText, a.count]}>{t('pipe.ui.pipes')}</Text>
          <Text style={[f.thText, a.count]}>{t('live.col.free')}</Text>
          <View style={a.chevron} />
        </View>
        {sizes.map((size, sizeIndex) => (
          <View key={size.key}>
            <View style={[a.row, a.line, s.sizeRow]} accessible
              accessibilityLabel={t('live.sizeLabel', { size: size.code ?? t('pipe.noMold'), pipes: size.pipes, free: size.free })}>
              <Text style={[f.id, f.colMain]}>{size.code ?? t('pipe.noMold')}
                <Text style={a.muted}> {[moldSize(size), t('analytics.bdl', { n: size.bundles })].filter(Boolean).join(' · ')}</Text>
              </Text>
              <Text style={[f.nv, f.nvBold, a.count]}>{count(size.pipes)}</Text>
              <Text style={[f.nv, f.nvBold, a.count]}>{count(size.free)}</Text>
              <View style={a.chevron} />
            </View>
            {size.gauges.map((gauge, index) => (
              <LiveGaugeRow key={gauge.key} gauge={gauge} last={sizeIndex === sizes.length - 1 && index === size.gauges.length - 1} />
            ))}
          </View>
        ))}
      </View>
      <Text style={s.note}>{t('live.note')}</Text>
    </>
  );
}

function LiveGaugeRow({ gauge, last }: { gauge: LiveGauge; last: boolean }) {
  const { t } = useText();
  const [open, setOpen] = useState(false);
  const name = gauge.name ?? t('pipe.noGauge');
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        accessibilityLabel={t('analytics.toggle', { label: t('live.gaugeLabel', { gauge: name, pipes: gauge.pipes, free: gauge.free }) })}
        style={({ pressed }) => [a.row, (!last || open) && a.line, s.gauge, pressed && f.rowPressed]}>
        <Text style={[s.gaugeName, f.colMain]} numberOfLines={1}>{name}<Text style={a.muted}> · {t('analytics.bdl', { n: gauge.bundles.length })}</Text></Text>
        <Text style={[f.nv, a.count]}>{count(gauge.pipes)}</Text>
        <Text style={[f.nv, a.count]}>{count(gauge.free)}</Text>
        <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.outline} />
      </Pressable>
      {open ? gauge.bundles.map((bundle) => (
        <View key={bundle.id} style={[a.row, a.line, a.child]}>
          <View style={f.colMain}>
            <Text style={f.id}>{bundle.code}</Text>
            <WithOpeningTag opening={bundle.isOpening}><Text style={a.muted}>{t('live.bundleSub', { kg: kgText(bundle.kgMilli) })}</Text></WithOpeningTag>
          </View>
          <Text style={[f.nv, a.count]}>{count(bundle.pipes)}</Text>
          <View style={a.count} />
          <View style={a.chevron} />
        </View>
      )) : null}
    </>
  );
}

const s = StyleSheet.create({
  sum: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', overflow: 'hidden' },
  sumCell: { alignItems: 'center', flex: 1, justifyContent: 'center', minHeight: 48, paddingVertical: 4 },
  sumOn: { backgroundColor: c.tonal },
  sumValue: { color: c.fg, fontSize: 16, fontVariant: ['tabular-nums'], fontWeight: '700' },
  sumLabel: { color: c.muted, fontSize: 11 },
  sizeRow: { backgroundColor: c.screen },
  gauge: { minHeight: 40, paddingLeft: 20 },
  gaugeName: { color: c.fg, fontSize: 13.5 },
  or: { color: c.primary, fontSize: 12, fontWeight: '600' },
  note: { color: c.muted, fontSize: 12.5, lineHeight: 18, paddingHorizontal: 4 },
  section: { color: c.fg, fontSize: 14, fontWeight: '700', paddingHorizontal: 4, paddingTop: 6 },
  kpi: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 12, flexDirection: 'row', gap: 10, padding: 14 },
  kpiMain: { flex: 1, gap: 2 },
  kpiLabel: { color: c.onTonal, fontSize: 12.5 },
  kpiValue: { color: c.onTonal, fontSize: 24, fontVariant: ['tabular-nums'], fontWeight: '700' },
  kpiSide: { color: c.onTonal, fontSize: 12.5, textAlign: 'right' },
  source: { padding: 12 },
  sourceText: { color: c.fg, fontSize: 13, lineHeight: 19 },
  pipesCol: { textAlign: 'right', width: 84 },
});
