// Removing somebody the Pond will not let go of puts them back and says why, in words of its own.

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import '@/services/i18n';
import { useProfiles, type UseProfiles } from '../use-profiles';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('../use-live', () => ({
  useLive: (read: () => Promise<unknown>) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      void read();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
  },
}));
jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: { listProfiles: jest.fn(), createProfile: jest.fn(), deleteProfile: jest.fn() },
}));

const pond = jest.mocked(api);
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const JERRY = { id: 'jerry', display_name: 'Jerry', avatar_emoji: '' };
const conflict = () => new ApiError('x → 409', 409, null);

let vm: UseProfiles;
let tree: ReactTestRenderer;
function Probe() {
  const latest = useProfiles();
  React.useEffect(() => {
    vm = latest;
  });
  return null;
}

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  pond.listProfiles.mockResolvedValue([JERRY]);
  await act(async () => {
    tree = create(<Probe />);
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.restoreAllMocks();
});

it('says the owner has to hand over first, and keeps them listed', async () => {
  pond.deleteProfile.mockRejectedValue(conflict());
  await act(async () => vm.actions.remove('jerry'));
  expect(vm.data.profiles).toEqual([JERRY]);
  expect(vm.error).toBe("This person is your Pond's owner. Make someone else the owner first.");
});

it('still says a name is taken when adding one twice', async () => {
  pond.createProfile.mockRejectedValue(conflict());
  await act(async () => void (await vm.actions.add('Jerry')));
  expect(vm.error).toBe('A profile with that name already exists.');
});

it('says the list is unknown after a first read that failed, until one works', async () => {
  await act(async () => tree.unmount());
  pond.listProfiles.mockRejectedValue(new TypeError('Network request failed'));
  await act(async () => {
    tree = create(<Probe />);
  });
  expect(vm).toMatchObject({ failed: true, loading: false, error: null });
  pond.listProfiles.mockResolvedValue([]);
  await act(async () => vm.actions.refresh());
  expect(vm.failed).toBe(false);
  // Once read, a refresh that fails does not make it unknown again.
  pond.listProfiles.mockRejectedValue(new TypeError('Network request failed'));
  await act(async () => vm.actions.refresh());
  expect(vm.failed).toBe(false);
});
