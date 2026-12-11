import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Button, Dialog, Text } from 'react-native-paper';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import type { TextKey } from '@/src/i18n/text';
import { formatMilli, type SlittingBalance } from './slitting-math';

/** Shared tokens: Big Slitting follows the approved Receiving layout (docs/26, FR-SLT-009 consistency). */
export const slittingColors = c;
export const mono = Platform.select({ android: 'monospace', ios: 'Menlo' });

/** `label`: a name in the text files (LNG-001); screens show t(label). */
type StatusDisplay = { label: TextKey; dot: string };
export const operationStatusDisplay: Record<'in_progress' | 'completed', StatusDisplay> = {
  // Bookkeeping only (DEC-036): only operations saved before that rule can be unfinished.
  in_progress: { label: 'slitting.status.inProgress', dot: c.primary },
  completed: { label: 'slitting.status.completed', dot: c.outline },
};
export const childStatusDisplay: Record<'available' | 'consumed' | 'recorded', StatusDisplay> = {
  available: { label: 'slitting.child.available', dot: c.ok },
  consumed: { label: 'slitting.child.used', dot: c.outline },
  recorded: { label: 'slitting.child.waste', dot: c.warnFg },
};
/** Ledger and History label for a child record; tolerance waste is marked as automatic (FR-SLT-024, 025). */
export function childLabel(child: {
  childType: 'coil' | 'waste'; status: 'available' | 'recorded' | 'consumed'; isToleranceWaste: boolean;
  washState?: 'none' | 'in_washing' | 'washed' | 'in_rolling' | 'rolled';
}): StatusDisplay {
  if (child.isToleranceWaste) return { label: 'slitting.child.toleranceWaste', dot: c.warnFg };
  if (child.childType === 'waste') return childStatusDisplay.recorded;
  // An available coil in or after Acid pickling isn't stock waiting for washing (matches Inventory, FR-SLT-031).
  if (child.status === 'available' && child.washState === 'in_washing') return { label: 'slitting.child.inWashing', dot: c.primary };
  if (child.status === 'available' && child.washState === 'washed') return { label: 'slitting.child.washed', dot: c.outline };
  if (child.status === 'available' && child.washState === 'in_rolling') return { label: 'slitting.child.inRolling', dot: c.primary };
  if (child.status === 'available' && child.washState === 'rolled') return { label: 'slitting.child.rolled', dot: c.outline };
  return childStatusDisplay[child.status];
}

export function StatusLine({ dot, text }: { dot: string; text: string }) {
  return (
    <View style={s.sub}>
      <View style={[s.dot, { backgroundColor: dot }]} />
      <Text style={s.subText} numberOfLines={1}>{text}</Text>
    </View>
  );
}

