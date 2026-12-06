import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { HelperText, Text } from 'react-native-paper';
import { accessColors as c } from '@/src/features/access/ui';

/** The Prices forms' pickers (SAL-PRICE-EDIT, SAL-PRICE-SET): a field that opens a choice, and a choice row. */
export function Select({ label, value, empty, locked, disabled, error, hint, icon, onPress }: {
  label: string; value: string; empty?: boolean; locked?: boolean; disabled?: boolean; error: string | null; hint?: string;
  icon?: 'calendar'; onPress: () => void;
}) {
  return (
    <View>
      <Pressable disabled={disabled || locked} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}, ${value}`}
        style={({ pressed }) => [s.select, error ? s.selectError : null, pressed ? s.pressed : null]}>
        <View style={s.selectMain}>
          <Text style={s.selectLabel}>{label}</Text>
          <Text style={[s.selectValue, empty ? s.placeholder : null]}>{value}</Text>
        </View>
        <MaterialCommunityIcons name={locked ? 'lock-outline' : icon ?? 'menu-down'} size={locked || icon ? 18 : 24} color={c.outline} />
      </Pressable>
      {error || hint ? <HelperText type={error ? 'error' : 'info'} visible>{error ?? hint}</HelperText> : null}
    </View>
  );
}

export function PickRow({ title, subtitle, selected, onPress }: { title: string; subtitle?: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} onPress={onPress}
      style={({ pressed }) => [s.pickRow, pressed ? s.pressed : null]}>
      <MaterialCommunityIcons size={22} name={selected ? 'radiobox-marked' : 'radiobox-blank'} color={selected ? c.primary : c.outline} />
      <View style={s.pickMain}>
        <Text style={s.pickName}>{title}</Text>
        {subtitle ? <Text style={s.pickSub}>{subtitle}</Text> : null}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  select: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.outline, borderRadius: 4, borderWidth: 1,
    flexDirection: 'row', minHeight: 56, paddingHorizontal: 14 },
  selectError: { borderColor: c.err, borderWidth: 2 },
  selectMain: { flex: 1, gap: 2 },
  selectLabel: { color: c.muted, fontSize: 12 },
  selectValue: { color: c.fg, fontSize: 16 },
  placeholder: { color: c.muted },
  pickRow: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 20, paddingVertical: 8 },
  pickMain: { flex: 1, gap: 2 },
  pickName: { color: c.fg, fontSize: 15, fontWeight: '600' },
  pickSub: { color: c.muted, fontSize: 13 },
  pressed: { backgroundColor: c.newBg },
});
