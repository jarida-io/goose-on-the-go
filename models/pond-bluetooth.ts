/**
 * Reaching this phone's own Pond over Bluetooth when the home network cannot: a Pond with no usable
 * network advertises its setup channel, and a phone it paired with comes back in on its own refresh
 * token, with no code (pond-setup-channel.md, "Resuming as a paired device"). Which advertiser is
 * this phone's Pond is known only once it answers `hello` with the pin this phone saved.
 */

import type { NearbyPond } from './nearby-pond';

/** Where the search for this phone's Pond stands. */
export type PondBluetoothPhase =
  | { kind: 'looking' }
  /** Asking one advertiser whose it is. */
  | { kind: 'greeting'; pondId: string }
  /** It is this phone's Pond: proving the pairing with the refresh token. */
  | { kind: 'resuming'; pondId: string }
  /** Nothing nearby answered with this phone's pin within the search window. */
  | { kind: 'notFound' }
  | { kind: 'failed'; reason: PondBluetoothFailure };

export type PondBluetoothFailure =
  /** This phone holds no pairing to prove. */
  | 'notPaired'
  /** The Pond did not accept this phone's refresh token: it was revoked, or rotated elsewhere. */
  | 'refused'
  /** Too many failed tries; the Pond asks to wait. */
  | 'cooling'
  /** The Bluetooth connection or exchange failed. */
  | 'connection';

/**
 * Where the search starts. A phone opened straight onto this screen has not read its saved pairing
 * yet, and "not paired" may only be said once it has.
 */
export function searchStart(hydrated: boolean, paired: boolean): PondBluetoothPhase {
  return hydrated && !paired ? { kind: 'failed', reason: 'notPaired' } : { kind: 'looking' };
}

/** How long the search runs before saying nothing answered. */
export const SEARCH_MS = 30_000;

/**
 * Whether a Pond heard now should be asked whose it is. The scan runs on after the screen has said
 * nothing answered, so a Pond heard late still counts.
 */
export function listening(phase: PondBluetoothPhase): boolean {
  return phase.kind === 'looking' || phase.kind === 'notFound';
}

/**
 * The next advertiser to ask: one heard over Bluetooth and not asked yet, strongest signal first,
 * since the Pond that lost its network is most likely the one in the same room.
 */
export function nextToGreet(heard: readonly NearbyPond[], asked: ReadonlySet<string>): NearbyPond | null {
  const candidates = heard.filter((pond) => pond.peripheral !== null && !asked.has(pond.id));
  candidates.sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
  return candidates[0] ?? null;
}

/** Whether a `hello` is from the Pond this phone is paired with. */
export function isThisPhonesPond(hello: { claimed: boolean; pin: string } | null, pairedPin: string | null): boolean {
  return !!hello && hello.claimed && !!pairedPin && hello.pin === pairedPin;
}
