/**
 * MembersOnly: a page about the home, for the people who live here. The Pond refuses it to a guest
 * and to a phone linked to nobody in a home of several, so they are told so in its place.
 *
 * The page is a child so that it is never mounted while refused: none of its reads are made, and
 * whatever it was showing goes the moment the role changes.
 */

import React, { useCallback, type PropsWithChildren } from 'react';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { InkEmptyState } from '@/components/ui/ink';

import { refusalFor } from '@/models/caller';
import { refreshCaller, useCaller } from '@/view-models/use-caller';
import { NotLinked } from './not-linked';

export function MembersOnly({ children }: PropsWithChildren) {
  const refusal = refusalFor(useCaller(), 'member');
  if (!refusal) return <>{children}</>;
  return refusal === 'caller.notLinked' ? <NotLinked /> : <GuestsNotShown />;
}

/** Asks the Pond again whenever it comes to the front, as `NotLinked` does: the owner may just have changed the role. */
function GuestsNotShown() {
  const { t } = useTranslation();
  useFocusEffect(
    useCallback(() => {
      void refreshCaller();
    }, []),
  );
  return (
    <InkEmptyState icon="lock" title={t('caller.guestTitle')}>
      {t('caller.guestBody')}
    </InkEmptyState>
  );
}
