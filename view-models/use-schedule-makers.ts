/**
 * Who made a schedule or automation, in words for its card and its screen: "Made by you", "Made by
 * Grace". Only in a home of several, where it says who may change it.
 *
 * Names that cannot be read are left off: the schedule itself is what the screen is for, and the
 * Pond still says who may change it when it refuses.
 */

import { useCallback, useState } from 'react';

import { useServer } from '@/providers/server-provider';
import { api } from '@/services/api-client';
import i18n from '@/services/i18n';
import type { Profile } from '@/services/types';
import { logFailure } from './describe-error';
import { useLive } from './use-live';
import { PROFILES_MS } from './use-profiles';

export interface UseScheduleMakers {
  /** "Made by ..." for a `made_by`, or null when there is nobody to name. */
  madeBy: (profileId: string | null | undefined) => string | null;
  /** Whether "just me" means something here: this phone is linked to one member of several. */
  oneOfSeveral: boolean;
}

export function useScheduleMakers(): UseScheduleMakers {
  const { hydrated, isScreenReal } = useServer();
  const real = isScreenReal('schedule');
  const [members, setMembers] = useState<Profile[]>([]);
  const [me, setMe] = useState<string | null>(null);

  const load = useCallback(async () => {
    await Promise.all([
      api
        .listProfiles()
        .then(setMembers)
        .catch((e: unknown) => logFailure('schedule-makers', 'members unavailable', e)),
      api
        .deviceSelf()
        .then((self) => setMe(self.profile?.id ?? null))
        .catch((e: unknown) => logFailure('schedule-makers', "this phone's member unavailable", e)),
    ]);
  }, []);
  // Read again while on show: a failed read, a new member or a phone just linked would otherwise
  // hide "Just me" until the app restarts.
  useLive(load, PROFILES_MS, hydrated && real);

  const several = members.length > 1;
  const madeBy = useCallback(
    (profileId: string | null | undefined) => {
      if (!several || !profileId) return null;
      if (profileId === me) return i18n.t('schedule.card.madeByYou');
      const name = members.find((p) => p.id === profileId)?.display_name;
      return name ? i18n.t('schedule.card.madeBy', { name }) : null;
    },
    [members, me, several],
  );
  return { madeBy, oneOfSeveral: several && me !== null };
}
