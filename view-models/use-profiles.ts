/**
 * Household profiles — who the Pond recognises.
 *
 * A profile identifies a person so the assistant can attribute memory and voice
 * to them. It is not an account: there is no email and no invite. The Pond sends
 * each one's role too, but what this phone may do is `use-caller`'s to say.
 */

import { useCallback, useRef, useState } from 'react';

import { useServer } from '@/providers/server-provider';
import { ApiError, api } from '@/services/api-client';
import type { Profile } from '@/services/types';
import type { RemovedMember } from '@/models/removed-member';
import { describeApiError, logFailure } from './describe-error';
import { useLive } from './use-live';
import i18n from '@/services/i18n';

export interface UseProfiles {
  data: { profiles: Profile[] };
  loading: boolean;
  /** No read has worked yet and the last one failed: who is here is unknown, not nobody. */
  failed: boolean;
  error: string | null;
  /** What became of the devices of whoever was removed last, a sentence each. Null before that. */
  removed: string[] | null;
  actions: {
    add: (displayName: string, avatarEmoji?: string) => Promise<boolean>;
    remove: (id: string) => Promise<void>;
    /** Shows a picture the Pond has already taken. */
    showPicture: (id: string, picture: string | null) => void;
    refresh: () => Promise<void>;
  };
}


/** A member added or removed on the desktop should show up here without a restart. */
export const PROFILES_MS = 60_000;

export function useProfiles(): UseProfiles {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [removed, setRemoved] = useState<string[] | null>(null);

  // The base URL and bearer token arrive asynchronously; fetching before they
  // land calls the default address unauthenticated and never retries.
  const { hydrated } = useServer();

  // Whether a read has ever succeeded. After one, a failed poll keeps what is on screen.
  const loaded = useRef(false);

  /** `loud` is a read somebody asked for; a poll is quiet and keeps the last good data. */
  const load = useCallback(async (loud: boolean) => {
    if (loud) {
      setLoading(true);
      setError(null);
    }
    try {
      setProfiles(await api.listProfiles());
      loaded.current = true;
      setError(null);
      setFailed(false);
    } catch (e) {
      if (!loaded.current) {
        setFailed(true);
        logFailure('profiles', 'read failed', e);
      }
      if (loud || !loaded.current) setError(describe(e));
      else console.warn('[profiles] refresh failed; showing the last result', e instanceof ApiError ? e.status : 'network');
    } finally {
      setLoading(false);
    }
  }, []);

  const refresh = useCallback(() => load(true), [load]);

  useLive(() => load(false), PROFILES_MS, hydrated);

  /** Returns whether it was added, so the caller knows to close its form. */
  const add = useCallback(async (displayName: string, avatarEmoji?: string) => {
    setError(null);
    try {
      const created = await api.createProfile(displayName.trim(), avatarEmoji);
      setProfiles((current) => [...current, created]);
      return true;
    } catch (e) {
      setError(describe(e));
      return false;
    }
  }, []);

  /**
   * Removed optimistically and restored on failure. Deleting a profile is the
   * one destructive action here, so the list must not keep showing someone the
   * server refused to remove.
   */
  const remove = useCallback(
    async (id: string) => {
      const previous = profiles;
      setProfiles((current) => current.filter((p) => p.id !== id));
      setRemoved(null);
      setError(null);
      try {
        const answer = await api.deleteProfile(id);
        console.info('[profiles] removed', { kind: 'member_removed', signedOut: answer.signedOut?.length ?? null, unlinked: answer.unlinked });
        setRemoved(removedWords(answer));
      } catch (e) {
        logFailure('profiles', 'remove refused', e);
        setProfiles(previous);
        // The one 409 here is the owner, who cannot be removed while the home has no other.
        if (e instanceof ApiError && e.status === 409) setError(i18n.t('people.makeOwnerFirst'));
        else if (e instanceof ApiError && e.detail === 'revocation_unavailable') setError(i18n.t('people.removed.nothing'));
        else setError(describeApiError(e));
      }
    },
    [profiles],
  );

  const showPicture = useCallback((id: string, picture: string | null) => {
    setProfiles((current) => current.map((p) => (p.id === id ? { ...p, picture } : p)));
  }, []);

  return { data: { profiles }, loading, failed, error, removed, actions: { add, remove, showPicture, refresh } };
}

/** An older Pond names no devices, and must not be said to have signed any out. */
function removedWords({ signedOut, unlinked }: RemovedMember): string[] {
  if (!signedOut) return [i18n.t('people.removed.notSignedOut')];
  return [
    signedOut.length > 0
      ? i18n.t('people.removed.signedOut', { devices: signedOut.join(', ') })
      : i18n.t('people.removed.noDevices'),
    ...(unlinked > 0 ? [i18n.t('people.removed.unlinked', { count: unlinked })] : []),
  ];
}

function describe(e: unknown): string | null {
  if (e instanceof ApiError && e.status === 409) {
    return i18n.t('errors.profileExists');
  }
  return describeApiError(e);
}
