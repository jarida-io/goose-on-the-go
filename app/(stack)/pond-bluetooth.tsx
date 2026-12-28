/**
 * Reach your Pond over Bluetooth: for when the home network is down or the Pond lost it. Finds this
 * phone's own Pond nearby, comes back in with no code, and continues into choosing a Wi-Fi network
 * for it (view-models/use-pond-bluetooth.ts).
 */

import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { InkButton, InkCard, InkNotice, InkSpinner, InkText } from '@/components/ui/ink';

import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { PondBluetoothFailure } from '@/models/pond-bluetooth';
import { usePondBluetooth } from '@/view-models/use-pond-bluetooth';
import type { ThemeColors } from '@/constants/colors';
import { Spacing } from '@/constants/spacing';

const FAILURE_KEY = {
  notPaired: 'pondBluetooth.failed.notPaired',
  refused: 'pondBluetooth.failed.refused',
  cooling: 'pondBluetooth.failed.cooling',
  connection: 'pondBluetooth.failed.connection',
} as const satisfies Record<PondBluetoothFailure, string>;

export default function PondBluetoothScreen() {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { phase, ble, waitSeconds, actions } = usePondBluetooth();
  const bluetoothBlocked = ble === 'off' || ble === 'denied' || ble === 'unsupported';

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <InkText tone="secondary">{t('pondBluetooth.intro')}</InkText>

        {bluetoothBlocked ? (
          <InkNotice
            tone="warning"
            action={
              ble === 'unsupported' ? undefined : (
                <InkButton variant="primary" icon="bluetooth" onPress={actions.fixBluetooth}>
                  {t('pondBluetooth.turnOn')}
                </InkButton>
              )
            }
          >
            {t(ble === 'unsupported' ? 'pondBluetooth.unsupported' : 'pondBluetooth.bluetoothOff')}
          </InkNotice>
        ) : null}

        {!bluetoothBlocked && (phase.kind === 'looking' || phase.kind === 'greeting' || phase.kind === 'resuming') ? (
          <InkCard>
            <InkSpinner
              label={t(
                phase.kind === 'resuming'
                  ? 'pondBluetooth.resuming'
                  : phase.kind === 'greeting'
                    ? 'pondBluetooth.greeting'
                    : 'pondBluetooth.looking',
              )}
            />
          </InkCard>
        ) : null}

        {phase.kind === 'notFound' ? (
          <View style={styles.block}>
            <InkNotice tone="neutral">{t('pondBluetooth.notFound')}</InkNotice>
            <InkText size="sm" tone="secondary">{t('pondBluetooth.notFoundTips')}</InkText>
            <InkButton variant="primary" icon="refresh" onPress={actions.retry}>
              {t('pondBluetooth.tryAgain')}
            </InkButton>
          </View>
        ) : null}

        {phase.kind === 'failed' ? (
          <View style={styles.block}>
            <InkNotice tone="danger">{t(FAILURE_KEY[phase.reason], { count: waitSeconds ?? 0 })}</InkNotice>
            {phase.reason !== 'notPaired' ? (
              <InkButton variant="primary" icon="refresh" onPress={actions.retry}>
                {t('pondBluetooth.tryAgain')}
              </InkButton>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    scroll: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, paddingBottom: Spacing.xl, gap: Spacing.lg },
    block: { gap: Spacing.md },
  });
