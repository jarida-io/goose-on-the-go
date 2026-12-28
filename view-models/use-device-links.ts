/**
 * Dashboards asking to become a member's, for this phone to answer: its own member's, and any
 * member's when it is the main member's. Read every few seconds while the screen is in front,
 * because somebody is standing at the dashboard and a request lapses in ten minutes. An older pond
 * with no route reads as none, and is asked again only on a refresh.
 */
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { wordLinkRequests, type DeviceLinkRequest, type WordedLinkRequest } from '@/models/device-link';
import { useServer } from '@/providers/server-provider';
import { ApiError, api } from '@/services/api-client';
import { showSnackbar } from '@/services/snackbar';
import { isMissingRoute } from './agents-source';
import { describeApiError, logFailure } from './describe-error';
import { readMember } from './use-household';
import { useLive } from './use-live';

/** How often the requests are read while the screen is open. */
export const DEVICE_LINKS_MS = 5_000;

/** The pond's answers that are nobody's fault, and what each means here. */
const SETTLED: Record<string, 'deviceLinks.alreadySettled' | 'deviceLinks.alreadyLinked'> = {
  // Settled by somebody else, or lapsed.
  no_such_request: 'deviceLinks.alreadySettled',
  // The dashboard became somebody's between the last read and the tap.
  already_linked: 'deviceLinks.alreadyLinked',
};

export interface UseDeviceLinks {
  requests: WordedLinkRequest[];
  /** The request being answered. */
  busy: string | null;
  error: string | null;
  refresh: () => Promise<void>;
  approve: (request: WordedLinkRequest) => Promise<void>;
  decline: (request: WordedLinkRequest) => Promise<void>;
}

export function useDeviceLinks(): UseDeviceLinks {
  const { t } = useTranslation();
  const { hydrated } = useServer();
  const [requests, setRequests] = useState<WordedLinkRequest[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const loaded = useRef(false);
  // The newest read. One that began before an answer can land after it, and would draw the
  // answered request again.
  const newest = useRef(0);
  // Somebody asked for a read and has not been told how it went. A poll can overtake a slow one, and
  // then answers for it.
  const asked = useRef(false);
  // Kept across reads, so one that fails does not take a name off the screen.
  const me = useRef<string | null>(null);
  const names = useRef<Record<string, string>>({});

  /** Say whose each request is. Asked only while one waits, and each time: this phone can be paired again as somebody else. */
  const word = useCallback(async (open: DeviceLinkRequest[]): Promise<WordedLinkRequest[]> => {
    if (open.length === 0) return [];
    const member = await readMember();
    if (member !== undefined) me.current = member?.id ?? null;
    if (open.some((request) => request.profileId !== me.current)) {
      try {
        names.current = Object.fromEntries((await api.listProfiles()).map((p) => [p.id, p.display_name]));
      } catch (e) {
        logFailure('device-links', 'names read failed', e);
      }
    }
    return wordLinkRequests(open, me.current, names.current);
  }, []);

  /** `loud` is a read somebody asked for; a poll that fails keeps what is on screen. */
  const load = useCallback(
    async (loud: boolean) => {
      const read = ++newest.current;
      if (loud) asked.current = true;
      try {
        const next = await word(await api.deviceLinks());
        if (read !== newest.current) return;
        setRequests(next);
        loaded.current = true;
        asked.current = false;
        setMissing(false);
        setError(null);
      } catch (e) {
        if (read !== newest.current) {
          logFailure('device-links', 'overtaken read failed', e);
          return;
        }
        if (isMissingRoute(e)) {
          asked.current = false;
          setRequests([]);
          setMissing(true);
          setError(null);
          return;
        }
        logFailure('device-links', 'read failed', e);
        if (asked.current || !loaded.current) setError(describeApiError(e) ?? t('deviceLinks.readFailed'));
        asked.current = false;
      }
    },
    [t, word],
  );

  const refresh = useCallback(() => load(true), [load]);

  useLive(() => load(false), DEVICE_LINKS_MS, hydrated && !missing);

  const answer = useCallback(
    async (request: WordedLinkRequest, approve: boolean) => {
      const name = request.memberName ?? t('deviceLinks.someone');
      setBusy(request.id);
      try {
        await (approve ? api.approveDeviceLink(request.id) : api.declineDeviceLink(request.id));
        const approved = request.mine ? t('deviceLinks.approved') : t('deviceLinks.approvedFor', { name });
        const declined = request.mine ? t('deviceLinks.declined') : t('deviceLinks.declinedFor', { name });
        showSnackbar({ message: approve ? approved : declined, tone: 'success' });
      } catch (e) {
        logFailure('device-links', 'answer failed', e);
        // Two people may hold the same request, so the other one answering first is ordinary.
        const settled = e instanceof ApiError && e.detail ? SETTLED[e.detail] : undefined;
        if (settled) {
          showSnackbar({ message: t(settled), tone: 'neutral' });
        } else {
          showSnackbar({ message: describeApiError(e) ?? t('deviceLinks.answerFailed'), tone: 'danger' });
        }
      } finally {
        await refresh();
        setBusy(null);
      }
    },
    [refresh, t],
  );

  return {
    requests,
    busy,
    error,
    refresh,
    approve: useCallback((request: WordedLinkRequest) => answer(request, true), [answer]),
    decline: useCallback((request: WordedLinkRequest) => answer(request, false), [answer]),
  };
}
