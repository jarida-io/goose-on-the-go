/**
 * Today, kept current. A screen that works its date out once when it renders keeps yesterday's
 * date when the app is left open overnight: the My Goose tab stays mounted behind the others, so
 * nothing renders it again, and the next morning it said "Monday" on a Tuesday. This re-renders
 * its caller at local midnight and whenever the app comes back to the foreground, where a timer
 * set while asleep may not have fired.
 */

import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** Milliseconds from `now` to the start of the next local day, never less than one second. */
export function msUntilNextDay(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return Math.max(1000, next.getTime() - now.getTime());
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());

  useEffect(() => {
    const refresh = () => setToday((shown) => {
      const now = new Date();
      return sameDay(shown, now) ? shown : now;
    });
    const timer = setTimeout(refresh, msUntilNextDay(today));
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [today]);

  return today;
}
