import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Chip, Modal, Portal, Text } from 'react-native-paper';
import { WithOpeningTag } from '@/src/features/opening/ui';
import { sizeBundleRow } from '@/src/features/pipe-making/pipe-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { gaugeLine, sizeChipText, type PipeFilter, type PipeLocks, type PipeView } from './pipe-filter';
import { countGroup, kgText, pipeSizeText, type PipeGauge } from './stock-logic';
import { analyticsStyles as a, ShareBar } from './ui';

/**
 * The pipe inventory view shared by Pipe making › Inventory and Analytics › Pipe inventory (PIP-040; FR-PIP-043–045,
 * FR-ANL-036): the filter chips, the sum bar, each size as a shaded line with its bar and its gauges under it, and the
 * green filter line. Pipe making opens a gauge's size screen (onGauge); Analytics opens its bundles in place.
 */

/** Size ▾, Free to sell, Off weight and Opening, in one row that scrolls sideways (FR-PIP-044). */
export function PipeChips({ view, filter, onChange, canFree }: {
  view: PipeView; filter: PipeFilter; onChange: (filter: PipeFilter) => void;
  /** False while the Sales locks are not known: Free to sell is not offered. */
  canFree: boolean;
}) {
  const { t } = useText();
  const [sheet, setSheet] = useState(false);
  const size = sizeChipText(view, filter.mold, t);
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
        {filter.mold === null ? (
          <Chip compact onPress={() => setSheet(true)} icon="chevron-down" style={s.chip}>{size}</Chip>
        ) : (
          <Chip compact selected showSelectedCheck={false} style={[s.chip, s.on]} onPress={() => setSheet(true)}
            onClose={() => onChange({ ...filter, mold: null })} closeIconAccessibilityLabel={t('pipeInv.clearSize', { size })}>{size}</Chip>
        )}
        {canFree ? <Toggle label={t('pipeInv.free')} on={filter.free} onPress={() => onChange({ ...filter, free: !filter.free })} /> : null}
        <Toggle label={t('pipeInv.off')} on={filter.off} onPress={() => onChange({ ...filter, off: !filter.off })} />
        <Toggle label={t('pipeInv.opening')} on={filter.opening} onPress={() => onChange({ ...filter, opening: !filter.opening })} />
      </ScrollView>
      <Portal>
        <Modal visible={sheet} onDismiss={() => setSheet(false)} contentContainerStyle={s.sheet}>
          <Text style={s.sheetTitle}>{t('pipeInv.sheetTitle')}</Text>
          <SheetRow label={t('pipeInv.allSizes')} side={t('analytics.bdl', { n: view.yard.length })} on={filter.mold === null}
            onPress={() => { onChange({ ...filter, mold: null }); setSheet(false); }} />
          {view.all.map((item) => (
            <SheetRow key={item.key} label={item.code ?? t('pipe.noMold')}
              side={[pipeSizeText(item), t('analytics.bdl', { n: item.bundles })].filter(Boolean).join(' · ')} on={filter.mold === item.key}
              onPress={() => { onChange({ ...filter, mold: item.key }); setSheet(false); }} />
          ))}
        </Modal>
      </Portal>
    </>
  );
}

