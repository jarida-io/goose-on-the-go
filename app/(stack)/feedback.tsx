/**
 * FeedbackScreen — a problem or an idea, written here and submitted by the person on the project's
 * public GitHub page. The report, its diagnostics and the ones kept on the phone are `useFeedback`.
 */

import React, { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, useNavigation } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { InkButton, InkSegmented } from '@/components/ui/ink';

import { SavedFeedback } from '@/components/patterns/saved-feedback';
import { FieldRow } from '@/components/settings/field-row';
import { SwitchRow } from '@/components/settings/setting-controls';
import { SettingsGroup, SettingsHeader, SettingsMessage } from '@/components/settings/settings-list';
import { SettingsNotice, SettingsScroll } from '@/components/settings/settings-scroll';
import { Spacing } from '@/constants/spacing';
import { ISSUE_FORMS, MAX_TITLE, type SavedReport } from '@/models/feedback';
import { useConfirm } from '@/providers/confirm-provider';
import { useFeedback } from '@/view-models/use-feedback';

export default function FeedbackScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const ask = useConfirm();
  const { data, busy, actions } = useFeedback();
  const { draft, fitted, names } = data;
  const form = ISSUE_FORMS[draft.kind];

  // What someone wrote is slow to write again.
  const guard = data.dirty;
  const letGo = useRef(false);
  useEffect(() => {
    if (!guard) return;
    return navigation.addListener('beforeRemove', (e) => {
      if (letGo.current) return;
      e.preventDefault();
      void ask({ title: t('feedback.leave.title'), message: t('feedback.leave.body'), confirmLabel: t('feedback.leave.confirm'), destructive: true }).then((yes) => {
        if (!yes) return;
        letGo.current = true;
        navigation.dispatch(e.data.action);
      });
    });
  }, [ask, guard, navigation, t]);

  const remove = useCallback(
    async (saved: SavedReport) => {
      const yes = await ask({
        title: t('feedback.saved.deleteTitle'),
        message: t('feedback.saved.deleteBody'),
        confirmLabel: t('feedback.saved.deleteConfirm'),
        destructive: true,
      });
      if (yes) await actions.remove(saved);
    },
    [actions, ask, t],
  );

  return (
    <SettingsScroll typing>
      {/* A swipe back cannot be asked about once it has started, so it waits until nothing is unsaved. */}
      <Stack.Screen options={{ gestureEnabled: !guard }} />
      <SettingsHeader icon="compose" tile="green" title={t('screens.feedback')} description={t('feedback.description')} />

      <InkSegmented
        label={t('feedback.kind.label')}
        value={draft.kind}
        options={[
          { value: 'problem', label: t('feedback.kind.problem'), disabled: busy },
          { value: 'idea', label: t('feedback.kind.idea'), disabled: busy },
        ]}
        onChange={actions.setKind}
        style={styles.kind}
      />

      <SettingsGroup title={t('feedback.fields.heading')} footer={t('feedback.fields.footer')}>
        <FieldRow
          label={t('feedback.fields.title')}
          description={t('feedback.fields.titleHint')}
          value={draft.title}
          onChange={actions.setTitle}
          maxLength={MAX_TITLE}
          disabled={busy}
        />
        {form.asks.map((field) => (
          <FieldRow
            key={field}
            label={names[field]}
            description={field === 'privacy' ? t('feedback.fields.privacyHint') : field === form.needs ? null : t('feedback.fields.askedThere')}
            value={draft.fields[field] ?? ''}
            onChange={(text) => actions.setField(field, text)}
            multiline
            disabled={busy}
          />
        ))}
      </SettingsGroup>

      {form.diagnostics ? (
        <SettingsGroup title={t('feedback.diagnostics.heading')} footer={data.diagnostics === 'on' ? t('feedback.diagnostics.footer') : null}>
          <SwitchRow
            label={t('feedback.diagnostics.switch')}
            description={t('feedback.diagnostics.hint')}
            note={data.diagnostics === 'reading' ? t('feedback.diagnostics.reading') : data.errorsLeftOut ? t('feedback.diagnostics.errorsLeftOut') : null}
            value={data.diagnostics !== 'off'}
            onChange={(on) => void actions.setDiagnostics(on)}
            disabled={busy}
          />
          {data.diagnostics === 'on' ? (
            <FieldRow
              label={names.logs}
              description={t('feedback.diagnostics.shown')}
              value={fitted.report.fields.logs ?? ''}
              onChange={(text) => actions.setField('logs', text)}
              multiline
              plain
              disabled={busy}
            />
          ) : null}
        </SettingsGroup>
      ) : null}

      <View accessibilityLiveRegion="polite">
        {fitted.fit === 'whole' ? null : (
          <SettingsNotice tone="warning">{fitted.fit === 'shortened' ? t('feedback.fit.shortened') : t('feedback.fit.tooLong')}</SettingsNotice>
        )}
      </View>
      <SettingsNotice tone="neutral">{t('feedback.send.public')}</SettingsNotice>
      <View style={styles.buttons}>
        {fitted.fit === 'whole' ? null : (
          <InkButton variant="quiet" icon="copy" block onPress={() => void actions.copy(draft)}>
            {t('feedback.copy.action')}
          </InkButton>
        )}
        <InkButton variant="primary" icon="external" block loading={busy} disabled={!data.ready} onPress={() => void actions.open()}>
          {t('feedback.send.open')}
        </InkButton>
        <InkButton variant="quiet" block disabled={busy || !data.ready} onPress={() => void actions.save()}>
          {t('feedback.send.save')}
        </InkButton>
        {draft.fields[form.needs]?.trim() ? null : <SettingsMessage>{t('feedback.send.empty', { field: names[form.needs] })}</SettingsMessage>}
      </View>

      {data.savedUnread ? <SettingsMessage tone="danger">{t('feedback.saved.unread')}</SettingsMessage> : null}
      {data.saved.length > 0 ? (
        <SettingsGroup title={t('feedback.saved.heading')} footer={t('feedback.saved.footer')}>
          {data.saved.map((saved) => (
            <SavedFeedback
              key={saved.id}
              saved={saved}
              names={names}
              busy={busy}
              onOpen={() => void actions.openSaved(saved)}
              onSent={() => void actions.sent(saved)}
              onCopy={() => void actions.copy(saved.report)}
              onDelete={() => void remove(saved)}
            />
          ))}
        </SettingsGroup>
      ) : null}
    </SettingsScroll>
  );
}

const styles = StyleSheet.create({
  kind: { marginBottom: Spacing.xl },
  buttons: { gap: Spacing.md, marginBottom: Spacing['2xl'] },
});
