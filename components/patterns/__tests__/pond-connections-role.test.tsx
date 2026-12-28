/** Who may change the Pond's Wi-Fi and Bluetooth is the Pond's answer, `can_change`, not a role. */

import '@/services/i18n';
import React from 'react';
import { registerIcons } from '@jarida/ink';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import PondConnections from '@/app/(stack)/pond-connections';
import { InkButton, InkSwitch } from '@/components/ui/ink';
import { ThemeProvider } from '@/providers/theme-provider';
import { api } from '@/services/api-client';
import type { Caller } from '@/models/caller';
import { setCaller } from '@/view-models/use-caller';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, connectionState: 'local' }) }));
jest.mock('@/services/snackbar', () => ({ showSnackbar: jest.fn() }));
jest.mock('@/services/haptics', () => ({
  selectionTick: jest.fn().mockResolvedValue(undefined),
  tap: jest.fn().mockResolvedValue(undefined),
  toggle: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/services/api-client', () => ({
  api: { connections: jest.fn(), bluetoothDevices: jest.fn(), wifiNetworks: jest.fn() },
}));
jest.mock('@/components/settings/settings-scroll', () => ({
  SettingsScroll: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
registerIcons({ link: () => null, info: () => null });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pond = jest.mocked(api);
let tree: ReactTestRenderer;
afterEach(() =>
  act(() => {
    tree.unmount();
    setCaller(undefined);
  }),
);

function text(node: ReactTestInstance | string = tree.root): string {
  return typeof node === 'string' ? node : node.children.map(text).join(' ');
}

/** The page with a network in range and a paired speaker, for a phone the Pond lets change them or not. */
async function draw(allowed: boolean, caller: Caller = { memberId: null, role: null }) {
  pond.connections.mockResolvedValue({
    wifi: { ssid: 'Home', state: 'connected' },
    bluetooth: { state: 'ready' },
    can_change: { allowed, reason: allowed ? null : 'no' },
  } as never);
  pond.bluetoothDevices.mockResolvedValue({
    powered: true,
    discoverable: false,
    devices: [{ address: 'AA', name: 'Speaker', paired: true, connected: false }],
  } as never);
  pond.wifiNetworks.mockResolvedValue({ networks: [{ ssid: 'Cabin', signal: 60, secured: true, saved: true, active: false }] } as never);
  await act(async () => {
    setCaller(caller);
    tree = create(
      <ThemeProvider>
        <PondConnections />
      </ThemeProvider>,
    );
  });
  const [scan] = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).includes('Scan'));
  await act(async () => scan.props.onPress());
}

const buttons = () => tree.root.findAllByType(InkButton).map((b) => b.props.children);
const switches = () => tree.root.findAllByType(InkSwitch).map((s) => s.props.disabled);

it('shows what is there and says why it cannot be changed', async () => {
  await draw(false);
  expect(text()).toContain("This phone isn't linked to anyone in this home");
  expect(text()).toContain('Cabin');
  expect(text()).toContain('Speaker');
  // Looking for Wi-Fi networks changes nothing, so it stays.
  expect(buttons()).toEqual(['Scan']);
  expect(switches()).toEqual([true, true]);
});

it('keeps every control for a phone the Pond lets change them', async () => {
  await draw(true);
  expect(text()).not.toContain("isn't linked");
  expect(buttons()).toEqual(['Scan', 'Join', 'Forget', 'Scan', 'Connect', 'Forget']);
  expect(switches()).toEqual([false, false]);
});

it('tells a guest that guests may not change them', async () => {
  await draw(false, { memberId: 'ada', role: 'guest' });
  expect(text()).toContain('not guests');
  expect(text()).not.toContain("couldn't check");
});

it('does not call a member’s phone unlinked when the Pond could not tell whose it is', async () => {
  await draw(false, { memberId: 'liz', role: 'member' });
  expect(text()).not.toContain("isn't linked");
  expect(text()).toContain("couldn't check who this phone belongs to");
});
