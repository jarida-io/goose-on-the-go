// The id a message carries to the Pond: a version 4 UUID, made from the platform's secure bytes.

import { randomUuid } from '@/services/secure-random';

const mockBytes = jest.fn<Uint8Array, [number]>();
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => mockBytes(n) }));

it.each([
  [0x00, '00000000-0000-4000-8000-000000000000'],
  [0xff, 'ffffffff-ffff-4fff-bfff-ffffffffffff'],
])('sets the version and variant whatever the bytes are (%i)', (byte, uuid) => {
  mockBytes.mockReturnValue(new Uint8Array(16).fill(byte));
  expect(randomUuid()).toBe(uuid);
});
