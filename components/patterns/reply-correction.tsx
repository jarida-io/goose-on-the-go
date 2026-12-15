/**
 * Correcting a reply: a sheet that a thumbs down opens, for one line on what Goose should have
 * done, and under a corrected reply the lesson Goose kept from it with the way to take it back.
 */

import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { InkButton, InkFormField, InkInput, InkNotice, InkSheet, InkText } from '@/components/ui/ink';

import { confirm, reject } from '@/services/haptics';
import type { ReplyCorrection } from '@/services/types';

/** The Pond keeps a lesson to one line of this many characters. */
const CORRECTION_CHARS = 200;

export function CorrectionSheet({
  onClose,
  onTeach,
}: {
  onClose: () => void;
  /** Rejects when the correction was not kept. */
  onTeach: (text: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const teach = async () => {
    setError(null);
    setBusy(true);
    try {
      await onTeach(text.trim());
      void confirm();
      onClose();
    } catch {
      void reject();
      setError(t('chat.reply.teachFailed'));
      setBusy(false);
    }
  };

  return (
    <InkSheet open onClose={onClose} title={t('chat.reply.correctionLabel')}>
      <InkFormField label={t('chat.reply.correctionLabel')}>
        <InkInput
          value={text}
          onChange={(value) => setText(value.slice(0, CORRECTION_CHARS))}
          placeholder={t('chat.reply.correctionHint')}
        />
      </InkFormField>

      {error ? <InkNotice tone="danger">{error}</InkNotice> : null}

      <InkButton variant="primary" block loading={busy} disabled={busy || !text.trim()} onPress={() => void teach()}>
        {t('chat.reply.teach')}
      </InkButton>
      <InkButton variant="quiet" block disabled={busy} onPress={onClose}>
        {t('chat.reply.notNow')}
      </InkButton>
    </InkSheet>
  );
}

export function LearntLine({
  correction,
  onUndo,
}: {
  correction: ReplyCorrection;
  /** Rejects when the lesson was not taken back. */
  onUndo: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const undo = async () => {
    setError(null);
    setBusy(true);
    try {
      await onUndo();
    } catch {
      void reject();
      setError(t('chat.reply.undoFailed'));
      setBusy(false);
    }
  };

  return (
    <View style={styles.learnt}>
      <InkText size="sm" tone="secondary">
        {correction.lesson
          ? t('chat.reply.learnt', { lesson: correction.lesson.text })
          : t('chat.reply.lessonGone', { text: correction.text })}
      </InkText>
      <InkButton variant="quiet" size="sm" loading={busy} disabled={busy} onPress={() => void undo()}>
        {t('chat.reply.undo')}
      </InkButton>
      {error ? <InkNotice tone="danger">{error}</InkNotice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  learnt: { gap: 6, alignItems: 'flex-start' },
});
