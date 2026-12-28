/**
 * NotLinked: what a phone linked to nobody sees in place of a page that is kept for one person.
 * A member's pairing code is what links a phone, so it offers pairing again, and asks the Pond
 * again whenever it comes to the front, since that is where somebody returns once linked.
 */

import React, { useCallback } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { InkButton, InkEmptyState } from '@/components/ui/ink';
import { refreshCaller } from '@/view-models/use-caller';

export function NotLinked() {
  const { t } = useTranslation();
  const router = useRouter();
  useFocusEffect(
    useCallback(() => {
      void refreshCaller();
    }, []),
  );
  return (
    <InkEmptyState
      icon="users"
      title={t('caller.unlinkedTitle')}
      action={
        <InkButton variant="primary" icon="link" onPress={() => router.push('/(stack)/pond-pairing')}>
          {t('caller.linkPhone')}
        </InkButton>
      }
    >
      {t('caller.unlinkedBody')}
    </InkEmptyState>
  );
}
