// The Pond's cuts, and whether its notices arrived and its messages were answered, over 7 or 30 days.
// Read on arrival, on a change of days and on a pull, never polled: every read renews My Pond's unlock.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { useServer } from '@/providers/server-provider';
import i18n from '@/services/i18n';
import type { AdminReliability } from '@/services/types';
import { describeApiError } from './describe-error';
import { useAdminGate, useAdminLoad, type AdminGate } from './use-admin-gate';

export const RELIABILITY_DAYS = [7, 30] as const;
export type ReliabilityDays = (typeof RELIABILITY_DAYS)[number];

export interface UsePondReliability {
  gate: AdminGate;
  days: ReliabilityDays;
  report: AdminReliability | null;
  loading: boolean;
  error: string | null;
  actions: { refresh: () => Promise<void>; setDays: (days: ReliabilityDays) => void };
}

export function usePondReliability(from: ReliabilityDays = 7): UsePondReliability {
  const { hydrated } = useServer();
  const { gate, source, readStatus, noteFailure, touch } = useAdminGate();
  const [days, setDaysState] = useState<ReliabilityDays>(from);
  const [report, setReport] = useState<AdminReliability | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const daysRef = useRef(days);
  // Each read is numbered, so a slow 7-day answer never lands over the 30 days asked after it.
  const asked = useRef(0);

  const read = useCallback(async () => {
    const mine = ++asked.current;
    const wanted = daysRef.current;
    setReading(true);
    try {
      const next = await source.reliability(wanted);
      if (mine !== asked.current) return;
      setReport(next);
      setError(null);
      touch();
    } catch (e) {
      if (mine !== asked.current || noteFailure(e)) return;
      setError(describeApiError(e) ?? i18n.t('myPond.reliability.readFailed'));
    } finally {
      if (mine === asked.current) setReading(false);
    }
  }, [noteFailure, source, touch]);

  // A notice opens this page without My Pond before it, so it reads the status itself, as My Pond does:
  // the lock needs it to offer the phone's biometrics and to show a wait. The report follows it, or its
  // refusal would draw the lock before either is known.
  const status = useRef<Promise<boolean> | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (hydrated) status.current = readStatus();
    }, [hydrated, readStatus]),
  );
  const arrive = useCallback(async () => {
    await status.current;
    await read();
  }, [read]);
  useAdminLoad(arrive, gate);

  const refresh = useCallback(async () => {
    await readStatus();
    await read();
  }, [read, readStatus]);

  const setDays = useCallback((next: ReliabilityDays) => {
    if (daysRef.current === next) return;
    daysRef.current = next;
    setDaysState(next);
  }, []);

  // A change of days reads again; the first read is `useAdminLoad`'s.
  const shown = useRef(days);
  useEffect(() => {
    if (shown.current === days) return;
    shown.current = days;
    void read();
  }, [days, read]);

  const current = report && report.days === days ? report : null;
  return { gate, days, report: current ?? report, loading: reading && current === null, error, actions: { refresh, setDays } };
}
