/**
 * The feedback wrappers: a vote on one saved answer, and the member's own counts, read and erased.
 * A live Pond is still the real test.
 */

import { PondApiClient } from '@/services/api-client';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));

const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const seen: { url: string; method?: string; body?: unknown }[] = [];

function pondAnswers(body: string, status = 200) {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: async (url: string, init?: { method?: string; body?: string }) => {
      seen.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined });
      return { ok: status < 300, status, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
    },
  });
}

const client = () => new PondApiClient('https://pond.test:4000');

beforeEach(() => {
  seen.length = 0;
});
afterEach(() => {
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
  else delete (globalThis as { fetch?: unknown }).fetch;
});

it.each([true, false, null])('puts a vote of %s on the message, null written out', async (liked) => {
  pondAnswers('', 204);
  await client().setMessageFeedback('s/1', 'm 2', liked);
  expect(seen).toEqual([{ url: 'https://pond.test:4000/api/v1/sessions/s%2F1/messages/m%202/feedback', method: 'PUT', body: { liked } }]);
});

it('reads the counts, and never takes a missing one for none', async () => {
  pondAnswers('{"votes":3,"tool_outcomes":12}');
  expect(await client().answerFeedback()).toEqual({ votes: 3, toolOutcomes: 12 });
  pondAnswers('{"votes":3}');
  await expect(client().answerFeedback()).rejects.toThrow();
});

it('erases them, whether or not the Pond says what went', async () => {
  pondAnswers('{"votes":3,"tool_outcomes":12}');
  expect(await client().deleteAnswerFeedback()).toEqual({ votes: 3, toolOutcomes: 12 });
  pondAnswers('', 204);
  expect(await client().deleteAnswerFeedback()).toBeNull();
  expect(seen.map((s) => [s.method, s.url])).toEqual(Array(2).fill(['DELETE', 'https://pond.test:4000/api/v1/me/feedback']));
});
