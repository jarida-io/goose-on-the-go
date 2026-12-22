/**
 * WebWatchGuidedSheet — step-by-step guided setup for a Web Watch from the chat drawer.
 *
 * Walks the user through three focused questions:
 * 1. Where should Goose look? (Search the internet vs. a specific webpage URL)
 * 2. What should Goose look for? (Quick prompts + free-text description)
 * 3. How often should Goose check? (Cadence + confirmation summary)
 */

import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { GIcon } from '@/components/ui/g-icon';
import {
  InkButton,
  InkChoice,
  InkEyebrow,
  InkInput,
  InkNotice,
  InkSheet,
  InkText,
  InkTextArea,
  useInkTheme,
} from '@/components/ui/ink';
import { Spacing } from '@/constants/spacing';
import type { WebWatch } from '@/models/web-watches';
import { api } from '@/services/api-client';
import i18n, { type TranslationKey } from '@/services/i18n';

const CADENCE_HOURS = [1, 6, 24, 168] as const;

function cadenceLabel(hours: number): string {
  if (hours === 1) return i18n.t('schedule.form.hourly');
  if (hours === 24) return i18n.t('schedule.form.daily');
  if (hours === 168) return i18n.t('schedule.form.weekly');
  return i18n.t('webWatchGuide.everyHours', { hours });
}

/** `sent` goes into the description sent to the Pond and is matched there, so it stays the same in every language. */
const PROMPT_PRESETS: { sent: string; labelKey: TranslationKey }[] = [
  { sent: 'Price drop', labelKey: 'webWatchGuide.preset.priceDrop' },
  { sent: 'Back in stock', labelKey: 'webWatchGuide.preset.backInStock' },
  { sent: 'New listings', labelKey: 'webWatchGuide.preset.newListings' },
  { sent: 'News & updates', labelKey: 'webWatchGuide.preset.news' },
];

type TargetMode = 'search' | 'url';

export interface WebWatchGuidedSheetProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (watch: WebWatch) => void;
}

