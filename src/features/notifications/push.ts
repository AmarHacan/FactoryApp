import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { supabase } from '@/src/lib/supabase';
import type { Language } from '@/src/i18n/text';
import type { NoticeKind } from './notification-logic';

/**
 * This phone and phone notifications (docs/43 FR-NTF-007, 008, 010; NTF-003; PROP-034). The phone registers its Expo
 * push token for the person signed in, after Allow and on each app start, in the app language; sign out removes it.
 * Kept on the phone: whether the app has asked once (the Allow prompt never asks again by itself) and whether the
 * person switched phone notifications off here.
 */
const ASKED = 'factoryapp.ntf.asked';
const OFF = 'factoryapp.ntf.off';
const TOKEN = 'factoryapp.ntf.token';

/** What Settings › Notifications shows for this phone. */
export type PhoneState = 'allowed' | 'off' | 'blocked' | 'not_asked';

// Messages that arrive while the app is open show as usual.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

const read = async (key: string) => { try { return await SecureStore.getItemAsync(key); } catch { return null; } };
const write = async (key: string, value: string | null) => {
  try { if (value === null) await SecureStore.deleteItemAsync(key); else await SecureStore.setItemAsync(key, value); } catch { /* kept for next time */ }
};

/** Android shows nothing without a channel, and Android 13 asks only once one exists. */
async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', { name: 'Orders', importance: Notifications.AndroidImportance.HIGH });
}

export async function phoneState(): Promise<PhoneState> {
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  if (status === 'granted') return (await read(OFF)) === '1' ? 'off' : 'allowed';
  if (status === 'denied' || !canAskAgain) return (await read(ASKED)) || !canAskAgain ? 'blocked' : 'not_asked';
  return 'not_asked';
}

/** Whether Home should show the app's own question (NTF-ALLOW): never asked here and not allowed yet. */
export async function shouldAsk(): Promise<boolean> {
  if (await read(ASKED)) return false;
  const { status } = await Notifications.getPermissionsAsync();
  if (status === 'granted') { await write(ASKED, '1'); return false; }
  return true;
}

/** Registers this phone for the signed-in person when allowed and not switched off here. */
export async function registerThisPhone(language: Language): Promise<boolean> {
  if ((await read(OFF)) === '1') return false;
  if ((await Notifications.getPermissionsAsync()).status !== 'granted') return false;
  await ensureChannel();
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
  const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  const { error } = await supabase.rpc('register_push_token', { p_token: token, p_platform: Platform.OS === 'ios' ? 'ios' : 'android', p_lang: language });
  if (error) throw error;
  await write(TOKEN, token);
  return true;
}

/** Allow (NTF-ALLOW → NTF-ALLOW-SYS): Android's own question, then this phone is registered. */
export async function allowOnThisPhone(language: Language): Promise<PhoneState> {
  await write(ASKED, '1');
  await write(OFF, null);
  await ensureChannel();
  const { status } = await Notifications.requestPermissionsAsync();
  if (status === 'granted') await registerThisPhone(language).catch(() => false);
  return phoneState();
}

/** Not now: the app never asks again by itself. */
export const notNow = () => write(ASKED, '1');

/** Sign out, or phone notifications switched off here: this phone stops getting the person's messages. */
export async function forgetThisPhone(switchOff = false): Promise<void> {
  if (switchOff) await write(OFF, '1');
  const token = await read(TOKEN);
  if (!token) return;
  const { error } = await supabase.rpc('remove_push_token', { p_token: token });
  if (!error) await write(TOKEN, null);
}

/** The person's switches (FR-NTF-010): kinds switched off; every other kind is on. */
export async function mutedKinds(): Promise<Set<NoticeKind>> {
  const { data, error } = await supabase.rpc('my_notification_settings');
  if (error) throw error;
  return new Set(((data ?? []) as { kind: NoticeKind; push: boolean }[]).filter((row) => !row.push).map((row) => row.kind));
}

export async function setKindPush(kind: NoticeKind, push: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_notification_push', { p_kind: kind, p_push: push });
  if (error) throw error;
}
