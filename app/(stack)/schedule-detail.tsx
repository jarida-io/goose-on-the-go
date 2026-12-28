/**
 * ScheduleDetailScreen — one schedule as the Pond has it, opened from its
 * card or from a notification about it.
 *
 * Shows what it runs, when (in words and as the cron the Pond keeps), its
 * zone, whether it is on, its next and last run, and its recent runs with what
 * each said or why it failed. Edit, pause and resume, run now and delete are
 * here; each change is the Pond's answer, not a guess, and a refusal says why.
 * What the Pond would not take from this person is left out, with one line why. What it keeps back
 * from a visitor's phone is said to be kept back, never shown as empty or as never having run.
 *
 * A notification about a run names it (`run`): that run is shown first, opened,
 * even when its schedule is no longer listed, as a one-off's is not once it ran.
 *
 * Delete is kept apart from the rest, at the foot of the screen below the
 * runs: it is the one action that cannot be taken back, and sitting in the
 * same wrapped row as Edit it read as a stray.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  InkBadge,
  InkButton,
  InkCard,
  InkNotice,
  InkSpinner,
  InkText,
} from '@/components/ui/ink';

import { ContentUnavailable } from '@/components/patterns/content-unavailable';
import { isUnavailable } from '@/models/content-state';
import { routeId } from '@/models/me-read';
import { useContentState } from '@/view-models/use-content-state';
import { usePullToRefresh } from '@/view-models/use-pull-to-refresh';
import { LabelledSwitch } from '@/components/patterns/labelled-switch';
import { RunRow } from '@/components/patterns/schedule-run-row';
import { ScheduleFormSheet } from '@/components/patterns/schedule-form-sheet';
import { useThemedStyles } from '@/hooks/use-themed-styles';
import {
  actionsWithheld,
  describeRoutine,
  deviceTimeZone,
  describeWhen,
  formatScheduleTime,
  isOneOff,
  linkedScheduleId,
  privateOwner,
  promptOf,
  routineDevices,
} from '@/models/schedule';
import { useConfirm } from '@/providers/confirm-provider';
import { useServer } from '@/providers/server-provider';
import { api } from '@/services/api-client';
import { toggle } from '@/services/haptics';
import { useScheduleDetail } from '@/view-models/use-schedule-detail';
import { useScheduleMakers, useScheduleRefusal } from '@/view-models/use-schedule-makers';
import { RUNS_LIMIT } from '@/view-models/use-schedule-runs';
import type { ThemeColors } from '@/constants/colors';
import { Spacing } from '@/constants/spacing';

/** One labelled line of the schedule's facts. */
function Fact({ label, children, mono }: { label: string; children: string; mono?: boolean }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.fact}>
      <InkText size="sm" tone="tertiary">{label}</InkText>
      <InkText mono={mono}>{children}</InkText>
    </View>
  );
}

/**
 * What a routine sets, by device name. The names are read once: a rename while this is open is not
 * worth a poll, and if the read fails the device ids still say which devices they are.
 */
function RoutineFact({ devices }: { devices: Record<string, boolean> }) {
  const { t } = useTranslation();
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let current = true;
    api
      .listDevices()
      .then((list) => {
        if (current) setNames(Object.fromEntries(list.map((d) => [d.id, d.name])));
      })
      .catch((e: unknown) => console.warn('[schedule-detail] device names unavailable', e));
    return () => {
      current = false;
    };
  }, []);
  return <Fact label={t('schedule.detail.routine')}>{describeRoutine(devices, names)}</Fact>;
}

/**
 * A private reminder, which the Pond lists without what it says. Its owner's name is read once,
 * like a routine's device names; if the read fails, it says "the person who set it" instead.
 */
function PrivateFact({ owner }: { owner: string }) {
  const { t } = useTranslation();
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    api
      .listProfiles()
      .then((list) => {
        if (current) setName(list.find((p) => p.id === owner)?.display_name ?? null);
      })
      .catch((e: unknown) => console.warn('[schedule-detail] owner name unavailable', e));
    return () => {
      current = false;
    };
  }, [owner]);
  return (
    <Fact label={t('schedule.detail.private')}>
      {name ? t('schedule.detail.privateNote', { name }) : t('schedule.detail.privateNoteNobody')}
    </Fact>
  );
}

