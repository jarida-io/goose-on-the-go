/**
 * A switch the Pond refused: the switch goes back, the list is not drawn as failed, and the
 * refusal is said in the snackbar with Try again -- on Home as well as Devices, which share this.
 * A device this phone may not use is said as that, and a room refused its deletion keeps its devices.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import i18n from '@/services/i18n';
import { currentSnackbar, resetSnackbar } from '@/services/snackbar';
import type { Device } from '@/services/types';
import { setCaller } from '@/view-models/use-caller';
import { useDevices, type UseDevices } from '@/view-models/use-devices';

jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return {
    ...actual,
    api: {
      listDevices: jest.fn(),
      listRooms: jest.fn(),
      getDeviceState: jest.fn(),
      setDeviceState: jest.fn(),
      deleteDevice: jest.fn(),
      deleteRoom: jest.fn(),
      updateDevice: jest.fn(),
      matterStatus: jest.fn(),
    },
  };
});

// The event stream only opens while the screen is in front, and there is no navigator here.
jest.mock('../use-screen-active', () => ({ useScreenActive: () => false }));
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true }),
}));

jest.mock('../use-live', () => ({
  useLive: (read: () => Promise<unknown>, _delay: unknown, enabled = true) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      if (enabled) void read();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled]);
  },
}));

const pond = jest.mocked(api);

const LAMP: Device = { id: 'lamp', name: 'Lamp', is_online: true, capabilities: ['power'] } as Device;

const mounted: ReactTestRenderer[] = [];

async function mount(): Promise<{ readonly vm: UseDevices }> {
  let latest!: UseDevices;
  const Probe = () => {
    latest = useDevices();
    return null;
  };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<Probe />);
  });
  mounted.push(tree);
  return {
    get vm() {
      return latest;
    },
  };
}

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  jest.resetAllMocks();
  resetSnackbar();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  pond.listDevices.mockResolvedValue([LAMP]);
  pond.listRooms.mockResolvedValue([]);
  pond.getDeviceState.mockResolvedValue({ content: [{ type: 'text', text: '{"power":false}' }] } as never);
  pond.matterStatus.mockResolvedValue(null as never);
});

afterEach(async () => {
  for (const tree of mounted.splice(0)) await act(async () => tree.unmount());
  act(() => setCaller(undefined));
  jest.restoreAllMocks();
});

it('puts a refused switch back and says why in the snackbar, with Try again', async () => {
  pond.setDeviceState.mockRejectedValueOnce(new ApiError('POST', 404, null));
  const m = await mount();
  const before = m.vm.data.powerById.lamp;

  await act(async () => m.vm.actions.setState(LAMP, { power: true }));

  expect(m.vm.data.powerById.lamp).toBe(before);
  expect(m.vm.error).toBeNull();
  expect(currentSnackbar()).toMatchObject({ tone: 'danger', message: i18n.t('errors.deviceGone') });
  expect(currentSnackbar()?.action?.label).toBe(i18n.t('common.retry'));

  pond.setDeviceState.mockResolvedValueOnce(undefined as never);
  await act(async () => currentSnackbar()?.action?.onPress());
  expect(pond.setDeviceState).toHaveBeenCalledTimes(2);
  expect(pond.setDeviceState).toHaveBeenLastCalledWith('lamp', { power: true }, expect.any(String));
});

it('still says something when the shared reading has nothing to add', async () => {
  pond.setDeviceState.mockRejectedValue(new TypeError('Network request failed'));
  const m = await mount();

  await act(async () => m.vm.actions.setState(LAMP, { power: true }));

  expect(currentSnackbar()).toMatchObject({ tone: 'danger', message: i18n.t('errors.deviceNotSaved') });
});

describe('a command the Pond answered but did not carry out', () => {
  const notDone = { content: "'lamp' isn't in a room guests can use here.", success: false };
  const reads = (on: boolean) => ({ content: `power: ${on ? 'on' : 'off'}`, success: true });

  it('is said in the app’s words, with Try again, when the device did not do it', async () => {
    pond.getDeviceState.mockResolvedValue(reads(false));
    pond.setDeviceState.mockResolvedValue(notDone);
    const m = await mount();

    await act(async () => m.vm.actions.setState(LAMP, { power: true }));

    expect(m.vm.data.powerById.lamp).toBe(false);
    expect(currentSnackbar()).toMatchObject({ tone: 'danger', message: i18n.t('devices.notDone', { name: 'Lamp' }) });
    expect(currentSnackbar()?.action?.label).toBe(i18n.t('common.retry'));
  });

  it.each([
    ['guest', { memberId: 'liz', role: 'guest' as const }],
    ['phone linked to nobody', { memberId: null, role: null }],
  ])('tells a %s they have no access, with no Try again, when the state is refused too', async (_who, caller) => {
    pond.getDeviceState.mockResolvedValue(notDone);
    pond.setDeviceState.mockResolvedValue(notDone);
    act(() => setCaller(caller));
    const m = await mount();
    expect(m.vm.data.noAccess.has('lamp')).toBe(true);

    await act(async () => m.vm.actions.setState(LAMP, { power: true }));

    expect(currentSnackbar()).toMatchObject({ message: i18n.t('devices.noAccessTo', { name: 'Lamp' }) });
    expect(currentSnackbar()?.action).toBeUndefined();
  });

  it('leaves a device that only failed to answer a member unknown', async () => {
    pond.getDeviceState.mockResolvedValue(notDone);
    act(() => setCaller({ memberId: 'liz', role: 'member' }));
    const m = await mount();
    expect(m.vm.data.noAccess.size).toBe(0);
    expect(m.vm.data.powerById.lamp).toBeUndefined();
  });
});

const forRole = () => new ApiError('x', 403, null, null, { who_can_grant: 'owner', owners: ['Amina'] });

it('offers no Try again for a switch refused to the member’s role', async () => {
  pond.setDeviceState.mockRejectedValue(forRole());
  const m = await mount();
  await act(async () => m.vm.actions.setState(LAMP, { power: true }));
  expect(currentSnackbar()?.message).toBe(i18n.t('errors.ownerOnlyNamed', { owner: 'Amina' }));
  expect(currentSnackbar()?.action).toBeUndefined();
});

describe('deleting a room', () => {
  const inKitchen = { ...LAMP, room_id: 'kitchen' };
  beforeEach(() => {
    pond.listDevices.mockResolvedValue([inKitchen]);
    pond.listRooms.mockResolvedValue([{ id: 'kitchen', name: 'Kitchen' }]);
  });

  it('leaves the devices in it when the Pond refuses', async () => {
    pond.deleteRoom.mockRejectedValue(forRole());
    const m = await mount();
    const onRoleRefused = jest.fn();
    let refused: string | null = null;
    await act(async () => {
      refused = await m.vm.actions.deleteRoom(m.vm.data.rooms[0], onRoleRefused);
    });
    expect(refused).toBe(i18n.t('errors.ownerOnlyNamed', { owner: 'Amina' }));
    expect(onRoleRefused).toHaveBeenCalled();
    expect(pond.updateDevice).not.toHaveBeenCalled();
  });

  it('moves the devices out and deletes it when the Pond says it still has some', async () => {
    pond.deleteRoom.mockRejectedValueOnce(new ApiError('x', 409, null)).mockResolvedValueOnce(undefined);
    pond.updateDevice.mockResolvedValue({ ...LAMP, room_id: undefined });
    const m = await mount();
    let refused: string | null = 'not asked';
    await act(async () => {
      refused = await m.vm.actions.deleteRoom(m.vm.data.rooms[0]);
    });
    expect(refused).toBeNull();
    expect(pond.updateDevice).toHaveBeenCalledWith('lamp', { name: 'Lamp', room_id: null });
    expect(pond.deleteRoom).toHaveBeenCalledTimes(2);
  });
});
