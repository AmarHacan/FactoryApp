import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/**
 * Screens in the tab navigator stay mounted after you leave them, so a form would show what was typed last time
 * (owner 30 Nov: "new mold shows previous entery values on new mold add"). Use the returned number as the form's `key`:
 * it changes when the screen loses focus, so the next time it opens the form starts fresh.
 */
export function useFreshFormKey(): number {
  const [key, setKey] = useState(0);
  useFocusEffect(useCallback(() => () => setKey((current) => current + 1), []));
  return key;
}
