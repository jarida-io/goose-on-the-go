/**
 * What the household calls its Pond, kept with the Pond's pin so a phone that cannot reach it can
 * still say its name, and never gives it to another Pond. Not a secret.
 */

import { Storage } from './storage';

interface Saved {
  pin: string;
  name: string;
}

let kept: Saved | null = null;

/** Keep the name the Pond with this pin gives; an empty one means the household cleared it. */
export async function rememberPondName(pin: string, name: string): Promise<void> {
  const next = { pin, name: name.trim() };
  if (kept?.pin === next.pin && kept.name === next.name) return;
  kept = next;
  try {
    await Storage.setJSON('pondName', next);
  } catch (e) {
    console.warn('[pond-name] could not keep it', e instanceof Error ? e.message : e);
  }
}

/** The name kept for the Pond with this pin, or null when it has none. */
export async function pondNameFor(pin: string): Promise<string | null> {
  kept ??= await Storage.getJSON<Saved>('pondName').catch(() => null);
  return kept?.pin === pin && kept.name ? kept.name : null;
}
