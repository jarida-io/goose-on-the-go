/**
 * Dashboards asking to be linked: whose each request is, that one arriving while Devices is open
 * appears, and what this phone says once it is answered.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import type { DeviceLinkRequest } from '@/models/device-link';
import { ApiError, api } from '@/services/api-client';
import i18n from '@/services/i18n';
import { currentSnackbar, resetSnackbar } from '@/services/snackbar';
import { DEVICE_LINKS_MS, useDeviceLinks, type UseDeviceLinks } from '@/view-models/use-device-links';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
// In front from mount to unmount, so the real poll runs.
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(effect, [effect]);
  },
}));
// `profileId` here is the pairing's own id, never a member's: comparing with it would call every request somebody else's.
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, profileId: 'pairing-1' }) }));
jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return {
    ...actual,
    api: {
      deviceLinks: jest.fn(),
      deviceSelf: jest.fn(),
      listProfiles: jest.fn(),
      approveDeviceLink: jest.fn(),
      declineDeviceLink: jest.fn(),
    },
  };
});

const pond = jest.mocked(api);

const asking = (id: string, profileId: string): DeviceLinkRequest => ({
  id,
  deviceId: `dash-${id}`,
  deviceName: 'Kitchen dashboard',
  profileId,
  createdAt: null,
  expiresAt: null,
});

let tree: ReactTestRenderer;
async function mount(): Promise<{ readonly vm: UseDeviceLinks }> {
  let latest!: UseDeviceLinks;
  const Probe = () => {
    latest = useDeviceLinks();
    return null;
  };
  await act(async () => {
    tree = create(<Probe />);
  });
  await act(async () => jest.advanceTimersByTimeAsync(0));
  return {
    get vm() {
      return latest;
    },
  };
}

const nextPoll = () => act(async () => jest.advanceTimersByTimeAsync(DEVICE_LINKS_MS));

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  resetSnackbar();
  pond.deviceLinks.mockResolvedValue([]);
  pond.deviceSelf.mockResolvedValue({ device_id: 'phone', profile: { id: 'akinyi', display_name: 'Akinyi' } });
  pond.listProfiles.mockResolvedValue([
    { id: 'akinyi', display_name: 'Akinyi', avatar_emoji: '' },
    { id: 'baraka', display_name: 'Baraka', avatar_emoji: '' },
  ]);
  pond.approveDeviceLink.mockResolvedValue(undefined);
  pond.declineDeviceLink.mockResolvedValue(undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('whose a request is', () => {
  it('knows its own member from the Pond, and names anybody else', async () => {
    pond.deviceLinks.mockResolvedValue([asking('r1', 'akinyi'), asking('r2', 'baraka')]);
    const page = await mount();
    expect(page.vm.requests).toMatchObject([
      { id: 'r1', mine: true, memberName: null },
      { id: 'r2', mine: false, memberName: 'Baraka' },
    ]);
  });

  it('keeps the name when a later read of the profiles fails', async () => {
    pond.deviceLinks.mockResolvedValue([asking('r2', 'baraka')]);
    const page = await mount();
    pond.listProfiles.mockRejectedValue(new ApiError('busy', 503, null));
    await nextPoll();
    expect(pond.listProfiles).toHaveBeenCalledTimes(2);
    expect(page.vm.requests).toMatchObject([{ id: 'r2', memberName: 'Baraka' }]);
  });

  it('asks about nobody while nothing waits', async () => {
    await mount();
    expect(pond.deviceSelf).not.toHaveBeenCalled();
    expect(pond.listProfiles).not.toHaveBeenCalled();
  });
});

describe('while the screen is open', () => {
  it('shows a request that arrives', async () => {
    const page = await mount();
    expect(page.vm.requests).toEqual([]);
    pond.deviceLinks.mockResolvedValue([asking('r1', 'akinyi')]);
    await nextPoll();
    expect(page.vm.requests).toMatchObject([{ id: 'r1', mine: true }]);
  });

  it('keeps quiet about a failed poll, and reports a failed refresh', async () => {
    const page = await mount();
    pond.deviceLinks.mockRejectedValue(new ApiError('broken', 500, null));
    await nextPoll();
    expect(page.vm.error).toBeNull();
    await act(async () => page.vm.refresh());
    expect(page.vm.error).toBe(i18n.t('errors.busy'));
  });

  it('reports a refresh the Pond never answered, though polls went out meanwhile', async () => {
    const page = await mount();
    pond.deviceLinks.mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new ApiError('slow', 500, null)), 3 * DEVICE_LINKS_MS)),
    );
    await act(async () => void page.vm.refresh());
    for (let i = 0; i < 12; i++) await nextPoll();
    expect(page.vm.error).toBe(i18n.t('errors.busy'));
  });

  it('stops asking a Pond with no such route, until a refresh', async () => {
    pond.deviceLinks.mockRejectedValue(new ApiError('none', 404, null));
    const page = await mount();
    await nextPoll();
    expect(pond.deviceLinks).toHaveBeenCalledTimes(1);
    expect(page.vm.error).toBeNull();
    pond.deviceLinks.mockResolvedValue([asking('r1', 'akinyi')]);
    await act(async () => page.vm.refresh());
    expect(page.vm.requests).toHaveLength(1);
  });

  it('does not bring an answered request back from a poll that began before the answer', async () => {
    pond.deviceLinks.mockResolvedValue([asking('r1', 'akinyi')]);
    const page = await mount();
    let landLate!: (open: DeviceLinkRequest[]) => void;
    pond.deviceLinks.mockReturnValueOnce(new Promise((resolve) => (landLate = resolve)));
    await nextPoll();
    pond.deviceLinks.mockResolvedValue([]);
    await act(async () => page.vm.approve(page.vm.requests[0]!));
    expect(page.vm.requests).toEqual([]);
    await act(async () => landLate([asking('r1', 'akinyi')]));
    expect(page.vm.requests).toEqual([]);
  });
});

describe('answering', () => {
  it.each([
    ['akinyi', 'The dashboard is yours now', 'Declined'],
    ['baraka', "The dashboard is Baraka's now", "Declined. The dashboard did not become Baraka's"],
  ])('says what happened to a request for %s', async (profileId, approved, declined) => {
    pond.deviceLinks.mockResolvedValue([asking('r1', profileId)]);
    const page = await mount();
    await act(async () => page.vm.approve(page.vm.requests[0]!));
    expect(pond.approveDeviceLink.mock.calls).toEqual([['r1']]);
    expect(currentSnackbar()?.message).toBe(approved);
    await act(async () => page.vm.decline(page.vm.requests[0]!));
    expect(pond.declineDeviceLink.mock.calls).toEqual([['r1']]);
    expect(currentSnackbar()?.message).toBe(declined);
  });

  it.each([
    ['answered elsewhere', new ApiError('gone', 404, null, 'no_such_request'), 'That request was already answered, or it ran out'],
    ['for a dashboard already somebody’s', new ApiError('conflict', 409, null, 'already_linked'), 'That dashboard already belongs to someone'],
  ])('says so plainly when the request was %s', async (_how, refused, said) => {
    pond.deviceLinks.mockResolvedValue([asking('r1', 'baraka')]);
    const page = await mount();
    pond.approveDeviceLink.mockRejectedValue(refused);
    await act(async () => page.vm.approve(page.vm.requests[0]!));
    expect(currentSnackbar()).toMatchObject({ message: said, tone: 'neutral' });
  });
});
