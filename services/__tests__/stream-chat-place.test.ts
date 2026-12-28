/** `streamChat` sends the phone's place with a turn only when the place source gives one. */

import { HeldBackError, PondApiClient } from '@/services/api-client';
import type { TurnPlace } from '@/services/types';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));

const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
let bodies: unknown[] = [];

beforeEach(() => {
  bodies = [];
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: async (_url: string, init?: { body?: string }) => {
      bodies.push(JSON.parse(init?.body ?? '{}'));
      return { ok: true, status: 200, headers: { get: () => null }, body: null, text: async () => '' };
    },
  });
});

afterEach(() => {
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
  else delete (globalThis as { fetch?: unknown }).fetch;
});

async function send(place: TurnPlace | undefined) {
  const client = new PondApiClient('https://pond.test:4000');
  client.setToken('t');
  client.setTurnPlace(async () => place);
  await client.streamChat({ message: 'where am I' }, () => undefined).catch(() => undefined);
}

it('adds the place while it is shared, and nothing otherwise', async () => {
  const at = { lat: -1.26, lon: 36.8 };
  await send({ name: 'Westlands, Nairobi', at });
  await send({ at });
  await send(undefined);
  expect(bodies).toEqual([
    { message: 'where am I', device_place: 'Westlands, Nairobi', device_place_at: at },
    { message: 'where am I', device_place_at: at },
    { message: 'where am I' },
  ]);
});

describe('whether it may still go', () => {
  it('is asked once the place is in, and nothing is sent when it may not', async () => {
    const client = new PondApiClient('https://pond.test:4000');
    let give!: () => void;
    client.setTurnPlace(() => new Promise((resolve) => { give = () => resolve(undefined); }));
    const mayGo = jest.fn(() => false);
    const sending = client.streamChat({ message: 'where am I' }, () => undefined, undefined, mayGo);
    await Promise.resolve();
    expect(mayGo).not.toHaveBeenCalled();
    give();
    await expect(sending).rejects.toBeInstanceOf(HeldBackError);
    expect(bodies).toEqual([]);
  });

  it('is said to be held back, not stalled, when the app slept past the limit on an answer', async () => {
    jest.useFakeTimers();
    const client = new PondApiClient('https://pond.test:4000');
    const mayGo = () => {
      jest.advanceTimersByTime(3_600_000);
      return false;
    };
    await expect(client.streamChat({ message: 'where am I' }, () => undefined, undefined, mayGo)).rejects.toBeInstanceOf(HeldBackError);
    jest.useRealTimers();
  });

  it('is asked again before a second attempt with a new token', async () => {
    const urls: string[] = [];
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async (url: string) => {
        urls.push(new URL(url).pathname);
        const refresh = url.endsWith('/refresh');
        return { ok: refresh, status: refresh ? 200 : 401, headers: { get: () => null }, body: null, text: async () => '', json: async () => ({ accepted: true, session_token: 'b', refresh_token: 'c' }) };
      },
    });
    const client = new PondApiClient('https://pond.test:4000');
    client.setToken('a');
    client.setRefreshToken('r');
    const mayGo = jest.fn().mockReturnValueOnce(true).mockReturnValue(false);
    await expect(client.streamChat({ message: 'where am I' }, () => undefined, undefined, mayGo)).rejects.toBeInstanceOf(HeldBackError);
    expect(urls).toEqual(['/api/v1/chat/stream', '/api/v1/handshake/refresh']);
  });
});