function Toggle({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return <Chip compact selected={on} showSelectedCheck={false} style={[s.chip, on && s.on]} onPress={onPress}>{label}</Chip>;
}

function SheetRow({ label, side, on, onPress }: { label: string; side: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={onPress}
      style={({ pressed }) => [s.sheetRow, on && s.sheetOn, pressed && f.rowPressed]}>
      <Text style={[s.sheetLabel, on && s.bold]}>{label}</Text>
      <Text style={a.muted}>{side}</Text>
    </Pressable>
  );
}

/** Bundles, pipes and kg of what is shown (FR-PIP-043). */
export function PipeSumBar({ total }: { total: PipeView['total'] }) {
  const { t } = useText();
  return (
    <View style={s.sum} accessible>
      <Sum value={countGroup(total.bundles)} label={t('analytics.sum.bundles')} />
      <Sum value={countGroup(total.pipes)} label={t('analytics.sum.pipes')} />
      <Sum value={kgText(total.kgMilli)} label={t('analytics.sum.kg')} on />
    </View>
  );
}

function Sum({ value, label, on = false }: { value: string; label: string; on?: boolean }) {
  return (
    <View style={[s.sumCell, on && s.sumOn]}>
      <Text style={s.sumValue}>{value}</Text>
      <Text style={s.sumLabel}>{label}</Text>
    </View>
  );
}

/** The green line with Clear (FR-PIP-045), or the nothing-matches message with Clear. */
export function PipeFilterLine({ text, action, onClear }: { text: string; action?: string; onClear: () => void }) {
  const { t } = useText();
  return (
    <View style={s.filterLine}>
      <Text style={s.filterText}>{text}</Text>
      <Pressable accessibilityRole="button" onPress={onClear} hitSlop={8}><Text style={s.clear}>{action ?? t('pipeInv.clear')}</Text></Pressable>
    </View>
  );
}

/**
 * Sum bar, sizes with their gauges, and the filter line. With onGauge a gauge opens its size screen; without it the
 * gauge shows its bundles in place, read-only (Analytics, FR-ANL-011).
 */
export function PipeInventoryList({ view, filter, locks, onGauge, onClear }: {
  view: PipeView; filter: PipeFilter; locks: PipeLocks; onGauge?: (key: string) => void; onClear: () => void;
}) {
  const { t } = useText();
  if (view.shown.length === 0) return <PipeFilterLine text={t('pipeInv.none')} onClear={onClear} />;
  return (
    <>
      <PipeSumBar total={view.total} />
      <View style={f.card}>
        <View style={a.head}>
          <Text style={[f.thText, f.colMain]}>{t('analytics.col.sizeGauge')}</Text>
          <Text style={[f.thText, a.count]}>{t('pipe.ui.pipes')}</Text>
          <Text style={[f.thText, a.kg]}>{t('common.col.kg')}</Text>
          <View style={a.chevron} />
        </View>
        {view.sizes.map((size, sizeIndex) => (
          <View key={size.key}>
            <View style={[a.row, a.line, s.sizeRow]} accessible
              accessibilityLabel={`${size.code ?? t('pipe.noMold')}, ${size.pipes}, ${kgText(size.kgMilli)} kg`}>
              <View style={f.colMain}>
                <Text style={f.id}>{size.code ?? t('pipe.noMold')}
                  <Text style={a.muted}> {[pipeSizeText(size), t('analytics.bdl', { n: size.bundles })].filter(Boolean).join(' · ')}</Text>
                </Text>
                <ShareBar pct={size.bar} />
              </View>
              <Text style={[f.nv, f.nvBold, a.count]}>{countGroup(size.pipes)}</Text>
              <Text style={[f.nv, f.nvBold, a.kg]}>{kgText(size.kgMilli)}</Text>
              <View style={a.chevron} />
            </View>
            {size.gauges.map((gauge, index) => (
              <GaugeRow key={gauge.size.key} gauge={gauge} view={view} locks={locks} off={filter.off} onGauge={onGauge}
                last={sizeIndex === view.sizes.length - 1 && index === size.gauges.length - 1} />
            ))}
          </View>
        ))}
      </View>
      {view.line ? <PipeFilterLine text={view.line} onClear={onClear} /> : null}
    </>
  );
}

/** A gauge under its size (FR-PIP-043): name with below / above, then bundles, opening and locks; pipes and kg. */
function GaugeRow({ gauge, view, locks, off, last, onGauge }: {
  gauge: PipeGauge; view: PipeView; locks: PipeLocks; off: boolean; last: boolean; onGauge?: (key: string) => void;
}) {
  const { t } = useText();
  const [open, setOpen] = useState(false);
  const line = gaugeLine(gauge, view.full, locks, off, t);
  const label = [line.name, line.below, line.above, line.lead, line.lock?.text, String(gauge.pipes), `${kgText(gauge.kgMilli)} kg`]
    .filter(Boolean).join(', ');
  const tap = onGauge ? () => onGauge(gauge.size.key) : () => setOpen(!open);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityState={onGauge ? undefined : { expanded: open }} onPress={tap}
        accessibilityLabel={onGauge ? t('pipe.ui.openRow', { label }) : t('analytics.toggle', { label })}
        style={({ pressed }) => [a.row, (!last || open) && a.line, s.gauge, pressed && f.rowPressed]}>
        <View style={f.colMain}>
          <Text style={s.gaugeName} numberOfLines={1}>
            {line.name}
            {line.below ? <Text style={a.yellow}> · {line.below}</Text> : null}
            {line.above ? <Text style={a.red}> · {line.above}</Text> : null}
          </Text>
          <Text style={a.muted} numberOfLines={2}>
            {line.lead}
            {line.lock ? <Text style={line.lock.gap ? a.yellow : null}> · {line.lock.text}</Text> : null}
          </Text>
        </View>
        <Text style={[f.nv, a.count]}>{countGroup(gauge.pipes)}</Text>
        <Text style={[f.nv, a.kg]}>{kgText(gauge.kgMilli)}</Text>
        <MaterialCommunityIcons name={onGauge ? 'chevron-right' : open ? 'chevron-up' : 'chevron-down'} size={18} color={c.outline} />
      </Pressable>
      {!onGauge && open ? gauge.size.bundles.map((bundle) => {
        const row = sizeBundleRow(bundle, t);
        const tone = row.tone === 'above' ? a.red : row.tone === 'below' ? a.yellow : null;
        return (
          <View key={bundle.id} style={[a.row, a.line, a.child]}>
            <View style={f.colMain}>
              <Text style={[f.id, tone]}>{row.id}</Text>
              <WithOpeningTag opening={bundle.isOpening}><Text style={a.muted}>{row.sub}</Text></WithOpeningTag>
            </View>
            <Text style={[f.nv, a.count, tone]}>{row.pipes}</Text>
            <Text style={[f.nv, a.kg, tone]}>{row.kg}</Text>
            <View style={a.chevron} />
          </View>
        );
      }) : null}
    </>
  );
}

