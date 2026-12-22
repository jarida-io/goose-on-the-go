/**
 * Rescuing a paired Pond whose router has just gone: it still says it is connected, so the Wi-Fi step
 * must notice the change, let another network be picked, and look for the Pond at its new address
 * without replacing the pairing this phone has.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { rememberPondName } from '@/services/pond-name';
import { heldSetup, holdSetup, releaseSetup } from '@/services/setup-session';
import type { ChannelStatus, SetupChannel } from '@/services/setup-channel/session';
import { usePondWifi, type UsePondWifi } from '@/view-models/use-pond-wifi';

const mockReplace = jest.fn();
const mockServer = {
  adoptPairing: jest.fn(),
  checkHealth: jest.fn(),
  tryAddress: jest.fn(),
  keepRotatedTokens: jest.fn(),
  pairedPin: null as string | null,
  refreshToken: null as string | null,
};
const mockClaim = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { ...jest.requireActual('react-i18next'), useTranslation: () => ({ t }) };
});
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: () => () => undefined } }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => mockServer }));
jest.mock('@/services/ble', () => ({ connectPond: jest.fn(), findPondById: jest.fn(), isClassic: () => true }));
jest.mock('@/services/haptics', () => ({ confirm: jest.fn(), reject: jest.fn() }));
jest.mock('@/services/install-id', () => ({ getInstallId: async () => 'install-1' }));
jest.mock('@/view-models/pond-claim', () => ({ bleClaim: () => ({ claim: mockClaim }) }));
jest.mock('@/view-models/use-setup-gate', () => ({ setupNeededNow: async () => false }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const on = (ssid: string, ipv4: string) =>
  ({ network: { state: 'connected', ssid, ipv4 }, httpsPort: 4443, hostname: 'pond.local' }) as unknown as ChannelStatus;
const offline = { network: { state: 'disconnected', ssid: null, ipv4: null }, httpsPort: 4443, hostname: 'pond.local' } as unknown as ChannelStatus;

const channel = {
  isClosed: false,
  status: jest.fn(),
  wifiScan: jest.fn(),
  wifiJoin: jest.fn(),
  close: jest.fn().mockResolvedValue(undefined),
};
const hold = (refresh: string) =>
  holdSetup({
    channel: { ...channel } as unknown as SetupChannel,
    cardId: 'fbc2',
    peripheral: 'classic:AA',
    pin: 'sha256/pond',
    tokens: { accepted: true, session_token: `s-${refresh}`, refresh_token: refresh } as never,
    status: on('Home', '192.168.1.10'),
  });

let tree: ReactTestRenderer;
async function mount() {
  let latest!: UsePondWifi;
  const Probe = () => {
    latest = usePondWifi();
    return null;
  };
  await act(async () => {
    tree = create(<Probe />);
    await jest.advanceTimersByTimeAsync(0);
  });
  return { get vm() { return latest; } };
}
const after = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  Object.assign(mockServer, { pairedPin: 'sha256/pond', refreshToken: 'r1' });
  mockServer.tryAddress.mockResolvedValue(null);
  mockServer.checkHealth.mockResolvedValue(false);
  mockServer.adoptPairing.mockResolvedValue(undefined);
  channel.wifiScan.mockResolvedValue([{ ssid: 'Hotspot', signal: 80, security: 'wpa2', known: false }]);
  channel.status.mockResolvedValue(on('Home', '192.168.1.10'));
  hold('r1');
});
afterEach(async () => {
  await act(async () => tree.unmount());
  releaseSetup();
  jest.useRealTimers();
});

it('lists networks by itself once the Pond notices its router is gone', async () => {
  const wifi = await mount();
  expect(wifi.vm.data.phase).toMatchObject({ kind: 'unreachable', ssid: 'Home' });
  await after(5_000);
  expect(wifi.vm.data.phase.kind).toBe('unreachable');
  channel.status.mockResolvedValue(offline);
  await after(5_000);
  expect(wifi.vm.data.phase).toEqual({ kind: 'choosing', scanning: false });
  expect(wifi.vm.data.networks.map((n) => n.ssid)).toEqual(['Hotspot']);
});

it('lets another network be picked while the Pond still says it is connected', async () => {
  const wifi = await mount();
  await act(async () => wifi.vm.actions.chooseAnother());
  expect(wifi.vm.data.phase).toEqual({ kind: 'choosing', scanning: false });
});

it('looks for a paired Pond at its new address and leaves the pairing alone', async () => {
  const wifi = await mount();
  await act(async () => wifi.vm.actions.chooseAnother());
  channel.wifiJoin.mockResolvedValue({ address: '10.0.0.7', httpsPort: 4443, hostname: 'pond.local' });
  mockServer.tryAddress.mockImplementation(async (url: string) => (url === 'https://10.0.0.7:4443' ? url : null));
  await act(async () => wifi.vm.actions.join('Hotspot', ''));
  expect(mockServer.tryAddress).toHaveBeenLastCalledWith('https://10.0.0.7:4443');
  expect(mockServer.adoptPairing).not.toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

it('saves the pairing of a Pond that is new to this phone, once', async () => {
  Object.assign(mockServer, { pairedPin: null, refreshToken: null });
  const wifi = await mount();
  expect(mockServer.adoptPairing).toHaveBeenCalledTimes(1);
  await act(async () => wifi.vm.actions.chooseAnother());
  channel.wifiJoin.mockResolvedValue({ address: '10.0.0.7', httpsPort: 4443, hostname: 'pond.local' });
  await act(async () => wifi.vm.actions.join('Hotspot', ''));
  expect(mockServer.adoptPairing).toHaveBeenCalledTimes(1);
  expect(mockServer.tryAddress).toHaveBeenLastCalledWith('https://10.0.0.7:4443');
});

it('keeps the new sign-in when a paired phone reconnects', async () => {
  const wifi = await mount();
  mockClaim.mockImplementation(async () => {
    hold('r2');
    return heldSetup()!.tokens;
  });
  await act(async () => wifi.vm.actions.reconnect());
  expect(mockServer.keepRotatedTokens).toHaveBeenCalledWith('s-r2', 'r2');
});

it('calls a paired Pond by the name the household gave it', async () => {
  await rememberPondName('sha256/pond', 'Exile\'s GIAP');
  expect((await mount()).vm.data.title).toBe('Exile\'s GIAP');
});

it('never gives one Pond another\'s name', async () => {
  await rememberPondName('sha256/other', 'Exile\'s GIAP');
  expect((await mount()).vm.data.title).toBe('profile.yourPond');
});

it('calls a Pond that is new to this phone by its card', async () => {
  Object.assign(mockServer, { pairedPin: null, refreshToken: null });
  expect((await mount()).vm.data.title).toBe('bleSetup.find.rowName');
});
