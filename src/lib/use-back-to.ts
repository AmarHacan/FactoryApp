import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/**
 * Every screen is a hidden tab in app/(app)/_layout.tsx, so the phone's back button and Android swipe back follow the
 * tab rule and land on Home (PIP-037). While the screen is focused, this sends them to `go` instead: pass the same
 * function as the screen's ← arrow, so both always go to the same place (and through the same leave-guard, if any).
 */
export function useBackTo(go: () => void): void {
  const latest = useRef(go);
  useEffect(() => { latest.current = go; });
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { latest.current(); return true; });
    return () => subscription.remove();
  }, []));
}
