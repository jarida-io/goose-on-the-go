// One report this phone keeps: a row that opens to everything it says and what can be done with it.

import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { RowSeparator, SettingsRow } from '@/components/settings/settings-list';
import { useSettingsColors, useSettingsMetrics, useSettingsType } from '@/components/settings/settings-theme';
import { GIcon } from '@/components/ui/g-icon';
import { fitReport, ISSUE_FORMS, reportText, type ReportField, type SavedReport } from '@/models/feedback';

export function SavedFeedback({
  saved,
  names,
  busy,
  onOpen,
  onSent,
  onCopy,
  onDelete,
}: {
  saved: SavedReport;
  names: Record<ReportField, string>;
  busy: boolean;
  onOpen: () => void;
  onSent: () => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const { t, i18n } = useTranslation();
  const colors = useSettingsColors();
  const type = useSettingsType();
  const m = useSettingsMetrics();
  const [open, setOpen] = useState(false);
  const { report } = saved;
  const date = new Date(saved.savedAt).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' });
  const label = report.title || (report.fields[ISSUE_FORMS[report.kind].needs] ?? '').trim().split('\n')[0];

  return (
    <>
      <SettingsRow
        label={label || t('screens.feedback')}
        description={saved.opened ? t('feedback.saved.openedOn', { date }) : t('feedback.saved.savedOn', { date })}
        trailing={
          <View style={open ? { transform: [{ rotate: '180deg' }] } : undefined}>
            <GIcon name="chevron" size={16} color={colors.textTertiary} />
          </View>
        }
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <>
          {/* Outside the row that opens it, which a screen reader reads as its label alone. */}
          <View style={{ gap: m.rowV, paddingHorizontal: m.rowH, paddingBottom: m.rowV }}>
            <Text style={type.description} selectable>
              {reportText(report, names)}
            </Text>
            {fitReport(report).fit === 'tooLong' ? <Text style={type.note}>{t('feedback.fit.tooLong')}</Text> : null}
          </View>
          <RowSeparator />
          <SettingsRow label={t('feedback.send.open')} action accessory="next" disabled={busy} onPress={onOpen} />
          {saved.opened ? (
            <>
              <RowSeparator />
              <SettingsRow label={t('feedback.saved.sent')} action disabled={busy} onPress={onSent} />
            </>
          ) : null}
          <RowSeparator />
          <SettingsRow label={t('feedback.copy.action')} action disabled={busy} onPress={onCopy} />
          <RowSeparator />
          <SettingsRow label={t('feedback.saved.delete')} destructive disabled={busy} onPress={onDelete} />
        </>
      ) : null}
    </>
  );
}