/** Status tabs with counts. `show` hides tabs the user has no view for (FR-USR-017 d). */
export function CountBar<K extends string>({ items, selected, onSelect, loading, show }: {
  items: { key: K; label: string; count: number }[]; selected: K; onSelect: (key: K) => void; loading: boolean;
  show?: (key: K) => boolean;
}) {
  const { t } = useText();
  return (
    <View style={s.countBar} accessibilityRole="tablist" accessibilityLabel={t('slitting.filter')}>
      {items.filter((item) => !show || show(item.key)).map(({ key, label, count }, index) => {
        const on = key === selected;
        return (
          <Pressable key={key} onPress={() => onSelect(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            accessibilityLabel={t('slitting.tabLabel', { label, count: loading ? t('slitting.tabLoading') : count })}
            style={[s.count, index > 0 ? s.countDivider : null, on ? s.countOn : null]}>
            <Text style={[s.countNum, on ? s.onTonal : null]}>{loading ? '–' : count}</Text>
            <Text style={[s.countLabel, on ? s.onTonal : null]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type MeterTone = 'normal' | 'over' | 'done' | 'info' | 'plain' | 'warn';

function Meter({ label, used, total, unit, left, tone }: {
  label: string; used: number; total: number; unit: string; left: string; tone: MeterTone;
}) {
  const { t } = useText();
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  const amounts = { label, used: formatMilli(used), total: formatMilli(total), unit };
  return (
    <View style={s.meter} accessibilityLabel={t('slitting.meter.a11y', { ...amounts, left })}>
      <View style={s.meterRow}>
        <Text style={s.meterLabel}>{t('slitting.meter', amounts)}</Text>
        <Text style={[s.meterLeft, tone === 'over' ? s.bad : tone === 'done' ? s.ok : tone === 'info' ? s.infoColor
          : tone === 'plain' ? s.plainColor : s.leftColor]}>{left}</Text>
      </View>
      <View style={s.track}>
        <View style={[s.fill, { width: `${pct}%` }, tone === 'over' ? s.fillBad : tone === 'done' ? s.fillDone : tone === 'info' || tone === 'plain' ? s.fillInfo : tone === 'warn' ? s.fillWarn : null]} />
      </View>
    </View>
  );
}

/**
 * Live weight balance (FR-SLT-014), including records already saved. Big slitting shows weight only (the width bar
 * was removed on 2026-11-25, DEC-036); Small slitting passes its width bar as children (FR-SSL-024). Over the
 * parent is red; 0 kg or within the tolerance is green.
 * `info` (Big slitting, SLT-003, FR-SLT-033): information only. "{n} kg over" or "{n} kg under" in amber, green at
 * exactly 0; never red. Small slitting keeps the limits (W7).
 */
export function BalancePanel({ balance, withinTolerance = false, info = false, children }: {
  balance: SlittingBalance; withinTolerance?: boolean; info?: boolean; children?: ReactNode;
}) {
  const { t } = useText();
  if (info) {
    const left = balance.weightLeft;
    return (
      <View style={s.panel}>
        <Meter label={t('slitting.meter.weight')} used={balance.weightUsed} total={balance.parentWeight} unit="kg"
          tone={left === 0 ? 'done' : 'warn'}
          left={left < 0 ? t('slitting.left.over', { kg: formatMilli(-left) })
            : left > 0 ? t('slitting.left.under', { kg: formatMilli(left) })
            : t('slitting.left', { kg: formatMilli(0) })} />
        {children}
      </View>
    );
  }
  const weightOver = balance.weightLeft < 0;
  const finished = balance.weightLeft === 0 || withinTolerance;
  return (
    <View style={[s.panel, weightOver ? s.panelOver : null]}>
      <Meter label={t('slitting.meter.weight')} used={balance.weightUsed} total={balance.parentWeight} unit="kg"
        tone={weightOver ? 'over' : finished ? 'done' : 'normal'}
        left={weightOver ? t('slitting.left.over', { kg: formatMilli(-balance.weightLeft) })
          : withinTolerance && balance.weightLeft > 0 ? t('slitting.left.withinTolerance', { kg: formatMilli(balance.weightLeft) })
          : t('slitting.left', { kg: formatMilli(balance.weightLeft) })} />
      {children}
    </View>
  );
}

/**
 * Width bar (Small slitting Record outputs, FR-SSL-024): information only, never an error. Within the width: neutral;
 * wider than the parent: full and amber, "{n} mm over". Amounts are thousandths of a mm.
 */
export function WidthMeter({ used, total, left }: { used: number; total: number; left: number }) {
  const { t } = useText();
  return (
    <Meter label={t('slitting.meter.width')} used={used} total={total} unit="mm" tone={left < 0 ? 'warn' : 'plain'}
      left={left < 0 ? t('slitting.width.over', { mm: formatMilli(-left) }) : t('slitting.width.left', { mm: formatMilli(left) })} />
  );
}

export const flowStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.screen },
  flex: { flex: 1 },
  appbar: { backgroundColor: c.surface, borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 20, fontWeight: '700' },
  btnShape: { borderRadius: 13 },
  btn: { minHeight: 52 },
  btnSecondary: { minHeight: 44 },
  btnLabel: { fontSize: 15, fontWeight: '600' },
  search: { backgroundColor: c.surface, borderColor: c.line, borderWidth: 1, elevation: 0, height: 44 },
  searchInput: { fontSize: 14, minHeight: 0 },
  grid: { alignItems: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 10 },
  colMain: { flex: 1, minWidth: 0 },
  th: { backgroundColor: c.screen, borderBottomColor: c.soft, borderColor: c.line, borderTopLeftRadius: 12, borderTopRightRadius: 12, borderWidth: 1, height: 30 },
  thText: { color: c.muted, fontSize: 10.5, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase' },
  right: { textAlign: 'right' },
  row: { backgroundColor: c.surface, borderBottomColor: c.soft, borderBottomWidth: 1, borderLeftColor: c.line, borderLeftWidth: 1, borderRightColor: c.line, borderRightWidth: 1, minHeight: 52, paddingVertical: 6 },
  rowLast: { borderBottomColor: c.line, borderBottomLeftRadius: 12, borderBottomRightRadius: 12 },
  rowNew: { backgroundColor: c.newBg },
  rowPressed: { backgroundColor: c.screen },
  tableBody: { backgroundColor: c.surface, borderBottomLeftRadius: 12, borderBottomRightRadius: 12, borderColor: c.line, borderTopWidth: 0, borderWidth: 1 },
  id: { color: c.fg, fontFamily: mono, fontSize: 13, fontWeight: '600' },
  nv: { color: c.body, fontSize: 13, fontVariant: ['tabular-nums'] },
  nvBold: { color: c.fg, fontWeight: '700' },
  nvLeft: { color: c.warnFg, fontWeight: '700' },
  placeholder: { backgroundColor: c.soft, borderRadius: 6, flex: 1, height: 24 },
  message: { alignItems: 'center', gap: 10, padding: 20 },
  messageText: { color: c.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  info: { color: c.muted, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
  note: { backgroundColor: c.warnBg, borderRadius: 10, flexDirection: 'row', gap: 8, padding: 12 },
  noteText: { color: c.warnFg, flex: 1, fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  strip: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', gap: 10, justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  small: { color: c.muted, fontSize: 12 },
  stripMeta: { color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'], lineHeight: 19, textAlign: 'right' },
  dl: { alignItems: 'center', borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 42, paddingHorizontal: 12, paddingVertical: 8 },
  dlLast: { borderBottomWidth: 0 },
  dt: { color: c.muted, flex: 1, fontSize: 14 },
  dd: { color: c.fg, flexShrink: 0, fontSize: 14, fontVariant: ['tabular-nums'], fontWeight: '500', marginLeft: 12, maxWidth: '58%', textAlign: 'right' },
  foot: { backgroundColor: c.surface, borderTopColor: c.soft, borderTopWidth: 1, gap: 8, paddingHorizontal: 16, paddingTop: 10 },
  toastOk: { backgroundColor: c.ok },
  toastError: { backgroundColor: '#B3261E' },
});

const s = StyleSheet.create({
  dialogBody: { gap: 10 },
  dialogError: { color: c.err },
  sub: { alignItems: 'center', flexDirection: 'row', gap: 5, marginTop: 2 },
  subText: { color: c.muted, flexShrink: 1, fontSize: 12 },
  dot: { borderRadius: 4, height: 8, width: 8 },
  countBar: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', overflow: 'hidden' },
  count: { alignItems: 'center', flex: 1, justifyContent: 'center', minHeight: 48, paddingHorizontal: 2, paddingVertical: 4 },
  countDivider: { borderLeftColor: c.soft, borderLeftWidth: 1 },
  countOn: { backgroundColor: c.tonal },
  countNum: { color: c.fg, fontSize: 16, fontVariant: ['tabular-nums'], fontWeight: '700' },
  countLabel: { color: c.muted, fontSize: 11, textAlign: 'center' },
  onTonal: { color: c.onTonal },
  panel: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  panelOver: { borderColor: c.err, borderWidth: 2 },
  meter: { gap: 5 },
  meterRow: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  meterLabel: { color: c.muted, flexShrink: 1, fontSize: 13, fontVariant: ['tabular-nums'] },
  meterLeft: { fontSize: 13, fontVariant: ['tabular-nums'], fontWeight: '700' },
  ok: { color: c.ok },
  bad: { color: c.err },
  leftColor: { color: c.warnFg },
  track: { backgroundColor: c.soft, borderRadius: 4, height: 8, overflow: 'hidden' },
  fill: { backgroundColor: c.primary, borderRadius: 4, height: '100%' },
  fillBad: { backgroundColor: c.err },
  fillDone: { backgroundColor: c.ok },
  fillInfo: { backgroundColor: c.outline },
  fillWarn: { backgroundColor: c.warnFg },
  plainColor: { color: c.fg },
  infoColor: { color: c.muted },
});

/**
 * Confirmation for Complete {parent} on a Not finished coil (FR-SLT-036, W5): it completes whatever is left, keeps the
 * difference and adds no waste record. Completing can't be undone (FR-SLT-029), so it always asks. Render inside a Portal.
 */
export function CompleteDialog({ visible, parentCode, difference, busy, error, onCancel, onConfirm }: {
  visible: boolean; parentCode: string; difference: string;
  busy: boolean; error: string | null; onCancel: () => void; onConfirm: () => void;
}) {
  const { t } = useText();
  return (
    <Dialog visible={visible} onDismiss={busy ? undefined : onCancel}>
      <Dialog.Title>{t('slitting.complete.title', { parent: parentCode })}</Dialog.Title>
      <Dialog.Content style={s.dialogBody}>
        <Text>{t('slitting.complete.body', { parent: parentCode, diff: difference })}</Text>
        {error ? <Text style={s.dialogError} accessibilityRole="alert">{error}</Text> : null}
      </Dialog.Content>
      <Dialog.Actions>
        <Button disabled={busy} onPress={onCancel}>{t('common.cancel')}</Button>
        <Button loading={busy} disabled={busy} onPress={onConfirm}>{busy ? t('slitting.complete.busy') : t('slitting.complete.action', { parent: parentCode })}</Button>
      </Dialog.Actions>
    </Dialog>
  );
}
