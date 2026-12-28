import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ServerProvider, useServer } from '../server-provider';
import { api } from '@/services/api-client';
import { pauseRemoteAccess, resumeRemoteAccess } from '@/services/remote-access';

/**
 * The Pond answers throughout. Goose used to say it was reconnecting whenever one request was slow
 * or failed, and on every return to the app with remote access on, because it announced the check
 * before making it. The client, the connection manager and the provider here are the real ones.
 */
const mockLan = 'https://192.168.1.2:4443';

jest.mock('@react-native-community/netinfo', () => ({ configure: jest.fn(), addEventListener: jest.fn(() => () => undefined) }));
jest.mock('@/services/storage', () => ({
  Storage: { set: jest.fn(async () => undefined), remove: jest.fn(async () => undefined), getJSON: jest.fn(async () => null), setJSON: jest.fn() },
  purgeLegacyStorage: jest.fn(),
  storageFamily: () => ({ clear: async () => undefined }),
}));
jest.mock('@/services/secure-storage', () => ({ SecureStorage: { set: jest.fn(async () => undefined), remove: jest.fn(async () => undefined), getJSON: jest.fn(async () => null) } }));
jest.mock('@/services/install-id', () => ({ getInstallId: jest.fn(async () => 'phone-1') }));
jest.mock('@/services/pond-trust', () => ({
  configurePondTrust: jest.fn(async () => undefined), assertPondTrust: jest.fn(async () => undefined),
  pondTrustFailed: jest.fn(async () => false), PondTrustError: class extends Error {},
}));
jest.mock('@/services/discovery', () => ({ findPondByHost: jest.fn(async () => null), findPondAt: jest.fn(async () => null) }));
jest.mock('@/services/remote-access', () => ({
  cancelRemoteAccess: jest.fn(async () => undefined), restoreRemoteAccess: jest.fn(async () => undefined),
  resumeRemoteAccess: jest.fn(async () => false), pauseRemoteAccess: jest.fn(async () => true),
  remoteNodeRunning: jest.fn(async () => true), hostsNetwork: jest.fn(async () => false),
}));
jest.mock('@/services/paired-profile', () => ({
  loadPairedProfile: jest.fn(async () => ({
    saved: {
      profile: { version: 2, host: 'pond.local', port: 4443, localUrls: [mockLan],
        remoteUrl: 'https://pond.example.com:4443', remoteAccess: { mode: 'embedded', controlUrl: 'https://coord.example' } },
      identity: { id: 'profile-1', pin: `sha256/${'A'.repeat(43)}=`, session: 'session-token', refresh: 'refresh-token' },
    },
    upgrade: false,
  })),
  commitPairedProfile: jest.fn(),
}));

/** How `/api/v1/devices` behaves; every other route answers at once. */
let devices: (init: RequestInit) => Promise<Response>;
const answer = () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
/** How long the Pond takes over `/health`, so a banner raised while it is awaited is drawn. */
let healthMs = 0;
const health = () => new Promise<Response>((resolve) => { setTimeout(() => resolve(answer()), healthMs); });
const untilAborted = (init: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init.signal?.addEventListener('abort', () => reject(new Error('fetch request has been canceled')));
});

let seen: { state: string; online: boolean }[] = [];
let appState: (state: AppStateStatus) => void;
let tree: ReactTestRenderer;
const Watch = () => {
  const { connectionState, online } = useServer();
  seen.push({ state: connectionState, online });
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  const listeners: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.push(listener as (state: AppStateStatus) => void);
    return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
  });
  appState = (state) => listeners.forEach((listener) => listener(state));
  devices = async () => answer();
  healthMs = 0;
  Object.defineProperty(globalThis, 'fetch', {
    value: (url: string, init: RequestInit) => url === `${mockLan}/api/v1/devices` ? devices(init)
      : url === `${mockLan}/api/v1/health` ? health() : Promise.resolve(answer()),
    configurable: true, writable: true,
  });
  await act(async () => { tree = create(<ServerProvider><Watch /></ServerProvider>); });
  await act(async () => { appState('active'); });
  await pass(10);
  expect(seen.at(-1)).toEqual({ state: 'local', online: true });
  seen = [];
  healthMs = 200; // Inside the head start home addresses get over the tailnet.
});
afterEach(async () => {
  await act(async () => { tree.unmount(); });
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const neverLeftIt = () => {
  expect(seen.filter(({ state, online }) => state !== 'local' || !online)).toEqual([]);
};

it('says nothing when one request outlasts its limit on a healthy Pond', async () => {
  let asked = 0;
  devices = (init) => (++asked === 1 ? untilAborted(init) : Promise.resolve(answer()));
  const reading = api.request('/api/v1/devices');
  await pass(15_000);
  await pass(500);
  await reading;
  expect(asked).toBe(2);
  expect(console.info).toHaveBeenCalledWith('[connection] checking a working route', expect.anything());
  neverLeftIt();
});

it.each(['GET', 'POST'])('says nothing when one %s fails on a healthy Pond', async (method) => {
  let asked = 0;
  devices = () => (++asked === 1 ? Promise.reject(new TypeError('Network request failed')) : Promise.resolve(answer()));
  const asking = api.request('/api/v1/devices', { method }).catch(() => undefined);
  await pass(100);
  await pass(400);
  await asking;
  // A write is never sent twice.
  expect(asked).toBe(method === 'GET' ? 2 : 1);
  expect(console.info).toHaveBeenCalledWith('[connection] checking a working route', expect.anything());
  neverLeftIt();
});

it('says nothing on a return to the app that restarts the remote node', async () => {
  jest.mocked(resumeRemoteAccess).mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(true), 2_000)));
  await act(async () => { appState('background'); });
  expect(pauseRemoteAccess).toHaveBeenCalled();
  await act(async () => { appState('active'); });
  // The check of the return itself is over by the time the node is back.
  await pass(1_000);
  jest.mocked(console.info).mockClear();
  await pass(1_000);
  await pass(500);
  expect(console.info).toHaveBeenCalledWith('[connection] checking a working route', { kind: 'route_check_started', route: 'local' });
  neverLeftIt();
});
