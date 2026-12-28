/**
 * AutomationCard — one sensor-triggered rule: what it listens for, when it
 * last fired, and a switch. No Run now: a rule fires on a matching reading,
 * and the Pond's `/rules` routes have no way to fire one by hand.
 *
 * The top of the card opens the rule for editing; the switch sits below it,
 * not inside the same pressable, as on a schedule's card. Somebody who may not
 * change it sees whether it is on, without a switch. When it last fired is kept back from a
 * visitor's phone, so nothing is said of it there.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { InkBadge, InkCard, InkText } from '@/components/ui/ink';

import { LabelledSwitch } from '@/components/patterns/labelled-switch';
import { GPressable } from '@/components/ui/g-pressable';
import { formatScheduleTime } from '@/models/schedule';
import { describeCameraTrigger } from '@/models/vision';
import { toggle } from '@/services/haptics';
import type { TranslationKey } from '@/services/i18n';
import type { Rule, TriggerCondition, TriggerSource } from '@/services/types';
import { Spacing } from '@/constants/spacing';
import { useRefusal } from '@/view-models/use-caller';

export interface AutomationCardProps {
  rule: Rule;
  onOpen: (rule: Rule) => void;
  onSetPaused: (rule: Rule, paused: boolean) => void;
  /** A household member's name from a face signal's profile id, for a rule that listens to a camera. */
  nameOf?: (profileId: string) => string | null;
  /** False draws the card on a hairline, for a list in which every card raised would leave none standing out. */
  raised?: boolean;
  /** "Made by ...", where there is somebody to name. */
  madeBy?: string | null;
}

const NO_NAMES = () => null;

/** Comparison symbols read the same in every language. */
function opSymbol(op: NonNullable<TriggerCondition['op']>): string {
  switch (op) {
    case 'gt':
      return '>';
    case 'gte':
      return '≥';
    case 'lt':
      return '<';
    case 'lte':
      return '≤';
    case 'eq':
      return '=';
  }
}

export function sourceKey(kind: TriggerSource['kind']): TranslationKey {
  switch (kind) {
    case 'sensor':
      return 'schedule.card.sourceSensor';
    case 'camera':
      return 'schedule.card.sourceCamera';
    case 'device':
      return 'schedule.card.sourceDevice';
  }
}

/** What a rule listens for, as a sentence. */
export function describeTrigger(rule: Rule, nameOf: (profileId: string) => string | null, t: TFunction): string {
  // A camera's signal is a kind of thing and its confidence a fraction, so it has words of its own.
  if (rule.source.kind === 'camera') return describeCameraTrigger(rule, nameOf);
  const subject = rule.source.signal ?? rule.source.device_id ?? t(sourceKey(rule.source.kind));
  const { op, value } = rule.condition ?? {};
  return op && value != null
    ? t('schedule.card.whenCompared', { subject, op: opSymbol(op), value })
    : t('schedule.card.when', { subject });
}

export const AutomationCard = React.memo(function AutomationCard({
  rule,
  onOpen,
  onSetPaused,
  nameOf = NO_NAMES,
  raised = true,
  madeBy = null,
}: AutomationCardProps) {
  const { t } = useTranslation();
  const refusal = useRefusal();
  const state = rule.paused ? t('schedule.card.paused') : t('schedule.card.enabled');

  return (
    <InkCard raised={raised} style={rule.paused ? styles.paused : undefined}>
      <GPressable onPress={() => onOpen(rule)} accessibilityRole="button">
        <View style={styles.top}>
          <View style={styles.title}>
            <InkText weight="semibold">{rule.name}</InkText>
            <InkText size="sm" tone="secondary">
              {describeTrigger(rule, nameOf, t)} · {t('schedule.card.actions', { count: rule.actions.length })}
            </InkText>
            {madeBy ? <InkText size="sm" tone="tertiary">{madeBy}</InkText> : null}
          </View>
          <InkBadge tone="neutral">{t(sourceKey(rule.source.kind))}</InkBadge>
        </View>

        <View style={styles.status}>
          {rule.currently_running ? (
            <InkBadge tone="brand">{t('schedule.card.running')}</InkBadge>
          ) : !rule.last_fired && refusal('member') ? null : (
            <InkText size="sm" tone="tertiary">
              {rule.last_fired
                ? t('schedule.card.lastFired', { when: formatScheduleTime(rule.last_fired) })
                : t('schedule.card.neverFired')}
            </InkText>
          )}
          <InkText size="sm" tone="tertiary">
            {t('schedule.card.cooldown', { seconds: rule.cooldown_secs })}
          </InkText>
        </View>
      </GPressable>

      <View style={styles.actions}>
        {refusal({ maker: rule.made_by }) ? (
          <InkText size="sm" tone="secondary">{state}</InkText>
        ) : (
          <LabelledSwitch
            label={state}
            checked={!rule.paused}
            onChange={(on) => {
              void toggle();
              onSetPaused(rule, !on);
            }}
          />
        )}
      </View>
    </InkCard>
  );
});

const styles = StyleSheet.create({
  paused: { opacity: 0.6 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  title: { flex: 1, gap: Spacing.xs },
  status: { marginTop: Spacing.sm, gap: Spacing.xs },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: Spacing.md },
});