const s = StyleSheet.create({
  chips: { gap: 6, paddingVertical: 2 },
  chip: { backgroundColor: c.surface, borderColor: c.line, borderWidth: 1 },
  on: { backgroundColor: c.tonal, borderColor: c.tonal },
  sheet: { backgroundColor: c.surface, borderRadius: 16, gap: 2, margin: 16, paddingVertical: 12 },
  sheetTitle: { color: c.fg, fontSize: 16, fontWeight: '600', paddingBottom: 6, paddingHorizontal: 16 },
  sheetRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', minHeight: 48, paddingHorizontal: 16 },
  sheetOn: { backgroundColor: c.tonal },
  sheetLabel: { color: c.fg, fontSize: 14 },
  bold: { fontWeight: '600' },
  sum: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', overflow: 'hidden' },
  sumCell: { alignItems: 'center', flex: 1, justifyContent: 'center', minHeight: 48, paddingVertical: 4 },
  sumOn: { backgroundColor: c.tonal },
  sumValue: { color: c.fg, fontSize: 16, fontVariant: ['tabular-nums'], fontWeight: '700' },
  sumLabel: { color: c.muted, fontSize: 11 },
  sizeRow: { backgroundColor: c.screen },
  gauge: { minHeight: 46, paddingLeft: 20 },
  gaugeName: { color: c.fg, fontSize: 13.5 },
  filterLine: { alignItems: 'center', backgroundColor: c.okBg, borderRadius: 10, flexDirection: 'row', gap: 8, justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 10 },
  filterText: { color: c.ok, flex: 1, fontSize: 13 },
  clear: { color: c.ok, fontSize: 13, fontWeight: '700' },
});
