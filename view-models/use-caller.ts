/**
 * Who this phone acts as on the Pond, read once for the whole app and kept for every screen.
 *
 * `useCallerReader` does the reading and runs in the root layout; `useCaller` and `useRefusal`
 * only look at what it found, so a row can ask without a request of its own.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';

import { callerOf, refusalFor, type Caller, type Need } from '@/models/caller';
import { useServer } from '@/providers/server-provider';
import { ApiError, api } from '@/services/api-client';
import i18n from '@/services/i18n';
import { forgetPondImages } from '@/services/pond-images';
import { describeRoleRefusal, logFailure } from './describe-error';
import { liveLoop } from './use-live';

/** A role changes when the owner changes it, which is rare. */
export const CALLER_MS = 5 * 60_000;

let known: Caller | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Exported for tests, which have no Pond to read it from. */
export function setCaller(next: Caller | undefined): void {
  if (known?.memberId === next?.memberId && known?.role === next?.role) return;
  known = next;
  // Pictures already read, a camera's among them, are not kept for somebody the Pond would refuse.
  if (refusalFor(next, 'member')) forgetPondImages();
  listeners.forEach((l) => l());
}

/** Which read may be believed: one begun later, or another pairing, puts the earlier ones out. */
let reading = 0;

/**
 * Read who this phone is now: something just linked it, or may have. A failed read keeps the last
 * answer. Never rejects.
 */
export async function refreshCaller(): Promise<void> {
  const mine = ++reading;
  try {
    const self = await api.deviceSelf();
    if (mine === reading) setCaller(callerOf(self));
  } catch (e) {
    logFailure('caller', 'could not read who this phone is', e);
  }
}

/** The Pond's 409 to a phone linked to nobody, for what it keeps for one member (`caller_member` in its `me.rs`). */
function isNobodys(e: unknown): boolean {
  return e instanceof ApiError && e.status === 409 && !!e.detail?.startsWith('who_are_you');
}

/**
 * The Pond's words when it refused a read for who this phone is, or null for any other failure. A
 * page that was open when the role changed hears of it this way, so who the phone is is read again.
 */
export function refusedForRole(scope: string, e: unknown): string | null {
  const why = describeRoleRefusal(e) ?? (isNobodys(e) ? i18n.t('caller.unlinkedBody') : null);
  if (why === null) return null;
  logFailure(scope, 'refused to this phone', e);
  void refreshCaller();
  return why;
}

/** Whether the Pond would refuse this phone `need`, reading who it is first if that is not known yet. */
export async function wouldBeRefused(need: Need): Promise<boolean> {
  if (!known) await refreshCaller();
  return refusalFor(known, need) !== null;
}

/**
 * Read who this phone is while the app is in front, and on every return to it. Another pairing
 * starts with no answer.
 */
export function useCallerReader(): void {
  const { hydrated, paired, profileId } = useServer();
  useEffect(() => {
    if (!hydrated || !paired) return;
    const loop = liveLoop(refreshCaller, () => CALLER_MS);
    if (AppState.currentState !== 'background') loop.start();
    const listening = AppState.addEventListener('change', (state) => {
      if (state === 'active') loop.start();
      else if (state === 'background') loop.stop();
    });
    return () => {
      reading += 1;
      listening.remove();
      loop.stop();
      setCaller(undefined);
    };
  }, [hydrated, paired, profileId]);
}

/** Who this phone acts as; undefined until the Pond has said. */
export function useCaller(): Caller | undefined {
  return useSyncExternalStore(subscribe, () => known, () => undefined);
}

/** Why the person holding this phone would be refused `need`, in words, or null when they would not. */
export function useRefusal(): (need: Need) => string | null {
  const caller = useCaller();
  const { t } = useTranslation();
  return useCallback(
    (need) => {
      const refusal = refusalFor(caller, need);
      return refusal && t(refusal);
    },
    [caller, t],
  );
}
