import { MaterialCommunityIcons } from '@expo/vector-icons';
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import { rowClaims, touchStartedOnRow } from '@/src/lib/tab-swipe';

/** Shared admin parts (roles-flow "Shared parts"): list row, confirm dialog, save footer. */

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Tap-to-open row: icon or initials, name, one grey line, then an arrow or a lock. */
export function AdminRow({ title, subtitle, detail, warn, icon, initials, locked, right, last, status, presence, tag, highlight, onPress }: {
  title: string; subtitle?: string;
  /** Dispatch Ready (SAL-009, FR-DSP-015): more lines under the subtitle, not cut; warn in amber below them. */
  detail?: string; warn?: string;
  icon?: IconName; initials?: string; locked?: boolean; right?: string; last?: boolean;
  /** Users list (FR-USR-002): green dot active, grey dot disabled. */
  status?: 'active' | 'disabled';
  /** Users list (USR-010, FR-USR-025): replaces the dot with green = active now, yellow = away, dark cross = no sign-in today. */
  presence?: 'active' | 'away' | 'none';
  /** Settings lists (Molds, FR-PIP-030): a tag after the title, green when on, grey when off; amber when busy (Manage machines). */
  tag?: { label: string; on: boolean; busy?: boolean };
  /** Just added (FR-SET-004). */
  highlight?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[title, tag?.label, subtitle, detail, warn, status, locked ? 'locked' : null].filter(Boolean).join(', ')}
      style={({ pressed }) => [s.row, !last && s.rowLine, highlight ? s.highlight : null, pressed && onPress ? s.pressed : null]}>
      {initials !== undefined
        ? (
          <View style={[s.avatar, status === 'disabled' ? s.avatarOff : null]}>
            <Text style={s.avatarText}>{initials}</Text>
            {presence
              ? (
                <View style={[s.dot, presence === 'none' ? s.cross : null,
                  { backgroundColor: presence === 'active' ? c.ok : presence === 'away' ? c.away : c.fg }]}>
                  {presence === 'none' ? <Text style={s.crossText}>✕</Text> : null}
                </View>
              )
              : status ? <View style={[s.dot, { backgroundColor: status === 'active' ? c.ok : c.outline }]} /> : null}
          </View>
        )
        : icon ? <MaterialCommunityIcons name={icon} size={22} color={c.primary} style={s.icon} /> : null}
      <View style={s.main}>
        <View style={s.titleLine}>
          <Text style={[s.title, s.titleText, status === 'disabled' || tag?.on === false ? s.titleOff : null]} numberOfLines={1}>{title}</Text>
          {tag ? <Text style={[s.tag, tag.busy ? s.tagBusy : tag.on ? s.tagOn : s.tagOff]}>{tag.label}</Text> : null}
        </View>
        {subtitle ? <Text style={s.subtitle} numberOfLines={2}>{subtitle}</Text> : null}
        {detail ? <Text style={s.subtitle}>{detail}</Text> : null}
        {warn ? <Text style={s.warn}>{warn}</Text> : null}
      </View>
      {right ? <Text style={s.right}>{right}</Text> : null}
      {locked
        ? <MaterialCommunityIcons name="lock-outline" size={18} color={c.outline} />
        : onPress ? <MaterialCommunityIcons name="chevron-right" size={20} color={c.outline} /> : null}
    </Pressable>
  );
}

const SWIPE_WIDTH = 88;

/**
 * Swipe left on a list row (DEL-001, FR-SET-014/015/016): a bin behind the row, red "Delete" or grey "In use". The
 * screen keeps which row is open (one at a time) and closes it on a tap or scroll elsewhere. With no action the row
 * doesn't swipe. Core PanResponder and Animated only: no gesture library is installed. Inside a tab screen the row marks
 * its touch at the start, so the tab swipe leaves it to the row (P-17, src/lib/tab-swipe.ts).
 */
export function SwipeRow({ open, onOpenChange, action, onAction, children }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  action: { label: string; danger: boolean } | null; onAction: () => void; children: ReactNode;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const state = useRef({ open, onOpenChange });
  useEffect(() => { state.current = { open, onOpenChange }; });

  useEffect(() => {
    Animated.spring(x, { toValue: open ? -SWIPE_WIDTH : 0, useNativeDriver: true, bounciness: 0 }).start();
  }, [open, x]);

  const responder = useMemo(() => {
    const settle = (dx: number) => {
      const next = (state.current.open ? -SWIPE_WIDTH : 0) + dx < -SWIPE_WIDTH / 2;
      Animated.spring(x, { toValue: next ? -SWIPE_WIDTH : 0, useNativeDriver: true, bounciness: 0 }).start();
      if (next !== state.current.open) state.current.onOpenChange(next);
    };
    return PanResponder.create({
      // Marks the touch as the row's; never takes it here, so a tap still reaches the row's press.
      onStartShouldSetPanResponderCapture: (event) => {
        if (event.nativeEvent.touches.length <= 1) touchStartedOnRow(state.current.open);
        return false;
      },
      // Sideways moves only, so the list still scrolls; taken from the row's own press. A right swipe on a closed row is
      // left to the tab swipe.
      onMoveShouldSetPanResponderCapture: (_, g) => rowClaims(g, state.current.open),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        x.setValue(Math.min(0, Math.max(-SWIPE_WIDTH * 1.25, (state.current.open ? -SWIPE_WIDTH : 0) + g.dx)));
      },
      onPanResponderRelease: (_, g) => settle(g.dx),
      onPanResponderTerminate: () => settle(0),
    });
  }, [x]);

  if (!action) return <>{children}</>;
  return (
    <View style={s.swipe}>
      <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={action.label}
        style={[s.swipeAction, { backgroundColor: action.danger ? c.err : c.outline }]}>
        <MaterialCommunityIcons name="trash-can-outline" size={22} color="#FFFFFF" />
        <Text style={s.swipeLabel}>{action.label}</Text>
      </Pressable>
      <Animated.View {...responder.panHandlers} style={[s.swipeFront, { transform: [{ translateX: x }] }]}
        accessibilityActions={[{ name: 'delete', label: action.label }]} onAccessibilityAction={onAction}>
        {children}
      </Animated.View>
    </View>
  );
}

