/**
 * Everything the Pond told this phone, quiet-hours notices included: the shade forgets a notice
 * once it is swiped away, and this list does not. Tapping a row marks it read and opens what the
 * same notice opens from the shade; one with no screen of its own, or whose screen is not shown to
 * whoever holds this phone, is only marked read.
 */

import React, { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { InkButton, InkEmptyState, InkSpinner, InkText } from '@/components/ui/ink';

import { ListSection } from '@/components/goose/about-parts';
import { InsetGroup } from '@/components/goose/following';
import { ScreenScroll } from '@/components/goose/hub-parts';
import { ContentUnavailable } from '@/components/patterns/content-unavailable';
import { NoticeRow } from '@/components/patterns/notice-row';
import { Spacing } from '@/constants/spacing';
import { isUnavailable } from '@/models/content-state';
import type { Need } from '@/models/caller';
import { noticesByDay, type NoticeDay, type NoticeRow as Row } from '@/models/notice';
import { noticeOpens, openNotice } from '@/services/local-notifications';
import { useRefusal } from '@/view-models/use-caller';
import { useContentState } from '@/view-models/use-content-state';
import { useNotices } from '@/view-models/use-notices';
import { usePullToRefresh } from '@/view-models/use-pull-to-refresh';

export default function NotificationsScreen() {
  const { t } = useTranslation();
  const notices = useNotices();
  const refusal = useRefusal();
  const refused = (need: Need) => refusal(need) !== null;
  const { reload, markRead } = notices.actions;
  const pull = usePullToRefresh(reload);
  const state = useContentState({ loading: notices.loading, failed: notices.failed, hasContent: notices.data.length > 0 });

  const dayTitle = (day: NoticeDay): string => {
    switch (day) {
      case 'today':
        return t('notifications.list.today');
      case 'yesterday':
        return t('notifications.list.yesterday');
      case 'earlier':
        return t('notifications.list.earlier');
    }
  };

  // A conversation is asked after before it opens, so a second tap would open it twice.
  const opening = useRef(false);
  const open = async (row: Row) => {
    void markRead(row.members);
    if (opening.current || !noticeOpens(row.notice, refused)) return;
    opening.current = true;
    await openNotice(row.notice, refused);
    opening.current = false;
  };

  return (
    <ScreenScroll pull={pull} gap={Spacing.xl}>
      {state === 'loading' ? <InkSpinner label={t('notifications.list.loading')} /> : null}
      {isUnavailable(state) ? <ContentUnavailable state={state} reason={notices.supported ? notices.error : t('notifications.list.needsPondUpdate')} onRetry={reload} /> : null}
      {state === 'empty' ? (
        <InkEmptyState icon="bell" title={t('notifications.list.emptyTitle')}>
          <InkText tone="secondary">{t('notifications.list.emptyBody')}</InkText>
        </InkEmptyState>
      ) : null}
      {state === 'ready' ? (
        <View style={styles.head}>
          <InkText tone="secondary" style={styles.count}>
            {notices.unread > 0 ? t('notifications.list.unread', { count: notices.unread }) : t('notifications.list.allRead')}
          </InkText>
          {notices.unread > 0 ? (
            <InkButton variant="quiet" size="sm" onPress={() => void markRead(notices.data)}>
              {t('notifications.list.markAll')}
            </InkButton>
          ) : null}
        </View>
      ) : null}
      {noticesByDay(notices.data, new Date()).map(({ day, rows }) => (
        <ListSection key={day} title={dayTitle(day)}>
          <InsetGroup>
            {rows.map((row, i) => (
              <NoticeRow key={row.notice.id} row={row} first={i === 0} opens={noticeOpens(row.notice, refused)} onPress={() => void open(row)} />
            ))}
          </InsetGroup>
        </ListSection>
      ))}
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  count: { flex: 1 },
});
