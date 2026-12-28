// What the Pond says of a message by its id. Only its own "I never took it" may come back as null,
// because the phone sends the message again on the strength of that.

import { ApiError, PondApiClient, alreadySent } from '@/services/api-client';

jest.mock('@/services/pond-trust', () => ({
  ...jest.requireActual('@/services/pond-trust'),
  assertPondTrust: jest.fn().mockResolvedValue(undefined),
}));

const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const answers = (status: number, body: unknown) => {
  const fetch = jest.fn(async (..._args: unknown[]) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  // Set by descriptor: reading Expo's lazy `fetch` would start its native bridge.
  Object.defineProperty(globalThis, 'fetch', { value: fetch, configurable: true, writable: true });
  return fetch;
};
afterEach(() => {
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
});

const RECORD = { client_message_id: 'a', state: 'running', session_id: 's1', user_message_id: 'm1', run_id: 'r1', epoch: 'e1', batch_id: null };
const client = () => new PondApiClient('https://pond.test');

it('reads what became of a message, and stops one, by its id', async () => {
  const fetch = answers(200, RECORD);
  await expect(client().findSend('a')).resolves.toEqual(RECORD);
  await expect(client().stopSend('a')).resolves.toEqual(RECORD);
  expect(fetch.mock.calls.map(([url, init]) => [String(url), (init as { method?: string }).method ?? 'GET'])).toEqual([
    ['https://pond.test/api/v1/chat/sends/a', 'GET'],
    ['https://pond.test/api/v1/chat/sends/a', 'DELETE'],
  ]);
});

it('says a message was never taken only when the Pond says so in its own code', async () => {
  answers(404, { error: 'no such send', code: 'unknown_send' });
  await expect(client().findSend('a')).resolves.toBeNull();
  answers(404, { error: 'not_found' });
  await expect(client().findSend('a')).rejects.toMatchObject({ status: 404 });
});

it('tells a repeat from any other conflict', () => {
  const body = { error: 'already sent', code: 'already_sent', ...RECORD };
  expect(alreadySent(new ApiError('x', 409, null, null, body))).toMatchObject({ state: 'running', run_id: 'r1' });
  expect(alreadySent(new ApiError('x', 409, null, null, { error: 'busy' }))).toBeNull();
  expect(alreadySent(new TypeError('x'))).toBeNull();
});
