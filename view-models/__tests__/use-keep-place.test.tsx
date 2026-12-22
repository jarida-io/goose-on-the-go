/**
 * Activity opened with its latest-conversation card half hidden on an A57 (2026-12-22): the card
 * loaded after the rows, and the list held its first row in place by scrolling past the card.
 */
import React from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { act, create } from 'react-test-renderer';

import { useKeepPlace } from '../use-keep-place';

function setup() {
  let props!: ReturnType<typeof useKeepPlace>;
  function Probe() {
    props = useKeepPlace();
    return null;
  }
  act(() => {
    create(<Probe />);
  });
  const scrollTo = (y: number) =>
    act(() => props.onScroll({ nativeEvent: { contentOffset: { x: 0, y } } } as NativeSyntheticEvent<NativeScrollEvent>));
  return { held: () => props.maintainVisibleContentPosition, scrollTo };
}

describe('useKeepPlace', () => {
  it('holds nothing at the top, so what loads above the rows is seen', () => {
    const { held, scrollTo } = setup();
    expect(held()).toBeUndefined();
    scrollTo(4);
    expect(held()).toBeUndefined();
  });

  it('holds the row being read once scrolled down, and lets go back at the top', () => {
    const { held, scrollTo } = setup();
    scrollTo(400);
    expect(held()).toEqual({ minIndexForVisible: 0 });
    scrollTo(0);
    expect(held()).toBeUndefined();
  });
});
