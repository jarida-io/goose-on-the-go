// The member's health check-ins: their plan, their answers a month at a time, and the last week.
// The Pond serves them only to a phone linked to the member. Nothing here logs an answer.

import { useCallback, useEffect, useRef, useState } from 'react';

import { NO_CHECK_INS, type CheckIn, type CheckInAnswers, type CheckInPlan, type CheckIns } from '@/models/check-ins';
import { monthOf, stepMonth } from '@/models/specialists';
import type { ConfirmFn } from '@/providers/confirm-provider';
import { api } from '@/services/api-client';
import i18n from '@/services/i18n';
import { showSnackbar } from '@/services/snackbar';
import { refusalReason } from './describe-error';
import { hubAction, useHubRead } from './hub-read';

export const CHECK_INS_MS = 5 * 60_000;

export function useCheckIns(now: () => Date = () => new Date()) {
  const [month, setMonth] = useState(() => monthOf(now()));
  const [linked, setLinked] = useState(true);
  const read = useHubRead<CheckIns>(
    'check-ins',
    async () => {
      try {
        const mine = await api.checkIns(month);
        setLinked(true);
        return mine;
      } catch (e) {
        // Not a failure to retry: the Pond serves these only to a phone linked to a member.
        if (refusalReason(e) !== 'not_linked') throw e;
        setLinked(false);
        return NO_CHECK_INS;
      }
    },
    NO_CHECK_INS,
    CHECK_INS_MS,
  );
  const { reload, setData } = read;
  const shown = useRef(month);

  // A new month is a new read; the plan and the last week are the same in every month.
  useEffect(() => {
    if (shown.current === month) return;
    shown.current = month;
    setData((c) => ({ ...c, month, entries: [] }));
    void reload();
  }, [month, reload, setData]);

  const step = useCallback((delta: -1 | 1) => setMonth((m) => stepMonth(m, delta)), []);

  const savePlan = useCallback(
    async (plan: CheckInPlan) => {
      const { on, every, at, days, questions } = plan;
      let before = plan;
      setData((c) => {
        before = c.plan;
        return { ...c, plan };
      });
      const saved = await hubAction('check-ins', () => api.saveCheckInPlan({ on, every, at, days, questions }));
      setData((c) => ({ ...c, plan: saved ?? before }));
      if (!saved) return false;
      showSnackbar({ message: saved.on ? i18n.t('goose.checkIns.planOn') : i18n.t('goose.checkIns.planOff'), tone: 'success' });
      return true;
    },
    [setData],
  );

  /** Resolves false when the Pond did not keep it, so the screen can hold on to what was typed. */
  const answer = useCallback(
    async (askedOn: string, answers: CheckInAnswers, note: string) => {
      const kept = await hubAction('check-ins', () => api.answerCheckIn({ asked_on: askedOn, answers, note: note.trim() || null }));
      if (!kept) return false;
      await reload();
      showSnackbar({ message: i18n.t('goose.checkIns.saved'), tone: 'success' });
      return true;
    },
    [reload],
  );

  const remove = useCallback(
    async (entry: CheckIn, ask: ConfirmFn) => {
      const yes = await ask({
        title: i18n.t('goose.checkIns.deleteTitle'),
        message: i18n.t('goose.checkIns.deleteBody'),
        confirmLabel: i18n.t('goose.checkIns.delete'),
        destructive: true,
      });
      if (!yes) return false;
      const gone = await hubAction('check-ins', () => api.deleteCheckIn(entry.id).then(() => true));
      if (gone) await reload();
      return gone === true;
    },
    [reload],
  );

  const removeAll = useCallback(
    async (ask: ConfirmFn) => {
      const yes = await ask({
        title: i18n.t('goose.checkIns.deleteAllTitle'),
        message: i18n.t('goose.checkIns.deleteAllBody'),
        confirmLabel: i18n.t('goose.checkIns.deleteAll'),
        destructive: true,
      });
      if (!yes) return false;
      const gone = await hubAction('check-ins', () => api.deleteAllCheckIns().then(() => true));
      if (!gone) return false;
      await reload();
      showSnackbar({ message: i18n.t('goose.checkIns.deletedAll'), tone: 'success' });
      return true;
    },
    [reload],
  );

  return { ...read, linked, month, actions: { reload, step, savePlan, answer, remove, removeAll } };
}

export type UseCheckIns = ReturnType<typeof useCheckIns>;
