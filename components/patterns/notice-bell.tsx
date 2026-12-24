/** The bell on Home: how many notices this phone has not read, and the way to all of them. */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { inkText, useInkTheme } from '@/components/ui/ink';

import { RoundButton } from '@/components/goose/hub-parts';
import { badgeCount } from '@/models/notice';

export function NoticeBell({ unread }: { unread: number }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useInkTheme();
  const count = inkText(theme, { size: 'xs', weight: theme.weight.semibold, color: theme.color.textOnAccent }).style;
  return (
    <View>
      <RoundButton
        icon="bell"
        size={44}
        label={unread > 0 ? t('notifications.list.bellUnread', { count: unread }) : t('notifications.list.bell')}
        onPress={() => router.push('/(stack)/notifications')}
      />
      {unread > 0 ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.badge, { backgroundColor: theme.color.accent }]}
        >
          <Text style={count} maxFontSizeMultiplier={1.2}>
            {badgeCount(unread)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
});
