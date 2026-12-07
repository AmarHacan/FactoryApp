import { useMemo, useRef } from 'react';
import { Dimensions, PanResponder, type GestureResponderHandlers } from 'react-native';
import { screenClaims, swipeDirection, swipeFromStart, swipeTarget, type SwipeStart, touchStarted } from './tab-swipe';

/**
 * NAV-001 (FR-NAV-001–005): spread the result on a process screen's existing root View; no new View, so the layout is
 * unchanged. `keys` = the visible tabs in the tab bar's order; a swipe calls `onSelect` exactly as a tap on that tab.
 * The screen asks for the gesture only in the bubble phase, so sideways-scrolling content, vertical scroll and
 * pull-to-refresh keep their touches, and gives it back whenever asked.
 * The start is recorded in the capture phase (never taking the touch), because PanResponder's x0 is 0 until a grant
 * and its dx/dy restart at the grant; claim and release measure from that start (swipeFromStart).
 * A touch that starts on a swipe row (SwipeRow) is left to the row (screenClaims, P-17).
 */
export function useTabSwipe<K extends string>(keys: readonly K[], current: K, onSelect: (key: K) => void): GestureResponderHandlers {
  const latest = useRef({ keys, current, onSelect });
  latest.current = { keys, current, onSelect };
  const start = useRef<SwipeStart>({ x: 0, y: 0 });
  return useMemo(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: (event) => {
      if (event.nativeEvent.touches.length <= 1) {
        start.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
        touchStarted();
      }
      return false;
    },
    onMoveShouldSetPanResponder: (_, move) => latest.current.keys.length > 1
      && screenClaims(swipeFromStart(start.current, move), Dimensions.get('window').width),
    onPanResponderTerminationRequest: () => true,
    onPanResponderRelease: (_, release) => {
      const direction = swipeDirection(swipeFromStart(start.current, release));
      if (!direction) return;
      const { keys: visible, current: now, onSelect: select } = latest.current;
      const target = swipeTarget(visible, now, direction);
      if (target !== null) select(target);
    },
  }).panHandlers, []);
}
