import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { accessColors as c } from '@/src/features/access/ui';
import { useText } from '@/src/i18n/language';
import { english, type Translate } from '@/src/i18n/text';
import { machineStatus, nameInitials, type Machine, type PickOption } from './machines-logic';

/** Free (green), Busy (amber) or Inactive (grey), for AdminRow's tag and the machine card. */
export function statusTag(machine: Pick<Machine, 'isActive' | 'run'>, t: Translate = english) {
  const status = machineStatus(machine);
  const label = t(({ Free: 'machines.status.free', Busy: 'machines.status.busy', Inactive: 'settingsList.inactive' } as const)[status]);
  return { label, on: status !== 'Inactive', busy: status === 'Busy' };
}

/** The machine card on the setup screen: name, status, note. */
export function MachineCard({ machine }: { machine: Machine }) {
  const { t } = useText();
  const tag = statusTag(machine, t);
  return (
    <View style={s.card}>
      <View style={s.cardTitle}>
        <Text style={s.cardName}>{machine.name}</Text>
        <Text style={[s.tag, tag.busy ? s.tagBusy : tag.on ? s.tagOn : s.tagOff]}>{tag.label}</Text>
      </View>
      {machine.note ? <Text style={s.muted}>{machine.note}</Text> : null}
    </View>
  );
}

/** A line in a tinted box: amber note (busy), grey note (inactive). */
export function Notice({ text, tone }: { text: string; tone: 'warn' | 'off' }) {
  return <Text style={[s.notice, tone === 'warn' ? s.noticeWarn : s.noticeOff]}>{text}</Text>;
}

/** The list starts this far below the top of the field (a 56 px field plus a small gap). */
const PANEL_TOP = 60;

/**
 * A field that opens a list directly under it, floating over the content below (nothing moves; FR-PIP-025, owner
 * 30 Nov: "overflow not pushing content below"). The list scrolls inside, about 5 rows high. Without `onToggle` the
 * field is read-only. `top` holds an optional search box and header line.
 */
