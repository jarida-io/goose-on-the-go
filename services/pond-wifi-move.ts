/**
 * Asking the Pond to join another Wi-Fi network over the network it is leaving.
 *
 * A Pond that moves cannot answer on the old network, so the join's own reply is usually lost: the
 * request hung until its 60 s limit and was then reported as a failure, while the Pond had joined
 * in seconds (2026-12-22). So the Pond's status is read alongside the request, finding the Pond
 * again when it stops answering, and what the Pond says it is on decides the outcome.
 */

import { ApiError } from './api-client';

export type PondWifiMove =
  | { kind: 'joined' }
  /** The Pond said no, with its reason, or came back on another network. */
  | { kind: 'refused'; code: string | null }
  /** The Pond left, and this phone has not found it since. */
  | { kind: 'unseen' };

export interface PondWifiMoveDeps {
  join: () => Promise<unknown>;
  /** The Pond's Wi-Fi as it is now; rejects when it does not answer. */
  status: () => Promise<{ ssid: string | null; state: string }>;
  /** Look for the Pond on every route it has. */
  find: () => Promise<unknown>;
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
}

const POLL_MS = 2_000;
/** The Pond allows a join 45 s; the rest is for this phone to find it again. */
const LIMIT_MS = 70_000;

export async function movePondWifi(ssid: string, deps: PondWifiMoveDeps): Promise<PondWifiMove> {
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? Date.now;
  const started = now();
  let answer = null as PondWifiMove | null;
  let left = false;
  const done = (outcome: PondWifiMove): PondWifiMove => {
    console.info('[pond-wifi] join settled', {
      kind: 'pond_wifi_join', ssid, outcome: outcome.kind, code: outcome.kind === 'refused' ? outcome.code : null, left, ms: now() - started,
    });
    return outcome;
  };
  deps.join().then(
    () => { answer = { kind: 'joined' }; },
    (error: unknown) => {
      if (error instanceof ApiError) answer = { kind: 'refused', code: error.detail };
      else {
        left = true;
        console.info('[pond-wifi] the join reply was lost; asking the Pond instead', { ssid, error: String(error) });
      }
    },
  );
  while (now() - started < LIMIT_MS) {
    await wait(POLL_MS);
    if (answer) return done(answer);
    try {
      const wifi = await deps.status();
      if (answer) return done(answer);
      if (wifi.state === 'connected') {
        if (wifi.ssid === ssid) return done({ kind: 'joined' });
        // Only once it has gone and come back: until then it has simply not left yet.
        if (left) return done({ kind: 'refused', code: null });
      }
    } catch (error) {
      if (answer) return done(answer);
      left = true;
      console.info('[pond-wifi] the Pond did not answer while it moves', { ssid, error: String(error) });
      await deps.find();
    }
  }
  return done({ kind: 'unseen' });
}
