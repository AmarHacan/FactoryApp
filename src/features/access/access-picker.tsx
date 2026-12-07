import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Fragment } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import type { TextKey } from '@/src/i18n/text';
import { catalogText, processCount, tickState, toggleKey, type LockedKey } from './access-logic';
import { ACCESS_CATALOG, type AccessKey, type CatalogProcess } from './catalog';

/**
 * Access picker (FR-ACC-002, FR-USR-005): one card per process, always open, with its Views and Operations ticks,
 * straight from the catalog (a new tab shows up here by itself).
 * - Role screen: `value` and `onChange` only.
 * - User screen (USR-006): `locked` = the picked roles' keys, shown ticked, grey and labelled with the role; every other
 *   box is extra access.
 * An operation stays greyed until its view is on (from `value` or `locked`). Delete is red (DEL-ACCESS, FR-DEL-001).
 */
export function AccessPicker({ value, locked = [], onChange, disabled }: {
  value: ReadonlySet<AccessKey>; locked?: readonly LockedKey[]; onChange: (next: Set<AccessKey>) => void; disabled?: boolean;
}) {
  const { t } = useText();
  return (
    <View style={s.list}>
      {(ACCESS_CATALOG as readonly CatalogProcess[]).map((process, index, all) => {
        const count = processCount(process, value, locked);
        // A group heading (Sales, SAL-ACCESS-ROLE) over its first card.
        const heading = process.group && all[index - 1]?.group !== process.group ? process.group : null;
        return (
          <Fragment key={process.id}>
          {heading ? <Text style={s.group}>{catalogText(t, `group.${heading}`, heading)}</Text> : null}
          <View style={s.card}>
            <View style={s.head}>
              <Text style={s.process}>{catalogText(t, `process.${process.id}`, process.name)}</Text>
              <Text style={s.count}>{t('access.count', { on: count.on, total: count.total })}</Text>
            </View>
            <Section title={t('access.views')} items={process.views} value={value} locked={locked} onChange={onChange} disabled={disabled} />
            <Section title={t('access.operations')} items={process.operations} value={value} locked={locked} onChange={onChange} disabled={disabled} />
            {/* FR-ACC-009: adding and changing users and roles stays Admin only, so these cards have a view only. */}
            {process.adminOnly ? <Text style={s.adminOnly}>{t(`access.adminOnly.${process.id}` as TextKey)}</Text> : null}
          </View>
          </Fragment>
        );
      })}
    </View>
  );
}

function Section({ title, items, value, locked, onChange, disabled }: {
  title: string; items: readonly { key: string; label: string; inactive?: boolean; danger?: boolean }[]; value: ReadonlySet<AccessKey>;
  locked: readonly LockedKey[]; onChange: (next: Set<AccessKey>) => void; disabled?: boolean;
}) {
  const { t } = useText();
  const active = items.filter((item) => !item.inactive);
  if (active.length === 0) return null;
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      <View style={s.ticks}>
        {active.map((item) => {
          const key = item.key as AccessKey;
          const state = tickState(key, value, locked);
          const label = catalogText(t, key, item.label);
          const off = disabled || state.disabled;
          return (
            <Pressable key={key} disabled={off} onPress={() => onChange(toggleKey(value, key, locked))}
              accessibilityRole="checkbox" accessibilityState={{ checked: state.checked, disabled: off }}
              accessibilityLabel={`${label}${state.lockedBy ? t('access.fromRole', { role: state.lockedBy }) : ''}`}
              style={({ pressed }) => [s.tick, pressed ? s.pressed : null]}>
              <MaterialCommunityIcons size={22}
                name={state.checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                color={state.lockedBy ? c.outline : state.checked ? c.ok : off ? c.soft : c.outline} />
              <Text style={[s.label, item.danger ? s.labelDanger : null, state.disabled && !state.lockedBy ? s.labelOff : null, state.lockedBy ? s.labelLocked : null]}>{label}</Text>
              {state.lockedBy ? <Text style={s.lockedBy} numberOfLines={1}>{state.lockedBy}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  list: { gap: 10 },
  group: { color: c.fg, fontSize: 13, fontWeight: '700', letterSpacing: 0.5, marginTop: 8, paddingHorizontal: 2, textTransform: 'uppercase' },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 6, paddingBottom: 8, paddingHorizontal: 12, paddingTop: 10 },
  head: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between' },
  process: { color: c.fg, fontSize: 15, fontWeight: '700' },
  count: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  section: { gap: 2 },
  sectionTitle: { color: c.muted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginTop: 4, textTransform: 'uppercase' },
  ticks: { gap: 0 },
  tick: { alignItems: 'center', borderRadius: 8, flexDirection: 'row', gap: 10, minHeight: 44, paddingHorizontal: 2 },
  pressed: { backgroundColor: c.newBg },
  label: { color: c.body, flexShrink: 1, fontSize: 14.5 },
  labelDanger: { color: c.err },
  labelOff: { color: c.outline },
  labelLocked: { color: c.muted },
  lockedBy: { color: c.muted, flexShrink: 1, fontSize: 12, marginLeft: 'auto' },
  adminOnly: { color: c.muted, fontSize: 12.5, lineHeight: 18, marginTop: 2 },
});
