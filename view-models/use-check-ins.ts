// The member's health check-ins: their plan, their answers a month at a time, and the last week.
// The Pond serves them only to a phone linked to the member. Nothing here logs an answer.

import { useCallback, useRef, useState } from 'react';

import { NO_CHECK_INS, type CheckIn, type CheckInAnswers, type CheckInDay, type CheckInPlan, type CheckIns } from '@/models/check-ins';
import { stepMonth } from '@/models/specialists';
import type { ConfirmFn } from '@/providers/confirm-provider';
import { ApiError, api } from '@/services/api-client';
import i18n from '@/services/i18n';
import { showSnackbar } from '@/services/snackbar';
import { refusalReason } from './describe-error';
import { hubAction, useHubRead } from './hub-read';

export const CHECK_INS_MS = 5 * 60_000;

export function useCheckIns() {
  // Null until the member steps to one: the Pond's own month, which may not be this phone's.
  const [asked, setAsked] = useState<string | null>(null);
  const [monthFailed, setMonthFailed] = useState(false);
  const [linked, setLinked] = useState(true);
  const [pending, setPending] = useState<CheckInPlan | null>(null);
  const wantedMonth = useRef<string | null>(null);
  const wantedPlan = useRef<CheckInPlan | null>(null);
  const sending = useRef(false);
  const writes = useRef(0);
  const read = useHubRead<CheckIns>(
    'check-ins',
    async () => {
      for (;;) {
        const [month, before] = [wantedMonth.current, writes.current];
        try {
          const mine = await api.checkIns(month ?? undefined);
          // Out of date before it arrived: another month was chosen, or something was saved.
          if (month !== wantedMonth.current || before !== writes.current) continue;
          setLinked(true);
          setMonthFailed(false);
          return mine;
        } catch (e) {
          if (month !== wantedMonth.current) continue;
          // Not a failure to retry: the Pond serves these only to a phone linked to a member.
          if (refusalReason(e) !== 'not_linked') {
            setMonthFailed(true);
            throw e;
          }
          setLinked(false);
          return NO_CHECK_INS;
        }
      }
    },
    NO_CHECK_INS,
    CHECK_INS_MS,
  );
  const { reload, setData } = read;
  const month = asked ?? read.data.month;
  const monthState = read.data.month === month ? 'ready' : monthFailed ? 'failed' : 'loading';

  const step = useCallback(
    (delta: -1 | 1) => {
      const next = stepMonth(month, delta);
      wantedMonth.current = next;
      setAsked(next);
      setMonthFailed(false);
      void reload();
    },
    [month, reload],
  );

  /** One save at a time, each with the newest plan, so a slow answer never undoes a later tap. */
  const savePlan = useCallback(
    async (plan: CheckInPlan) => {
      wantedPlan.current = plan;
      setPending(plan);
      if (sending.current) return;
      sending.current = true;
      let saved: CheckInPlan | null = null;
      for (let next: CheckInPlan | null = plan; next; ) {
        const { on, every, at, days, questions } = next;
        const kept = await hubAction('check-ins', () => api.saveCheckInPlan({ on, every, at, days, questions }));
        if (kept) {
          writes.current += 1;
          setData((c) => ({ ...c, plan: kept }));
        }
        // A save that timed out may have been kept: show what the Pond has, not a guess.
        if (!kept && wantedPlan.current === next) {
          writes.current += 1;
          await reload();
        }
        saved = kept;
        next = wantedPlan.current === next ? null : wantedPlan.current;
      }
      sending.current = false;
      setPending(null);
      if (saved) showSnackbar({ message: saved.on ? i18n.t('goose.checkIns.planOn') : i18n.t('goose.checkIns.planOff'), tone: 'success' });
    },
    [reload, setData],
  );

  /** Resolves false when the Pond did not keep it, so the screen can hold on to what was typed. */
  const answer = useCallback(
    async (askedOn: string, answers: CheckInAnswers, note: string) => {
      const kept = await hubAction('check-ins', () => api.answerCheckIn({ asked_on: askedOn, answers, note: note.trim() || null }));
      if (!kept) return false;
      writes.current += 1;
      // Shown even if the read after it fails.
      const put = (day: CheckInDay) => (day.date === kept.askedOn ? { ...day, entry: kept } : day);
      setData((c) => ({ ...c, today: put(c.today), yesterday: put(c.yesterday) }));
      await reload();
      showSnackbar({ message: i18n.t('goose.checkIns.saved'), tone: 'success' });
      return true;
    },
    [reload, setData],
  );

  /** Resolves true when it is gone, so the screen can let go of what was typed over it. */
  const remove = useCallback(
    async (entry: CheckIn, ask: ConfirmFn) => {
      const yes = await ask({
        title: i18n.t('goose.checkIns.deleteTitle'),
        message: i18n.t('goose.checkIns.deleteBody'),
        confirmLabel: i18n.t('goose.checkIns.delete'),
        destructive: true,
      });
      if (!yes) return false;
      const gone = await hubAction('check-ins', async () => {
        try {
          await api.deleteCheckIn(entry.id);
        } catch (e) {
          // Another phone of theirs deleted it first.
          if (!(e instanceof ApiError && e.status === 404)) throw e;
        }
        return true;
      });
      writes.current += 1;
      if (gone) {
        const cleared = (day: CheckInDay) => (day.entry?.id === entry.id ? { ...day, entry: null } : day);
        setData((c) => ({ ...c, today: cleared(c.today), yesterday: cleared(c.yesterday), entries: c.entries.filter((e) => e.id !== entry.id) }));
      }
      await reload();
      return gone === true;
    },
    [reload, setData],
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
      writes.current += 1;
      if (gone) setData((c) => ({ ...c, today: { ...c.today, entry: null }, yesterday: { ...c.yesterday, entry: null }, week: [], entries: [] }));
      await reload();
      if (gone) showSnackbar({ message: i18n.t('goose.checkIns.deletedAll'), tone: 'success' });
      return gone === true;
    },
    [reload, setData],
  );

  const data = pending ? { ...read.data, plan: pending } : read.data;
  return { ...read, data, linked, month, monthState, actions: { reload, step, savePlan, answer, remove, removeAll } };
}

export type UseCheckIns = ReturnType<typeof useCheckIns>;
