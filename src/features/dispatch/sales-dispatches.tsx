import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Chip, Searchbar, Text } from 'react-native-paper';
import { accessColors as c } from '@/src/features/access/ui';
import { formatLongDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { groupInt } from '@/src/features/sales/order-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { filterSalesDispatches, groupByDay, type DispatchChip, type SalesDispatchRow } from './dispatch-logic';
import { useSalesDispatches } from './hooks';

/**
 * Sales › Dispatches (SAL-010, FR-DSP-026; AH-LIST): posted and cancelled dispatches by day, newest first. The server
 * gives key holders every order's and others their own orders'. Chips Released, More trucks, This week; search by SO,
 * DSP, CHL or customer. A row opens the challan read only (FR-DSP-027). Pipes only: no kg (PM 13 Dec) and no money.
 */
export function SalesDispatches() {
  const router = useRouter();
  const { t, language } = useText();
  const list = useSalesDispatches();
  const [chips, setChips] = useState<Set<DispatchChip>>(new Set());
  const [search, setSearch] = useState('');
  const toggle = (chip: DispatchChip) => setChips((now) => {
    const next = new Set(now);
    if (next.has(chip)) next.delete(chip); else next.add(chip);
    return next;
  });
  const rows = list.data ?? [];
  const days = groupByDay(filterSalesDispatches(rows, chips, search, toIsoDate(new Date())));

  return (
    <>
      <Searchbar placeholder={t('salesDispatch.search')} value={search} onChangeText={setSearch} style={f.search} inputStyle={f.searchInput} />
      <View style={s.chips}>
        {(['released', 'more', 'week'] as const).map((chip) => (
          <Chip key={chip} selected={chips.has(chip)} showSelectedOverlay onPress={() => toggle(chip)}>{t(`salesDispatch.chip.${chip}`)}</Chip>
        ))}
      </View>
      {list.isLoading ? <Text style={s.info}>{t('dispatch.loading')}</Text> : null}
      {list.isError ? (
        <View style={s.message}>
          <Text style={s.info}>{t('dispatch.loadFailed')}</Text>
          <Button mode="outlined" onPress={() => { void list.refetch(); }}>{t('common.retry')}</Button>
        </View>
      ) : null}
      {list.data && days.length === 0 ? <Text style={s.info}>{t(rows.length === 0 ? 'salesDispatch.empty' : 'settingsList.noMatch')}</Text> : null}
      {days.map((group) => (
        <View key={group.day ?? '-'} style={s.day}>
          <Text style={s.section}>{group.day ? formatLongDate(group.day, language) : '–'}</Text>
          <View style={s.card}>
            {group.rows.map((row, index) => (
              <DispatchLine key={row.id} row={row} last={index === group.rows.length - 1}
                onPress={() => router.push({ pathname: '/dispatch-challan', params: { id: row.id, from: 'sales' } })} />
            ))}
          </View>
        </View>
      ))}
      <Text style={s.info}>{t('salesDispatch.note')}</Text>
    </>
  );
}

function DispatchLine({ row, last, onPress }: { row: SalesDispatchRow; last: boolean; onPress: () => void }) {
  const { t } = useText();
  const cancelled = row.status === 'cancelled';
  const released = [t('salesDispatch.released', { n: groupInt(row.released) }),
    row.shortCancelled > 0 ? t('salesDispatch.shortCancelled', { n: groupInt(row.shortCancelled) }) : null].filter(Boolean).join(' · ');
  const outcome = row.short === null ? null : row.moreTrucks ? t('salesDispatch.more') : row.released > 0
    ? released : row.short === 0 ? t('salesDispatch.complete') : null;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.row, last ? null : s.border, pressed ? s.pressed : null]}>
      <Text style={[s.title, cancelled ? s.struck : null]}>
        {[row.code, row.challanCode, row.orderCode].filter(Boolean).join(' · ')}{cancelled ? ` · ${t('dispatch.status.cancelled')}` : ''}
      </Text>
      <Text style={[s.sub, cancelled ? s.struck : null]}>{row.customerName}</Text>
      <Text style={[s.sub, cancelled ? s.struck : null]}>
        {[t('salesDispatch.ofOrdered', { loaded: groupInt(row.loaded), ordered: groupInt(row.ordered) }),
          row.short !== null && row.short > 0 ? t('salesDispatch.short', { n: groupInt(row.short) }) : null].filter(Boolean).join(' · ')}
      </Text>
      {outcome ? <Text style={[row.released > 0 && !row.moreTrucks ? s.amber : s.sub, cancelled ? s.struck : null]}>{outcome}</Text> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  message: { alignItems: 'flex-start', gap: 10 },
  day: { gap: 6 },
  section: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, paddingHorizontal: 4, textTransform: 'uppercase' },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12 },
  row: { gap: 2, paddingVertical: 10 },
  border: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  pressed: { opacity: 0.7 },
  title: { color: c.fg, fontSize: 15, fontWeight: '600' },
  sub: { color: c.muted, fontSize: 13 },
  amber: { color: c.warnFg, fontSize: 13, fontWeight: '600' },
  struck: { textDecorationLine: 'line-through' },
});
