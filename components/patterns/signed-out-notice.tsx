import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { InkNotice } from '@/components/ui/ink';
import { Spacing } from '@/constants/spacing';
import { useServer } from '@/providers/server-provider';

/**
 * Why somebody who was using the app is looking at a pairing screen. The Pond's 401 does not say
 * whether anybody was removed or the session only ran out, so the words give what can cause it and
 * claim none of it. Draws nothing for a phone
 * that was unpaired by choice or never paired.
 */
export function SignedOutNotice() {
  const { signedOut } = useServer();
  const { t } = useTranslation();
  if (!signedOut) return null;
  return (
    <View style={styles.notice}>
      <InkNotice tone="warning">{`${t('connection.signedOutTitle')}. ${t('connection.signedOutBody')}`}</InkNotice>
    </View>
  );
}

const styles = StyleSheet.create({ notice: { marginVertical: Spacing.md } });
