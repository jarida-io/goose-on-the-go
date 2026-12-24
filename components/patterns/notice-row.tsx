/** One notice in the list: what it is about, what it says, when, and a dot while it is unread. */

import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { InkText, useInkTheme } from '@/components/ui/ink';

import { useAgo } from '@/components/goose/hub-parts';
import { GIcon } from '@/components/ui/g-icon';
import { GPressable } from '@/components/ui/g-pressable';
import { Spacing } from '@/constants/spacing';
import { noticeIcon, type NoticeRow as Row } from '@/models/notice';

/** Past this a notice is an essay; one that opens nothing shows the rest of it on a tap. */
const BODY_LINES = 12;

export function NoticeRow({ row, first, opens, onPress }: { row: Row; first: boolean; opens: boolean; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useInkTheme();
  const ago = useAgo();
  const { notice, members } = row;
  const unread = members.some((n) => !n.read);
  const [whole, setWhole] = useState(false);
  const alert = notice.category === 'alert';
  const meta = [
    alert ? t('notifications.list.alert') : null,
    members.length > 1 ? t('notifications.list.repeats', { count: members.length }) : null,
    ago(notice.at),
  ].filter(Boolean);
  const label = [unread ? t('notifications.list.unreadLabel') : null, notice.title, notice.body, ...meta].filter(Boolean).join(', ');

  return (
    <GPressable
      onPress={() => {
        if (!opens) setWhole((shown) => !shown);
        onPress();
      }}
      accessibilityRole="button" accessibilityLabel={label}
    >
      <View style={styles.row}>
        <GIcon name={noticeIcon(notice)} size={20} color={alert ? theme.color.dangerFg : theme.color.accentLine} />
        <View style={[styles.body, first ? null : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.line }]}>
          <View style={styles.words}>
            <View style={styles.title}>
              {unread ? <View style={[styles.dot, { backgroundColor: theme.color.accentLine }]} /> : null}
              <InkText size="md" weight={unread ? 'semibold' : 'regular'} style={styles.titleText}>
                {notice.title}
              </InkText>
            </View>
            {notice.body ? (
              <InkText size="sm" tone="secondary" numberOfLines={whole ? undefined : BODY_LINES}>
                {notice.body}
              </InkText>
            ) : null}
            <InkText size="sm" tone="secondary">
              {meta.join(' · ')}
            </InkText>
          </View>
          {opens ? <GIcon name="chevron-right" size={18} color={theme.color.textTertiary} /> : null}
        </View>
      </View>
    </GPressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingLeft: Spacing.lg },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.md, paddingRight: Spacing.lg },
  words: { flex: 1, gap: 2 },
  title: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  titleText: { flex: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
