import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState, useSyncExternalStore, type PropsWithChildren } from 'react';
import { asLanguage, dayMonth, textFor, type Language, type Translate } from './text';

/**
 * The app language (LNG-001, FR-LNG-003, 005). After sign-in it is the user's own (my_access().language); it is kept
 * on the phone so the next sign-in screen shows the language of the last user here (a new install: English). Screens
 * read it with useText().
 */
const STORAGE_KEY = 'factoryapp.language';

let current: Language = 'en';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Switches the app language and keeps it as the last user's language on this phone. */
export function setLanguage(next: Language): void {
  if (next !== current) {
    current = next;
    listeners.forEach((listener) => listener());
  }
  void AsyncStorage.setItem(STORAGE_KEY, next).catch(() => undefined);
}

/** Waits for the language kept on the phone before showing anything, so a Chinese user never sees English first. */
export function LanguageProvider({ children }: PropsWithChildren) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => { const language = asLanguage(saved); if (language && language !== current) { current = language; listeners.forEach((l) => l()); } })
      .catch(() => undefined)
      .finally(() => { if (mounted) setLoaded(true); });
    return () => { mounted = false; };
  }, []);
  return loaded ? <>{children}</> : null;
}

export interface TextTools {
  language: Language;
  t: Translate;
  /** "5 Dec" / "12月5日". */
  dayMonth: (date: Date) => string;
}

export function useText(): TextTools {
  const language = useSyncExternalStore(subscribe, () => current);
  return useMemo(() => ({ language, t: textFor(language), dayMonth: (date: Date) => dayMonth(language, date) }), [language]);
}

/** Applies the signed-in user's saved language once it is known (null before PROP-024 is applied: no change). */
export function useApplyLanguage(language: Language | null): void {
  useEffect(() => { if (language) setLanguage(language); }, [language]);
}
