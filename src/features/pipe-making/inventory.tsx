import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { WithOpeningTag } from '@/src/features/opening/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import {
  bundleTotals, inventoryFooter, inventoryRow, inventorySizes, matchesBundle, sizeBundleRow, sizeCard, sizeRow,
  type InventoryBundle, type InventorySize,
} from './pipe-logic';

/**
 * Pipe making › Inventory (docs/35 FR-PIP-016 revised 4 Dec; V3 steps 13, 13a; PIP-038). The tab shows one row per pipe
 * size and gauge; with text in the search it shows the matching bundles as one list. A size opens its bundles, where a
 * bundle outside the tolerance is a whole red (above) or yellow (below) row. An opening bundle shows the grey Opening tag
 * where the machine would be (docs/39 FR-OPN-011).
 */
export function InventoryTab({ bundles, search, empty, onSize, onBundle }: {
  bundles: readonly InventoryBundle[];
  search: string;
  /** Shown when nothing is listed (it says when that is because of the search). */
  empty: (text: string) => ReactNode;
  onSize: (key: string) => void;
  onBundle: (id: string) => void;
}) {
  if (search.trim()) {
    const shown = bundles.filter((bundle) => matchesBundle(bundle, search));
    if (shown.length === 0) return empty('No bundles yet.');
    return (
      <>
        <View style={f.card}>
          <Head title="Bundle · machine · time" />
          {shown.map((bundle, index) => {
            const row = inventoryRow(bundle);
            return (
              <Row key={bundle.id} label={bundle.code} last={index === shown.length - 1} pipes={row.pipes} kg={row.kg}
                onPress={() => onBundle(bundle.id)} sub={row.sub} opening={bundle.isOpening} title={<>
                  {bundle.code}
                  {row.tag ? <Text style={row.tag === 'Below' ? s.tagBelow : s.tagAbove}> {row.tag}</Text> : null}
                  {row.corrected ? <Corrected /> : null}
                </>} />
            );
          })}
        </View>
        <Text style={f.info}>{bundleTotals(shown)}.</Text>
      </>
    );
  }
  if (bundles.length === 0) return empty('No bundles yet.');
  const sizes = inventorySizes(bundles);
  return (
    <>
      <View style={f.card}>
        <Head title="Pipe size · gauge" />
        {sizes.map((size, index) => {
          const row = sizeRow(size);
          return (
            <Row key={size.key} label={size.title} last={index === sizes.length - 1} pipes={row.pipes} kg={row.kg}
              onPress={() => onSize(size.key)} title={size.title} sub={<>
                {row.count}
                {row.above ? <Text style={s.above}> · {row.above}</Text> : null}
                {row.below ? <Text style={s.below}> · {row.below}</Text> : null}
              </>} />
          );
        })}
      </View>
      <Text style={f.info}>{inventoryFooter(bundles)}</Text>
    </>
  );
}

/** One size (step 13a): mold, size and gauge with its totals and standard, then its bundles, newest first. */
export function SizeBundles({ size, onBundle }: { size: InventorySize; onBundle: (id: string) => void }) {
  const card = sizeCard(size);
  return (
    <>
      <View style={[f.card, s.top]}>
        <Text style={s.title}>{card.size}</Text>
        <Text style={s.muted}>{card.totals}</Text>
        {card.standard ? <Text style={s.muted}>{card.standard}</Text> : null}
      </View>
      <View style={f.card}>
        <Head title="Bundle · machine · time" />
        {size.bundles.map((bundle, index) => {
          const row = sizeBundleRow(bundle);
          const tone = row.tone === 'above' ? s.above : row.tone === 'below' ? s.below : null;
          return (
            <Row key={bundle.id} label={bundle.code} last={index === size.bundles.length - 1} pipes={row.pipes} kg={row.kg}
              onPress={() => onBundle(bundle.id)} tone={row.tone} opening={bundle.isOpening} title={<>{row.id}{row.corrected ? <Corrected /> : null}</>}
              sub={<Text style={tone}>{row.sub}</Text>} />
          );
        })}
      </View>
      {card.footer ? <Text style={f.info}>{card.footer}</Text> : null}
    </>
  );
}

function Head({ title }: { title: string }) {
  return (
    <View style={[s.row, s.line]}>
      <Text style={[f.thText, f.colMain]}>{title}</Text>
      <Text style={[f.thText, s.pipes]}>Pipes</Text>
      <Text style={[f.thText, s.kg]}>kg</Text>
      <View style={s.chevron} />
    </View>
  );
}

const Corrected = () => <Text style={s.tagCorrected}> Corrected</Text>;

/** A tappable row: title and line, pipes, kg and ›. A tone colours the whole row (red above, yellow below). */
function Row({ label, title, sub, pipes, kg, last, tone, opening = false, onPress }: {
  label: string; title: ReactNode; sub: ReactNode; pipes: string; kg: string; last: boolean; tone?: 'above' | 'below' | null;
  opening?: boolean; onPress: () => void;
}) {
  const color = tone === 'above' ? s.above : tone === 'below' ? s.below : null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${label}`} onPress={onPress}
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
  tagCorrected: { backgroundColor: c.tonal, color: c.onTonal, fontSize: 11 },
});
