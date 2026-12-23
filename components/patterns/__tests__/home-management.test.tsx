/**
 * Who is offered changes to the household's rooms: a member may add, rename and delete them, a guest
 * sees them with one line saying why not, and a refusal about who is asking offers no Try again.
 */

import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import HomeManagementScreen from '@/app/(stack)/home-management';
import { ThemeProvider } from '@/providers/theme-provider';
import i18n from '@/services/i18n';
import { setCaller } from '@/view-models/use-caller';
import type { DeviceRoom, UseDevices } from '@/view-models/use-devices';

jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, paired: false, serverUrl: null, connectionState: 'local' }),
}));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => async () => true }));
const mockShow = jest.fn();
jest.mock('@/providers/snackbar-provider', () => ({ useSnackbar: () => ({ show: mockShow }) }));
jest.mock('@/view-models/use-pond-settings', () => ({ usePondSettings: () => ({ settings: null }) }));

const mockDelete = jest.fn();
jest.mock('@/view-models/use-devices', () => ({
  ...jest.requireActual('@/view-models/use-devices'),
  useDevices: () => ({
    data: { devices: [], rooms: [{ id: 'kitchen', name: 'Kitchen', devices: [] }], roomsEditable: true },
    loading: false,
    failed: false,
    error: null,
    actions: { deleteRoom: mockDelete, refresh: jest.fn() } as unknown as UseDevices['actions'],
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
async function open() {
  await act(async () => {
    tree = create(
      <ThemeProvider>
        <HomeManagementScreen />
      </ThemeProvider>,
    );
  });
  return tree.root.findAllByType(Text).map((t) => t.props.children);
}
const bins = () => tree.root.findAll((n) => n.props.accessibilityLabel === i18n.t('rooms.deleteLabel', { room: 'Kitchen' }));

afterEach(() => {
  act(() => {
    tree.unmount();
    setCaller(undefined);
  });
  jest.clearAllMocks();
});

it('offers a member the changes', async () => {
  act(() => setCaller({ memberId: 'liz', role: 'member' }));
  const words = await open();
  expect(words).toContain(i18n.t('rooms.add'));
  expect(bins()).not.toHaveLength(0);
});

it('shows a guest the rooms, and once why they cannot be changed', async () => {
  act(() => setCaller({ memberId: 'visitor', role: 'guest' }));
  const words = await open();
  expect(words).toContain('Kitchen');
  expect(words).not.toContain(i18n.t('rooms.add'));
  expect(bins()).toHaveLength(0);
  expect(words.filter((w) => w === i18n.t('caller.membersOnly'))).toHaveLength(1);
});

it('offers Try again after a failed delete, but not after one refused for who is asking', async () => {
  await open();
  mockDelete.mockResolvedValueOnce('busy');
  await act(async () => bins()[0].props.onPress());
  expect(mockShow.mock.lastCall?.[0].action?.label).toBe(i18n.t('common.retry'));

  mockDelete.mockImplementationOnce(async (_room: DeviceRoom, onRoleRefused?: () => void) => {
    onRoleRefused?.();
    return 'ask the owner';
  });
  await act(async () => bins()[0].props.onPress());
  expect(mockShow.mock.lastCall?.[0]).toMatchObject({ message: 'ask the owner', action: undefined });
});
