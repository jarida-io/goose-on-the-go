/**
 * My Goose said "Monday, December 14" at 08:17 on Tuesday the 15th: the tab stays mounted, and a
 * date worked out once at render never moves on. These hold `useToday` to the two moments a day
 * can change under a mounted screen: local midnight, and coming back to the foreground.
 */

import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { msUntilNextDay, useToday } from '@/hooks/use-today';

let shown: Date | null = null;
function Probe() {
  shown = useToday();
  return null;
}

describe('msUntilNextDay', () => {
  it('counts to the next local midnight', () => {
    expect(msUntilNextDay(new Date(2026, 11, 14, 23, 59, 0))).toBe(60_000);
    expect(msUntilNextDay(new Date(2026, 11, 14, 0, 0, 0))).toBe(24 * 60 * 60 * 1000);
  });

  it('never asks for a timer shorter than a second', () => {
    expect(msUntilNextDay(new Date(2026, 11, 14, 23, 59, 59, 999))).toBe(1000);
  });
});

describe('useToday', () => {
  let listeners: ((state: AppStateStatus) => void)[] = [];
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    listeners = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener as (state: AppStateStatus) => void);
      return { remove: () => { listeners = listeners.filter((l) => l !== listener); } } as ReturnType<typeof AppState.addEventListener>;
    });
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    shown = null;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('moves on to the next day at midnight without a render of its own', () => {
    jest.setSystemTime(new Date(2026, 11, 14, 23, 59, 30));
    act(() => { renderer = create(<Probe />); });
    expect(shown?.getDate()).toBe(14);

    act(() => { jest.advanceTimersByTime(31_000); });
    expect(shown?.getDate()).toBe(15);
  });

  it('catches up when the app comes back after a night asleep', () => {
    jest.setSystemTime(new Date(2026, 11, 14, 21, 0, 0));
    act(() => { renderer = create(<Probe />); });
    // Asleep: the clock moved on, but the timer never fired.
    jest.setSystemTime(new Date(2026, 11, 15, 8, 17, 0));
    expect(shown?.getDate()).toBe(14);

    act(() => listeners.forEach((l) => l('active')));
    expect(shown?.getDate()).toBe(15);
  });

  it('keeps the same day when the app comes back on the same day', () => {
    jest.setSystemTime(new Date(2026, 11, 15, 8, 0, 0));
    act(() => { renderer = create(<Probe />); });
    const first = shown;
    jest.setSystemTime(new Date(2026, 11, 15, 9, 0, 0));
    act(() => listeners.forEach((l) => l('active')));
    expect(shown).toBe(first);
  });
});
