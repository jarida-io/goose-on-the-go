/**
 * Reaching this phone's own Pond over Bluetooth when the home network cannot: a Pond with no usable
 * network advertises its setup channel, and a phone it paired with comes back in on its own refresh
 * token, with no code (pond-setup-channel.md, "Resuming as a paired device"). Which advertiser is
 * this phone's Pond is known only once it answers `hello` with the pin this phone saved.
 *
 * Devices paired in the phone's Bluetooth settings are asked first, over classic Bluetooth: some
 * Ponds' Bluetooth chips can fail to report a BLE connection, and a paired Pond answers even when it
 * is not advertising.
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

/** What the search remembers having asked: a paired device has no card id until it answers. */
export function askedKey(pond: NearbyPond): string {
  return pond.id || (pond.peripheral ?? '');
}

/** Paired devices in the order to ask them: the one that answered last time first. */
export function bondedOrder(bonded: readonly string[], remembered: string | null): string[] {
  if (!remembered || !bonded.includes(remembered)) return [...bonded];
  return [remembered, ...bonded.filter((p) => p !== remembered)];
}

/**
 * The next Pond to ask: every paired device, then what is heard over BLE. `bonded` is null until the
 * phone's paired devices have been read, and nothing is asked before then.
 */
export function nextToAsk(
  bonded: readonly string[] | null,
  heard: readonly NearbyPond[],
  asked: ReadonlySet<string>,
): NearbyPond | null {
  if (bonded === null) return null;
  const peripheral = bonded.find((p) => !asked.has(p));
  if (peripheral) return { id: '', peripheral, rssi: null, url: null, pin: null, hostname: null, seenAt: 0 };
  return nextToGreet(heard, asked);
}

/**
 * How often a Pond heard over BLE is called before the search fails. Its radio may share a chip with
 * its Wi-Fi and miss a call, then answer the next.
 */
const BLE_CALLS = 3;

export function mayCallAgain(calls: number): boolean {
  return calls < BLE_CALLS;
}

/** Whether a `hello` is from the Pond this phone is paired with. */
export function isThisPhonesPond(hello: { claimed: boolean; pin: string } | null, pairedPin: string | null): boolean {
  return !!hello && hello.claimed && !!pairedPin && hello.pin === pairedPin;
}
