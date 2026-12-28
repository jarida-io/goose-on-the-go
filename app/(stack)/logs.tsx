/**
 * ActivityScreen — what Goose has been doing, newest first, from the Pond's
 * activity log (issue #15).
 *
 * Filters are named for what a reader is looking for rather than for the enum
 * behind them: `mcp` reads as "Tools", because a household is looking for the
 * thing Goose reached out to, not for the protocol it used to do it. Which
 * category falls under which filter is `filterOf` in models/log.ts.
 *
 * The type badge appears only in the unfiltered view. Once every row is an
 * action, a badge on each one reading "Actions" is the filter repeated.
 *
 * Problems is the odd one out: it lists the Pond's own warnings and errors
 * from its operational log, a different store from the activity above, one row
 * per problem in plain words (models/problem.ts) with its own lines inside. The
 * export lives there too, since the file it shares is that same log.
 *
 * Above the activity list, a strip counts the last day by filter. It is left
 * off Problems, which is not activity, and off a day with nothing in it,
 * where the list's own empty state already says so.
 *
 * Below it, a card shows how Goose's latest conversation went, from the Pond's
 * telemetry; tapping it lists that conversation's turns.
 *
 * Clearing sits just under the filters, outside the list so it does not scroll
 * away, behind a confirmation: it deletes the Pond's activity history for
 * everyone in the household. With nothing listed there is nothing to clear,
 * so it is disabled rather than offering a deletion that does nothing.
 *
 * All of it is for the people who live here, so a guest, or a phone linked to nobody, is told that
 * and nothing is read. Problems is the owner's alone, so a member is not offered it.
 */

import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useTranslation } from 'react-i18next';
import {
  InkButton,
  InkChoice,
  InkDialog,
  InkEmptyState,
  InkNotice,
  InkSpinner,
  InkText,
} from '@/components/ui/ink';

import { GIcon } from '@/components/ui/g-icon';
import { GPressable } from '@/components/ui/g-pressable';
import { TelemetryCard, TurnsSheet } from '@/components/patterns/conversation-telemetry';
import { caution, confirm, selectionTick } from '@/services/haptics';
import type { ActivityEvent, ActivitySummary } from '@/services/types';
import {
  ACTIVITY_FILTERS,
  categoryIcon,
  countsByFilter,
  describeEvent,
  eventFilter,
  eventKeys,
  filterLabelKey,
  parsePondLogTime,
  totalLabel,
  type ActivityFilter,
} from '@/models/log';
import { PROBLEM_WORDS, groupProblems, type ProblemGroup } from '@/models/problem';
import { ContentUnavailable } from '@/components/patterns/content-unavailable';
import { MembersOnly } from '@/components/patterns/members-only';
import { isUnavailable } from '@/models/content-state';
import { describeActivityError, useActivity } from '@/view-models/use-activity';
import { useRefusal } from '@/view-models/use-caller';
import { describeRoleRefusal } from '@/view-models/describe-error';
import { useContentState } from '@/view-models/use-content-state';
import { usePullToRefresh } from '@/view-models/use-pull-to-refresh';
import { useActivitySummary } from '@/view-models/use-activity-summary';
import { useConversationTelemetry, useConversationTurns } from '@/view-models/use-conversation-telemetry';
import { useKeepPlace } from '@/view-models/use-keep-place';
import { useLogExport } from '@/view-models/use-log-export';
import { useSnackbar } from '@/providers/snackbar-provider';
import { useProblems } from '@/view-models/use-problems';
import { formatRelativeTime } from '@/view-models/use-recent-sessions';
import { Grey } from '@/constants/colors';
import { FontSize, face } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';
import { Radii } from '@/constants/radii';
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { useTheme } from '@/providers/theme-provider';
import type { ThemeColors } from '@/constants/colors';

