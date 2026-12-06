import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAccess } from '@/src/features/access/hooks';
import { canOpenScreen } from '@/src/features/access/screens';
import { useMarkRead, useNotifications } from '@/src/features/notifications/hooks';
import {
  groupNotices, noticeIcon, noticeTarget, noticeText, noticeTime, noticeTone, type Notice,
} from '@/src/features/notifications/notification-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Notifications (docs/43 FR-NTF-005, 006; NTF-LIST, NTF-OPEN): the person's own messages of the last 30 days, newest
 * first, grouped Today / Yesterday / Earlier; unread rows are tinted with a dot; the icon shows the kind (red: sent back,
 * rejected, pipes taken; amber: short orders). Opening a row marks it read and opens the screen to act on, which shows
 * the order as it is now; without access to that screen now, Home says so. Open to every signed-in user.
 */
export default function NotificationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const access = useAccess();
  const list = useNotifications();
  const markRead = useMarkRead();
  const [refreshing, setRefreshing] = useState(false);
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const onRefresh = async () => { setRefreshing(true); try { await list.refetch(); } finally { setRefreshing(false); } };
  const notices = list.data ?? [];
  const unread = notices.some((notice) => notice.readAt === null);
  const now = new Date();

  const open = (notice: Notice) => {
    if (notice.readAt === null) markRead.mutate([notice.id]);
    const target = noticeTarget(notice);
    if (!target || !access.ready || !canOpenScreen(target.screen, access)) {
      router.navigate({ pathname: '/dashboard', params: { notice: t('ntf.noAccess') } });
      return;
    }
    router.push({ pathname: target.pathname, params: target.params } as Href);
  };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('ntf.title')} titleStyle={f.title} />
        {unread ? <Button compact onPress={() => markRead.mutate(null)} disabled={markRead.isPending}>{t('ntf.markAll')}</Button> : null}
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        {list.isLoading ? <View style={f.message}><ActivityIndicator color={c.primary} /></View> : null}
        {list.isError ? (
          <View style={f.message}>
            <Text style={f.messageText}>{t('ntf.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => { void list.refetch(); }}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {list.data && notices.length === 0 ? <View style={f.message}><Text style={f.messageText}>{t('ntf.empty')}</Text></View> : null}
        {groupNotices(notices, now).map((group) => (
          <View key={group.group} style={s.group}>
            <Text style={s.groupTitle}>{t(`ntf.group.${group.group}`)}</Text>
            <View style={f.card}>
              {group.items.map((notice, index) => {
                const text = noticeText(notice, t);
                const tone = noticeTone(notice.kind);
                const fresh = notice.readAt === null;
                return (
                  <Pressable key={notice.id} accessibilityRole="button" onPress={() => open(notice)}
                    accessibilityLabel={[fresh ? t('ntf.unread') : null, text.title, text.line, noticeTime(notice.createdAt, now, t)].filter(Boolean).join(', ')}
                    style={({ pressed }) => [s.row, index < group.items.length - 1 && s.line, fresh && s.fresh, pressed && f.rowPressed]}>
                    <View style={[s.icon, tone === 'red' ? s.iconRed : tone === 'amber' ? s.iconAmber : null]}>
                      <MaterialCommunityIcons name={noticeIcon(notice.kind)} size={20}
                        color={tone === 'red' ? c.err : tone === 'amber' ? c.warnFg : c.onTonal} />
                    </View>
                    <View style={s.body}>
                      <Text style={[s.title, fresh && s.titleFresh]} numberOfLines={2}>{text.title}</Text>
                      {text.line ? <Text style={s.sub} numberOfLines={2}>{text.line}</Text> : null}
                    </View>
                    <View style={s.side}>
                      <Text style={s.time}>{noticeTime(notice.createdAt, now, t)}</Text>
                      {fresh ? <View style={s.dot} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 14, padding: 14, paddingBottom: 32 },
  group: { gap: 6 },
  groupTitle: { color: c.muted, fontSize: 12.5, fontWeight: '700', paddingHorizontal: 4, textTransform: 'uppercase' },
  row: { alignItems: 'flex-start', flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 12, paddingVertical: 10 },
  line: { borderBottomColor: c.line, borderBottomWidth: StyleSheet.hairlineWidth },
  fresh: { backgroundColor: c.newBg },
  icon: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 18, height: 36, justifyContent: 'center', width: 36 },
  iconRed: { backgroundColor: c.errBg },
  iconAmber: { backgroundColor: c.warnBg },
  body: { flex: 1, gap: 2 },
  title: { color: c.fg, fontSize: 14.5, fontWeight: '500' },
  titleFresh: { fontWeight: '700' },
  sub: { color: c.muted, fontSize: 13 },
  side: { alignItems: 'flex-end', gap: 6 },
  time: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  dot: { backgroundColor: c.primary, borderRadius: 4, height: 8, width: 8 },
});
