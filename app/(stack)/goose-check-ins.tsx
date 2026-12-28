/**
 * Health check-ins: how the member is today, how their week went in their own words, what they
 * answered before, and when Goose asks. Every question can be skipped. Nothing is judged or
 * coloured good or bad, and an answer stays on screen until the Pond has kept it.
 */

import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { InkButton, InkCard, InkChip, InkFormField, InkNotice, InkSegmented, InkSpinner, InkSwitch, InkText, InkTextArea, InkTimePicker } from '@/components/ui/ink';

import { ListSection, SentenceRow } from '@/components/goose/about-parts';
import { GroupRow, InsetGroup } from '@/components/goose/following';
import { RoundButton, ScreenScroll } from '@/components/goose/hub-parts';
import { ContentUnavailable } from '@/components/patterns/content-unavailable';
import { NotLinked } from '@/components/patterns/not-linked';
import { DangerQuietButton } from '@/components/pond/danger-quiet-button';
import { Spacing } from '@/constants/spacing';
import {
  CHECK_IN_ANSWERS,
  CHECK_IN_QUESTIONS,
  checkInAnswerKey,
  checkInNameKey,
  checkInQuestionKey,
  MAX_CHECK_IN_NOTE,
  nearestAnswer,
  questionsFor,
  type CheckIn,
  type CheckInAnswers,
  type CheckInDay,
  type CheckInEvery,
  type CheckInPlan,
} from '@/models/check-ins';
import { isUnavailable } from '@/models/content-state';
import { clockParts, clockText } from '@/models/news';
import { CRON_WEEKDAYS, weekdayShortName } from '@/models/schedule';
import { useConfirm } from '@/providers/confirm-provider';
import { useCheckIns, type UseCheckIns } from '@/view-models/use-check-ins';
import { useContentState } from '@/view-models/use-content-state';
import { usePullToRefresh } from '@/view-models/use-pull-to-refresh';

interface Draft {
  answers: CheckInAnswers;
  note: string;
}

interface DayCardProps {
  day: CheckInDay;
  plan: CheckInPlan;
  /** What was tapped or typed and not saved; without one the saved entry shows. */
  draft: Draft | undefined;
  saving: boolean;
  onDraft: (draft: Draft) => void;
  onSave: (draft: Draft) => void;
}

/** The day's questions and a note. */
function DayCard({ day, plan, draft, saving, onDraft, onSave }: DayCardProps) {
  const { t } = useTranslation();
  const shown = draft ?? { answers: day.entry?.answers ?? {}, note: day.entry?.note ?? '' };
  const { answers, note } = shown;
  const empty = !CHECK_IN_QUESTIONS.some((question) => answers[question]) && !note.trim();
  return (
    <InkCard>
      <View style={styles.questions}>
        {questionsFor(plan, day.entry?.answers, draft?.answers).map((question) => (
          <View key={question} style={styles.question}>
            <InkText weight="semibold">{t(checkInQuestionKey(question))}</InkText>
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t(checkInQuestionKey(question))}>
              {CHECK_IN_ANSWERS.map((answer) => {
                const chosen = answers[question] === answer;
                return (
                  <InkChip
                    key={answer}
                    selected={chosen}
                    disabled={saving}
                    // Tapping the chosen answer again takes it back: the question is skipped.
                    onPress={() => onDraft({ note, answers: { ...answers, [question]: chosen ? undefined : answer } })}
                  >
                    {t(checkInAnswerKey(question, answer))}
                  </InkChip>
                );
              })}
            </View>
          </View>
        ))}
        <InkFormField label={t('goose.checkIns.note')}>
          <InkTextArea
            label={t('goose.checkIns.note')}
            placeholder={t('goose.checkIns.noteHint')}
            value={note}
            onChange={(typed) => onDraft({ answers, note: typed })}
            disabled={saving}
            inputProps={{ maxLength: MAX_CHECK_IN_NOTE }}
          />
        </InkFormField>
        <InkText size="sm" tone="tertiary">
          {t('goose.checkIns.skip')}
        </InkText>
        <InkButton variant="primary" block loading={saving} disabled={saving || empty} onPress={() => onSave(shown)}>
          {day.entry ? t('goose.checkIns.saveAgain') : t('goose.checkIns.save')}
        </InkButton>
      </View>
    </InkCard>
  );
}

