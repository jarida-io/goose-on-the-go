/**
 * The privacy screen's two live facts: the town web search sends to Brave, when Nearby places is on,
 * and how much of this member's own feedback the Pond keeps, which they can delete here.
 *
 * Everything else the screen says is fixed copy, checked against the Pond (`docs/PRIVACY-SCREEN.md`).
 * The town is the Pond's own report from `GET /api/v1/web-search`, read once when the screen opens. A
 * failed read, an older Pond or the Developer toggle on mock leave the fixed copy to stand alone,
 * and that copy already says nearby places sends the town.
 *
 * The feedback is `GET /api/v1/me/feedback`. A Pond that keeps none this way, and a phone linked to
 * nobody, have no row; a read that failed says so rather than showing none.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { AnswerFeedback } from '@/models/answer-feedback';
import { townSent } from '@/models/web-search';
import type { ConfirmFn } from '@/providers/confirm-provider';
import { useServer } from '@/providers/server-provider';
import { api } from '@/services/api-client';
import { clearVotes } from '@/services/chat-threads';
import i18n from '@/services/i18n';
import { currentHolder } from '@/services/said';
import { showSnackbar } from '@/services/snackbar';
import { isMissingRoute } from './agents-source';
import { logFailure, refusalReason } from './describe-error';
import { hubAction } from './hub-read';
import { useCaller } from './use-caller';

export interface UsePrivacy {
  data: {
    /** The town each web search sends, or null when none is sent or it is not known. */
    nearbyTown: string | null;
    /** What the Pond keeps of this member's feedback, `unread` when it did not say, or null for no row. */
    feedback: AnswerFeedback | 'unread' | null;
  };
  actions: {
    readFeedback: () => Promise<void>;
    deleteFeedback: (ask: ConfirmFn) => Promise<void>;
  };
}

export function usePrivacy(): UsePrivacy {
  const { hydrated, isScreenReal } = useServer();
  const real = isScreenReal('webSearch');
  const [town, setTown] = useState<string | null>(null);

  useEffect(() => {
    if (!hydrated || !real) return;
    let live = true;
    api
      .webSearchState()
      .then((state) => {
        if (live) setTown(townSent(state.local_results));
      })
      .catch((e: unknown) => {
        console.warn('[privacy] web search status unreadable; showing the fixed copy', e instanceof Error ? e.name : 'unknown');
      });
    return () => {
      live = false;
    };
  }, [hydrated, real]);

  const mine = useFeedback(hydrated && isScreenReal('chat'));
  return { data: { nearbyTown: real ? town : null, feedback: mine.feedback }, actions: mine.actions };
}

/** Kept with the member it was read for, so one member's counts never show to the next. */
function useFeedback(on: boolean): { feedback: UsePrivacy['data']['feedback']; actions: UsePrivacy['actions'] } {
  const member = useCaller()?.memberId;
  const [answer, setAnswer] = useState<{ member: string | null | undefined; feedback: UsePrivacy['data']['feedback'] } | null>(null);
  // Which read may be believed: a later one, or a delete, puts the earlier ones out.
  const newest = useRef(0);

  const readFeedback = useCallback(async () => {
    newest.current += 1;
    const read = newest.current;
    let feedback: UsePrivacy['data']['feedback'];
    try {
      feedback = await api.answerFeedback();
    } catch (e) {
      const none = isMissingRoute(e) || refusalReason(e) === 'not_linked';
      logFailure('privacy', none ? 'no feedback is kept for this phone' : 'feedback counts unreadable', e);
      feedback = none ? null : 'unread';
    }
    if (read === newest.current) setAnswer({ member, feedback });
  }, [member]);

  useEffect(() => {
    if (on) void readFeedback();
  }, [on, readFeedback]);

  const deleteFeedback = useCallback(
    async (ask: ConfirmFn) => {
      const holder = currentHolder();
      const yes = await ask({
        title: i18n.t('privacy.feedbackDeleteTitle'),
        message: i18n.t('privacy.feedbackDeleteBody'),
        confirmLabel: i18n.t('privacy.feedbackDelete'),
        destructive: true,
      });
      if (!yes) return;
      if (holder !== currentHolder()) {
        console.warn('[privacy] the phone changed hands before the answer; nothing was deleted');
        return;
      }
      const gone = await hubAction('privacy', async () => {
        const removed = await api.deleteAnswerFeedback();
        console.info('[privacy] feedback deleted', removed ?? { removed: 'not said' });
        return true;
      });
      if (!gone) {
        // One that timed out may have been done: show what the Pond has.
        await readFeedback();
        return;
      }
      newest.current += 1;
      clearVotes();
      setAnswer({ member, feedback: { votes: 0, toolOutcomes: 0 } });
      showSnackbar({ message: i18n.t('privacy.feedbackDeleted'), tone: 'success' });
    },
    [member, readFeedback],
  );

  return {
    feedback: on && answer?.member === member ? (answer?.feedback ?? null) : null,
    actions: { readFeedback, deleteFeedback },
  };
}
