/**
 * The notices list: a read notice is marked at once and comes back unread when the Pond refuses, a
 * read already on its way does not undo a mark, and a burst of arrivals is one read.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { readNotices } from '@/models/notice';
import { ApiError, api } from '@/services/api-client';
import { onDelivered } from '@/services/notification-delivery';
import { currentSnackbar, resetSnackbar } from '@/services/snackbar';
import { ARRIVAL_SETTLE_MS, useNotices, type UseNotices } from '@/view-models/use-notices';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/secure-random', () => ({ randomBytes: (n: number) => new Uint8Array(n).fill(7) }));
jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return { ...actual, api: { noticeHistory: jest.fn(), markNoticesRead: jest.fn() } };
});
jest.mock('@/services/notification-delivery', () => ({ onDelivered: jest.fn() }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, isScreenReal: () => true }) }));
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(effect, [effect]);
  },
}));
// The poll is `use-live.test.ts`'s business; here it is one read on mount.
jest.mock('../use-live', () => ({
  useLive: (read: () => Promise<unknown>) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      void read();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
  },
}));

const pond = jest.mocked(api);
let arrive: () => void = () => {};

const held = () =>
  readNotices({ notifications: ['n1', 'n2', 'n3'].map((id) => ({ id, category: 'info', title: id, body: '', read: id === 'n3' })) });

let vm!: UseNotices;
let tree!: ReactTestRenderer;

async function mount() {
  const Probe = () => {
    vm = useNotices();
    return null;
  };
  await act(async () => {
    tree = create(<Probe />);
  });
}

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  resetSnackbar();
  jest.resetAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  pond.noticeHistory.mockImplementation(async () => held());
  pond.markNoticesRead.mockResolvedValue(undefined);
  jest.mocked(onDelivered).mockImplementation((listener) => {
    arrive = listener as () => void;
    return () => {};
  });
});

afterEach(async () => {
  await act(async () => tree.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('marks only what was unread, at once', async () => {
  await mount();
  expect(vm.unread).toBe(2);
  await act(async () => vm.actions.markRead(vm.data));
  expect(pond.markNoticesRead).toHaveBeenCalledWith(['n1', 'n2']);
  expect(vm.unread).toBe(0);
  await act(async () => vm.actions.markRead(vm.data));
  expect(pond.markNoticesRead).toHaveBeenCalledTimes(1);
});

it('is unread again, with a word why, when the Pond refuses', async () => {
  pond.markNoticesRead.mockRejectedValue(new ApiError('POST → 500', 500, null));
  await mount();
  await act(async () => vm.actions.markRead([vm.data[0]]));
  expect(vm.unread).toBe(2);
  expect(currentSnackbar()).toMatchObject({ tone: 'danger' });
  await act(async () => vm.actions.reload());
  expect(vm.unread).toBe(2);
});

it('keeps a mark that a read already on its way does not know of', async () => {
  await mount();
  await act(async () => vm.actions.markRead([vm.data[0]]));
  await act(async () => vm.actions.reload());
  expect(vm.data[0].read).toBe(true);
});

it('reads once for a burst of arrivals', async () => {
  await mount();
  jest.useFakeTimers();
  await act(async () => {
    arrive();
    arrive();
    arrive();
    await jest.advanceTimersByTimeAsync(ARRIVAL_SETTLE_MS);
  });
  expect(pond.noticeHistory).toHaveBeenCalledTimes(2);
});

it('says a Pond from before the list was kept has none, rather than that the read failed for now', async () => {
  pond.noticeHistory.mockRejectedValue(new ApiError('GET → 404', 404, null));
  await mount();
  expect(vm.supported).toBe(false);
  pond.noticeHistory.mockResolvedValue(held());
  await act(async () => vm.actions.reload());
  expect(vm.supported).toBe(true);
  expect(vm.unread).toBe(2);
});
