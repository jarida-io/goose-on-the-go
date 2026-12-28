/** Native trust must be ready before any request containing a Pond credential. */
import { NativeModules, Platform } from 'react-native';
import i18n from './i18n';
import { isInsecureDevOrigin, normalizeHttpsUrl, validPin } from '@/models/connection';

export interface TrustEntry { url: string; pin: string }
let entries: TrustEntry[] = [];
let configuring: Promise<void> = Promise.resolve();

export function configurePondTrust(requested: TrustEntry[]): Promise<void> {
  // A plaintext origin (insecure development mode only) has no key to pin, so it is
  // not handed to the native layer; with nothing else left, configuring is a no-op.
  const next = requested.filter(({ url }) => !isInsecureDevOrigin(url));
  if (next.length < requested.length) {
    console.warn('[trust] plaintext development origins are not pinned:', requested.length - next.length);
  }
  const normalized = next.map(({ url, pin }) => ({ url: normalizeHttpsUrl(url), pin }));
  if (normalized.some((e) => !validPin(e.pin))) return Promise.reject(new Error(i18n.t('connection.trust')));
  const apply = async () => {
    if (!['android', 'ios'].includes(Platform.OS) || !NativeModules.PondTls) {
      entries = [];
      if (next.length) throw new Error(i18n.t('connection.unsupported'));
      return;
    }
    await NativeModules.PondTls.configure(normalized);
    entries = normalized;
  };
  configuring = configuring.catch(() => undefined).then(apply);
  return configuring;
}

export async function assertPondTrust(url: string): Promise<void> {
  await configuring;
  if (isInsecureDevOrigin(url)) return;
  const origin = normalizeHttpsUrl(url);
  if (!entries.some((e) => e.url === origin)) throw new Error(i18n.t('connection.trust'));
}

export class PondTrustError extends Error {
  constructor() { super(i18n.t('connection.trust')); this.name = 'PondTrustError'; }
}
/**
 * Whether the certificate at `url` was refused at or after `since` (`Date.now()`), which is when the
 * caller's own attempt began: other requests share the address, and an old refusal explains nothing now.
 */
export async function pondTrustFailed(url: string, since: number): Promise<boolean> {
  // No pin, so no pin can have failed: an unreachable plaintext Pond is only unreachable.
  if (isInsecureDevOrigin(url)) return false;
  return !!await NativeModules.PondTls?.trustFailed?.(normalizeHttpsUrl(url), since);
}
