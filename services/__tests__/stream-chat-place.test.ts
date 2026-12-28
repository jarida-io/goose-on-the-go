/** `streamChat` sends the phone's place with a turn only when the place source gives one. */

import { PondApiClient } from '@/services/api-client';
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
