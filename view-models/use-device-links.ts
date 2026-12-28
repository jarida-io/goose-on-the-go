/**
 * Dashboards asking to become this phone's member. Read when the screen is in front and on a
 * notice's tap; an older pond with no route reads as none. Answering is the member's own call, so
 * only the requests the pond lists for this phone are shown.
 */
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { DeviceLinkRequest } from '@/models/device-link';
import { api } from '@/services/api-client';
import { showSnackbar } from '@/services/snackbar';
import { isMissingRoute } from './agents-source';
import { describeApiError, logFailure } from './describe-error';

export interface UseDeviceLinks {
  requests: DeviceLinkRequest[];
  /** The request being answered. */
  busy: string | null;
  error: string | null;
  refresh: () => Promise<void>;
  approve: (id: string) => Promise<void>;
  decline: (id: string) => Promise<void>;
}

export function useDeviceLinks(): UseDeviceLinks {
  const { t } = useTranslation();
  const [requests, setRequests] = useState<DeviceLinkRequest[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setRequests(await api.deviceLinks());
      setError(null);
    } catch (e) {
      if (isMissingRoute(e)) {
        setRequests([]);
        return;
      }
      logFailure('device-links', 'read failed', e);
      setError(describeApiError(e) ?? t('deviceLinks.readFailed'));
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const answer = useCallback(
    async (id: string, approve: boolean) => {
      setBusy(id);
      try {
        await (approve ? api.approveDeviceLink(id) : api.declineDeviceLink(id));
        showSnackbar({ message: approve ? t('deviceLinks.approved') : t('deviceLinks.declined'), tone: 'success' });
      } catch (e) {
        logFailure('device-links', 'answer failed', e);
        showSnackbar({ message: describeApiError(e) ?? t('deviceLinks.answerFailed'), tone: 'danger' });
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
    approve: useCallback((id: string) => answer(id, true), [answer]),
    decline: useCallback((id: string) => answer(id, false), [answer]),
  };
}
