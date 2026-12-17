/**
 * Dashboards asking to become this member's, at the top of Devices, where the notice opens.
 * Nothing shows while none waits.
 */
import React from 'react';
import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { InkButton, InkCard, InkNotice } from '@/components/ui/ink';
import { useAgo } from '@/components/goose/hub-parts';
import { useSettingsStyles, type SettingsColors, type SettingsMetrics, type SettingsType } from '@/components/settings/settings-theme';
import { Spacing } from '@/constants/spacing';
import type { UseDeviceLinks } from '@/view-models/use-device-links';

export function DeviceLinkRequests({ links }: { links: UseDeviceLinks }) {
  const { t } = useTranslation();
  const ago = useAgo();
  const styles = useSettingsStyles(makeStyles);
  if (links.requests.length === 0) {
    return links.error ? <InkNotice tone="warning">{links.error}</InkNotice> : null;
  }
  return (
    <InkCard style={styles.card}>
      <Text style={styles.title}>{t('deviceLinks.title')}</Text>
      {links.requests.map((request) => {
        const asked = ago(request.createdAt);
        return (
          <View key={request.id} style={styles.row}>
            <Text style={styles.name}>{request.deviceName || t('deviceLinks.unnamed')}</Text>
            <Text style={styles.detail}>{asked ? t('deviceLinks.asked', { when: asked }) : t('deviceLinks.hint')}</Text>
            <View style={styles.answers}>
              <InkButton
                variant="primary"
                size="sm"
                loading={links.busy === request.id}
                disabled={links.busy !== null}
                onPress={() => void links.approve(request.id)}
              >
                {t('deviceLinks.approve')}
              </InkButton>
              <InkButton variant="quiet" size="sm" disabled={links.busy !== null} onPress={() => void links.decline(request.id)}>
                {t('deviceLinks.decline')}
              </InkButton>
            </View>
          </View>
        );
      })}
    </InkCard>
  );
}

const makeStyles = (colors: SettingsColors, type: SettingsType, _metrics: SettingsMetrics) => ({
  card: { marginBottom: Spacing.lg, gap: Spacing.md },
  title: { ...type.eyebrow, color: colors.textSecondary },
  row: { gap: Spacing.xs },
  name: { ...type.label, color: colors.text },
  detail: { ...type.description, color: colors.textSecondary },
  answers: { flexDirection: 'row' as const, gap: Spacing.sm, marginTop: Spacing.xs },
});