/** When Goose asks. Each change is saved as it is made; the last day or question cannot be taken off. */
function Asking({ vm }: { vm: UseCheckIns }) {
  const { t } = useTranslation();
  const { plan } = vm.data;
  const save = (change: Partial<CheckInPlan>) => void vm.actions.savePlan({ ...plan, ...change });
  const toggled = <T,>(chosen: readonly T[], one: T): T[] => (chosen.includes(one) ? chosen.filter((x) => x !== one) : [...chosen, one]);
  const setEvery = (every: CheckInEvery) => {
    const today = new Date().getDay() || 7;
    save({ every, days: every === 'week' && plan.days.length === 0 ? [today] : plan.days });
  };
  return (
    <ListSection title={t('goose.checkIns.asking')}>
      <InsetGroup>
        <GroupRow
          first
          label={t('goose.checkIns.ask')}
          detail={t('goose.checkIns.askBody')}
          trailing={<InkSwitch checked={plan.on} label={t('goose.checkIns.ask')} onChange={(on) => save({ on })} />}
        />
      </InsetGroup>
      {plan.on ? (
        <InkCard>
          <View style={styles.questions}>
            <InkTimePicker label={t('goose.checkIns.time')} value={clockParts(plan.at)} step={5} onChange={(at) => save({ at: clockText(at.hour, at.minute) })} />
            <InkSegmented<CheckInEvery>
              label={t('goose.checkIns.every')}
              value={plan.every}
              options={[
                { value: 'day', label: t('goose.checkIns.everyDay') },
                { value: 'weekday', label: t('goose.checkIns.weekdays') },
                { value: 'week', label: t('goose.checkIns.chosenDays') },
              ]}
              onChange={setEvery}
            />
            {plan.every === 'week' ? (
              <InkFormField label={t('goose.checkIns.days')}>
                <View style={styles.chips}>
                  {CRON_WEEKDAYS.map((day) => (
                    <InkChip
                      key={day}
                      selected={plan.days.includes(day)}
                      disabled={plan.days.length === 1 && plan.days.includes(day)}
                      onPress={() => save({ days: toggled(plan.days, day) })}
                    >
                      {weekdayShortName(day)}
                    </InkChip>
                  ))}
                </View>
              </InkFormField>
            ) : null}
            <InkFormField label={t('goose.checkIns.askAbout')}>
              <View style={styles.chips}>
                {CHECK_IN_QUESTIONS.map((question) => (
                  <InkChip
                    key={question}
                    selected={plan.questions.includes(question)}
                    disabled={plan.questions.length === 1 && plan.questions.includes(question)}
                    onPress={() => save({ questions: toggled(plan.questions, question) })}
                  >
                    {t(checkInNameKey(question))}
                  </InkChip>
                ))}
              </View>
            </InkFormField>
          </View>
        </InkCard>
      ) : null}
    </ListSection>
  );
}

