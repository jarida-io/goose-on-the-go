import { checkInAnswerKey, nearestAnswer, questionsFor, readCheckIn, readCheckIns, type CheckInPlan } from '@/models/check-ins';

const plan = { on: true, every: 'week', at: '20:30', days: [1, 4, 9], questions: ['mood', 'sleep', 'weight'], next_at: '2026-12-24T17:30:00Z' };
const entry = { id: 'c1', asked_on: '2026-12-23', answers: { sleep: 4, mood: 9, weight: 2 }, note: ' slept late ' };

describe('reading check-ins', () => {
  it('keeps what this app has words for and drops the rest', () => {
    const read = readCheckIns({
      plan,
      today: { date: '2026-12-23', entry },
      yesterday: { date: '2026-12-22', entry: null },
      week: [{ question: 'sleep', average: 3.5, days: [['2026-12-22', 3], ['2026-12-23', 4]] }, { question: 'weight', average: 2, days: [] }],
      month: '2026-12',
      entries: [entry, { id: 'c2' }],
    });
    expect(read?.plan).toEqual({ on: true, every: 'week', at: '20:30', days: [1, 4], questions: ['sleep', 'mood'], nextAt: '2026-12-24T17:30:00Z' });
    expect(read?.today.entry).toEqual({ id: 'c1', askedOn: '2026-12-23', answers: { sleep: 4 }, note: 'slept late' });
    expect(read?.yesterday).toEqual({ date: '2026-12-22', entry: null });
    expect(read?.week).toEqual([{ question: 'sleep', average: 3.5, days: 2 }]);
    expect(read?.entries.map((e) => e.id)).toEqual(['c1']);
  });

  it('is nothing at all without a plan or a day', () => {
    expect(readCheckIns({ plan, today: { date: 'soon' } })).toBeNull();
    expect(readCheckIns({ today: { date: '2026-12-23' } })).toBeNull();
    expect(readCheckIn({ ...entry, asked_on: '23/12/2026' })).toBeNull();
  });

  it('still shows a question that was answered and is no longer asked', () => {
    const asked = { questions: ['mood'] } as unknown as CheckInPlan;
    expect(questionsFor(asked, readCheckIn(entry)?.answers)).toEqual(['sleep', 'mood']);
    expect(questionsFor(asked, undefined)).toEqual(['mood']);
  });

  it('words an average as the answer nearest to it, and pain in its own words', () => {
    expect([1, 1.4, 2.5, 4.6, 5].map(nearestAnswer)).toEqual([1, 1, 3, 5, 5]);
    expect(checkInAnswerKey('pain', 1)).toBe('goose.checkIns.pain.none');
    expect(checkInAnswerKey('sleep', 1)).toBe('goose.checkIns.answer.veryBad');
  });
});
