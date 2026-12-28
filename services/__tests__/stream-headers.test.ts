/** The wait for a stream's headers has a limit, and the stream after them does not. */

import { PondApiClient } from '@/services/api-client';
import { StreamStalledError } from '@/services/sse';
import type { ChatStreamRequest } from '@/services/types';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));

const MINUTE = 60_000;
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
let signals: (AbortSignal | undefined)[] = [];

/** A Pond that sends headers after `answerMs`, or never. */
function pond(answerMs?: number) {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: (_url: string, init: { signal?: AbortSignal }) =>
      new Promise((resolve, reject) => {
        signals.push(init.signal);
        init.signal?.addEventListener('abort', () => reject(new Error('The operation was aborted.')));
        if (answerMs !== undefined) {
          setTimeout(() => resolve({ ok: true, status: 200, headers: { get: () => null }, body: null, text: async () => '' }), answerMs);
        }
      }),
  });
}

/** How a request ended, or null while it has not. */
function watch(request: Promise<unknown>) {
  const seen: { end: 'answered' | 'stalled' | 'failed' | null } = { end: null };
  request.then(
    () => (seen.end = 'answered'),
    (e) => (seen.end = e instanceof StreamStalledError ? 'stalled' : 'failed'),
  );
  return seen;
}

const client = () => new PondApiClient('https://pond.test:4000');
const chat = (extra: Partial<ChatStreamRequest> = {}) => client().streamChat({ message: 'hello', ...extra }, () => undefined);

beforeEach(() => {
  signals = [];
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
  else delete (globalThis as { fetch?: unknown }).fetch;
});

it.each([
  ['device events', () => client().streamDeviceEvents(() => undefined)],
  ['a reattached turn', () => client().reattachRun('r1', 0, 'e1', () => undefined)],
  ['a chat turn', () => chat()],
])('gives up on %s once a minute passes with no headers, having asked once', async (_name, open) => {
  pond();
  const seen = watch(open());
  await jest.advanceTimersByTimeAsync(MINUTE - 1);
  expect(seen.end).toBeNull();
  await jest.advanceTimersByTimeAsync(1_000);
  expect(seen.end).toBe('stalled');
  expect(signals).toHaveLength(1);
});

it('waits for a voice note the Pond takes minutes to transcribe', async () => {
  pond(9 * MINUTE);
  const seen = watch(chat({ audio: [{ data: 'AAAA', mime_type: 'audio/wav' }] }));
  await jest.advanceTimersByTimeAsync(9 * MINUTE);
  expect(seen.end).toBe('answered');
});

it('allows for the upload of a large turn over a slow link', async () => {
  const data = 'A'.repeat(10 * 1024 * 1024);
  pond(18 * MINUTE);
  const seen = watch(chat({ images: [{ data, mime_type: 'image/jpeg' }] }));
  await jest.advanceTimersByTimeAsync(18 * MINUTE);
  expect(seen.end).toBe('answered');
});

it('lifts the limit once headers are in, and still lets the caller end the stream', async () => {
  pond(10);
  const caller = new AbortController();
  const opened = client().open('/api/v1/devices/events', { signal: caller.signal });
  await jest.advanceTimersByTimeAsync(10);
  await opened;
  await jest.advanceTimersByTimeAsync(60 * MINUTE);
  expect(signals[0]?.aborted).toBe(false);
  caller.abort();
  expect(signals[0]?.aborted).toBe(true);
});

it('reports a stream the caller ended as that, not as a stall', async () => {
  pond();
  const caller = new AbortController();
  const seen = watch(client().streamDeviceEvents(() => undefined, caller.signal));
  await jest.advanceTimersByTimeAsync(10);
  caller.abort();
  await jest.advanceTimersByTimeAsync(0);
  expect(seen.end).toBe('failed');
});
