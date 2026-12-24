/**
 * Dashboards asking to become a member's, at the top of Devices, where the notice opens. The main
 * member is asked about everybody's, so each request says whose conversations it would show.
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
      {links.requests.map((request) => {
        const when = ago(request.createdAt);
        const name = request.memberName ?? t('deviceLinks.someone');
        const own = when ? t('deviceLinks.asked', { when }) : t('deviceLinks.hint');
        const theirs = when ? t('deviceLinks.askedFor', { when, name }) : t('deviceLinks.hintFor', { name });
        return (
          <View key={request.id} style={styles.row}>
            <Text style={styles.title}>{request.mine ? t('deviceLinks.title') : t('deviceLinks.titleFor', { name })}</Text>
            <Text style={styles.name}>{request.deviceName || t('deviceLinks.unnamed')}</Text>
            <Text style={styles.detail}>{request.mine ? own : theirs}</Text>
            <View style={styles.answers}>
              <InkButton
                variant="primary"
                size="sm"
                loading={links.busy === request.id}
                disabled={links.busy !== null}
                onPress={() => void links.approve(request)}
              >
                {t('deviceLinks.approve')}
              </InkButton>
              <InkButton variant="quiet" size="sm" disabled={links.busy !== null} onPress={() => void links.decline(request)}>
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
