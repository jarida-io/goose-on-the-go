/**
 * A sheet's fields stay above the keyboard. Under edge-to-edge Android never resizes the window,
 * so a sheet that only relied on KeyboardAvoidingView had its password field drawn under the
 * keyboard (Pond Wi-Fi, 2026-12-17). The sheet now lifts by the keyboard's measured height.
 */
import React from 'react';
import { Dimensions, Keyboard, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { InkProvider } from '@jarida/ink/native';

import { InkSheet } from '@/components/ui/ink';

type Listener = (e: { endCoordinates: { height: number } }) => void;
const listeners = new Map<string, Set<Listener>>();
const ios = Platform.OS === 'ios';
const emit = (event: string, height = 0) =>
  act(() => {
    listeners.get(event)?.forEach((fn) => fn({ endCoordinates: { height } }));
  });

beforeEach(() => {
  listeners.clear();
  jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, fn: Listener) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(fn);
    return { remove: () => listeners.get(event)?.delete(fn) };
  }) as unknown as typeof Keyboard.addListener);
});

afterEach(() => jest.restoreAllMocks());


function render() {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <InkProvider scheme="dark">
        <InkSheet open onClose={() => {}} title="Luwaki">
          <TextInput placeholder="Wi-Fi password" />
        </InkSheet>
      </InkProvider>,
    );
  });
  return tree;
}

/** The bottom padding of the view that holds the panel. */
const lift = (tree: ReactTestRenderer) =>
  Math.max(
    0,
    ...tree.root
      .findAll((n) => n.type === View)
      .map((n) => Number(StyleSheet.flatten(n.props.style)?.paddingBottom ?? 0))
      .filter((p) => p >= 300),
  );

/** The panel's height limit. */
const limit = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => n.type === View)
    .map((n) => StyleSheet.flatten(n.props.style)?.maxHeight)
    .find((h) => h !== undefined);

describe('InkSheet and the keyboard', () => {
  it('limits its height by the window left above the keyboard, never by its own content', () => {
    const { height } = Dimensions.get('window');
    const tree = render();
    expect(limit(tree)).toBeCloseTo(height * 0.88);
    emit(ios ? 'keyboardWillShow' : 'keyboardDidShow', 320);
    expect(limit(tree)).toBeCloseTo((height - 320) * 0.88);
  });

  it('lifts its panel by the keyboard height while the keyboard is up, and drops back after', () => {
    const tree = render();
    expect(lift(tree)).toBe(0);
    emit(ios ? 'keyboardWillShow' : 'keyboardDidShow', 320);
    expect(lift(tree)).toBe(320);
    emit(ios ? 'keyboardWillHide' : 'keyboardDidHide');
    expect(lift(tree)).toBe(0);
  });

  /** Brings the keyboard up over a sheet showing 300 of its content, the field `fieldTop` into it. */
  function typeInto(fieldTop: number, contentHeight: number) {
    const measured = (y: number, h: number) => ({
      measureInWindow: (cb: (...n: number[]) => void) => cb(0, y, 400, h),
    });
    jest
      .spyOn(ScrollView.prototype, 'getNativeScrollRef')
      .mockReturnValue(measured(100, 300) as unknown as ReturnType<ScrollView['getNativeScrollRef']>);
    jest
      .spyOn(TextInput.State, 'currentlyFocusedInput')
      .mockReturnValue(measured(100 + fieldTop, 50) as unknown as ReturnType<typeof TextInput.State.currentlyFocusedInput>);
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    scrollTo.mockClear();
    const tree = render();
    const scroller = () => tree.root.findByType(ScrollView).props;
    act(() => scroller().onContentSizeChange(400, contentHeight));
    emit(ios ? 'keyboardWillShow' : 'keyboardDidShow', 320);
    act(() => scroller().onLayout({ nativeEvent: { layout: { height: 300 } } }));
    return scrollTo;
  }

  it('scrolls a short form to its end, so the button under the field shows', () => {
    expect(typeInto(120, 360)).toHaveBeenCalledWith({ y: 60, animated: true });
  });

  it('keeps the field being typed in on a form too long to show it and the end', () => {
    expect(typeInto(120, 1500)).toHaveBeenCalledWith({ y: 80, animated: true });
  });
});
