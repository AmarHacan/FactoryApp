import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Fragment, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { WithOpeningTag } from '@/src/features/opening/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { pipeFilterOn, pipeView, NO_PIPE_FILTER, type PipeFilter } from '@/src/features/analytics/pipe-filter';
import { PipeChips, PipeInventoryList } from '@/src/features/analytics/pipe-inventory-ui';
import {
  bundleTotals, inventoryRow, matchesBundle, sizeBundleRow, sizeCard, sizeLockText, yardPart, type InventoryBundle, type InventorySize,
} from './pipe-logic';

/**
 * Pipe making › Inventory (docs/35 FR-PIP-016 revised 4 Dec; PIP-038; PIP-040 FR-PIP-043–045). The tab takes the Analytics
 * layout from the shared view (pipe-inventory-ui): totals on top, each pipe size with its bar, largest kg first, and its
 * gauges under it with bundles, opening, Sales locks (docs/41 FR-SAL-023) and below / above. The filter chips sit on top;
 * a gauge opens the size screen. With text in the search it shows the matching bundles, still filtered, as one list. An
 * opening bundle shows the grey Opening tag where the machine would be (docs/39 FR-OPN-011).
 */
export function InventoryTab({ bundles, locks, search, filter, onFilter, empty, onSize, onBundle }: {
  bundles: readonly InventoryBundle[];
  /** Pipes locked to Sales orders per size (docs/41 FR-SAL-023); null or undefined while not known. */
  locks?: ReadonlyMap<string, number> | null;
  search: string;
  /** The filter chips (PIP-040); the screen keeps them, so they reset when it is left. */
  filter: PipeFilter;
  onFilter: (filter: PipeFilter) => void;
  /** Shown when nothing is listed (it says when that is because of the search). */
  empty: (text: string) => ReactNode;
  onSize: (key: string) => void;
  onBundle: (id: string) => void;
}) {
  const { t } = useText();
  if (bundles.length === 0) return empty(t('pipe.ui.noBundles'));
  const view = pipeView(bundles, filter, locks, t);
  const chips = <PipeChips view={view} filter={filter} onChange={onFilter} canFree={Boolean(locks)} />;
  if (search.trim()) {
    const shown = view.shown.filter((bundle) => matchesBundle(bundle, search));
    if (shown.length === 0) return <>{chips}{empty(pipeFilterOn(filter) ? t('pipeInv.none') : t('pipe.ui.noBundles'))}</>;
    return (
      <>
        {chips}
        <View style={f.card}>
          <Head title={t('pipe.ui.head.bundle')} />
          {shown.map((bundle, index) => {
            const row = inventoryRow(bundle, t);
            return (
              <Row key={bundle.id} label={bundle.code} last={index === shown.length - 1} pipes={row.pipes} kg={row.kg}
                onPress={() => onBundle(bundle.id)} sub={row.sub} opening={bundle.isOpening} title={<>
                  {bundle.code}
                  {row.tag ? <Text style={bundle.tolerance === 'below' ? s.tagBelow : s.tagAbove}> {row.tag}</Text> : null}
                  {row.corrected ? <EditedTag /> : null}
                </>} />
            );
          })}
        </View>
        <Text style={f.info}>{t('pipe.ui.totalsDot', { totals: bundleTotals(shown, t) })}</Text>
      </>
    );
  }
  return (
    <>
      {chips}
      <PipeInventoryList view={view} filter={filter} locks={locks} onGauge={onSize} onClear={() => onFilter(NO_PIPE_FILTER)} />
    </>
  );
}

