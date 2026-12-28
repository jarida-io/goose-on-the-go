/**
 * When the person wrote, spoke or approved something, and whose phone it was then.
 *
 * Taken the moment they do it and carried with the words, because what follows can take hours: a
 * reply to wait for, a recording to be heard, an app that sleeps. Whether the words may still go is
 * then asked of this, and never of when they reached the code that sends them.
 */

import { MAX_WAIT_MS } from '@/constants/waiting';

export interface Said {
  at: number;
  /** Counted, not timed: a clock can be set back. */
  pairing: number;
  holder: number;
}

/** Counts the times this phone was paired again with its Pond, perhaps by somebody else. */
let pairing = 0;
/** Counts the times what this phone holds stopped being its user's: another member, another Pond, or unpaired. */
let holder = 0;

export const saidNow = (): Said => ({ at: Date.now(), pairing, holder });
export const currentHolder = (): number => holder;

export function countPairing(): void {
  pairing += 1;
}

export function countHolder(): void {
  holder += 1;
}

/** Whether words said at `since` have waited too long to go by themselves. A clock moved back proves nothing, so that is too long as well. */
export function waitedTooLong(since: number, now: number): boolean {
  const age = now - since;
  return age < 0 || age >= MAX_WAIT_MS;
}

/** Whether the words may go by themselves now, need the person to say so again, or are no longer this phone's user's. */
export function standing(said: Said): 'goes' | 'asks' | 'gone' {
  if (said.holder !== holder) return 'gone';
  return said.pairing !== pairing || waitedTooLong(said.at, Date.now()) ? 'asks' : 'goes';
}
