import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Dialog, HelperText, Portal, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';

/** Shared admin parts (roles-flow "Shared parts"): list row, confirm dialog, save footer. */

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Tap-to-open row: icon or initials, name, one grey line, then an arrow or a lock. */
export function AdminRow({ title, subtitle, icon, initials, locked, right, last, status, tag, highlight, onPress }: {
  title: string; subtitle?: string; icon?: IconName; initials?: string; locked?: boolean; right?: string; last?: boolean;
  /** Users list (FR-USR-002): green dot active, grey dot disabled. */
  status?: 'active' | 'disabled';
  /** Settings lists (Molds, FR-PIP-030): a tag after the title, green when on, grey when off; amber when busy (Manage machines). */
  tag?: { label: string; on: boolean; busy?: boolean };
  /** Just added (FR-SET-004). */
  highlight?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[title, tag?.label, subtitle, status, locked ? 'locked' : null].filter(Boolean).join(', ')}
      style={({ pressed }) => [s.row, !last && s.rowLine, highlight ? s.highlight : null, pressed && onPress ? s.pressed : null]}>
      {initials !== undefined
        ? (
          <View style={[s.avatar, status === 'disabled' ? s.avatarOff : null]}>
            <Text style={s.avatarText}>{initials}</Text>
            {status ? <View style={[s.dot, { backgroundColor: status === 'active' ? c.ok : c.outline }]} /> : null}
          </View>
        )
        : icon ? <MaterialCommunityIcons name={icon} size={22} color={c.primary} style={s.icon} /> : null}
      <View style={s.main}>
        <View style={s.titleLine}>
          <Text style={[s.title, s.titleText, status === 'disabled' || tag?.on === false ? s.titleOff : null]} numberOfLines={1}>{title}</Text>
          {tag ? <Text style={[s.tag, tag.busy ? s.tagBusy : tag.on ? s.tagOn : s.tagOff]}>{tag.label}</Text> : null}
        </View>
        {subtitle ? <Text style={s.subtitle} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {right ? <Text style={s.right}>{right}</Text> : null}
      {locked
        ? <MaterialCommunityIcons name="lock-outline" size={18} color={c.outline} />
        : onPress ? <MaterialCommunityIcons name="chevron-right" size={20} color={c.outline} /> : null}
    </Pressable>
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
  titleOff: { color: c.muted },
  main: { flex: 1, gap: 2, minWidth: 0 },
  title: { color: c.fg, fontSize: 15, fontWeight: '600' },
  subtitle: { color: c.muted, fontSize: 13 },
  right: { color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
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