export default function ScheduleDetailScreen() {
  const { t } = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const router = useRouter();
  const { isScreenReal } = useServer();
  const real = isScreenReal('schedule');
  const params = useLocalSearchParams<{ id?: string; run?: string }>();
  const id = linkedScheduleId(params.id) ?? '';
  const runId = routeId(params.run);
  const { schedule, loading, missing, error, failed, notice, runs, withheld, actions } = useScheduleDetail(id, runId);
  const state = useContentState({ loading, failed: failed || error !== null, hasContent: schedule !== null });
  const runsState = useContentState({
    refused: runs.refused,
    loading: runs.loading,
    failed: runs.failed || runs.error !== null,
    hasContent: runs.data.runs.length > 0,
  });
  // A pull reads both halves of the page: the schedule and its recent runs.
  const reloadAll = useCallback(() => {
    actions.refreshRuns();
    return actions.refresh();
  }, [actions]);
  const pull = usePullToRefresh(reloadAll);
  const { madeBy } = useScheduleMakers();
  const refusal = useScheduleRefusal();
  const [editing, setEditing] = useState(false);
  const [phoneZone] = useState(deviceTimeZone);
  const ask = useConfirm();

  const confirmDelete = async () => {
    if (!schedule) return;
    const yes = await ask({
      title: t('schedule.detail.deleteTitle'),
      message: t('schedule.detail.deleteBody', { name: schedule.label }),
      confirmLabel: t('schedule.detail.delete'),
      destructive: true,
    });
    if (yes && (await actions.remove())) router.back();
  };

  const named = runId ? (runs.data.runs.find((run) => run.id === runId) ?? null) : null;
  const recent = runs.data.runs.filter((run) => run !== named).slice(0, RUNS_LIMIT);
  // The run a notification brought somebody here for, before anything else about the schedule.
  const namedRun = named ? (
    <View style={styles.gap}>
      <InkText weight="semibold">{t('schedule.runs.named')}</InkText>
      <RunRow run={named} startOpen />
    </View>
  ) : null;

  if (!schedule) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.scroll} refreshControl={<RefreshControl {...pull} />}>
        {loading || runs.loading ? <InkSpinner label={t('schedule.detail.loading')} /> : null}
        {namedRun}
        {isUnavailable(state) ? (
          <ContentUnavailable state={state} reason={error} onRetry={actions.refresh} />
        ) : null}
        {state === 'empty' && (missing || !id) && !named && !runs.loading ? (
          <InkNotice tone="warning">{t('schedule.errors.gone')}</InkNotice>
        ) : null}
      </ScrollView>
    );
  }

  const when = describeWhen(schedule, phoneZone);
  const prompt = promptOf(schedule);
  const devices = routineDevices(schedule);
  const switches = devices !== null && Object.keys(devices).length > 0;
  const restWithheld = schedule.kind.type === 'routine' && actionsWithheld(schedule.kind.actions);
  const owner = privateOwner(schedule);
  const maker = owner == null ? madeBy(schedule.made_by) : null;
  const cannotChange = refusal(schedule, 'change');
  const cannotRun = refusal(schedule, 'run');
  const oneOff = isOneOff(schedule);
  const onOrPaused = schedule.paused ? t('schedule.detail.paused') : t('schedule.detail.enabled');

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.scroll} refreshControl={<RefreshControl {...pull} />}>
      <View style={styles.gap}>
        <InkText size="xl" weight="semibold">{schedule.label}</InkText>
        {schedule.by_unknown ? (
          <>
            <InkText size="sm" tone="secondary">{t('schedule.card.byUnknown')}</InkText>
            <InkText size="sm" tone="secondary">{t('schedule.detail.byUnknownNote')}</InkText>
          </>
        ) : maker ? (
          <InkText size="sm" tone="secondary">{maker}</InkText>
        ) : null}
        {schedule.currently_running ? <InkBadge tone="brand">{t('schedule.card.running')}</InkBadge> : null}
      </View>

      {notice === 'saved' ? <InkNotice tone="success">{t('schedule.detail.saved')}</InkNotice> : null}
      {notice === 'runStarted' ? <InkNotice tone="success">{t('schedule.detail.runStarted')}</InkNotice> : null}
      {notice === 'missedSkipped' ? <InkNotice tone="success">{t('schedule.detail.missedSkipped')}</InkNotice> : null}
      {error ? <InkNotice tone="danger">{error}</InkNotice> : null}

      {schedule.missed_run && !cannotRun ? (
        <InkCard>
          <View style={styles.gap}>
            <InkText weight="semibold">
              {t('schedule.missed.question', { when: formatScheduleTime(schedule.missed_run.due_at) })}
            </InkText>
            <View style={styles.buttons}>
              <InkButton
                variant="primary"
                icon="play"
                block
                style={styles.button}
                onPress={() => void actions.answerMissed('run')}
              >
                {t('schedule.missed.run')}
              </InkButton>
              <InkButton variant="quiet" block style={styles.button} onPress={() => void actions.answerMissed('skip')}>
                {t('schedule.missed.skip')}
              </InkButton>
            </View>
          </View>
        </InkCard>
      ) : null}

      {namedRun}

      <InkCard>
        <View style={styles.gap}>
          {owner != null ? <PrivateFact owner={owner} /> : null}
          {devices ? (
            <>
              {switches || !restWithheld ? <RoutineFact devices={devices} /> : null}
              {restWithheld ? <Fact label={t('schedule.detail.alsoDoes')}>{t('caller.notShown')}</Fact> : null}
            </>
          ) : prompt != null ? (
            <Fact label={t('schedule.detail.prompt')}>{withheld && !prompt.trim() ? t('caller.notShown') : prompt}</Fact>
          ) : owner != null ? null : (
            <Fact label={t('schedule.detail.webhook')}>{t('schedule.detail.webhookNote')}</Fact>
          )}
          <Fact label={t('schedule.detail.when')} mono={!when.words}>{when.text}</Fact>
          {oneOff ? null : (
            <Fact label={t('schedule.detail.cron')} mono>
              {schedule.cron}
            </Fact>
          )}
          <Fact label={t('schedule.detail.timezone')}>{schedule.timezone}</Fact>
          <Fact label={t('schedule.detail.nextRun')}>
            {schedule.next_run ? formatScheduleTime(schedule.next_run) : t('schedule.detail.notScheduled')}
          </Fact>
          <Fact label={t('schedule.detail.lastRun')}>
            {schedule.last_run
              ? formatScheduleTime(schedule.last_run)
              : withheld
                ? t('caller.notShown')
                : t('schedule.detail.never')}
          </Fact>
        </View>
      </InkCard>

      {cannotChange && owner != null ? (
        <InkText size="sm" tone="secondary">{cannotChange}</InkText>
      ) : (
        <InkCard>
          <View style={styles.gap}>
            {oneOff ? (
              cannotChange ? null : <InkText size="sm" tone="tertiary">{t('schedule.detail.oneOffNoPause')}</InkText>
            ) : cannotChange ? (
              <InkText>{onOrPaused}</InkText>
            ) : (
              <LabelledSwitch
                label={onOrPaused}
                checked={!schedule.paused}
                onChange={(on) => {
                  void toggle();
                  void actions.setPaused(!on);
                }}
              />
            )}
            <View style={styles.buttons}>
              {cannotChange ? null : (
                <InkButton variant="quiet" icon="edit" block style={styles.button} onPress={() => setEditing(true)}>
                  {t('schedule.detail.edit')}
                </InkButton>
              )}
              {real && !cannotRun ? (
                <InkButton
                  variant="quiet"
                  icon="play"
                  block
                  style={styles.button}
                  disabled={schedule.currently_running || schedule.paused}
                  onPress={actions.runNow}
                >
                  {t('schedule.card.runNow')}
                </InkButton>
              ) : null}
            </View>
            {cannotChange ? <InkText size="sm" tone="secondary">{cannotChange}</InkText> : null}
          </View>
        </InkCard>
      )}

      <View style={styles.gap}>
        <InkText weight="semibold">{t('schedule.runs.title')}</InkText>
        {runs.loading ? <InkSpinner label={t('schedule.runs.title')} /> : null}
        {isUnavailable(runsState) ? (
          <ContentUnavailable compact state={runsState} reason={runs.error} onRetry={actions.refreshRuns} />
        ) : null}
        {withheld ? <InkText tone="secondary">{t('caller.notShown')}</InkText> : null}
        {runsState === 'empty' && !withheld ? (
          <InkText tone="secondary">{t('schedule.runs.none')}</InkText>
        ) : null}
        {recent.map((run) => (
          <RunRow key={run.id} run={run} />
        ))}
      </View>

      {cannotChange ? null : (
        <View style={styles.dangerZone}>
          <InkButton variant="danger" icon="trash" block onPress={() => void confirmDelete()}>
            {t('schedule.detail.delete')}
          </InkButton>
        </View>
      )}

      <ScheduleFormSheet
        open={editing}
        onClose={() => setEditing(false)}
        schedule={schedule}
        onUpdate={actions.update}
      />
    </ScrollView>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    scroll: { padding: Spacing.lg, gap: Spacing.lg, paddingBottom: Spacing['4xl'] },
    gap: { gap: Spacing.sm },
    fact: { gap: Spacing.xs },
    buttons: { flexDirection: 'row', gap: Spacing.sm },
    // Edit and Run now split the row evenly; Edit alone fills it.
    button: { flex: 1 },
    dangerZone: {
      marginTop: Spacing.lg,
      paddingTop: Spacing.lg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
    },
  });
