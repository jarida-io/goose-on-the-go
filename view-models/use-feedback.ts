/**
 * Send feedback (goose-in-a-pond#966): the report being written, the diagnostics the person may add,
 * and the reports this phone keeps. The Pond is asked for nothing until diagnostics are turned on,
 * and whatever it will not give is left out and said so.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Device from 'expo-device';

import { APP_VERSION } from '@/constants/app';
import {
  diagnosticsText,
  emptyReport,
  fitReport,
  ISSUE_FORMS,
  reportText,
  type FittedReport,
  type Report,
  type ReportField,
  type ReportKind,
  type SavedReport,
} from '@/models/feedback';
import { api } from '@/services/api-client';
import { copyText } from '@/services/clipboard';
import { keepReport, listReports, markOpened, openReportLink, removeReport } from '@/services/feedback-reports';
import { showSnackbar } from '@/services/snackbar';
import { logFailure } from './describe-error';

/** Read from the Pond; repeats are folded together, so more are read than are shown. */
const ERRORS_READ = 100;

type Diagnostics = 'off' | 'reading' | 'on';

export interface UseFeedback {
  data: {
    draft: Report;
    /** What will go, exactly: the diagnostics on screen are this report's. */
    fitted: FittedReport;
    diagnostics: Diagnostics;
    /** The Pond would not give its errors, or could not be reached. */
    errorsLeftOut: boolean;
    saved: SavedReport[];
    /** The saved reports could not be read, which is not the same as there being none. */
    savedUnread: boolean;
    names: Record<ReportField, string>;
    /** Something the person wrote would be lost by leaving. */
    dirty: boolean;
    /** There is something to report, and nothing is still being read into it. */
    ready: boolean;
  };
  busy: boolean;
  actions: {
    setKind: (kind: ReportKind) => void;
    setTitle: (title: string) => void;
    setField: (field: ReportField, text: string) => void;
    setDiagnostics: (on: boolean) => Promise<void>;
    open: () => Promise<void>;
    save: () => Promise<void>;
    copy: (report: Report) => Promise<void>;
    openSaved: (saved: SavedReport) => Promise<void>;
    /** The person says it was submitted, so the phone stops keeping it. */
    sent: (saved: SavedReport) => Promise<void>;
    remove: (saved: SavedReport) => Promise<void>;
  };
}

