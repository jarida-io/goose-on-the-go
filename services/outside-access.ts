/**
 * What the paired Pond last said about its outside access, kept with the Pond's pin so another
 * Pond's answer is never read as this one's. Read at home and kept, because a phone that is away
 * with outside access off cannot ask. Not a secret: the Pond tells any paired phone.
 */

import { parseOutsideAccess, type OutsideAccess } from '@/models/outside-access';

import { Storage } from './storage';

interface Saved {
  pin: string;
  access: OutsideAccess;
}

let cached: Saved | null = null;
const listeners = new Set<() => void>();

/** Keep what the Pond with this pin said, and tell whoever is reading. */
export async function rememberOutsideAccess(pin: string, config: unknown): Promise<void> {
  const access = parseOutsideAccess(config);
  if (!access) return;
  cached = { pin, access };
  listeners.forEach((listener) => listener());
  try {
    await Storage.set('outsideAccess', JSON.stringify(cached));
  } catch (e) {
    console.warn('[outside access] could not keep it', e instanceof Error ? e.message : e);
  }
}

/** What the Pond with this pin last said, or null when it has not said. */
export async function outsideAccessFor(pin: string): Promise<OutsideAccess | null> {
  if (!cached) {
    try {
      const raw = await Storage.get('outsideAccess');
      const parsed = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
      const access = parseOutsideAccess(parsed?.access);
      if (parsed && typeof parsed.pin === 'string' && access) cached = { pin: parsed.pin, access };
    } catch {
      // Unreadable is the same as not said: the Pond says again next time the phone is home.
    }
  }
  return cached && cached.pin === pin ? cached.access : null;
}

/** Called whenever a Pond's answer is kept; returns the unsubscribe. */
export function onOutsideAccess(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forget it, with the pairing it belonged to. */
export async function forgetOutsideAccess(): Promise<void> {
  cached = null;
  await Storage.remove('outsideAccess');
}

/** For tests: forget what is held in memory. */
export function resetOutsideAccessCache(): void {
  cached = null;
}
