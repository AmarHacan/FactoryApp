import { useMemo, useRef } from 'react';
import { Dimensions, PanResponder, type GestureResponderHandlers } from 'react-native';
import { claimsSwipe, swipeDirection, swipeTarget } from './tab-swipe';

/**
 * NAV-001 (FR-NAV-001–005): spread the result on a process screen's existing root View; no new View, so the layout is
 * unchanged. `keys` = the visible tabs in the tab bar's order; a swipe calls `onSelect` exactly as a tap on that tab.
 * The screen asks for the gesture only in the bubble phase, so sideways-scrolling content, vertical scroll and
 * pull-to-refresh keep their touches, and gives it back whenever asked.
 */
export function useTabSwipe<K extends string>(keys: readonly K[], current: K, onSelect: (key: K) => void): GestureResponderHandlers {
  const latest = useRef({ keys, current, onSelect });
  latest.current = { keys, current, onSelect };
  return useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, move) => latest.current.keys.length > 1 && claimsSwipe(move, Dimensions.get('window').width),
    onPanResponderTerminationRequest: () => true,
    onPanResponderRelease: (_, release) => {
      const direction = swipeDirection(release);
      if (!direction) return;
      const { keys: visible, current: now, onSelect: select } = latest.current;
      const target = swipeTarget(visible, now, direction);
      if (target !== null) select(target);
    },
  }).panHandlers, []);
}
