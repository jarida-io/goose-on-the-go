/**
 * The "Tell Goose where this phone is" switch (`services/phone-place.ts`). This phone's own
 * choice, like haptics, so it lives here and not in the Pond's settings. Turning it on asks for
 * location permission; a refusal leaves it off and says how to allow it. Permission taken away later
 * leaves the switch on with nothing to send, so that is said too, whenever the app comes forward.
 */

import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useTranslation } from 'react-i18next';

import { phonePlaceAllowed, phonePlaceEnabled, savePhonePlacePreference } from '@/services/phone-place';

export interface UsePhonePlace {
  data: { on: boolean; busy: boolean; error: string | null };
  actions: { set: (on: boolean) => Promise<void> };
}

export function usePhonePlace(): UsePhonePlace {
  const { t } = useTranslation();
  const [on, setOn] = useState(phonePlaceEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    const check = () =>
      phonePlaceAllowed().then(
        (allowed) => {
          if (alive) setError(allowed ? null : t('settings.phonePlace.allow'));
        },
        (e) => console.warn('[phone-place] could not read the location permission', { kind: 'phone_place', error: String(e) }),
      );
    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, [on, t]);

  const set = useCallback(
    async (next: boolean) => {
      setError(null);
      setBusy(true);
      try {
        const now = await savePhonePlacePreference(next);
        setOn(now);
        if (next && !now) setError(t('settings.phonePlace.allow'));
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  return { data: { on, busy, error }, actions: { set } };
}
