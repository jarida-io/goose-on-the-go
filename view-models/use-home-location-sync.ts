/**
 * Gives the Pond this phone's location when the phone reaches it at home, the Pond has no home
 * location yet (`hasLocation`: no coordinates and no name), and location is already allowed, then
 * says where the Pond now is. The phone's permission is the person's answer; it is not asked again.
 * Away from home it does nothing, and the Pond would refuse it anyway (`services/home-location.ts`).
 * Nor does it read the location of whoever may not change the home's settings: the Pond refuses it.
 */

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { useServer } from '@/providers/server-provider';
import { sendHomeLocationOnce } from '@/services/home-location';
import { showSnackbar } from '@/services/snackbar';
import { wouldBeRefused } from './use-caller';
import type { UsePondSettings } from './use-pond-settings';

export function useHomeLocationSync(pond: UsePondSettings): void {
  const { t } = useTranslation();
  const { connectionState, isScreenReal } = useServer();
  const loaded = pond.settings !== null;
  const source = pond.settings?.weather_location_source ?? '';
  const hasLocation =
    (pond.settings?.weather_latitude != null && pond.settings?.weather_longitude != null) ||
    Boolean(pond.settings?.weather_location_name?.trim());
  const { refresh } = pond.actions;
  const atHome = connectionState === 'local' && isScreenReal('settings');
  useEffect(() => {
    if (!loaded || !atHome || source === 'manual' || source === 'device' || hasLocation) return;
    void (async () => {
      if (await wouldBeRefused('member')) return;
      const result = await sendHomeLocationOnce();
      if (!result) return;
      showSnackbar({ message: t('settings.location.fromPhone', { name: result.name }) });
      void refresh();
    })();
  }, [loaded, atHome, source, hasLocation, refresh, t]);
}
