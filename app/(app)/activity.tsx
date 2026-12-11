import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { RECORD_ROUTE, type EditCard } from '@/src/features/process-edit/edit-logic';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Chip, Dialog, Portal, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { catalogText } from '@/src/features/access/access-logic';
import { ACCESS_CATALOG } from '@/src/features/access/catalog';
import {
  type ActivityFilter, type ActivityRow, activityText, CARD_SCREEN, type DeleteCard, filterActivity, groupByDay, isDeleteCard, removedLines,
} from '@/src/features/inventory-delete/delete-logic';
import { useActivity } from '@/src/features/inventory-delete/hooks';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { formatShortDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { hhmm } from '@/src/features/washing/washing-math';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

const FILTERS: readonly ActivityFilter[] = ['all', 'deleted', 'changed'];

/**
 * Activity (DEL-ACTIVITY, docs/44 FR-DEL-013): a process's deletes, with the reason, who and where the stock went
 * back, and for Pipe making the changes it already records (Correct bundle, cancelled processes). Newest first by day;
 * chips All / Deleted / Changed; tap a delete for the copy of what was removed. Anyone with a view of the process.
 */
export default function ActivityRoute() {
  const { card } = useLocalSearchParams<{ card?: string }>();
  if (!isDeleteCard(card)) return null;
  return <RequireAccess process={card}><ActivityScreen card={card} /></RequireAccess>;
}

function ActivityScreen({ card }: { card: DeleteCard }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const back = () => router.navigate(CARD_SCREEN[card]);
  useBackTo(back);
  const activity = useActivity(card);
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [open, setOpen] = useState<ActivityRow | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await activity.refetch(); } finally { setRefreshing(false); } };

  const process = ACCESS_CATALOG.find((item) => item.id === card);
  const name = process ? catalogText(t, `process.${process.id}`, process.name) : card;
  const rows = filterActivity(activity.data ?? [], filter);
  const today = toIsoDate(new Date());
  const dayTitle = (day: string) => (day === today ? t('del.activity.today') : formatShortDate(day, language));

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('del.activity.title', { process: name })} titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <View style={s.chips}>
          {FILTERS.map((item) => (
            <Chip key={item} selected={filter === item} showSelectedCheck={false} onPress={() => setFilter(item)}
              style={filter === item ? s.chipOn : null} accessibilityState={{ selected: filter === item }}>
              {t(`del.activity.filter.${item}`)}
            </Chip>
          ))}
        </View>
        {activity.isLoading ? <View style={f.message}><ActivityIndicator color={c.primary} /></View> : null}
        {activity.isError ? (
          <View style={f.message}>
            <Text style={f.messageText}>{t('del.activity.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => { void activity.refetch(); }}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {activity.data === null ? <View style={f.message}><Text style={f.messageText}>{t('del.activity.notYet')}</Text></View> : null}
        {activity.data && rows.length === 0 ? <View style={f.message}><Text style={f.messageText}>{t('del.activity.empty')}</Text></View> : null}
        {groupByDay(rows).map((group) => (
          <View key={group.day} style={s.group}>
            <Text style={s.groupTitle}>{dayTitle(group.day)}</Text>
            <View style={f.card}>
              {group.items.map((row, index) => {
                const text = activityText(row, t);
                const deleted = row.kind === 'deleted';
                // A coil edit opens the coil (REC-ACTIVITY); a delete opens the copy of what was removed.
                const draft = row.action === 'edited' && typeof row.summary.draft_id === 'string' ? row.summary.draft_id : null;
                // A process record's edit (EDT-001) opens its record screen.
                const recordRoute = RECORD_ROUTE[card as EditCard];
                const record = row.action === 'edited' && recordRoute && typeof row.summary.record_id === 'string' ? row.summary.record_id : null;
                const openRecord = () => {
                  if (draft) router.push({ pathname: '/receiving-coil', params: { id: draft } });
                  else if (record && recordRoute) router.push({ pathname: recordRoute, params: { id: record } } as Href);
                  else setOpen(row);
                };
                return (
                  <Pressable key={`${row.action}-${row.id}`} disabled={!deleted && !draft && !record}
                    onPress={openRecord}
                    accessibilityRole={deleted || draft || record ? 'button' : undefined}
                    accessibilityLabel={[text.title, text.line, row.reason, hhmm(new Date(row.at))].filter(Boolean).join(', ')}
                    style={({ pressed }) => [s.row, index < group.items.length - 1 && s.line, pressed && f.rowPressed]}>
                    <View style={[s.icon, deleted ? s.iconRed : null]}>
                      <MaterialCommunityIcons name={deleted ? 'trash-can-outline' : 'pencil-outline'} size={18} color={deleted ? c.err : c.onTonal} />
                    </View>
                    <View style={s.body}>
                      <Text style={s.title} numberOfLines={2}>{text.title}</Text>
                      {text.line ? <Text style={s.sub} numberOfLines={2}>{text.line}</Text> : null}
                      {row.reason ? <Text style={s.reason} numberOfLines={3}>{t('del.activity.reason', { reason: row.reason })}</Text> : null}
                    </View>
                    <Text style={s.time}>{hhmm(new Date(row.at))}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>
      <Portal>
        <Dialog visible={open !== null} onDismiss={() => setOpen(null)}>
          <Dialog.Title>{open ? activityText(open, t).title : ''}</Dialog.Title>
          <Dialog.ScrollArea style={s.scroll}>
            <ScrollView contentContainerStyle={s.removed}>
              <Text style={s.sub}>{t('del.activity.removed')}</Text>
              {removedLines(open?.removed ?? null).map((table) => (
                <View key={table.table} style={s.table}>
                  <Text style={s.tableName}>{table.table}</Text>
                  {table.lines.map((line, index) => <Text key={index} style={s.tableLine}>{line}</Text>)}
                </View>
              ))}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions><Button onPress={() => setOpen(null)}>{t('del.close')}</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 14, padding: 14, paddingBottom: 32 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipOn: { backgroundColor: c.tonal },
  group: { gap: 6 },
  groupTitle: { color: c.muted, fontSize: 12.5, fontWeight: '700', paddingHorizontal: 4, textTransform: 'uppercase' },
  row: { alignItems: 'flex-start', flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 12, paddingVertical: 10 },
  line: { borderBottomColor: c.line, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 18, height: 36, justifyContent: 'center', width: 36 },
  iconRed: { backgroundColor: c.errBg },
  body: { flex: 1, gap: 2 },
  title: { color: c.fg, fontSize: 14.5, fontWeight: '600' },
  sub: { color: c.muted, fontSize: 13 },
  reason: { color: c.body, fontSize: 13, fontStyle: 'italic' },
  time: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  scroll: { maxHeight: 420, paddingHorizontal: 0 },
  removed: { gap: 10, paddingHorizontal: 24, paddingVertical: 12 },
  table: { gap: 2 },
  tableName: { color: c.fg, fontSize: 13, fontWeight: '700' },
  tableLine: { color: c.body, fontSize: 13, fontVariant: ['tabular-nums'] },
});