const EventRow = React.memo(function EventRow({
  item,
  showType,
}: {
  item: ActivityEvent;
  showType: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { title, detail } = describeEvent(item, t);
  // Presence and session events fall under no filter, so they carry no badge.
  const filter = eventFilter(item);
  return (
    <View style={styles.logRow}>
      <View style={styles.logIcon}>
        <GIcon name={categoryIcon(item.category)} size={16} color={Grey[600]} />
      </View>
      <View style={styles.logBody}>
        <Text style={styles.logText}>{title}</Text>
        {detail ? <Text style={styles.logDetail}>{detail}</Text> : null}
        <View style={styles.logMeta}>
          <Text style={styles.logTime}>{formatRelativeTime(item.timestamp)}</Text>
          {showType && filter ? (
            <View style={styles.typeBadge}>
              <Text style={styles.typeText}>{t(filterLabelKey(filter))}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
});

/** The original lines shown under an opened problem. Past this they are for the exported log. */
const MAX_LINES = 12;

/** A problem in plain words and how often it happened; tapping it shows the Pond's own lines. */
const ProblemRow = React.memo(function ProblemRow({ group }: { group: ProblemGroup }) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const words = PROBLEM_WORDS[group.kind];
  const technical = group.kind === 'technical';
  const color = technical ? colors.textTertiary : group.severe ? colors.danger : colors.warning;
  return (
    <GPressable
      feedback="lift"
      style={styles.logRow}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityHint={t(open ? 'activity.problem.hideLines' : 'activity.problem.showLines')}
      onPress={() => setOpen(!open)}
    >
      <View style={styles.logIcon}>
        <GIcon name={technical ? 'logs' : 'warn'} size={16} color={color} />
      </View>
      <View style={styles.logBody}>
        <Text style={styles.logText}>{t(words.title)}</Text>
        <Text style={styles.logDetail}>{t(words.hint)}</Text>
        <View style={styles.logMeta}>
          <Text style={styles.logTime}>
            {t('activity.problem.when', {
              count: group.count,
              ago: formatRelativeTime(parsePondLogTime(group.latest.timestamp)),
            })}
          </Text>
        </View>
        {open ? (
          <View style={styles.problemLines}>
            {group.lines.slice(0, MAX_LINES).map(({ latest, count }) => (
              <View key={`${latest.source} ${latest.message}`}>
                <Text style={styles.problemLine}>{latest.message || latest.source}</Text>
                <Text style={styles.logTime}>{t('activity.problem.line', { source: latest.source, count })}</Text>
              </View>
            ))}
            {group.lines.length > MAX_LINES ? (
              <Text style={styles.logDetail}>{t('activity.problem.moreLines', { count: group.lines.length - MAX_LINES })}</Text>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={[styles.chevron, open ? styles.chevronOpen : null]}>
        <GIcon name="chevron" size={16} color={colors.textTertiary} />
      </View>
    </GPressable>
  );
});

/** The last day in one line: the total, then each filter's share, largest first. */
function TodayStrip({ summary }: { summary: ActivitySummary }) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const counts = countsByFilter(summary);
  return (
    <View style={styles.today} accessibilityRole="summary">
      <Text style={styles.todayTotal}>{t('activity.today', { count: summary.total, total: totalLabel(summary) })}</Text>
      <View style={styles.todayCounts}>
        {/* The Pond counts the newest events first, so past its cap these are shares of those. */}
        {summary.truncated ? (
          <Text style={styles.todayCount}>{t('activity.todayNewest', { count: summary.total })}</Text>
        ) : null}
        {counts.map(({ filter, count }) => (
          <Text key={filter} style={styles.todayCount}>
            {t('activity.todayCount', { label: t(filterLabelKey(filter)), count })}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** How far from the left edge a chosen filter comes to rest, leaving the one before it in sight. */
const FILTER_LEAD = 110;

/** The filters, in a row that brings the chosen one fully into view. */
function FilterBar({
  active,
  onChange,
  seesProblems,
}: {
  active: ActivityFilter;
  onChange: (filter: ActivityFilter) => void;
  seesProblems: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const row = useRef<ScrollView>(null);
  const lefts = useRef(new Map<ActivityFilter, number>());
  return (
    <ScrollView
      ref={row}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.tabsScroll}
      contentContainerStyle={styles.tabsRow}
    >
      {ACTIVITY_FILTERS.filter((tab) => tab !== 'error' || seesProblems).map((tab) => (
        <View key={tab} onLayout={(e) => lefts.current.set(tab, e.nativeEvent.layout.x)}>
          <InkChoice
            role="radio"
            shape="pill"
            selected={active === tab}
            onSelect={() => {
              void selectionTick();
              onChange(tab);
              row.current?.scrollTo({ x: Math.max(0, (lefts.current.get(tab) ?? 0) - FILTER_LEAD), animated: true });
            }}
          >
            {t(filterLabelKey(tab))}
          </InkChoice>
        </View>
      ))}
    </ScrollView>
  );
}

const problemKey = (group: ProblemGroup) => group.kind;
const renderProblem = ({ item }: { item: ProblemGroup }) => <ProblemRow group={item} />;

export default function ActivityScreen() {
  return (
    <MembersOnly>
      <Activity />
    </MembersOnly>
  );
}

function Activity() {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const seesProblems = !useRefusal()('owner');
  const [chosenTab, setActiveTab] = useState<ActivityFilter>('all');
  // Problems can be open already when the Pond says who this phone is.
  const activeTab = chosenTab === 'error' && !seesProblems ? 'all' : chosenTab;
  const showingProblems = activeTab === 'error';
  // Problems spans no activity category, so on that filter this asks the Pond nothing.
  const activity = useActivity(activeTab);
  const activitySummary = useActivitySummary();
  const { summary } = activitySummary.data;
  const { latest } = useConversationTelemetry().data;
  const turns = useConversationTurns();
  const logExport = useLogExport();

  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const snackbar = useSnackbar();
  // What the snackbar's Try again calls: the current `clearActivity`, set below once it is made.
  const retryClear = useRef<() => Promise<void>>(async () => {});
  const askClear = useCallback(() => {
    void caution();
    setConfirmingClear(true);
  }, []);
  const clearActivity = useCallback(async () => {
    setConfirmingClear(false);
    setClearing(true);
    try {
      const purged = await activity.actions.clear();
      void confirm();
      snackbar.show({ message: t('activity.clear.done', { count: purged }), tone: 'success' });
      void activitySummary.actions.refresh();
    } catch (e) {
      console.warn('[activity] clear failed', e instanceof Error ? e.name : 'unknown');
      // Somebody asked for this: a failure is said even when the banner explains why. Try again
      // clears what they already agreed to clear; it does not ask a second time.
      snackbar.show({
        message: describeActivityError(e) ?? t('activity.clear.failed'),
        tone: 'danger',
        action: describeRoleRefusal(e) ? undefined : { label: t('common.retry'), onPress: () => void retryClear.current() },
      });
    } finally {
      setClearing(false);
    }
  }, [activity.actions, activitySummary.actions, snackbar, t]);
  useEffect(() => {
    retryClear.current = clearActivity;
  }, [clearActivity]);
  const [turnsOpen, setTurnsOpen] = useState(false);
  const openTurns = useCallback(() => {
    if (!latest) return;
    setTurnsOpen(true);
    void turns.actions.load(latest.session.id);
  }, [latest, turns.actions]);
  const problems = useProblems(showingProblems);
  const problemGroups = useMemo(() => groupProblems(problems.data.problems), [problems.data.problems]);
  const { loading, error, actions } = showingProblems ? problems : activity;
  const failed = showingProblems ? problems.failed : activity.failed;
  const data = activity.data;
  const shownCount = showingProblems ? problems.data.problems.length : data.events.length;
  const state = useContentState({ refused: showingProblems ? problems.refused : activity.refused, loading, failed: failed || error !== null, hasContent: shownCount > 0 });
  const unavailable = isUnavailable(state);
  // The feed's pull also reads today's summary above it; the problems tab is its one list.
  const reloadShown = useCallback(
    () => (showingProblems ? actions.refresh() : Promise.all([actions.refresh(), activitySummary.actions.refresh()])),
    [actions, activitySummary.actions, showingProblems],
  );
  const pull = usePullToRefresh(reloadShown);
  const keepPlace = useKeepPlace();

  const renderItem = useCallback(
    ({ item }: { item: ActivityEvent }) => <EventRow item={item} showType={activeTab === 'all'} />,
    [activeTab],
  );

  // Keyed once per read. The index only finds an event's key; the key itself
  // holds no position, so a row keeps it when a poll adds newer ones above.
  const keys = useMemo(() => eventKeys(data.events), [data.events]);
  const keyExtractor = useCallback((_item: ActivityEvent, index: number) => keys[index], [keys]);

  const header = (
    <>
      {showingProblems && !problems.refused ? (
        <View style={styles.notice}>
          <InkButton
            variant="quiet"
            icon="download"
            disabled={logExport.exporting}
            onPress={logExport.actions.exportLogs}
          >
            {logExport.exporting ? t('activity.export.exporting') : t('activity.export.button')}
          </InkButton>
        </View>
      ) : null}
      {!showingProblems && summary && summary.total > 0 ? <TodayStrip summary={summary} /> : null}
      {!showingProblems && latest ? <TelemetryCard latest={latest} onOpen={openTurns} /> : null}
      {loading ? <InkSpinner label={t('activity.loading')} /> : null}
      {/* A refused refresh above the list it left in place. A list that never arrived is said
          once, in the list's own place below. */}
      {!unavailable && error ? <InkNotice tone="danger">{error}</InkNotice> : null}
    </>
  );

  return (
    <View style={styles.container}>
      <FilterBar active={activeTab} onChange={setActiveTab} seesProblems={seesProblems} />

      {seesProblems ? null : (
        <InkText size="sm" tone="tertiary" style={styles.note}>
          {t('activity.problemsOwnerOnly')}
        </InkText>
      )}

      {showingProblems ? null : (
        <View style={styles.clearBar}>
          <InkButton
            variant="quiet"
            icon="trash"
            disabled={clearing || loading || data.events.length === 0}
            onPress={askClear}
          >
            {clearing ? t('activity.clear.clearing') : t('activity.clear.button')}
          </InkButton>
        </View>
      )}

      {showingProblems ? (
        <FlatList
          data={problemGroups}
          keyExtractor={problemKey}
          renderItem={renderProblem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl {...pull} />}
          ListHeaderComponent={header}
          ListEmptyComponent={
            unavailable ? (
              <ContentUnavailable state={state} reason={error} onRetry={actions.refresh} />
            ) : state === 'empty' ? (
              <InkEmptyState icon="check" title={t('activity.noProblems')}>
                <InkText>{t('activity.noProblemsBody')}</InkText>
              </InkEmptyState>
            ) : null
          }
        />
      ) : (
        <FlatList
          data={data.events}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          // A poll puts newer events above; this keeps the row being read where it is.
          {...keepPlace}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl {...pull} />}
          ListHeaderComponent={header}
          // A list that failed to load is unknown, not empty.
          ListEmptyComponent={
            unavailable ? (
              <ContentUnavailable state={state} reason={error} onRetry={actions.refresh} />
            ) : state === 'empty' ? (
              <InkEmptyState icon="logs" title={t('activity.empty')}>
                <InkText>{t('activity.emptyBody')}</InkText>
              </InkEmptyState>
            ) : null
          }
        />
      )}

      <InkDialog
        open={confirmingClear}
        onClose={() => setConfirmingClear(false)}
        title={t('activity.clear.title')}
        description={t('activity.clear.body')}
        actions={
          <>
            <InkButton variant="quiet" onPress={() => setConfirmingClear(false)}>
              {t('common.cancel')}
            </InkButton>
            <InkButton variant="danger" onPress={clearActivity}>
              {t('activity.clear.confirm')}
            </InkButton>
          </>
        }
      />

      <TurnsSheet
        open={turnsOpen}
        title={latest?.session.title || t('activity.telemetry.untitled')}
        turns={turns}
        onClose={() => setTurnsOpen(false)}
        onRetry={openTurns}
      />
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
  container: { flex: 1, backgroundColor: c.background },

  /* Tabs */
  // Pins this ScrollView's own height to its content instead of letting it
  // compete for leftover flex space with the list below — without this,
  // filtering to a category with fewer results frees up vertical space
  // that gets redistributed into the tab pills instead of staying blank,
  // stretching them tall.
  tabsScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  tabsRow: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    // Room for the plate under the chosen pill.
    paddingBottom: Spacing.sm,
    gap: Spacing.sm,
  },

  /* List */
  listContent: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    paddingBottom: Spacing['3xl'],
  },

  /* Log row */
  logRow: {
    flexDirection: 'row',
    backgroundColor: c.card,
    borderRadius: Radii.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: c.border,
    marginBottom: Spacing.sm,
  },
  logIcon: { marginRight: Spacing.md, marginTop: 2 },
  logBody: { flex: 1 },
  logText: {
    ...face('body', 'regular'),
    fontSize: FontSize.base,
    lineHeight: FontSize.base * 1.5,
    color: c.text,
  },
  logDetail: {
    ...face('body', 'regular'),
    fontSize: FontSize.sm,
    color: c.textSecondary,
    marginTop: 2,
  },
  logMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  logTime: {
    ...face('mono', 'regular'),
    fontSize: FontSize.xs,
    color: Grey[400],
  },
  typeBadge: {
    backgroundColor: c.backgroundTertiary,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.pill,
  },
  typeText: {
    ...face('body', 'bold'),
    fontSize: 10,
    color: c.textSecondary,
  },
  // Its own height, so turning it over leaves it beside the title of an opened row.
  chevron: { alignSelf: 'flex-start', marginTop: 2 },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  problemLines: {
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  problemLine: {
    ...face('body', 'regular'),
    fontSize: FontSize.sm,
    color: c.text,
  },
  notice: { gap: Spacing.sm, marginBottom: Spacing.md },
  note: { paddingHorizontal: Spacing.lg },
  clearBar: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    alignItems: 'flex-end',
  },

  /* Today */
  today: {
    backgroundColor: c.card,
    borderRadius: Radii.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: c.border,
    marginBottom: Spacing.md,
    gap: Spacing.xs,
  },
  todayTotal: {
    ...face('body', 'semibold'),
    fontSize: FontSize.base,
    color: c.text,
  },
  todayCounts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.md },
  todayCount: {
    ...face('body', 'regular'),
    fontSize: FontSize.sm,
    color: c.textSecondary,
  },
});
