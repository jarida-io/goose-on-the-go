/**
 * Reach this phone's own Pond over Bluetooth when the home network cannot, and carry on into the
 * Wi-Fi screen the first setup uses, which scans, joins a network and moves to the Pond's new address
 * (models/pond-bluetooth.ts).
 *
 * Paired devices are asked `hello` first, then each advertiser heard, strongest first; the one that
 * answers with this phone's saved pin is resumed on the phone's refresh token. The resume rotates the
 * pair, so the new one is kept at once: leaving before Wi-Fi still leaves a working pairing.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';

import { askedKey, bondedOrder, isThisPhonesPond, listening, mayCallAgain, nextToAsk, SEARCH_MS, searchStart, type PondBluetoothPhase } from '@/models/pond-bluetooth';
import { useServer } from '@/providers/server-provider';
import { BleUnreachableError, bondedPonds, connectPond, isClassic } from '@/services/ble';
import { devicePassword } from '@/services/cpace';
import { confirm, reject } from '@/services/haptics';
import { getInstallId } from '@/services/install-id';
import { holdSetup } from '@/services/setup-session';
import { Storage } from '@/services/storage';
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
  /** Paired devices that could be the Pond; null until read. */
  const [bonded, setBonded] = useState<string[] | null>(null);
  const asked = useRef(new Set<string>());
  /** Calls made to each Pond heard over BLE. */
  const calls = useRef(new Map<string, number>());
  const busy = useRef(false);

  // Reading them needs the Bluetooth permission the scan asks for, so it waits for the scan.
  const scanning = nearby.data.ble === 'scanning';
  useEffect(() => {
    if (!scanning || bonded !== null) return;
    let current = true;
    void (async () => {
      const [found, remembered] = await Promise.all([bondedPonds(), Storage.get('classicPond').catch(() => null)]);
      if (!current) return;
      console.info('[pond-bluetooth] paired devices to ask', { count: found.length });
      setBonded(bondedOrder(found, remembered));
    })();
    return () => {
      current = false;
    };
  }, [scanning, bonded]);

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
    if (!listening(phase) || busy.current || !pairedPin || !refreshToken) return;
    const pond = nextToAsk(bonded, nearby.data.heard, asked.current);
    if (!pond) return;
    busy.current = true;
    const key = askedKey(pond);
    asked.current.add(key);
    const call = (calls.current.get(key) ?? 0) + 1;
    calls.current.set(key, call);
    const classic = !!pond.peripheral && isClassic(pond.peripheral);
    const run = bleClaim(pond, { connect: connectPond, hold: holdSetup });
    let proven = false;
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
        proven = true;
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
        console.info('[pond-bluetooth] resumed over Bluetooth', { pondId: pond.id, classic });
        if (classic && pond.peripheral) void Storage.set('classicPond', pond.peripheral).catch(() => undefined);
        void confirm();
        router.replace('/(onboarding)/pond-wifi');
      } catch (e) {
        // A paired device out of range, one that is no Pond, or a Pond busy with another phone: ask
        // the next, which may be this same Pond over BLE.
        if (classic && !proven) {
          console.info('[pond-bluetooth] a paired device did not answer', { error: String(e) });
          run.close();
          nearby.actions.rescan();
          setPhase({ kind: 'looking' });
          return;
        }
        // Its radio missed the call: leave it to be asked again when next heard.
        if (e instanceof BleUnreachableError && mayCallAgain(call)) {
          console.info('[pond-bluetooth] the Pond missed a call; trying again', { pondId: pond.id, call, error: String(e) });
          run.close();
          asked.current.delete(key);
          nearby.actions.rescan();
          setPhase({ kind: 'looking' });
          return;
        }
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
  }, [phase, bonded, nearby.data.heard, nearby.actions, pairedPin, refreshToken, keepRotatedTokens, router]);

  const retry = useCallback(() => {
    asked.current.clear();
    calls.current.clear();
    setBonded(null);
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
