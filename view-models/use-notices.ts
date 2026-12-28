// The notices the Pond keeps for this phone: the list behind the bell on Home and the
// Notifications screen. A notice that arrives while either is in front reads the list again. The
// household's notices are left out of both, unread count included, on a guest's phone or one linked
// to nobody, and nothing listed for one person stays when the phone becomes somebody else's.

import { useCallback, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { unreadCount, type Notice } from '@/models/notice';
import { api } from '@/services/api-client';
import { isHouseholdNotice } from '@/services/household-notices';
import { onDelivered } from '@/services/notification-delivery';
import { isMissingRoute } from './agents-source';
import { hubAction, useHubRead } from './hub-read';
import { useChangedHands, useRefusal } from './use-caller';

export const NOTICES_MS = 2 * 60_000;

/** Notices often arrive several at once, as when a phone comes back; they are one read. */
export const ARRIVAL_SETTLE_MS = 1_000;

const NONE: Notice[] = [];

export function useNotices() {
  // What was marked here stays read whatever a read already on its way answers.
  const marked = useRef(new Set<string>());
  // A Pond from before it kept notices for a phone: asked once, not every two minutes.
  const [supported, setSupported] = useState(true);
  // Counts the times the phone changed hands, so a read out at that moment is asked again.
  const holder = useRef(0);
  const read = useCallback(async () => {
    try {
      const before = holder.current;
      let notices = await api.noticeHistory();
      if (before !== holder.current) notices = await api.noticeHistory();
      setSupported(true);
      return notices.map((n) => (marked.current.has(n.id) ? { ...n, read: true } : n));
    } catch (e) {
      if (isMissingRoute(e)) setSupported(false);
      throw e;
    }
  }, []);
  const notices = useHubRead<Notice[]>('notices', read, NONE, NOTICES_MS, supported);
  const { reload, setData } = notices;

  useChangedHands(
    useCallback(() => {
      holder.current += 1;
      marked.current.clear();
      setData(NONE);
      void reload();
    }, [reload, setData]),
  );

  // The Pond stops listing the household's to a phone that is not a member's; what was read before
  // it became one is put away here.
  const notForHousehold = useRefusal()('member') !== null;
  const data = useMemo(
    () => (notForHousehold ? notices.data.filter((n) => !isHouseholdNotice(n)) : notices.data),
    [notForHousehold, notices.data],
  );

  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const stop = onDelivered(() => {
        if (timer || AppState.currentState === 'background') return;
        timer = setTimeout(() => {
          timer = null;
          void reload();
        }, ARRIVAL_SETTLE_MS);
      });
      return () => {
        stop();
        if (timer) clearTimeout(timer);
      };
    }, [reload]),
  );

  /** Marked at once; unread again, with a word why, when the Pond did not take it. */
  const markRead = useCallback(
    async (wanted: readonly Notice[]) => {
      const ids = wanted.filter((n) => !n.read).map((n) => n.id);
      if (ids.length === 0) return;
      const show = (seen: boolean) => {
        const these = new Set(ids);
        setData((all) => all.map((n) => (these.has(n.id) ? { ...n, read: seen } : n)));
      };
      ids.forEach((id) => marked.current.add(id));
      show(true);
      const done = await hubAction('notices', () => api.markNoticesRead(ids).then(() => true));
      if (done) return;
      ids.forEach((id) => marked.current.delete(id));
      show(false);
    },
    [setData],
  );

  return { ...notices, data, supported, unread: unreadCount(data), actions: { reload, markRead } };
}

export type UseNotices = ReturnType<typeof useNotices>;