export function Dropdown({ label, value, hint, open, onToggle, options, selectedId, onPick, top, empty }: {
  label: string; value: string; hint?: string | null; open: boolean; onToggle?: () => void;
  options: readonly PickOption[]; selectedId: string | null; onPick: (id: string) => void; top?: ReactNode; empty?: string;
}) {
  const editable = Boolean(onToggle);
  const [panelHeight, setPanelHeight] = useState(0);
  // Android only delivers touches inside the parent's bounds: while open, the wrapper grows by the list's height
  // (padding) and gives it back (negative margin), so the list can be tapped and nothing below moves.
  const reach = open ? PANEL_TOP + panelHeight : 0;
  return (
    <View style={[s.dropdown, open ? s.dropdownOpen : null, { marginBottom: -reach, paddingBottom: reach }]}>
      <Pressable onPress={onToggle} disabled={!editable} accessibilityRole={editable ? 'button' : undefined}
        accessibilityLabel={`${label}, ${value}`} accessibilityState={{ expanded: open }}
        style={({ pressed }) => [s.field, open ? s.fieldOpen : null, pressed && editable ? s.pressed : null]}>
        <View style={s.fieldMain}>
          <Text style={s.fieldLabel}>{label}</Text>
          <Text style={s.fieldValue}>{value}</Text>
        </View>
        {editable ? <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={22} color={c.outline} /> : null}
      </Pressable>
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
      {open ? (
        <View style={s.panel} onLayout={(event) => setPanelHeight(Math.ceil(event.nativeEvent.layout.height))}>
          {top}
          <ScrollView style={s.panelList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {options.length === 0 && empty ? <Text style={s.panelEmpty}>{empty}</Text> : null}
            {options.map((option) => (
              <Pressable key={option.id} onPress={() => onPick(option.id)} accessibilityRole="radio" disabled={option.disabled}
                accessibilityState={{ selected: option.id === selectedId, disabled: Boolean(option.disabled) }}
                style={({ pressed }) => [s.option, option.id === selectedId ? s.optionOn : null, pressed ? s.pressed : null,
                  option.disabled ? s.optionOff : null]}>
                <Text style={s.optionTitle}>{option.title}</Text>
                <Text style={s.optionSub}>{option.sub}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

/** One operator on the setup screen: saved, new (highlighted, "new · not saved") or to be removed (struck, Undo). */
export function OperatorRow({ initials, name, line, state, onRemove, onUndo }: {
  initials: string; name: string; line: string; state: 'saved' | 'added' | 'removed'; onRemove?: () => void; onUndo?: () => void;
}) {
  const { t } = useText();
  return (
    <View style={[s.opRow, state === 'added' ? s.opAdded : null]}>
      <View style={s.avatar}><Text style={s.avatarText}>{initials}</Text></View>
      <View style={s.opMain}>
        <Text style={[s.opName, state === 'removed' ? s.struck : null]}>{name}</Text>
        <Text style={s.muted}>{state === 'added' ? t('machines.op.new') : state === 'removed' ? t('machines.op.willRemove') : line}</Text>
      </View>
      {state === 'removed'
        ? (onUndo ? <Button compact onPress={onUndo}>{t('machines.op.undo')}</Button> : null)
        : onRemove ? (
          <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={t('machines.op.remove', { name })} hitSlop={8} style={s.remove}>
            <MaterialCommunityIcons name="close" size={20} color={c.outline} />
          </Pressable>
        ) : null}
    </View>
  );
}

/** A person in the Assign operator sheet: initials, name, "on M4 · stays there", and a tick box. */
export function PickRow({ name, sub, checked, onPress }: { name: string; sub: string | null; checked: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={[name, sub].filter(Boolean).join(', ')}
      style={({ pressed }) => [s.pickRow, checked ? s.opAdded : null, pressed ? s.pressed : null]}>
      <View style={s.avatar}><Text style={s.avatarText}>{nameInitials(name)}</Text></View>
      <View style={s.opMain}>
        <Text style={s.opName}>{name}</Text>
        {sub ? <Text style={s.muted}>{sub}</Text> : null}
      </View>
      <MaterialCommunityIcons name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={checked ? c.primary : c.outline} />
    </Pressable>
  );
}

export const machineStyles = StyleSheet.create({
  sectionLabel: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, paddingHorizontal: 4, textTransform: 'uppercase' },
  muted: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
});

const s = StyleSheet.create({
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 2, padding: 14 },
  cardTitle: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  cardName: { color: c.fg, fontSize: 18, fontWeight: '700' },
  tag: { borderRadius: 6, fontSize: 11, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1 },
  tagOn: { backgroundColor: '#DDF0E5', color: c.ok },
  tagOff: { backgroundColor: c.soft, color: c.muted },
  tagBusy: { backgroundColor: c.warnBg, color: c.warnFg },
  muted: { color: c.muted, fontSize: 13 },
  notice: { borderRadius: 10, fontSize: 14, lineHeight: 20, padding: 12 },
  noticeWarn: { backgroundColor: c.warnBg, color: c.warnFg },
  noticeOff: { backgroundColor: c.soft, color: c.body },
  dropdown: { position: 'relative', zIndex: 1 },
  dropdownOpen: { elevation: 8, zIndex: 10 },
  field: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1, flexDirection: 'row',
    minHeight: 56, paddingHorizontal: 14, paddingVertical: 8 },
  fieldOpen: { borderColor: c.primary },
  fieldMain: { flex: 1, gap: 2 },
  fieldLabel: { color: c.muted, fontSize: 12 },
  fieldValue: { color: c.fg, fontSize: 15, fontWeight: '600' },
  hint: { color: c.muted, fontSize: 12, paddingHorizontal: 12, paddingTop: 4 },
  pressed: { backgroundColor: c.newBg },
  panel: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1, elevation: 8, left: 0, overflow: 'hidden',
    position: 'absolute', right: 0, shadowColor: '#000', shadowOffset: { height: 4, width: 0 }, shadowOpacity: 0.15, shadowRadius: 8, top: PANEL_TOP },
  panelList: { maxHeight: 280 },
  panelEmpty: { color: c.muted, fontSize: 14, padding: 14 },
  option: { borderBottomColor: c.soft, borderBottomWidth: 1, gap: 2, minHeight: 56, paddingHorizontal: 14, paddingVertical: 8 },
  optionOn: { backgroundColor: c.newBg },
  optionOff: { opacity: 0.45 },
  optionTitle: { color: c.fg, fontSize: 15, fontWeight: '600' },
  optionSub: { color: c.muted, fontSize: 13 },
  opRow: { alignItems: 'center', borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', gap: 12, minHeight: 60,
    paddingHorizontal: 14, paddingVertical: 8 },
  opAdded: { backgroundColor: c.newBg },
  avatar: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 18, height: 36, justifyContent: 'center', width: 36 },
  avatarText: { color: c.onTonal, fontSize: 13, fontWeight: '700' },
  opMain: { flex: 1, gap: 2, minWidth: 0 },
  opName: { color: c.fg, fontSize: 15, fontWeight: '600' },
  struck: { color: c.muted, textDecorationLine: 'line-through' },
  remove: { padding: 4 },
  pickRow: { alignItems: 'center', borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', gap: 12, minHeight: 56, paddingVertical: 8 },
});
