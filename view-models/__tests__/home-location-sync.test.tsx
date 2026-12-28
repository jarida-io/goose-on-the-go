// This phone's location for the home, sent only from a phone the Pond would take it from.

import React from 'react';
import { act, create } from 'react-test-renderer';

import { setCaller } from '@/view-models/use-caller';
import { useHomeLocationSync } from '@/view-models/use-home-location-sync';

jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ connectionState: 'local', isScreenReal: () => true }) }));
const mockShow = jest.fn();
jest.mock('@/services/snackbar', () => ({ showSnackbar: (s: unknown) => mockShow(s) }));
const mockSend = jest.fn(async () => ({ applied: true, name: 'Naivasha' }));
jest.mock('@/services/home-location', () => ({ sendHomeLocationOnce: () => mockSend() }));
const mockSelf = jest.fn();
jest.mock('@/services/api-client', () => ({ api: { deviceSelf: () => mockSelf() } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const refresh = jest.fn();
const guess = { settings: { weather_location_source: '' }, actions: { refresh } } as never;

async function sends(): Promise<number> {
  const Probe = () => {
    useHomeLocationSync(guess);
    return null;
  };
  await act(async () => {
    create(<Probe />);
  });
  return mockSend.mock.calls.length;
}

beforeEach(() => {
  jest.clearAllMocks();
  act(() => setCaller(undefined));
});

it.each([
  ['a guest', { profile: { id: 'sam' }, role: 'guest' }, 0],
  ['a phone linked to nobody in a home of several', { profile: null, role: null }, 0],
  ['a member', { profile: { id: 'liz' }, role: 'member' }, 1],
  ['a phone on a Pond that does not say', { profile: null }, 1],
])('waits to know who the phone is, then answers for %s', async (_who, self, times) => {
  mockSelf.mockResolvedValue(self);
  expect(await sends()).toBe(times);
  expect(mockSelf).toHaveBeenCalledTimes(1);
});

it('says where the Pond now is and reads its settings again', async () => {
  act(() => setCaller({ memberId: 'liz', role: 'member' }));
  expect(await sends()).toBe(1);
  expect(mockSelf).not.toHaveBeenCalled();
  expect(mockShow).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});