export function useFeedback(): UseFeedback {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Report>(() => emptyReport('problem'));
  const [diagnostics, setDiagnosticsState] = useState<Diagnostics>('off');
  const [errorsLeftOut, setErrorsLeftOut] = useState(false);
  const [saved, setSaved] = useState<SavedReport[]>([]);
  const [savedUnread, setSavedUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  // Turning diagnostics off, or leaving, drops a read still on its way.
  const reading = useRef(0);

  const refresh = useCallback(async () => {
    try {
      setSaved(await listReports());
      setSavedUnread(false);
    } catch (e) {
      console.warn('[feedback] kind=list_failed', e instanceof Error ? e.name : 'unknown');
      setSavedUnread(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved list is read once, as the screen opens
    void refresh();
    return () => {
      reading.current += 1;
    };
  }, [refresh]);

  const names = useMemo<Record<ReportField, string>>(
    () => ({
      'what-happened': t('feedback.fields.whatHappened'),
      steps: t('feedback.fields.steps'),
      logs: t('feedback.fields.diagnostics'),
      what: t('feedback.fields.what'),
      'who-and-why': t('feedback.fields.whoAndWhy'),
      privacy: t('feedback.fields.privacy'),
    }),
    [t],
  );

  const fitted = useMemo(() => fitReport(draft), [draft]);
  const form = ISSUE_FORMS[draft.kind];

  const setField = useCallback((field: ReportField, text: string) => {
    setDraft((now) => ({ ...now, fields: { ...now.fields, [field]: text } }));
  }, []);

  const setDiagnostics = useCallback(
    async (on: boolean) => {
      const turn = ++reading.current;
      setErrorsLeftOut(false);
      setField('logs', '');
      setDiagnosticsState(on ? 'reading' : 'off');
      if (!on) return;
      const [info, settings, errors] = await Promise.all([
        api.systemInfo().catch((e: unknown) => {
          logFailure('feedback', 'pond version left out', e);
          return null;
        }),
        api.getSettings().catch((e: unknown) => {
          logFailure('feedback', 'model left out', e);
          return null;
        }),
        api.listLogs({ limit: ERRORS_READ, level: 'ERROR' }).catch((e: unknown) => {
          logFailure('feedback', 'errors left out', e);
          return null;
        }),
      ]);
      if (turn !== reading.current) return;
      const text = diagnosticsText(
        {
          appVersion: APP_VERSION,
          pondVersion: info?.version ?? null,
          platform: `${Device.osName ?? Platform.OS} ${Device.osVersion ?? ''}`.trim(),
          model: settings?.chat_model ?? null,
          errors,
        },
        {
          app: t('help.details.app'),
          pond: t('help.details.pond'),
          platform: t('feedback.diagnostics.platform'),
          model: t('feedback.diagnostics.model'),
          errors: t('feedback.diagnostics.errors'),
          unknown: t('help.details.unknown'),
          none: t('feedback.diagnostics.none'),
          notIncluded: t('feedback.diagnostics.notIncluded'),
        },
      );
      setField('logs', text);
      setErrorsLeftOut(errors === null);
      setDiagnosticsState('on');
    },
    [setField, t],
  );

  /** Clears what was just kept. Words written under the other kind were not, so they stay. */
  const startAgain = useCallback(() => {
    const kept: string[] = form.diagnostics ? [...form.asks, 'logs'] : form.asks;
    setDraft((now) => ({ ...now, title: '', fields: Object.fromEntries(Object.entries(now.fields).filter(([id]) => !kept.includes(id))) }));
    if (!form.diagnostics) return;
    reading.current += 1;
    setDiagnosticsState('off');
    setErrorsLeftOut(false);
  }, [form]);

  /** The report as shown, kept on the phone; null, and said, when the phone could not. */
  const keep = useCallback(async (): Promise<SavedReport | null> => {
    try {
      return await keepReport(fitted.report);
    } catch (e) {
      console.warn('[feedback] kind=save_failed', e instanceof Error ? e.name : 'unknown');
      return null;
    }
  }, [fitted]);

  const save = useCallback(async () => {
    setBusy(true);
    const kept = await keep();
    if (kept) {
      startAgain();
      await refresh();
      showSnackbar({ message: t('feedback.saved.done'), tone: 'success' });
    } else {
      showSnackbar({ message: t('feedback.saved.failed'), tone: 'danger' });
    }
    setBusy(false);
  }, [keep, refresh, startAgain, t]);

  const copy = useCallback(
    async (report: Report) => {
      const outcome = await copyText(reportText(report, names));
      if (outcome === 'copied') showSnackbar({ message: t('feedback.copy.done'), tone: 'success' });
      else if (outcome === 'failed') showSnackbar({ message: t('feedback.copy.failed'), tone: 'danger' });
    },
    [names, t],
  );

  const handOver = useCallback(
    async ({ report, url, fit }: FittedReport, kept: SavedReport | null) => {
      const outcome = await openReportLink(url);
      if (outcome === 'opened' && kept) {
        await markOpened(kept).catch((e: unknown) => console.warn('[feedback] kind=mark_failed', e instanceof Error ? e.name : 'unknown'));
        if (fit === 'tooLong') {
          showSnackbar({
            message: t('feedback.open.openedTooLong'),
            action: { label: t('feedback.copy.action'), onPress: () => void copy(report) },
          });
        } else {
          showSnackbar({ message: t('feedback.open.opened'), tone: 'success' });
        }
      } else if (outcome === 'opened') {
        showSnackbar({ message: t('feedback.open.openedNotKept'), tone: 'danger' });
      } else if (!kept) {
        showSnackbar({ message: outcome === 'offline' ? t('feedback.open.offlineNotKept') : t('feedback.open.failedNotKept'), tone: 'danger' });
      } else {
        showSnackbar({ message: outcome === 'offline' ? t('feedback.open.offline') : t('feedback.open.failed'), tone: 'danger' });
      }
    },
    [copy, t],
  );

  const open = useCallback(async () => {
    setBusy(true);
    // Kept first: the browser may take over the phone and never come back.
    const kept = await keep();
    await handOver(fitted, kept);
    // Without a copy the page is the only one there is, so its words stay.
    if (kept) startAgain();
    await refresh();
    setBusy(false);
  }, [fitted, handOver, keep, refresh, startAgain]);

  const openSaved = useCallback(
    async (item: SavedReport) => {
      setBusy(true);
      await handOver(fitReport(item.report), item);
      await refresh();
      setBusy(false);
    },
    [handOver, refresh],
  );

  const drop = useCallback(
    async (item: SavedReport, done: string) => {
      try {
        await removeReport(item.id);
        showSnackbar({ message: done, tone: 'success' });
      } catch (e) {
        console.warn('[feedback] kind=remove_failed', e instanceof Error ? e.name : 'unknown');
        showSnackbar({ message: t('feedback.saved.removeFailed'), tone: 'danger' });
      }
      await refresh();
    },
    [refresh, t],
  );
  const sent = useCallback((item: SavedReport) => drop(item, t('feedback.saved.thanks')), [drop, t]);
  const remove = useCallback((item: SavedReport) => drop(item, t('feedback.saved.deleted')), [drop, t]);

  const setKind = useCallback((kind: ReportKind) => setDraft((now) => ({ ...now, kind })), []);
  const setTitle = useCallback((title: string) => setDraft((now) => ({ ...now, title })), []);

  // Under either kind: what was typed before switching is still there to lose.
  const asked = Object.values(ISSUE_FORMS).flatMap(({ asks }) => asks);
  const wrote = [draft.title, ...asked.map((id) => draft.fields[id])].some((text) => text?.trim());
  const waiting = form.diagnostics && diagnostics === 'reading';

  return {
    data: {
      draft,
      fitted,
      diagnostics,
      errorsLeftOut,
      saved,
      savedUnread,
      names,
      dirty: wrote,
      ready: Boolean(draft.fields[form.needs]?.trim()) && !waiting,
    },
    busy,
    actions: { setKind, setTitle, setField, setDiagnostics, open, save, copy, openSaved, sent, remove },
  };
}
