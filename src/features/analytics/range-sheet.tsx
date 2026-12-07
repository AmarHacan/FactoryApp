import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, HelperText, Modal, Portal, Text } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, zh } from 'react-native-paper-dates';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import { countText, fullDate } from '@/src/i18n/text';
import { customProblem, dayCount, earliestDay, PRESETS, presetRange, previousRange, rangeText, type DateRange, type Preset } from './range-logic';
import { setAnalyticsRange } from './range-store';

registerTranslation('en', en);
registerTranslation('zh', zh);

/** The range button under the dashboard date: "This month · 1–5 Dec" (FR-ANL-018, AN-DASH). */
export function RangeButton({ range, onPress }: { range: DateRange; onPress: () => void }) {
  const { t, language } = useText();
  const label = `${t(`analytics.range.${range.preset}`)} · ${rangeText(range, language)}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('analytics.range.open', { range: label })} onPress={onPress}
      style={({ pressed }) => [s.button, pressed && s.pressed]}>
      <MaterialCommunityIcons name="calendar-range" size={16} color={c.onTonal} />
      <Text style={s.buttonText} numberOfLines={1}>{label}</Text>
      <MaterialCommunityIcons name="chevron-down" size={16} color={c.onTonal} />
    </Pressable>
  );
}

/**
 * AN-RANGE: Today, Yesterday, Last 7 days, This month, Last month or Custom (From and To, both included, up to 12 months
 * back), then Apply. The pick is kept in memory only (range-store.ts).
 */
export function RangeSheet({ visible, range, now, onClose }: { visible: boolean; range: DateRange; now: Date; onClose: () => void }) {
  const { t, language } = useText();
  const [preset, setPreset] = useState<Preset>(range.preset);
  const [from, setFrom] = useState<Date | null>(range.from);
  const [to, setTo] = useState<Date | null>(range.to);
  const [pickOpen, setPickOpen] = useState(false);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setPreset(range.preset); setFrom(range.from); setTo(range.to); }
  }

  const custom = preset === 'custom';
  const problem = custom ? customProblem(from, to, now) : null;
  const chosen = custom ? (from && to && !problem ? presetRange('custom', now, { from, to }) : null) : presetRange(preset, now);
  const apply = () => {
    if (!chosen) return;
    setAnalyticsRange(custom ? { preset, from: chosen.from, to: chosen.to } : { preset });
    onClose();
  };

  return (
    <Portal>
      <Modal visible={visible} onDismiss={onClose} contentContainerStyle={s.sheet}>
        <Text style={s.title}>{t('analytics.range.title')}</Text>
        {PRESETS.map((option) => {
          const on = option === preset;
          const side = option === 'custom' ? t('analytics.range.pickDays') : rangeText(presetRange(option, now), language);
          return (
            <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setPreset(option)}
              style={({ pressed }) => [s.option, on && s.optionOn, pressed && s.pressed]}>
              <MaterialCommunityIcons name={on ? 'radiobox-marked' : 'radiobox-blank'} size={20} color={on ? c.primary : c.outline} />
              <Text style={s.optionText}>{t(`analytics.range.${option}`)}</Text>
              <Text style={s.side}>{side}</Text>
            </Pressable>
          );
        })}
        {custom ? (
          <View style={s.custom}>
            <View style={s.dates}>
              <DateField label={t('analytics.range.from')} value={from ? fullDate(language, from) : ''} onPress={() => setPickOpen(true)} />
              <DateField label={t('analytics.range.to')} value={to ? fullDate(language, to) : ''} onPress={() => setPickOpen(true)} />
            </View>
            <HelperText type="error" visible={problem !== null && problem !== 'missing'} style={s.helper}>
              {problem && problem !== 'missing' ? t(`analytics.range.problem.${problem}`) : ''}
            </HelperText>
          </View>
        ) : null}
        {chosen ? (
          <Text style={s.days}>{t('analytics.range.days', {
            days: countText(t, 'analytics.range.dayCount', dayCount(chosen)), before: rangeText(previousRange(chosen), language) })}</Text>
        ) : null}
        <View style={s.actions}>
          <Button onPress={onClose}>{t('common.cancel')}</Button>
          <Button mode="contained" disabled={!chosen} onPress={apply}>{t('analytics.range.apply')}</Button>
        </View>
      </Modal>
      <DatePickerModal locale={language} mode="range" visible={pickOpen} startDate={from ?? undefined} endDate={to ?? undefined}
        label={t('analytics.range.title')} saveLabel={t('common.select')} validRange={{ startDate: earliestDay(now), endDate: now }}
        onDismiss={() => setPickOpen(false)}
        onConfirm={({ startDate, endDate }) => { setPickOpen(false); setFrom(startDate ?? null); setTo(endDate ?? startDate ?? null); }} />
    </Portal>
  );
}

function DateField({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} onPress={onPress}
      style={({ pressed }) => [s.field, pressed && s.pressed]}>
      <Text style={s.fieldLabel}>{label}</Text>
      <Text style={s.fieldValue}>{value || '–'}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: { alignItems: 'center', alignSelf: 'flex-start', backgroundColor: c.tonal, borderRadius: 16, flexDirection: 'row', gap: 6,
    minHeight: 32, paddingHorizontal: 12 },
  buttonText: { color: c.onTonal, flexShrink: 1, fontSize: 13, fontVariant: ['tabular-nums'], fontWeight: '600' },
  pressed: { opacity: 0.7 },
  sheet: { backgroundColor: c.surface, borderRadius: 16, gap: 2, margin: 16, padding: 16 },
  title: { color: c.fg, fontSize: 17, fontWeight: '700', marginBottom: 6 },
  option: { alignItems: 'center', borderRadius: 8, flexDirection: 'row', gap: 10, minHeight: 44, paddingHorizontal: 6 },
  optionOn: { backgroundColor: c.newBg },
  optionText: { color: c.fg, flex: 1, fontSize: 15 },
  side: { color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  custom: { gap: 0, marginTop: 6 },
  dates: { flexDirection: 'row', gap: 10 },
  field: { borderColor: c.line, borderRadius: 8, borderWidth: 1, flex: 1, gap: 2, padding: 10 },
  fieldLabel: { color: c.muted, fontSize: 12 },
  fieldValue: { color: c.fg, fontSize: 15, fontVariant: ['tabular-nums'] },
  helper: { paddingHorizontal: 0 },
  days: { color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'], marginTop: 6 },
  actions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 10 },
});
