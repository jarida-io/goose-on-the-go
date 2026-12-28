/**
 * Who this phone acts as on the Pond, read once for the whole app and kept for every screen.
 *
 * `useCallerReader` does the reading and runs in the root layout; `useCaller` and `useRefusal`
 * only look at what it found, so a row can ask without a request of its own.
 */

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';

import { ROUTE_NEEDS } from '@/constants/settings-pages';
import { callerOf, changedHands, refusalFor, type Caller, type Need } from '@/models/caller';
import { useServer } from '@/providers/server-provider';
import { ApiError, api } from '@/services/api-client';
import { chatOutbox } from '@/services/chat-outbox';
import i18n from '@/services/i18n';
import { forgetLongTasks } from '@/services/long-task-cache';
import { forgetPondImages } from '@/services/pond-images';
import { isMissingRoute } from './agents-source';
import { describeRoleRefusal, logFailure } from './describe-error';
import { liveLoop } from './use-live';

/** A role changes when the owner changes it, which is rare. */
export const CALLER_MS = 5 * 60_000;

let known: Caller | undefined;
/** Whether the Pond has answered. An older one names no role, so `known` stays undefined after it has. */
let settled = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Exported for tests, which have no Pond to read it from. */
export function setCaller(next: Caller | undefined): void {
  settled = next !== undefined;
  // Told on every answer, not only a new one: what waits may have been written by whoever had the phone before.
  // The outbox compares, since it knows the last member through a new pairing, when `known` does not.
  if (next) chatOutbox.belongsTo(next.memberId);
  if (known?.memberId === next?.memberId && known?.role === next?.role) return;
  known = next;
  // Pictures and reports already read, a camera's or the household's among them, are not kept for
  // somebody the Pond would refuse.
  if (refusalFor(next, 'member')) {
    forgetPondImages();
    forgetLongTasks();
  }
  listeners.forEach((l) => l());
}

/** Which read may be believed: one begun later, or another pairing, puts the earlier ones out. */
let reading = 0;
/** The latest read, while it is out. */
let latestRead: Promise<void> | null = null;

function readCaller(): Promise<void> {
  const mine = ++reading;
  const read = (async () => {
    try {
      const self = await api.deviceSelf();
      if (mine !== reading) return;
      setCaller(callerOf(self));
      settled = true;
    } catch (e) {
      if (!isMissingRoute(e)) throw e;
      logFailure('caller', 'this Pond cannot say who this phone is', e);
      if (mine === reading) settled = true;
    }
  })();
  latestRead = read;
  const done = () => {
    if (latestRead === read) latestRead = null;
  };
  void read.then(done, done);
  return read;
}

/**
 * Read who this phone is now: something just linked it, or may have. A failed read keeps the last
 * answer. Never rejects.
 */
export async function refreshCaller(): Promise<void> {
  try {
    await readCaller();
  } catch (e) {
    logFailure('caller', 'could not read who this phone is', e);
  }
}

/**
 * Resolves once the Pond has said who this phone is, or is too old to say; rejects when it could not
 * be asked. For a form whose text the Pond swaps for a visitor: read before this, it could be the
 * shipped text, and a member would save that over the household's.
 */
export async function knowCaller(): Promise<void> {
  while (!settled) await (latestRead ?? readCaller());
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

/** Whether the Pond would refuse this phone `need`, as far as it has said who the phone is. For a tap, which does not wait. */
export function isRefused(need: Need): boolean {
  return refusalFor(known, need) !== null;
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
      latestRead = null;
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

/**
 * Reads again when this phone becomes a visitor's or stops being one. The Pond keeps things back
 * from a visitor, so what was read as the one is not what the other is shown, or may save.
 */
export function useRereadForRole(read: () => unknown): void {
  const visitor = refusalFor(useCaller(), 'member') !== null;
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  const readAs = useRef(visitor);
  useEffect(() => {
    if (readAs.current === visitor) return;
    readAs.current = visitor;
    void latest.current();
  }, [visitor]);
}

/** Whether a menu offers `route` to whoever holds this phone: not a page that would only say it is not for them. */
export function useRouteShown(): (route: string) => boolean {
  const caller = useCaller();
  return useCallback(
    (route) => {
      const need = ROUTE_NEEDS[route];
      return !need || refusalFor(caller, need) === null;
    },
    [caller],
  );
}

/**
 * Calls `onChange` when this phone stops being the person's it was, so nothing they were sent stays
 * for the next. The pairing going is the phone changing hands, whoever the Pond said it was: told
 * then, before anything arrives for the next person. A paired phone with no pairing named is only
 * having its connection set up again, and keeps what it holds.
 */
export function useChangedHands(onChange: () => void): void {
  const { paired, profileId } = useServer();
  const caller = useCaller();
  const heldBy = useRef<{ pairing: string | null; caller: Caller | undefined }>({ pairing: null, caller: undefined });

  useEffect(() => {
    if (paired && !profileId) return;
    const pairing = paired ? profileId : null;
    const before = heldBy.current.pairing;
    if (before === pairing) return;
    heldBy.current = { pairing, caller: undefined };
    if (before !== null) onChange();
  }, [paired, profileId, onChange]);

  // The owner can also link the same pairing to somebody else.
  useEffect(() => {
    if (!caller) return;
    const before = heldBy.current.caller;
    heldBy.current.caller = caller;
    if (before && changedHands(before, caller)) onChange();
  }, [caller, onChange]);
}