/** A titled card of AdminRows (Settings groups, lists). */
export function AdminGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={s.group}>
      {title ? <Text style={s.groupTitle}>{title}</Text> : null}
      <View style={s.card}>{children}</View>
    </View>
  );
}

/** Title, one sentence, Cancel and a red action (delete role, disable user). */
export function ConfirmDialog({ visible, title, body, action, cancel, busy, error, onCancel, onConfirm }: {
  visible: boolean; title: string; body: string; action: string; cancel?: string; busy?: boolean; error?: string | null;
  onCancel: () => void; onConfirm: () => void;
}) {
  const { t } = useText();
  return (
    <Portal>
      <Dialog visible={visible} onDismiss={busy ? undefined : onCancel}>
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.Content style={s.dialogBody}>
          <Text style={s.dialogText}>{body}</Text>
          {error ? <HelperText type="error" visible>{error}</HelperText> : null}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onCancel} disabled={busy}>{cancel ?? t('common.cancel')}</Button>
          <Button onPress={onConfirm} loading={busy} disabled={busy} textColor={c.err}>{action}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

/** Title, what happens, a required reason, Cancel and a red action that stays off until a reason is typed (Delete user). */
export function ReasonConfirmDialog({ visible, title, body, action, busy, error, onCancel, onConfirm }: {
  visible: boolean; title: string; body: string; action: string; busy?: boolean; error?: string | null;
  onCancel: () => void; onConfirm: (reason: string) => void;
}) {
  const { t } = useText();
  const [reason, setReason] = useState('');
  useEffect(() => { if (!visible) setReason(''); }, [visible]);
  const ok = reason.trim().length > 0;
  return (
    <Portal>
      <Dialog visible={visible} onDismiss={busy ? undefined : onCancel}>
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.Content style={s.dialogBody}>
          <Text style={s.dialogText}>{body}</Text>
          <TextInput mode="outlined" label={t('del.reason')} value={reason} onChangeText={setReason} maxLength={200}
            disabled={busy} accessibilityLabel={t('del.reason')} />
          {error ? <HelperText type="error" visible>{error}</HelperText> : null}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onCancel} disabled={busy}>{t('common.cancel')}</Button>
          <Button onPress={() => onConfirm(reason.trim())} loading={busy} disabled={busy || !ok} textColor={c.err}>{action}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

/**
 * Fixed Save button at the bottom; a form-level error shows above it (field errors sit under their fields).
 * `disabled`: nothing to save ("No changes", machine setup FR-SET-011).
 */
export function SaveFooter({ label, busy, error, disabled, onPress }: {
  label: string; busy?: boolean; error?: string | null; disabled?: boolean; onPress: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.footer, { paddingBottom: 12 + insets.bottom }]}>
      {error ? <HelperText type="error" visible style={s.footerError}>{error}</HelperText> : null}
      <Button mode="contained" onPress={onPress} loading={busy} disabled={busy || disabled} style={s.saveBtn} contentStyle={s.saveContent}>{label}</Button>
    </View>
  );
}

export const accessColors = c;

const s = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 60, paddingHorizontal: 14, paddingVertical: 10 },
  rowLine: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  pressed: { backgroundColor: c.newBg },
  highlight: { backgroundColor: c.newBg },
  titleLine: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  titleText: { flexShrink: 1 },
  tag: { borderRadius: 6, fontSize: 11, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1 },
  tagOn: { backgroundColor: '#DDF0E5', color: c.ok },
  tagOff: { backgroundColor: c.soft, color: c.muted },
  tagBusy: { backgroundColor: c.warnBg, color: c.warnFg },
  icon: { width: 26 },
  avatar: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 18, height: 36, justifyContent: 'center', width: 36 },
  avatarText: { color: c.onTonal, fontSize: 13, fontWeight: '700' },
  avatarOff: { opacity: 0.55 },
  dot: { borderColor: c.surface, borderRadius: 6, borderWidth: 2, bottom: -1, height: 12, position: 'absolute', right: -1, width: 12 },
  cross: { alignItems: 'center', borderRadius: 8, height: 16, justifyContent: 'center', width: 16 },
  crossText: { color: c.surface, fontSize: 8, fontWeight: '700', lineHeight: 10 },
  titleOff: { color: c.muted },
  main: { flex: 1, gap: 2, minWidth: 0 },
  title: { color: c.fg, fontSize: 15, fontWeight: '600' },
  subtitle: { color: c.muted, fontSize: 13 },
  warn: { color: c.warnFg, fontSize: 13, fontWeight: '600' },
  right: { color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  swipe: { overflow: 'hidden' },
  swipeAction: { alignItems: 'center', bottom: 0, gap: 2, justifyContent: 'center', position: 'absolute', right: 0, top: 0, width: SWIPE_WIDTH },
  swipeLabel: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  swipeFront: { backgroundColor: c.surface },
  group: { gap: 6 },
  groupTitle: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, paddingHorizontal: 4, textTransform: 'uppercase' },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  dialogBody: { gap: 6 },
  dialogText: { color: c.body, fontSize: 15, lineHeight: 21 },
  footer: { backgroundColor: c.surface, borderTopColor: c.soft, borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 10 },
  footerError: { paddingHorizontal: 0 },
  saveBtn: { borderRadius: 13 },
  saveContent: { minHeight: 52 },
});
