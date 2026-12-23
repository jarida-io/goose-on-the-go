/**
 * Offers to give the Pond this phone's location when the phone reaches it at home and the Pond's
 * location is still a guess (a town's centre from its time zone or a typed name), where location is
 * already allowed. Nothing leaves the phone until the person takes the offer. Away from home it does
 * nothing, and the Pond would refuse it anyway (`services/home-location.ts`). Whoever may not change
 * the home's settings is not offered it, since the Pond refuses theirs too.
 */

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { useServer } from '@/providers/server-provider';
import { offerHomeLocationOnce } from '@/services/home-location';
import { showSnackbar } from '@/services/snackbar';
import { wouldBeRefused } from './use-caller';
import type { UsePondSettings } from './use-pond-settings';

export function useHomeLocationOffer(pond: UsePondSettings): void {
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
    const ask = async () => {
      if (await wouldBeRefused('member')) return false;
      return new Promise<boolean>((resolve) => {
        showSnackbar({ message: t('settings.location.offer'), action: { label: t('settings.location.offerUse'), onPress: () => resolve(true) } });
      });
    };
    void offerHomeLocationOnce(ask).then((applied) => {
      if (applied) void refresh();
    });
  }, [loaded, atHome, source, hasLocation, refresh, t]);
}
