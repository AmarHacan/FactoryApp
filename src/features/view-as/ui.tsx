import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useText } from '@/src/i18n/language';
import { useViewAs, useViewAsControls } from './hooks';
import { viewName } from './view-as-logic';

/** View as colours (VA-HOME): a dark amber bar and an amber frame, so the view is never mistaken for your own. */
const v = { bar: '#7A4E00', frame: '#F2B705', onBar: '#FFFFFF', onBarMuted: '#FBE7B5' };

/**
 * The banner and frame on every screen while viewing (FR-USR-033, VA-HOME): eye icon, "Viewing as {name}",
 * "{roles} · read only" and Exit, above the app bar; the screens below get no top inset of their own.
 */
export function ViewAsFrame({ children }: { children: ReactNode }) {
  const view = useViewAs();
  const insets = useSafeAreaInsets();
  const { exit } = useViewAsControls();
  const { t } = useText();
  if (!view) return <>{children}</>;
  const roles = view.roles.length > 0 ? view.roles.join(', ') : view.username;
  return (
    <View style={s.root}>
      <View style={[s.bar, { paddingTop: insets.top + 6 }]} accessibilityRole="header">
        <MaterialCommunityIcons name="eye-outline" size={22} color={v.onBar} />
        <View style={s.text}>
          <Text style={s.title} numberOfLines={1}>{t('viewAs.banner', { name: viewName(view) })}</Text>
          <Text style={s.sub} numberOfLines={1}>{t('viewAs.bannerSub', { roles })}</Text>
        </View>
        <Button mode="contained" buttonColor={v.onBar} textColor={v.bar} compact onPress={exit}>{t('viewAs.exit')}</Button>
      </View>
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <View style={s.frame}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

const s = StyleSheet.create({
  root: { backgroundColor: v.frame, flex: 1 },
  bar: { alignItems: 'center', backgroundColor: v.bar, flexDirection: 'row', gap: 10, paddingBottom: 8, paddingHorizontal: 14 },
  text: { flex: 1 },
  title: { color: v.onBar, fontSize: 15, fontWeight: '700' },
  sub: { color: v.onBarMuted, fontSize: 12.5 },
  frame: { borderColor: v.frame, borderLeftWidth: 3, borderRightWidth: 3, borderBottomWidth: 3, flex: 1, overflow: 'hidden' },
});