export function WebWatchGuidedSheet({ open, onClose, onCreated }: WebWatchGuidedSheetProps) {
  const { t } = useTranslation();
  const theme = useInkTheme();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [mode, setMode] = useState<TargetMode>('search');
  const [url, setUrl] = useState('');
  const [lookingFor, setLookingFor] = useState('');
  const [intervalHours, setIntervalHours] = useState<number>(24);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setStep(1);
    setMode('search');
    setUrl('');
    setLookingFor('');
    setIntervalHours(24);
    setSaving(false);
    setError(null);
  }, []);

  const handleClose = useCallback(() => {
    if (saving) return;
    reset();
    onClose();
  }, [onClose, reset, saving]);

  const applyPreset = useCallback((preset: string) => {
    setLookingFor((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return `${preset}: `;
      if (trimmed.toLowerCase().includes(preset.toLowerCase())) return prev;
      return `${trimmed}, ${preset.toLowerCase()}`;
    });
  }, []);

  const step1Valid = mode === 'search' || url.trim().length > 0;
  const step2Valid = lookingFor.trim().length > 0;

  const submit = useCallback(async () => {
    if (!step2Valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      const cleanUrl = mode === 'url' ? url.trim() : '';
      const created = await api.createWebWatch({
        url: cleanUrl || undefined,
        looking_for: lookingFor.trim(),
        interval_hours: intervalHours,
      });
      reset();
      onClose();
      onCreated?.(created);
    } catch {
      setError(t('webWatchGuide.failed'));
      setSaving(false);
    }
  }, [intervalHours, lookingFor, mode, onClose, onCreated, reset, saving, step2Valid, t, url]);

  return (
    <InkSheet open={open} onClose={handleClose} title={t('webWatchGuide.title')} scroll>
      <View style={styles.sheet}>
        <View style={styles.progress}>
          {[1, 2, 3].map((n) => (
            <View
              key={n}
              style={[
                styles.stepDot,
                { backgroundColor: n <= step ? theme.color.accent : theme.color.lineStrong },
              ]}
            />
          ))}
          <InkText size="xs" tone="tertiary" style={styles.stepCount}>
            {t('setup.progress', { step, count: 3 })}
          </InkText>
        </View>

        {step === 1 ? (
          <View style={styles.section}>
            <View style={styles.questionHead}>
              <GIcon name="globe" size={20} color={theme.color.accentLine} />
              <InkText size="md" weight="semibold">
                {t('webWatchGuide.whereTitle')}
              </InkText>
            </View>
            <InkText size="sm" tone="secondary">
              {t('webWatchGuide.whereBody')}
            </InkText>
            <View style={styles.chips}>
              <InkChoice selected={mode === 'search'} onSelect={() => setMode('search')}>
                {t('webWatchGuide.modeSearch')}
              </InkChoice>
              <InkChoice selected={mode === 'url'} onSelect={() => setMode('url')}>
                {t('webWatchGuide.modeUrl')}
              </InkChoice>
            </View>
            {mode === 'url' ? (
              <InkInput
                label={t('webWatchGuide.url')}
                value={url}
                onChange={setUrl}
                placeholder="https://example.com/page"
              />
            ) : null}
            <View style={styles.actions}>
              <InkButton variant="primary" block disabled={!step1Valid} onPress={() => setStep(2)}>
                {t('goose.questions.next')}
              </InkButton>
            </View>
          </View>
        ) : null}

        {step === 2 ? (
          <View style={styles.section}>
            <View style={styles.questionHead}>
              <GIcon name="eye" size={20} color={theme.color.accentLine} />
              <InkText size="md" weight="semibold">
                {t('webWatchGuide.whatTitle')}
              </InkText>
            </View>
            <InkText size="sm" tone="secondary">
              {t('webWatchGuide.whatBody')}
            </InkText>
            <View style={styles.chips}>
              {PROMPT_PRESETS.map((preset) => (
                <InkChoice
                  key={preset.sent}
                  selected={lookingFor.toLowerCase().includes(preset.sent.toLowerCase())}
                  onSelect={() => applyPreset(preset.sent)}
                >
                  {t(preset.labelKey)}
                </InkChoice>
              ))}
            </View>
            <InkTextArea
              label={t('webWatchGuide.what')}
              value={lookingFor}
              onChange={setLookingFor}
              placeholder={
                mode === 'url'
                  ? t('webWatchGuide.whatPlaceholderUrl')
                  : t('webWatchGuide.whatPlaceholderSearch')
              }
              rows={3}
              maxRows={5}
            />
            <View style={styles.rowActions}>
              <InkButton onPress={() => setStep(1)} style={styles.halfBtn}>
                {t('common.back')}
              </InkButton>
              <InkButton
                variant="primary"
                disabled={!step2Valid}
                onPress={() => setStep(3)}
                style={styles.halfBtn}
              >
                {t('goose.questions.next')}
              </InkButton>
            </View>
          </View>
        ) : null}

        {step === 3 ? (
          <View style={styles.section}>
            <View style={styles.questionHead}>
              <GIcon name="schedule" size={20} color={theme.color.accentLine} />
              <InkText size="md" weight="semibold">
                {t('webWatchGuide.howOftenTitle')}
              </InkText>
            </View>
            <InkText size="sm" tone="secondary">
              {t('webWatchGuide.howOftenBody')}
            </InkText>
            <View style={styles.chips}>
              {CADENCE_HOURS.map((hours) => (
                <InkChoice
                  key={hours}
                  selected={intervalHours === hours}
                  onSelect={() => setIntervalHours(hours)}
                >
                  {cadenceLabel(hours)}
                </InkChoice>
              ))}
            </View>
            <View
              style={[
                styles.summary,
                {
                  backgroundColor: theme.color.surface,
                  borderColor: theme.color.line,
                  borderRadius: theme.radius.lg,
                  borderWidth: theme.edge.hairlineWidth,
                },
              ]}
            >
              <InkEyebrow>{t('webWatchGuide.summary')}</InkEyebrow>
              <InkText size="sm">
                <InkText size="sm" weight="semibold">{t('webWatchGuide.summaryWhere')}{' '}</InkText>
                {mode === 'url' ? url.trim() : t('webWatchGuide.internetSearch')}
              </InkText>
              <InkText size="sm">
                <InkText size="sm" weight="semibold">{t('webWatchGuide.summaryWhat')}{' '}</InkText>
                {lookingFor.trim()}
              </InkText>
              <InkText size="sm">
                <InkText size="sm" weight="semibold">{t('webWatchGuide.summaryCheck')}{' '}</InkText>
                {cadenceLabel(intervalHours)}
              </InkText>
            </View>
            {error ? <InkNotice tone="danger">{error}</InkNotice> : null}
            <View style={styles.rowActions}>
              <InkButton
                disabled={saving}
                onPress={() => setStep(2)}
                style={styles.halfBtn}
              >
                {t('common.back')}
              </InkButton>
              <InkButton
                variant="primary"
                loading={saving}
                disabled={saving}
                onPress={() => void submit()}
                style={styles.halfBtn}
              >
                {t('webWatchGuide.start')}
              </InkButton>
            </View>
          </View>
        ) : null}
      </View>
    </InkSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: Spacing.md, paddingBottom: Spacing.xl },
  progress: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  stepDot: { height: 4, flex: 1, borderRadius: 2 },
  stepCount: { marginLeft: Spacing.xs },
  section: { gap: Spacing.md },
  questionHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  summary: { padding: Spacing.md, gap: Spacing.xs },
  actions: { marginTop: Spacing.xs },
  rowActions: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xs },
  halfBtn: { flex: 1 },
});
