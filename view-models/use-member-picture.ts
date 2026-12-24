/** Changing one person's profile picture. The Pond says who may: that person, or the owner. */

import { useCallback, useState } from 'react';

import { ApiError, api } from '@/services/api-client';
import i18n from '@/services/i18n';
import { AttachError, pickPortrait, type PortraitSource } from '@/services/media';
import { describeApiError, logFailure } from './describe-error';

export type PictureWork = PortraitSource | 'remove';

export interface UseMemberPicture {
  /** What is under way, so its button can show it. */
  working: PictureWork | null;
  error: string | null;
  /** Resolves true once the Pond has the change, and false when it was refused or backed out of. */
  change: (work: PictureWork) => Promise<boolean>;
}

export function useMemberPicture(id: string, onChanged: (picture: string | null) => void): UseMemberPicture {
  const [working, setWorking] = useState<PictureWork | null>(null);
  const [error, setError] = useState<string | null>(null);

  const change = useCallback(
    async (work: PictureWork) => {
      setWorking(work);
      setError(null);
      try {
        if (work === 'remove') {
          await api.removeProfilePicture(id);
          onChanged(null);
          return true;
        }
        const image = await pickPortrait(work);
        if (image === null) return false;
        const { picture } = await api.setProfilePicture(id, image);
        onChanged(picture);
        return true;
      } catch (e) {
        logFailure('profile picture', 'not changed', e);
        setError(describe(e));
        return false;
      } finally {
        setWorking(null);
      }
    },
    [id, onChanged],
  );

  return { working, error, change };
}

function describe(e: unknown): string {
  if (e instanceof AttachError) return i18n.t(e.key, e.params);
  if (e instanceof ApiError && e.status === 403) return i18n.t('people.picture.notYours');
  if (e instanceof ApiError && e.status === 422) return i18n.t('chat.composer.unreadable');
  // Never silent: a lost connection has no words of its own, and the app's banner is behind the sheet.
  return describeApiError(e) ?? i18n.t('people.picture.failed');
}
