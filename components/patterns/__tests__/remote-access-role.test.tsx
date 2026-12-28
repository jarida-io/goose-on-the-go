/**
 * Remote access is the owner's to turn on. Anybody else is told so rather than sent to approve
 * something on the Pond, and is offered neither Enable nor Recover, which would be refused again.
 */

import '@/services/i18n';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import RemoteAccess from '@/app/(stack)/remote-access';
import type { Caller } from '@/models/caller';
import { ThemeProvider } from '@/providers/theme-provider';
import { ApiError } from '@/services/api-client';
import { enableRemoteAccess } from '@/services/remote-access';
import { setCaller } from '@/view-models/use-caller';
import { RemoteAccessOffer } from '../remote-access-offer';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/components/setup/passcode-pad', () => ({ PasscodePad: () => null }));
jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, profileId: 'home', serverUrl: 'https://192.168.1.10:4443', remoteEnabled: false, connectionState: 'local' }),
}));
jest.mock('@/services/storage', () => ({ Storage: { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue(undefined) }, storageFamily: () => ({}) }));
jest.mock('@/services/remote-access', () => ({
  ...jest.requireActual('@/services/remote-access'),
  enableRemoteAccess: jest.fn(),
  cancelRemoteAccess: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/view-models/use-pairing-lock', () => ({ usePairingLock: () => ({ data: { lock: null } }) }));
jest.mock('@/services/haptics', () => ({
  selectionTick: jest.fn().mockResolvedValue(undefined),
  tap: jest.fn().mockResolvedValue(undefined),
  toggle: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const enable = jest.mocked(enableRemoteAccess);
const OWNER: Caller = { memberId: 'jerry', role: 'owner' };
const MEMBER: Caller = { memberId: 'liz', role: 'member' };
const ENABLE = 'Enable remote access';
const RECOVER = 'Recover remote access';
const OWNERS = "Only your Pond's owner can turn on remote access.";

let tree: ReactTestRenderer;
beforeEach(() => {
  enable.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    setCaller(undefined);
  });
  jest.restoreAllMocks();
});

async function draw(Page: React.ComponentType, caller: Caller | undefined) {
  await act(async () => {
    setCaller(caller);
    tree = create(
      <ThemeProvider>
        <Page />
      </ThemeProvider>,
    );
  });
}

function text(node: ReactTestInstance | string = tree.root): string {
  return typeof node === 'string' ? node : node.children.map(text).join(' ');
}

async function press(label: string) {
  const [button] = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).includes(label));
  await act(async () => button.props.onPress());
}

// The Pond gives an enrollment back to any phone it is approved for, so that is not the owner's alone.
it('tells a member the owner has to turn it on, and still lets them get back what they had', async () => {
  await draw(RemoteAccess, MEMBER);
  expect(text()).toContain(OWNERS);
  expect(text()).not.toContain(ENABLE);
  await press(RECOVER);
  expect(enable.mock.calls[0][4]).toBeDefined();
});

it('keeps the button for the owner, and while the Pond has not said who this is', async () => {
  await draw(RemoteAccess, OWNER);
  expect(text()).toContain(ENABLE);
  await act(async () => setCaller(undefined));
  expect(text()).toContain(ENABLE);
  expect(text()).not.toContain(OWNERS);
});

it('says the same when the Pond refuses the role, with no second try', async () => {
  enable.mockRejectedValue(new ApiError('POST → 403', 403, null, 'only the owner', { who_can_grant: 'owner' }));
  await draw(RemoteAccess, undefined);
  await press(ENABLE);
  expect(text()).toContain(OWNERS);
  expect(text()).not.toContain('Approve remote access');
  expect(text()).not.toContain(ENABLE);
});

// A Pond that looks the owner's phone up wrongly refuses it for the role.
it('never tells the owner that only the owner can', async () => {
  enable.mockRejectedValue(new ApiError('POST → 403', 403, null, 'only the owner', { who_can_grant: 'owner' }));
  await draw(RemoteAccess, OWNER);
  await press(ENABLE);
  expect(text()).not.toContain(OWNERS);
  expect(text()).toContain('Remote access could not be enabled');
  expect(text()).toContain(ENABLE);
  expect(text()).toContain(RECOVER);
});

it('still offers Recover for a failure it can fix', async () => {
  enable.mockRejectedValue(new ApiError('POST → 409', 409, null));
  await draw(RemoteAccess, OWNER);
  await press(ENABLE);
  expect(text()).toContain(RECOVER);
});

it('offers it on Home to the owner alone', async () => {
  await draw(RemoteAccessOffer, OWNER);
  expect(text()).toContain('Set up');
  await act(async () => setCaller(MEMBER));
  expect(text()).toBe('');
});