export default function GooseCheckInsScreen() {
  const { t, i18n } = useTranslation();
  const ask = useConfirm();
  const vm = useCheckIns();
  const pull = usePullToRefresh(vm.actions.reload);
  // By date, not by "today": after midnight a day half answered is still on screen, as yesterday.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [chosen, setChosen] = useState<string | null>(null);
  const [saving, setSaving] = useState<readonly string[]>([]);
  const state = useContentState({ loading: vm.loading, failed: vm.failed, hasContent: !vm.loading && !vm.failed });
  const { today, yesterday, week, entries } = vm.data;
  const day = chosen && chosen === yesterday.date ? yesterday : today;
  const forget = (date: string) => {
    setDrafts(({ [date]: _dropped, ...others }) => others);
    // A day with nothing unsaved needs no holding on to past midnight.
    if (date === today.date) setChosen((c) => (c === date ? null : c));
  };
  const edit = (draft: Draft) => {
    const saved = day.entry;
    const same = draft.note === (saved?.note ?? '') && CHECK_IN_QUESTIONS.every((q) => draft.answers[q] === saved?.answers[q]);
    if (same) return forget(day.date);
    setDrafts((all) => ({ ...all, [day.date]: draft }));
    setChosen(day.date);
  };
  const save = async (draft: Draft) => {
    const { date } = day;
    setSaving((dates) => [...dates, date]);
    if (await vm.actions.answer(date, draft.answers, draft.note)) forget(date);
    setSaving((dates) => dates.filter((d) => d !== date));
  };
  const [y, m] = vm.month.split('-').map(Number);
  const monthName = y && m ? new Date(y, m - 1, 1).toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' }) : vm.month;
  const dayName = (iso: string) => {
    const [yy, mm, dd] = iso.split('-').map(Number);
    return yy && mm && dd ? new Date(yy, mm - 1, dd).toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' }) : iso;
  };
  const said = (entry: CheckIn) =>
    CHECK_IN_QUESTIONS.flatMap((q) => {
      const answer = entry.answers[q];
      return answer ? [t('goose.checkIns.answered', { question: t(checkInNameKey(q)), answer: t(checkInAnswerKey(q, answer)) })] : [];
    }).join(', ');

  if (!vm.linked) {
    return (
      <ScreenScroll pull={pull}>
        <NotLinked />
      </ScreenScroll>
    );
  }
  return (
    <ScreenScroll pull={pull} gap={Spacing.xl}>
      <InkText tone="secondary">{t('goose.checkIns.lead')}</InkText>
      {state === 'loading' ? <InkSpinner label={t('goose.checkIns.loading')} /> : null}
      {isUnavailable(state) ? <ContentUnavailable state={state} reason={vm.error} onRetry={vm.actions.reload} /> : null}
      {state === 'ready' ? (
        <>
          <ListSection title={t('goose.checkIns.howAreYou')}>
            <InkSegmented<'today' | 'yesterday'>
              label={t('goose.checkIns.whichDay')}
              value={day === today ? 'today' : 'yesterday'}
              options={[
                { value: 'today', label: t('goose.checkIns.today') },
                { value: 'yesterday', label: t('goose.checkIns.yesterday') },
              ]}
              onChange={(which) => setChosen(which === 'yesterday' ? yesterday.date : drafts[today.date] ? today.date : null)}
            />
            <DayCard
              day={day}
              plan={vm.data.plan}
              draft={drafts[day.date]}
              saving={saving.includes(day.date)}
              onDraft={edit}
              onSave={(draft) => void save(draft)}
            />
          </ListSection>

          {week.length > 0 ? (
            <ListSection title={t('goose.checkIns.week')}>
              <InsetGroup>
                {week.map((trend, i) => (
                  <SentenceRow
                    key={trend.question}
                    first={i === 0}
                    text={t('goose.checkIns.trend', { question: t(checkInNameKey(trend.question)), answer: t(checkInAnswerKey(trend.question, nearestAnswer(trend.average))) })}
                    detail={t('goose.checkIns.trendDays', { count: trend.days })}
                  />
                ))}
              </InsetGroup>
              <InkText size="sm" tone="tertiary">
                {t('goose.checkIns.notAdvice')}
              </InkText>
            </ListSection>
          ) : null}

          <Asking vm={vm} />

          <ListSection title={t('goose.checkIns.history')}>
            <View style={styles.month}>
              <RoundButton icon="chevron-left" label={t('goose.checkIns.previous')} onPress={() => vm.actions.step(-1)} />
              <InkText size="lg" weight="semibold" style={styles.monthName}>
                {monthName}
              </InkText>
              <RoundButton icon="chevron-right" label={t('goose.checkIns.next')} onPress={() => vm.actions.step(1)} />
            </View>
            {vm.monthState === 'loading' ? <InkSpinner label={t('goose.checkIns.loading')} /> : null}
            {vm.monthState === 'failed' ? (
              <>
                <InkNotice>{t('goose.checkIns.monthFailed')}</InkNotice>
                <InkButton onPress={() => void vm.actions.reload()}>{t('goose.errors.tryAgain')}</InkButton>
              </>
            ) : null}
            {vm.monthState === 'ready' && entries.length === 0 ? <InkText tone="secondary">{t('goose.checkIns.empty')}</InkText> : null}
            {vm.monthState === 'ready' && entries.length > 0 ? (
              <InsetGroup>
                {entries.map((entry, i) => (
                  <SentenceRow
                    key={entry.id}
                    first={i === 0}
                    text={dayName(entry.askedOn)}
                    detail={[said(entry), entry.note].filter(Boolean).join('. ')}
                    detailLines={6}
                    trailing={<RoundButton icon="trash" label={t('goose.checkIns.deleteDay', { day: dayName(entry.askedOn) })} onPress={async () => (await vm.actions.remove(entry, ask)) && forget(entry.askedOn)} />}
                  />
                ))}
              </InsetGroup>
            ) : null}
            <DangerQuietButton icon="trash" onPress={async () => (await vm.actions.removeAll(ask)) && setDrafts({})}>
              {t('goose.checkIns.deleteAll')}
            </DangerQuietButton>
          </ListSection>
        </>
      ) : null}
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  questions: { gap: Spacing.lg },
  question: { gap: Spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  month: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  monthName: { flex: 1, textAlign: 'center' },
});
