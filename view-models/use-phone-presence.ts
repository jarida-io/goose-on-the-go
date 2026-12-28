/**
 * The "Let the Pond know when I'm home" switch: links this phone to the Pond by its Bluetooth
 * name, or unlinks it (models/phone-presence.ts). Only this phone can turn it on or off for its
 * member; the Pond refuses anyone else, so nothing is read for a visitor.
 */

import { useCallback, useEffect, useState } from 'react';
import * as Device from 'expo-device';
import { useTranslation } from 'react-i18next';

import { phonePresenceErrorKey, refusedAsVisitor, type PhonePresence } from '@/models/phone-presence';
import { ApiError, api } from '@/services/api-client';
import { showSnackbar } from '@/services/snackbar';
import { refreshCaller, useRefusal } from './use-caller';

export interface UsePhonePresence {
  status: PhonePresence | null;
  busy: boolean;
  setEnabled: (on: boolean) => void;
}

export function usePhonePresence(): UsePhonePresence {
  const { t } = useTranslation();
  const [status, setStatus] = useState<PhonePresence | null>(null);
  const [busy, setBusy] = useState(false);
  const visitor = useRefusal()('member') !== null;

  useEffect(() => {
    if (visitor) return;
    let alive = true;
    api.phonePresence().then(
      (next) => {
        if (alive) setStatus(next);
      },
      (err: unknown) => {
        // An older Pond has no route: the switch stays off rather than showing an error.
        console.warn('[phone-presence] status failed', err instanceof ApiError ? { status: err.status, code: err.detail } : err);
        // Refused before this phone knew whose it is: knowing takes the switch away.
        if (err instanceof ApiError && refusedAsVisitor(err.detail)) void refreshCaller();
      },
    );
    return () => {
      alive = false;
      setStatus(null);
    };
  }, [visitor]);

  const setEnabled = useCallback(
    async (on: boolean) => {
      setBusy(true);
      try {
        if (on) {
          const name = Device.deviceName ?? '';
          setStatus(await api.linkPhonePresence(name));
          showSnackbar({ message: t('phonePresence.linked'), tone: 'success' });
        } else {
          setStatus(await api.unlinkPhonePresence());
        }
      } catch (err) {
        const code = err instanceof ApiError ? err.detail : null;
        console.warn('[phone-presence] change failed', { on, code, status: err instanceof ApiError ? err.status : null });
        showSnackbar({ message: t(phonePresenceErrorKey(code), { name: Device.deviceName ?? '' }), tone: 'danger' });
        if (refusedAsVisitor(code)) void refreshCaller();
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  return { status, busy, setEnabled: (on) => void setEnabled(on) };
}