/** One size (step 13a): mold, size and gauge with its totals and standard, then its bundles, newest first. */
export function SizeBundles({ size, locked, note, onBundle, wrap }: {
  size: InventorySize;
  /** Under the top card: the carried filter's line with Show all (PIP-040, FR-PIP-046). */
  note?: ReactNode;
  /** Pipes of this size locked to Sales orders (FR-SAL-023); undefined while not known. */
  locked?: number;
  onBundle: (id: string) => void;
  /** Wraps a bundle's row, e.g. in a SwipeRow for Delete (docs/44 D6, DEL-PIPE). */
  wrap?: (id: string, row: ReactNode) => ReactNode;
}) {
  const { t } = useText();
  const card = sizeCard(size, t);
  const lock = sizeLockText(size.bundles.reduce((n, b) => n + yardPart(b).pipes, 0), locked, t);
  return (
    <>
      <View style={[f.card, s.top]}>
        <Text style={s.title}>{card.size}</Text>
        <Text style={s.muted}>{card.totals}</Text>
        {lock ? <Text style={[s.muted, lock.gap ? s.below : null]}>{lock.text}</Text> : null}
        {card.standard ? <Text style={s.muted}>{card.standard}</Text> : null}
      </View>
      {note}
      <View style={f.card}>
        <Head title={t('pipe.ui.head.bundle')} />
        {size.bundles.map((bundle, index) => {
          const row = sizeBundleRow(bundle, t);
          const tone = row.tone === 'above' ? s.above : row.tone === 'below' ? s.below : null;
          const line = (
            <Row label={bundle.code} last={index === size.bundles.length - 1} pipes={row.pipes} kg={row.kg}
              onPress={() => onBundle(bundle.id)} tone={row.tone} opening={bundle.isOpening} title={<>{row.id}{row.corrected ? <EditedTag /> : null}</>}
              sub={<Text style={tone}>{row.sub}</Text>} />
          );
          return <Fragment key={bundle.id}>{wrap ? wrap(bundle.id, line) : line}</Fragment>;
        })}
      </View>
      {card.footer ? <Text style={f.info}>{card.footer}</Text> : null}
    </>
  );
}

function Head({ title }: { title: string }) {
  const { t } = useText();
  return (
    <View style={[s.row, s.line]}>
      <Text style={[f.thText, f.colMain]}>{title}</Text>
      <Text style={[f.thText, s.pipes]}>{t('pipe.ui.pipes')}</Text>
      <Text style={[f.thText, s.kg]}>{t('common.col.kg')}</Text>
      <View style={s.chevron} />
    </View>
  );
}

/** An edited (or, before EDT-001, corrected) bundle: the Edited tag of every process (FR-EDT-002). */
function EditedTag() {
  const { t } = useText();
  return <>{' '}<Text style={s.tagEdited}>{` ${t('recEdit.tag')} `}</Text></>;
}

/** A tappable row: title and line, pipes, kg and ›. A tone colours the whole row (red above, yellow below). */
function Row({ label, title, sub, pipes, kg, last, tone, opening = false, onPress }: {
  label: string; title: ReactNode; sub: ReactNode; pipes: string; kg: string; last: boolean; tone?: 'above' | 'below' | null;
  opening?: boolean; onPress: () => void;
}) {
  const { t } = useText();
  const color = tone === 'above' ? s.above : tone === 'below' ? s.below : null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('pipe.ui.openRow', { label })} onPress={onPress}
      style={({ pressed }) => [s.row, last ? null : s.line, tone === 'above' ? s.aboveRow : tone === 'below' ? s.belowRow : null,
        pressed ? f.rowPressed : null]}>
      <View style={f.colMain}>
        <Text style={[f.id, color]}>{title}</Text>
        <WithOpeningTag opening={opening}><Text style={s.muted}>{sub}</Text></WithOpeningTag>
      </View>
      <Text style={[f.nv, s.pipes, color]}>{pipes}</Text>
      <Text style={[f.nv, s.kg, color]}>{kg}</Text>
      <MaterialCommunityIcons name="chevron-right" size={18} color={color?.color ?? c.outline} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  top: { gap: 2, paddingHorizontal: 12, paddingVertical: 10 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 8, minHeight: 46, paddingHorizontal: 12, paddingVertical: 6 },
  line: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 14, fontWeight: '600' },
  muted: { color: c.muted, fontSize: 12 },
  pipes: { textAlign: 'right', width: 44 },
  kg: { textAlign: 'right', width: 62 },
  chevron: { width: 18 },
  above: { color: c.err },
  below: { color: c.warnFg },
  aboveRow: { backgroundColor: c.errBg },
  belowRow: { backgroundColor: c.warnBg },
  tagBelow: { backgroundColor: c.warnBg, color: c.warnFg, fontSize: 11 },
  tagAbove: { backgroundColor: c.errBg, color: c.err, fontSize: 11 },
  tagEdited: { backgroundColor: c.warnBg, color: c.warnFg, fontSize: 10.5, fontWeight: '600' },
});
