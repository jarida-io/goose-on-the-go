/**
 * Who made a schedule or automation, in words for its card and its screen: "Made by you", "Made by
 * Grace". Only in a home of several, where it says who may change it.
 *
 * Names that cannot be read are left off: the schedule itself is what the screen is for, and the
 * Pond still says who may change it when it refuses.
 *
 * `useScheduleRefusal` says why this phone may not change or run one, for the same card and screen,
 * and `useScheduleWithheld` whether the Pond kept back what one says.
 */

import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { refusalFor } from '@/models/caller';
import { privateOwner, promptOf } from '@/models/schedule';
import { useServer } from '@/providers/server-provider';
import { api } from '@/services/api-client';
import i18n from '@/services/i18n';
import type { Profile, Schedule } from '@/services/types';
import { logFailure } from './describe-error';
import { useCaller, useRefusal } from './use-caller';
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

/**
 * Why this phone may not change a schedule, or run it, in words; null when it may. Its maker or the
 * owner changes one and any member runs it, but a private reminder is its member's alone, the owner
 * included.
 */
export function useScheduleRefusal(): (schedule: Schedule, use: 'change' | 'run') => string | null {
  const refusal = useRefusal();
  const { t } = useTranslation();
  return useCallback(
    (schedule, use) => {
      if (privateOwner(schedule) != null) {
        // A Pond that keeps makers shows a private one's words to its member alone, and takes changes
        // from nobody else. An older one hides them from everybody.
        const theirs = promptOf(schedule) == null && schedule.made_by !== undefined;
        return theirs ? t('schedule.errors.privateNotYours') : null;
      }
      return refusal(use === 'run' ? 'member' : { maker: schedule.made_by });
    },
    [refusal, t],
  );
}

/**
 * Whether the Pond keeps back what a schedule says, who made it and when it ran. It does from a
 * visitor's phone, for any that is not that visitor's own; its name and its time stay.
 */
export function useScheduleWithheld(): (schedule: Schedule) => boolean {
  const caller = useCaller();
  return useCallback(
    (schedule) => {
      if (!caller || !refusalFor(caller, 'member')) return false;
      const { memberId } = caller;
      return memberId === null || (schedule.made_by !== memberId && privateOwner(schedule) !== memberId);
    },
    [caller],
  );
}
