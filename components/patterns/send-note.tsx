/**
 * Under a message the Pond does not have yet: where that one message has got to, and what the
 * person can do about it. Each bubble carries its own, so two that went wrong differently say so
 * separately.
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { hitSlop } from '@jarida/ink';
import { InkButton, InkFormField, InkSheet, InkText, InkTextArea, inkText, useInkTheme } from '@/components/ui/ink';

import { GPressable } from '@/components/ui/g-pressable';
import type { SendNote } from '@/models/chat';
import type { TranslationKey } from '@/services/i18n';

const WORDS = {
  queued: 'chat.outbox.queued',
  sending: 'chat.outbox.sending',
  waiting: 'chat.outbox.waiting',
  ask: 'chat.outbox.ask',
  refused: 'chat.outbox.refused',
  stopping: 'chat.outbox.stopping',
  unconfirmed: 'chat.outbox.unconfirmed',
} as const satisfies Record<SendNote['state'], TranslationKey>;

/** The states that need the person, set in the warning colour. */
const NEEDS_THEM: readonly SendNote['state'][] = ['ask', 'refused', 'unconfirmed'];

const ACTION_HEIGHT = 24;

function Action({ label, says, onPress }: { label: string; says: string; onPress: () => void }) {
  const theme = useInkTheme();
  const words = inkText(theme, { size: 'xs', weight: theme.weight.semibold, color: theme.color.textSecondary });
  return (
    <GPressable
      onPress={onPress}
      haptic="selection"
      hitSlop={hitSlop(ACTION_HEIGHT)}
      accessibilityRole="button"
      accessibilityLabel={says}
      style={styles.action}
    >
      <Text style={words.style}>{label}</Text>
    </GPressable>
  );
}

export interface SendNoteLineProps {
  send: SendNote;
  onSend?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

export function SendNoteLine({ send, onSend, onEdit, onDelete }: SendNoteLineProps) {
  const theme = useInkTheme();
  const { t } = useTranslation();
  const color = NEEDS_THEM.includes(send.state) ? theme.color.warningFg : theme.color.textTertiary;
  const state = inkText(theme, { role: 'mono', size: 'xs', color });
  const why = inkText(theme, { size: 'xs', color: theme.color.textTertiary });
  const unconfirmed = send.state === 'unconfirmed';
  return (
    <View style={styles.note}>
      <Text style={state.style} accessibilityLiveRegion="polite">
        {t(WORDS[send.state])}
      </Text>
      {send.why ? <Text style={[why.style, styles.words]}>{send.why}</Text> : null}
      {unconfirmed ? <Text style={[why.style, styles.words]}>{t('chat.outbox.unconfirmedWhy')}</Text> : null}
      {send.keepOpen ? <Text style={[why.style, styles.words]}>{t('chat.outbox.keepOpen')}</Text> : null}
      {send.state === 'stopping' || send.state === 'sending' ? null : (
        <View style={styles.actions}>
          {send.canSend && onSend ? (
            <Action
              label={unconfirmed ? t('chat.outbox.sendAgain') : t('chat.outbox.send')}
              says={unconfirmed ? t('chat.outbox.sendAgainLabel') : t('chat.outbox.sendLabel')}
              onPress={onSend}
            />
          ) : null}
          {send.edit !== undefined && onEdit ? (
            <Action label={t('chat.outbox.edit')} says={t('chat.outbox.editLabel')} onPress={onEdit} />
          ) : null}
          {onDelete ? (
            <Action
              label={unconfirmed ? t('chat.outbox.dismiss') : t('chat.outbox.delete')}
              says={unconfirmed ? t('chat.outbox.dismissLabel') : t('chat.outbox.deleteLabel')}
              onPress={onDelete}
            />
          ) : null}
        </View>
      )}
    </View>
  );
}

/** Under a saved message nothing answered: ask it again, as a new message. */
export function AskAgain({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.note}>
      <Action label={t('chat.outbox.askAgain')} says={t('chat.outbox.askAgainLabel')} onPress={onPress} />
    </View>
  );
}

/** Other words for a message that has not gone. It does not go while this is open. */
export function EditMessageSheet({ text, onClose, onSave }: { text: string; onClose: () => void; onSave: (text: string) => void }) {
  const { t } = useTranslation();
  const [words, setWords] = React.useState(text);
  // Unchanged words are the same message, which goes as it is.
  const save = () => {
    if (words.trim() !== text.trim()) onSave(words);
    onClose();
  };
  return (
    <InkSheet open onClose={onClose} title={t('chat.outbox.editTitle')}>
      <InkFormField label={t('chat.outbox.editField')}>
        <InkTextArea value={words} onChange={setWords} rows={2} maxRows={8} />
      </InkFormField>
      <InkText size="sm" tone="tertiary">{t('chat.outbox.editHint')}</InkText>
      <InkButton variant="primary" block disabled={!words.trim()} onPress={save}>
        {t('chat.outbox.editSend')}
      </InkButton>
    </InkSheet>
  );
}

const styles = StyleSheet.create({
  note: { alignItems: 'flex-end', gap: 2, paddingHorizontal: 12, maxWidth: '86%' },
  words: { textAlign: 'right' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 14 },
  action: { minHeight: ACTION_HEIGHT, justifyContent: 'center' },
});
