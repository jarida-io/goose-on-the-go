// Health check-ins: when the member asked to be asked, and what they answered
// (pond docs/architecture/my-goose-hub.md, part 1c). A question this app has no words for is
// dropped, and so is an answer outside 1 to 5.

import { list, oneOf, record, text, textOrNull, time } from './me-read';

export const CHECK_IN_QUESTIONS = ['sleep', 'energy', 'mood', 'pain'] as const;
export type CheckInQuestion = (typeof CHECK_IN_QUESTIONS)[number];

export const CHECK_IN_ANSWERS = [1, 2, 3, 4, 5] as const;
export type CheckInAnswer = (typeof CHECK_IN_ANSWERS)[number];

export type CheckInAnswers = Partial<Record<CheckInQuestion, CheckInAnswer>>;

export const CHECK_IN_EVERY = ['day', 'weekday', 'week'] as const;
export type CheckInEvery = (typeof CHECK_IN_EVERY)[number];

export const MAX_CHECK_IN_NOTE = 500;

export interface CheckInPlan {
  on: boolean;
  every: CheckInEvery;
  /** `HH:MM`, where the Pond is. */
  at: string;
  /** 1 is Monday; only for `week`. */
  days: number[];
  questions: CheckInQuestion[];
  nextAt: string | null;
}

export interface CheckIn {
  id: string;
  /** `YYYY-MM-DD`, where the Pond is. */
  askedOn: string;
  /** A question left out was skipped. */
  answers: CheckInAnswers;
  note: string | null;
}

export interface CheckInDay {
  date: string;
  entry: CheckIn | null;
}

export interface CheckInTrend {
  question: CheckInQuestion;
  average: number;
  /** On how many days it was answered. */
  days: number;
}

export interface CheckIns {
  plan: CheckInPlan;
  today: CheckInDay;
  yesterday: CheckInDay;
  week: CheckInTrend[];
  month: string;
  entries: CheckIn[];
}

export const NO_PLAN: CheckInPlan = { on: false, every: 'day', at: '20:00', days: [], questions: [...CHECK_IN_QUESTIONS], nextAt: null };

const NO_DAY: CheckInDay = { date: '', entry: null };

export const NO_CHECK_INS: CheckIns = { plan: NO_PLAN, today: NO_DAY, yesterday: NO_DAY, week: [], month: '', entries: [] };

function day(raw: unknown): string {
  const s = text(raw);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function readAnswers(raw: unknown): CheckInAnswers {
  const r = record(raw);
  const answers: CheckInAnswers = {};
  for (const question of CHECK_IN_QUESTIONS) {
    const answer = CHECK_IN_ANSWERS.find((a) => a === r?.[question]);
    if (answer) answers[question] = answer;
  }
  return answers;
}

export function readCheckIn(raw: unknown): CheckIn | null {
  const r = record(raw);
  const id = text(r?.id);
  const askedOn = day(r?.asked_on);
  if (!id || !askedOn) return null;
  return { id, askedOn, answers: readAnswers(r?.answers), note: textOrNull(r?.note) };
}

export function readCheckInPlan(raw: unknown): CheckInPlan | null {
  const r = record(raw);
  const at = text(r?.at);
  if (!r || !/^\d{2}:\d{2}$/.test(at)) return null;
  const asked = list(r.questions);
  return {
    on: r.on === true,
    every: oneOf(r.every, CHECK_IN_EVERY, 'day'),
    at,
    days: list(r.days).filter((d): d is number => typeof d === 'number' && d >= 1 && d <= 7),
    questions: CHECK_IN_QUESTIONS.filter((q) => asked.includes(q)),
    nextAt: time(r.next_at),
  };
}

function readDay(raw: unknown): CheckInDay {
  const r = record(raw);
  return { date: day(r?.date), entry: readCheckIn(r?.entry) };
}

function readTrend(raw: unknown): CheckInTrend[] {
  const r = record(raw);
  const question = CHECK_IN_QUESTIONS.find((q) => q === r?.question);
  const average = r?.average;
  if (!question || typeof average !== 'number' || !Number.isFinite(average)) return [];
  return [{ question, average, days: list(r?.days).length }];
}

/** Null for an answer that is not check-ins at all. */
export function readCheckIns(raw: unknown): CheckIns | null {
  const r = record(raw);
  const plan = readCheckInPlan(r?.plan);
  const today = readDay(r?.today);
  if (!r || !plan || !today.date) return null;
  return {
    plan,
    today,
    yesterday: readDay(r.yesterday),
    week: list(r.week).flatMap(readTrend),
    month: text(r.month),
    entries: list(r.entries).flatMap((e) => readCheckIn(e) ?? []),
  };
}

/** The questions to show for a day: the plan's, and any other answered in one of `given`. */
export function questionsFor(plan: CheckInPlan, ...given: (CheckInAnswers | undefined)[]): CheckInQuestion[] {
  return CHECK_IN_QUESTIONS.filter((q) => plan.questions.includes(q) || given.some((answers) => answers?.[q] !== undefined));
}

/** The words for an answer. Pain runs from none to severe, the others from very bad to very good. */
export function checkInAnswerKey(question: CheckInQuestion, answer: CheckInAnswer) {
  if (question === 'pain') {
    switch (answer) {
      case 1:
        return 'goose.checkIns.pain.none';
      case 2:
        return 'goose.checkIns.pain.little';
      case 3:
        return 'goose.checkIns.pain.some';
      case 4:
        return 'goose.checkIns.pain.much';
      case 5:
        return 'goose.checkIns.pain.severe';
    }
  }
  switch (answer) {
    case 1:
      return 'goose.checkIns.answer.veryBad';
    case 2:
      return 'goose.checkIns.answer.bad';
    case 3:
      return 'goose.checkIns.answer.ok';
    case 4:
      return 'goose.checkIns.answer.good';
    case 5:
      return 'goose.checkIns.answer.veryGood';
  }
}

export function checkInQuestionKey(question: CheckInQuestion) {
  switch (question) {
    case 'sleep':
      return 'goose.checkIns.question.sleep';
    case 'energy':
      return 'goose.checkIns.question.energy';
    case 'mood':
      return 'goose.checkIns.question.mood';
    case 'pain':
      return 'goose.checkIns.question.pain';
  }
}

export function checkInNameKey(question: CheckInQuestion) {
  switch (question) {
    case 'sleep':
      return 'goose.checkIns.name.sleep';
    case 'energy':
      return 'goose.checkIns.name.energy';
    case 'mood':
      return 'goose.checkIns.name.mood';
    case 'pain':
      return 'goose.checkIns.name.pain';
  }
}

/** The answer an average is nearest to, so a week reads in the words the member tapped. */
export function nearestAnswer(average: number): CheckInAnswer {
  return CHECK_IN_ANSWERS.find((a) => a === Math.round(average)) ?? (average < 1 ? 1 : 5);
}
