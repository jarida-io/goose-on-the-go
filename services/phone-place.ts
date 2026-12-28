/**
 * "Tell Goose where this phone is": the phone's place with each message from this app.
 *
 * Off until the person turns it on. While on, `api.streamChat` asks `phonePlaceForTurn` for the
 * place's name ("Westlands, Nairobi") and its position rounded to about 1 km, and sends them as the
 * turn's `device_place` and `device_place_at`, so Goose can answer "where am I?" and "what's the
 * weather?" for where the phone is, not only for home, where the Pond is. The exact position never
 * leaves the phone's own location service.
 *
 * The place is read only while a message is being sent, at most every `PLACE_TTL_MS`, using a
 * location grant the person gave when they turned the switch on; it never prompts on its own. The
 * phone's last known position comes first, because a fresh fix can take longer than a message
 * should wait. The Pond keeps the place for that turn only.
 */

import * as Location from 'expo-location';

import { api } from './api-client';
import { Storage } from './storage';
import type { TurnPlace } from './types';

/** A named place is reused for this long; walking across town takes longer. */
export const PLACE_TTL_MS = 5 * 60_000;
/** The phone's last known position is good enough up to this age. */
export const LAST_KNOWN_MAX_AGE_MS = 10 * 60_000;
/** A position older than this is never sent. */
export const PLACE_MAX_AGE_MS = 15 * 60_000;
/** How long a message waits here. Shorter than the API client's own limit, so what is ready goes. */
export const READY_WAIT_MS = 1_200;
/** After this a read that never answered stops being shared, and the next message starts another. */
const READ_LIMIT_MS = 30_000;

interface Place {
  /** Null until the phone's geocoder has named it. */
  name: string | null;
  at: { lat: number; lon: number };
  /** When the phone was there. */
  takenAt: number;
  /** When this app read it. */
  readAt: number;
}

let enabled = false;
let cached: Place | null = null;
let reading: Promise<void> | null = null;

export function phonePlaceEnabled(): boolean {
  return enabled;
}

/** Whether location is allowed for this app now. Never prompts. */
export async function phonePlaceAllowed(): Promise<boolean> {
  return (await Location.getForegroundPermissionsAsync()).granted;
}

/**
 * The Settings switch. On asks for location permission first and resolves whether it is on now;
 * a refusal leaves it off. Remembered on this phone.
 */
export async function savePhonePlacePreference(next: boolean): Promise<boolean> {
  if (next) {
    const allowed = (await phonePlaceAllowed()) || (await Location.requestForegroundPermissionsAsync()).granted;
    if (!allowed) {
      console.info('[phone-place] location not allowed; staying off', { kind: 'phone_place' });
      return false;
    }
  }
  enabled = next;
  cached = null;
  await Storage.set('phonePlace', next ? '1' : '0').catch(() => undefined);
  console.info('[phone-place] telling Goose where the phone is', { kind: 'phone_place', on: next });
  return next;
}

/** Read the remembered choice at launch, and hand the API client the place to send. Off by default. */
export async function loadPhonePlacePreference(): Promise<void> {
  const stored = await Storage.get('phonePlace').catch(() => null);
  enabled = stored === '1';
  api.setTurnPlace(phonePlaceForTurn);
}

/**
 * The place to send with a turn, or undefined while off, unallowed or unknown. Settles within
 * `READY_WAIT_MS` with what is known by then, so a slow name does not lose the position. Never throws.
 */
export async function phonePlaceForTurn(): Promise<TurnPlace | undefined> {
  if (!enabled) return undefined;
  if (!cached?.name || Date.now() - cached.readAt >= PLACE_TTL_MS) {
    reading ??= settled(readPlace(), READ_LIMIT_MS).finally(() => {
      reading = null;
    });
    await settled(reading, READY_WAIT_MS);
  }
  const place = enabled && cached && Date.now() - cached.takenAt < PLACE_MAX_AGE_MS ? cached : null;
  console.info('[phone-place] place for a message', { kind: 'phone_place', sent: place !== null, named: Boolean(place?.name) });
  if (!place) return undefined;
  return place.name ? { name: place.name, at: place.at } : { at: place.at };
}

/** Resolves when `work` ends or `ms` pass, whichever is first. */
function settled(work: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    void work.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Read where the phone is into `cached`: the position first, then its name. Never throws. */
async function readPlace(): Promise<void> {
  try {
    if (!(await phonePlaceAllowed())) {
      cached = null;
      console.info('[phone-place] location is no longer allowed', { kind: 'phone_place' });
      return;
    }
    const known = await lastKnown();
    const position = known ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    if (!enabled) return;
    const at = { lat: rounded(position.coords.latitude), lon: rounded(position.coords.longitude) };
    const same = cached?.at.lat === at.lat && cached.at.lon === at.lon;
    const place: Place = { name: same ? (cached?.name ?? null) : null, at, takenAt: position.timestamp, readAt: Date.now() };
    cached = place;
    console.info('[phone-place] read the position', { kind: 'phone_place', from: known ? 'last_known' : 'fresh' });
    place.name = wider((await Location.reverseGeocodeAsync(position.coords))[0]) ?? place.name;
  } catch (e) {
    console.warn('[phone-place] could not read or name the place', { kind: 'phone_place', error: String(e) });
  }
}

/** The phone's last known position when it is recent enough. A failure leaves it to a fresh fix. */
async function lastKnown(): Promise<Location.LocationObject | null> {
  try {
    return await Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS });
  } catch (e) {
    console.warn('[phone-place] no last known position', { kind: 'phone_place', error: String(e) });
    return null;
  }
}

/** Two decimals of a degree: about 1 km. */
function rounded(degrees: number): number {
  return Math.round(degrees * 100) / 100;
}

/** The locality and the town it is in ("Westlands, Nairobi"), or the one there is. */
export function wider(address: Location.LocationGeocodedAddress | undefined): string | null {
  const local = (address?.city || address?.district)?.trim() || null;
  const town = (address?.subregion || address?.region)?.trim() || null;
  if (!local) return town;
  return town && town !== local ? `${local}, ${town}` : local;
}
