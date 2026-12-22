/**
 * Reach this phone's own Pond over Bluetooth when the home network cannot, and carry on into the
 * Wi-Fi screen the first setup uses, which scans, joins a network and moves to the Pond's new address
 * (models/pond-bluetooth.ts).
 *
 * Each advertiser heard is asked `hello`, strongest first; the one that answers with this phone's
 * saved pin is resumed on the phone's refresh token. The resume rotates the pair, so the new one is
 * kept at once: leaving before Wi-Fi still leaves a working pairing.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';

import { isThisPhonesPond, nextToGreet, SEARCH_MS, searchStart, type PondBluetoothPhase } from '@/models/pond-bluetooth';
import { useServer } from '@/providers/server-provider';
import { connectPond } from '@/services/ble';
import { devicePassword } from '@/services/cpace';
import { confirm, reject } from '@/services/haptics';
import { getInstallId } from '@/services/install-id';
import { holdSetup } from '@/services/setup-session';
import { refusalWait } from './pairing-errors';
import { bleClaim } from './pond-claim';
import { useNearbyPonds, type BleScan } from './use-nearby-ponds';

export interface UsePondBluetooth {
  phase: PondBluetoothPhase;
  ble: BleScan;
  /** Seconds to wait when the Pond asks for it, after too many failed tries. */
  waitSeconds: number | null;
  actions: {
    /** Search again from the start: after nothing answered, or a failure. */
    retry: () => void;
    /** Ask for Bluetooth again, or open Settings when the system will not ask twice. */
    fixBluetooth: () => void;
  };
}

export function usePondBluetooth(): UsePondBluetooth {
  const router = useRouter();
  const nearby = useNearbyPonds();
  const { pairedPin, refreshToken, hydrated, keepRotatedTokens } = useServer();
  const paired = !!pairedPin && !!refreshToken;
  const [phase, setPhase] = useState<PondBluetoothPhase>(() => searchStart(hydrated, paired));
  const [waitSeconds, setWaitSeconds] = useState<number | null>(null);
  const asked = useRef(new Set<string>());
  const busy = useRef(false);

  // Nothing answered with this phone's pin in the search window.
  useEffect(() => {
    if (phase.kind !== 'looking') return;
    const timer = setTimeout(() => {
      console.info('[pond-bluetooth] not found', { asked: asked.current.size });
      setPhase((p) => (p.kind === 'looking' ? { kind: 'notFound' } : p));
    }, SEARCH_MS);
    return () => clearTimeout(timer);
  }, [phase.kind]);

  useEffect(() => {
    if (phase.kind !== 'looking' || busy.current || !pairedPin || !refreshToken) return;
    const pond = nextToGreet(nearby.data.heard, asked.current);
    if (!pond) return;
    busy.current = true;
    asked.current.add(pond.id);
    const run = bleClaim(pond, { connect: connectPond, hold: holdSetup });
    void (async () => {
      setPhase({ kind: 'greeting', pondId: pond.id });
      try {
        const hello = await run.greet();
        if (!isThisPhonesPond(hello, pairedPin)) {
          console.info('[pond-bluetooth] not this phone\'s Pond', { pondId: pond.id, claimed: hello?.claimed ?? null });
          run.close();
          // Connecting stops the scan on Android; start it again for the next advertiser.
          nearby.actions.rescan();
          setPhase({ kind: 'looking' });
          return;
        }
        setPhase({ kind: 'resuming', pondId: pond.id });
        const resp = await run.claim({
          credential: 'device',
          code: devicePassword(refreshToken),
          clientId: await getInstallId(),
          deviceName: '',
        });
        if (!resp.accepted || !resp.session_token || !resp.refresh_token) {
          console.warn('[pond-bluetooth] resume refused', { pondId: pond.id });
          void reject();
          run.close();
          setPhase({ kind: 'failed', reason: 'refused' });
          return;
        }
        keepRotatedTokens(resp.session_token, resp.refresh_token);
        console.info('[pond-bluetooth] resumed over Bluetooth', { pondId: pond.id });
        void confirm();
        router.replace('/(onboarding)/pond-wifi');
      } catch (e) {
        const wait = refusalWait(e, 'device_cooling');
        console.warn('[pond-bluetooth] Bluetooth exchange failed', { pondId: pond.id, wait, error: String(e) });
        void reject();
        run.close();
        setWaitSeconds(wait);
        setPhase({ kind: 'failed', reason: wait ? 'cooling' : 'connection' });
      } finally {
        busy.current = false;
      }
    })();
  }, [phase.kind, nearby.data.heard, nearby.actions, pairedPin, refreshToken, keepRotatedTokens, router]);

  const retry = useCallback(() => {
    asked.current.clear();
    setWaitSeconds(null);
    nearby.actions.rescan();
    setPhase(searchStart(hydrated, paired));
  }, [nearby.actions, hydrated, paired]);

  return {
    // A search still waiting when the saved pairing turns out to be missing has nothing to look for.
    phase: phase.kind === 'looking' ? searchStart(hydrated, paired) : phase,
    ble: nearby.data.ble,
    waitSeconds,
    actions: { retry, fixBluetooth: nearby.actions.fixBluetooth },
  };
}
