import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import { useUnreadCount } from './hooks';
import { badgeText } from './notification-logic';

/**
 * The Home bell (docs/43 FR-NTF-004, NTF-HOME-BELL): top right of Home for every signed-in user, with the red unread
 * count (none at 0, "9+" above 9). It shows once the messages have answered, so a phone that gets this update before
 * the database has the messages (PROP-033 not applied yet) shows no bell.
 */
export function NotificationBell() {
  const router = useRouter();
  const { t } = useText();
  const unread = useUnreadCount();
  if (unread.data === undefined) return null;
  const badge = badgeText(unread.data);
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/notifications')} hitSlop={8}
      accessibilityLabel={unread.data > 0 ? t('ntf.bell.unread', { n: unread.data }) : t('ntf.bell.label')}
      style={({ pressed }) => [s.bell, pressed && s.pressed]}>
      <MaterialCommunityIcons name={unread.data > 0 ? 'bell' : 'bell-outline'} size={24} color={c.fg} />
      {badge ? <View style={s.badge}><Text style={s.badgeText}>{badge}</Text></View> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  bell: { alignItems: 'center', borderRadius: 20, height: 40, justifyContent: 'center', marginRight: 8, width: 40 },
  pressed: { backgroundColor: c.newBg },
  badge: {
    alignItems: 'center', backgroundColor: c.err, borderColor: '#FFFFFF', borderRadius: 9, borderWidth: 1.5, height: 18, justifyContent: 'center',
    minWidth: 18, paddingHorizontal: 3, position: 'absolute', right: 2, top: 3,
  },
  badgeText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '700' },
});
