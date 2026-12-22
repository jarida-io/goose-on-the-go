/**
 * Keeps the row being read in place while a list grows above it, but only once the reader has
 * scrolled down to one. A list still at its top stays there: `maintainVisibleContentPosition`
 * holds the first row, so a header that loads after the rows would be scrolled out of view.
 */

import { useCallback, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** Scrolled less than this counts as still at the top. */
const TOP_SLACK = 8;
const HOLD_FIRST_ROW = { minIndexForVisible: 0 };

/** Spread onto a `FlatList` whose newest rows arrive at the top. */
export function useKeepPlace() {
  const [away, setAway] = useState(false);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setAway(e.nativeEvent.contentOffset.y > TOP_SLACK);
  }, []);
  return {
    maintainVisibleContentPosition: away ? HOLD_FIRST_ROW : undefined,
    onScroll,
    scrollEventThrottle: 16,
  };
}
