/**
 * WeatherScreen — full outdoor conditions, sun times, and 3-day forecast for the Pond's location.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  InkBadge,
  InkButton,
  InkCard,
  InkEmptyState,
  InkEyebrow,
  InkNotice,
  InkSpinner,
  InkText,
  inkText,
  useInkTheme,
} from '@/components/ui/ink';

import { GIcon } from '@/components/ui/g-icon';
import { GPressable } from '@/components/ui/g-pressable';
import { Spacing } from '@/constants/spacing';
import { conditionIcon } from '@/models/weather-card';
import { api } from '@/services/api-client';
import i18n from '@/services/i18n';
import type { WeatherResponse } from '@/services/types';
import { useRefusal } from '@/view-models/use-caller';

function formatSunTime(raw?: string): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const match = raw.match(/T?(\d{2}:\d{2})/);
  return match ? match[1] : raw;
}

export default function WeatherScreen() {
  const { t } = useTranslation();
  const theme = useInkTheme();
  const router = useRouter();
  const refused = useRefusal()('member');
  const [data, setData] = useState<WeatherResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api
        .weather()
        .then(setData)
        .catch(() => setError(i18n.t('weatherPage.loadFailed')))
        .finally(() => {
          setLoading(false);
          setRefreshing(false);
        }),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = () => {
    setRefreshing(true);
    setError(null);
    void load();
  };

  const icon = data
    ? conditionIcon(data.cond ?? '', typeof data.is_day === 'boolean' ? data.is_day : null)
    : 'cloud';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.color.bg }]} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        {loading && !data ? <InkSpinner label={t('weatherPage.loading')} /> : null}
        {error ? <InkNotice tone="danger">{error}</InkNotice> : null}

        {data && !data.enabled ? (
          <InkEmptyState icon="cloud" title={t('weatherPage.offTitle')}>
            {refused ? (
              <InkText size="sm" tone="secondary">{refused}</InkText>
            ) : (
              <>
                <InkText size="sm" tone="secondary">
                  {t('weatherPage.offBody')}
                </InkText>
                <InkButton variant="primary" onPress={() => router.push('/(stack)/settings-household')}>
                  {t('weatherPage.openMyHome')}
                </InkButton>
              </>
            )}
          </InkEmptyState>
        ) : null}

        {data && data.enabled && typeof data.temp === 'number' ? (
          <>
            <InkCard raised contentStyle={styles.hero}>
              <View style={styles.heroTop}>
                <View style={styles.heroPlaceRow}>
                  <GIcon name="pin" size={14} color={theme.color.accentLine} />
                  <InkText size="sm" weight="semibold">
                    {data.location_name || t('weatherPage.pondLocation')}
                  </InkText>
                </View>
                <InkBadge tone={data.is_day === false ? 'info' : 'neutral'}>
                  {data.is_day === false ? t('weatherPage.night') : t('weatherPage.daytime')}
                </InkBadge>
              </View>

              <View style={styles.heroMain}>
                <GIcon name={icon} size={56} color={data.is_day === false ? '#A5B4FC' : '#FCD34D'} />
                <View style={styles.heroTempWrap}>
                  <Text
                    style={[
                      inkText(theme, { role: 'display', size: '3xl', weight: theme.weight.bold }).style,
                      styles.heroTemp,
                    ]}
                  >
                    {t('home.widgets.temp', { temp: Math.round(data.temp) })}
                  </Text>
                  <InkText size="md" weight="medium" tone="secondary">
                    {data.cond || t('weatherPage.currentConditions')}
                  </InkText>
                  {typeof data.hi === 'number' && typeof data.lo === 'number' ? (
                    <InkText size="xs" tone="secondary">
                      {t('weatherPage.range', { high: Math.round(data.hi), low: Math.round(data.lo) })}
                    </InkText>
                  ) : null}
                </View>
              </View>
            </InkCard>

            <View style={styles.statRow}>
              <InkCard raised={false} style={styles.statCard} contentStyle={styles.statTile}>
                <View style={styles.statHead}>
                  <GIcon name="droplet" size={15} color={theme.color.accentLine} />
                  <InkEyebrow>{t('weatherPage.humidity')}</InkEyebrow>
                </View>
                <InkText size="xl" weight="bold">
                  {typeof data.hum === 'number' ? `${Math.round(data.hum)}%` : '—'}
                </InkText>
              </InkCard>

              <InkCard raised={false} style={styles.statCard} contentStyle={styles.statTile}>
                <View style={styles.statHead}>
                  <GIcon name="fan" size={15} color={theme.color.accentLine} />
                  <InkEyebrow>{t('weatherPage.wind')}</InkEyebrow>
                </View>
                <InkText size="xl" weight="bold">
                  {typeof data.wind === 'number' ? t('weatherPage.windSpeed', { speed: Math.round(data.wind) }) : '—'}
                </InkText>
              </InkCard>
            </View>

            <View style={styles.statRow}>
              <InkCard raised={false} style={styles.statCard} contentStyle={styles.statTile}>
                <View style={styles.statHead}>
                  <GIcon name="sun" size={15} color="#FBBF24" />
                  <InkEyebrow>{t('weatherPage.sunrise')}</InkEyebrow>
                </View>
                <InkText size="lg" weight="bold">
                  {formatSunTime(data.sunrise)}
                </InkText>
              </InkCard>

              <InkCard raised={false} style={styles.statCard} contentStyle={styles.statTile}>
                <View style={styles.statHead}>
                  <GIcon name="moon" size={15} color="#A5B4FC" />
                  <InkEyebrow>{t('weatherPage.sunset')}</InkEyebrow>
                </View>
                <InkText size="lg" weight="bold">
                  {formatSunTime(data.sunset)}
                </InkText>
              </InkCard>
            </View>

            {data.forecast && data.forecast.length > 0 ? (
              <InkCard raised={false} contentStyle={styles.forecastCard}>
                <InkEyebrow>{t('weatherPage.upcomingForecast')}</InkEyebrow>
                <View style={styles.forecastList}>
                  {data.forecast.map((day, idx) => (
                    <View
                      key={`${day.d}-${idx}`}
                      style={[
                        styles.forecastRow,
                        idx > 0 && { borderTopWidth: theme.edge.hairlineWidth, borderTopColor: theme.color.line },
                      ]}
                    >
                      <InkText size="md" weight="semibold" style={styles.forecastDay}>
                        {day.d}
                      </InkText>
                      <GIcon
                        name={conditionIcon(day.i, true)}
                        size={20}
                        color={theme.color.accentLine}
                      />
                      <InkText size="md" weight="bold" style={styles.forecastTemp}>
                        {t('home.widgets.temp', { temp: Math.round(day.t) })}
                      </InkText>
                    </View>
                  ))}
                </View>
              </InkCard>
            ) : null}

            {refused ? null : (
              <GPressable onPress={() => router.push('/(stack)/settings-household')} accessibilityRole="button">
                <InkCard raised={false} contentStyle={styles.locationFooter}>
                  <View style={styles.locationWords}>
                    <InkText size="sm" weight="semibold">
                      {t('weatherPage.locationTitle')}
                    </InkText>
                    <InkText size="xs" tone="secondary">
                      {t('weatherPage.locationBody')}
                    </InkText>
                  </View>
                  <GIcon name="chevron-right" size={18} color={theme.color.textTertiary} />
                </InkCard>
              </GPressable>
            )}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing['4xl'] },
  hero: { gap: Spacing.md, padding: Spacing.lg },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroPlaceRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroMain: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  heroTempWrap: { flex: 1, gap: 2 },
  heroTemp: { fontSize: 48, lineHeight: 54 },
  statRow: { flexDirection: 'row', gap: Spacing.sm },
  statCard: { flex: 1 },
  statTile: { gap: Spacing.xs },
  statHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  forecastCard: { gap: Spacing.sm },
  forecastList: { marginTop: Spacing.xs },
  forecastRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: Spacing.sm },
  forecastDay: { width: 72 },
  forecastTemp: { minWidth: 54, textAlign: 'right' },
  locationFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  locationWords: { flex: 1, gap: 2 },
});
