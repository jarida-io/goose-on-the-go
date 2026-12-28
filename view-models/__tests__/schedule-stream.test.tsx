/**
 * The run events behind the Schedules tab, which the Pond keeps for the people who live here: a
 * guest's phone does not ask for them, and one refused part way through does not ask again.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import type { Caller } from '@/models/caller';
import { ApiError, api } from '@/services/api-client';
import { setCaller } from '@/view-models/use-caller';
import { SCHEDULES_STREAM_RETRY_MAX_MS, SCHEDULES_STREAM_RETRY_MS, useSchedules, type UseSchedules } from '@/view-models/use-schedules';

jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: { listSchedules: jest.fn(), streamScheduleEvents: jest.fn(), deviceSelf: jest.fn() },
}));
jest.mock('@/providers/server-provider', () => {
  const server = { hydrated: true, isScreenReal: () => true };
  return { useServer: () => server };
});
jest.mock('@/view-models/use-pond-capability', () => ({ usePondCapability: () => true }));
// The poll is use-live.test.ts's business.
jest.mock('../use-live', () => ({ ...jest.requireActual('../use-live'), useLive: () => {} }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pond = jest.mocked(api);
const MEMBER: Caller = { memberId: 'liz', role: 'member' };
const GUEST: Caller = { memberId: 'liz', role: 'guest' };

let latest: UseSchedules;
let tree: ReactTestRenderer;
function Probe() {
  const value = useSchedules();
  React.useEffect(() => {
    latest = value;
  });
  return null;
}

const open = (caller: Caller | undefined) =>
  act(async () => {
    setCaller(caller);
    tree = create(<Probe />);
  });
const wait = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  pond.deviceSelf.mockRejectedValue(new TypeError('Network request failed'));
  pond.listSchedules.mockResolvedValue([]);
  // An open stream: it answers nothing until the phone lets go of it.
  pond.streamScheduleEvents.mockImplementation((_onEvent, _signal, onOpen) => {
    onOpen?.();
    return new Promise(() => {});
  });
});
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    setCaller(undefined);
  });
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it.each<[string, Caller]>([
  ['a guest’s phone', GUEST],
  ['a phone linked to nobody', { memberId: null, role: null }],
])('is not opened by %s, which has the poll', async (_who, caller) => {
  await open(caller);
  await wait(SCHEDULES_STREAM_RETRY_MAX_MS * 2);
  expect(pond.streamScheduleEvents).not.toHaveBeenCalled();
  expect(latest.data.live).toBe('poll');
});

it('is let go when the member becomes a guest, and opened when they are a member again', async () => {
  await open(MEMBER);
  expect(latest.data.live).toBe('stream');
  await act(async () => setCaller(GUEST));
  expect(pond.streamScheduleEvents.mock.calls[0][1]!.aborted).toBe(true);
  expect(latest.data.live).toBe('poll');
  await act(async () => setCaller(MEMBER));
  expect(pond.streamScheduleEvents).toHaveBeenCalledTimes(2);
  expect(latest.data.live).toBe('stream');
});

it('is not asked for again once the Pond refuses it to this phone, whose role is read again', async () => {
  pond.streamScheduleEvents.mockRejectedValue(new ApiError('x', 403, null, 'x', { who_can_grant: 'owner', owners: ['Jerry'] }));
  await open(MEMBER);
  await wait(SCHEDULES_STREAM_RETRY_MAX_MS * 2);
  expect(pond.streamScheduleEvents).toHaveBeenCalledTimes(1);
  expect(pond.deviceSelf).toHaveBeenCalledTimes(1);
  expect(latest.data.live).toBe('poll');
});

it('is opened again after any other failure', async () => {
  pond.streamScheduleEvents.mockRejectedValue(new TypeError('Network request failed'));
  await open(MEMBER);
  await wait(SCHEDULES_STREAM_RETRY_MS);
  expect(pond.streamScheduleEvents).toHaveBeenCalledTimes(2);
  expect(pond.deviceSelf).not.toHaveBeenCalled();
});
