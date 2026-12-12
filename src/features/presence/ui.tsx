import { useRouter, type Href } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Chip, Text } from 'react-native-paper';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { formatDateTime } from '@/src/features/receiving/services/receiving-format';
import { useText } from '@/src/i18n/language';
import { useUserActivity } from './hooks';
import {
  disabledText, lastSavedRoute, lastSavedText, platformText, PRESENCE_FILTERS, screenLabel, type PresenceFilter, type PresenceStatus,
} from './presence-logic';

/** The mark on its own (legend and card): green dot, yellow dot, dark cross (FR-USR-025). */
export function PresenceMark({ status }: { status: PresenceStatus }) {
  return (
    <View style={[s.mark, { backgroundColor: status === 'active' ? c.ok : status === 'away' ? c.away : c.fg }]}>
      {status === 'none' ? <Text style={s.markCross}>✕</Text> : null}
    </View>
  );
}

/** All · Active · Away · No login, with counts, and the legend under it (FR-USR-026, step 16). */
export function PresenceFilters({ filter, counts, onChange }: {
  filter: PresenceFilter; counts: Record<PresenceFilter, number>; onChange: (filter: PresenceFilter) => void;
}) {
  const { t } = useText();
  return (
    <View style={s.filters}>
      <View style={s.chips}>
        {PRESENCE_FILTERS.map((item) => (
          <Chip key={item} selected={filter === item} showSelectedCheck={false} onPress={() => onChange(item)}
            style={filter === item ? s.chipOn : null} accessibilityState={{ selected: filter === item }}>
            {`${counts[item]} ${t(`presence.filter.${item}`)}`}
          </Chip>
        ))}
      </View>
      <View style={s.legend}>
        {(['active', 'away', 'none'] as const).map((item) => (
          <View key={item} style={s.legendItem}>
            <PresenceMark status={item} />
            <Text style={s.legendText}>{t(`presence.legend.${item}`)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function Line({ label, value, onPress }: { label: string; value: string; onPress?: () => void }) {
  const body = (
    <View style={s.line}>
      <Text style={s.label}>{label}</Text>
      <Text style={[s.value, onPress ? s.link : null]}>{value}</Text>
    </View>
  );
  return onPress ? <Pressable onPress={onPress} accessibilityRole="link">{body}</Pressable> : body;
}

/**
 * The Activity card on the user screen (FR-USR-027, step 17), read only: status, the screen while online, last active,
 * with the phone, last sign-in, and the last record saved (tap opens it). Hidden before the migration is applied.
 */
export function ActivityCard({ userId }: { userId: string }) {
  const { t } = useText();
  const router = useRouter();
  const activity = useUserActivity(userId);
  if (activity.isPending) return <View style={s.card}><ActivityIndicator color={c.primary} /></View>;
  if (activity.isError) {
    return (
      <View style={s.card}>
        <Text style={s.label}>{t('presence.card.failed')}</Text>
        <Button mode="outlined" onPress={() => void activity.refetch()} style={s.retry}>{t('common.retry')}</Button>
      </View>
    );
  }
  const card = activity.data;
  if (!card) return null;
  const now = new Date();
  const lang = t.language;
  const route = lastSavedRoute(card.lastSaved);
  // The platform comes from the heartbeat, so it goes with Last active; Signed in is the time only (PM 13 Dec, FR-USR-027).
  const lastActive = card.lastSeenAt
    ? [formatDateTime(card.lastSeenAt, lang), platformText(card.platform, t)].filter(Boolean).join(' · ') : t('presence.never');
  const signedIn = card.lastSignInAt ? formatDateTime(card.lastSignInAt, lang) : t('presence.never');
  return (
    <View style={s.card}>
      <Text style={s.title}>{t('presence.card.title')}</Text>
      <View style={s.line}>
        <Text style={s.label}>{t('presence.card.status')}</Text>
        <View style={s.status}>
          <PresenceMark status={card.status} />
          <Text style={s.value}>{card.disabledAt ? disabledText(card.disabledAt, t)
            : card.lastSeenAt ? t(`presence.status.${card.status}`) : t('presence.never')}</Text>
        </View>
      </View>
      {card.screen ? <Line label={t('presence.card.screen')} value={screenLabel(card.screen, t) ?? ''} /> : null}
      <Line label={t('presence.card.lastActive')} value={lastActive} />
      <Line label={t('presence.card.signedIn')} value={signedIn} />
      <Line label={t('presence.card.lastSaved')}
        value={card.lastSaved ? lastSavedText(card.lastSaved, now, t) : t('presence.card.nothingSaved')}
        onPress={route ? () => router.push(route as Href) : undefined} />
      {card.lastViewed ? (
        <Line label={t('presence.card.lastViewed')}
          value={[card.lastViewed.admin, formatDateTime(card.lastViewed.at, lang)].filter(Boolean).join(' · ')} />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  mark: { alignItems: 'center', borderRadius: 7, height: 14, justifyContent: 'center', width: 14 },
  markCross: { color: c.surface, fontSize: 8, fontWeight: '700', lineHeight: 10 },
  filters: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipOn: { backgroundColor: c.tonal },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 4 },
  legendItem: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  legendText: { color: c.muted, fontSize: 12 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 14, borderWidth: 1, gap: 8, padding: 14 },
  title: { color: c.fg, fontSize: 15, fontWeight: '700' },
  line: { flexDirection: 'row', gap: 12, justifyContent: 'space-between' },
  status: { alignItems: 'center', flexDirection: 'row', flexShrink: 1, gap: 6 },
  label: { color: c.muted, fontSize: 13.5 },
  value: { color: c.fg, flexShrink: 1, fontSize: 13.5, fontWeight: '600', textAlign: 'right' },
  link: { color: c.primary },
  retry: { alignSelf: 'flex-start' },
});
