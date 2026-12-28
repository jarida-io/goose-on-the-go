/**
 * A member removed on the Pond: every final 401 ends in one sign-out, whichever way it arrived, and
 * nothing short of a refusal does. The client, the connection manager and both providers are real;
 * only the network, the stores and the native side are not.
 */

import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { NotificationsProvider } from '../notifications-provider';
import { ServerProvider, useServer } from '../server-provider';
import type { ConnectionProfile } from '@/models/connection';
import { api } from '@/services/api-client';
import { setLinkOwner, type LinkOwner } from '@/services/background-connection';
import { forgetMemberData } from '@/services/member-data';
import { loadPairedProfile } from '@/services/paired-profile';
import { SecureStorage } from '@/services/secure-storage';
import { Storage } from '@/services/storage';

const mockLan = 'https://192.168.1.2:4443';
const mockPin = `sha256/${'A'.repeat(43)}=`;

jest.mock('@react-native-community/netinfo', () => ({
  configure: jest.fn(), addEventListener: jest.fn(() => () => undefined), fetch: jest.fn(async () => ({ type: 'wifi' })),
}));
const mockStored = new Map<string, unknown>();
jest.mock('@/services/storage', () => ({
  Storage: {
    get: jest.fn(async () => null), set: jest.fn(async () => undefined),
    getJSON: jest.fn(async (key: string) => mockStored.get(key) ?? null),
    setJSON: jest.fn(async (key: string, value: unknown) => { mockStored.set(key, value); }),
    remove: jest.fn(async (key: string) => { mockStored.delete(key); }),
  },
  purgeLegacyStorage: jest.fn(),
  storageFamily: () => ({ clear: async () => undefined }),
}));
jest.mock('@/services/member-data', () => ({ forgetMemberData: jest.fn(async () => undefined) }));
jest.mock('@/services/secure-storage', () => ({ SecureStorage: { set: jest.fn(async () => undefined), remove: jest.fn(async () => undefined), get: jest.fn(async () => null) } }));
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
  loadPairedProfile: jest.fn(),
  commitPairedProfile: jest.fn(async (_before: unknown, next: unknown) => next),
}));
jest.mock('@/services/background-connection', () => ({
  ...jest.requireActual('@/services/background-connection'),
  connectLink: jest.fn(), disconnectLink: jest.fn(), setLinkOwner: jest.fn(),
}));
jest.mock('@/services/notification-delivery', () => ({ drainPending: jest.fn(async () => undefined) }));
jest.mock('@/services/push-token', () => ({ registerPushToken: jest.fn(async () => null), watchPushTokenRotation: jest.fn(() => () => undefined) }));

const profile = { version: 2, host: 'pond.local', port: 4443, localUrls: [mockLan], remoteAccess: { mode: 'local' } } satisfies ConnectionProfile as ConnectionProfile;
const PAIRED = { saved: { profile, identity: { id: 'pairing-1', pin: mockPin, session: 'session-1', refresh: 'refresh-1' } }, upgrade: false };

/** Both edges of the Pond: whether it takes the session, and what comes of a refresh. */
let session: 'good' | 'refused';
let refresh: () => Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refused = async () => json({ accepted: false, rejection_reason: 'invalid_or_expired_refresh' });

let server: ReturnType<typeof useServer>;
let tree: ReactTestRenderer;
const Watch = () => {
  const latest = useServer();
  React.useEffect(() => { server = latest; });
  return null;
};
const settle = () => act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); });
const listeners: ((state: AppStateStatus) => void)[] = [];
const start = async () => {
  await act(async () => {
    tree = create(<ServerProvider><NotificationsProvider><Watch /></NotificationsProvider></ServerProvider>);
  });
  // The stream is held only while the app is in front.
  await act(async () => listeners.forEach((listener) => listener('active')));
  await settle();
};

beforeEach(() => {
  listeners.length = 0;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.push(listener as (state: AppStateStatus) => void);
    return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
  });
  jest.mocked(setLinkOwner).mockClear();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockStored.clear();
  jest.mocked(forgetMemberData).mockClear();
  jest.mocked(SecureStorage.remove).mockClear();
  jest.mocked(loadPairedProfile).mockResolvedValue(PAIRED as unknown as Awaited<ReturnType<typeof loadPairedProfile>>);
  session = 'good';
  refresh = refused;
  Object.defineProperty(globalThis, 'fetch', {
    value: async (url: string) => {
      if (url.endsWith('/health')) return json({});
      if (url.endsWith('/handshake/refresh')) return refresh();
      if (url.endsWith('/handshake/revoke')) return json({ revoked: true });
      return session === 'good' ? json({}) : json({ error: 'Invalid or expired token' }, 401);
    },
    configurable: true, writable: true,
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  api.setAuthRevoked(null);
  api.invalidateIdentity();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** The three ways a phone finds out. Each resolves whatever the caller was told. */
const WAYS: [string, () => Promise<unknown>][] = [
  ['an ordinary request', () => api.listDevices().catch((e: unknown) => e)],
  ['a stream being opened', () => api.open('/api/v1/chat/stream').catch((e: unknown) => e)],
  ['the notification stream', async () => {
    const owner = jest.mocked(setLinkOwner).mock.calls.map(([o]) => o).filter((o): o is LinkOwner => o !== null).at(-1);
    owner!.onAuthFailure('session-1');
  }],
];

describe.each(WAYS)('%s', (_name, ask) => {
  it('signs the phone out when the Pond refuses it for good', async () => {
    await start();
    expect(server).toMatchObject({ paired: true, signedOut: false });
    session = 'refused';
    await act(async () => { await ask(); });
    await settle();
    expect(server).toMatchObject({ paired: false, signedOut: true, profileId: '', token: null });
    expect(forgetMemberData).toHaveBeenCalledTimes(1);
    expect(SecureStorage.remove).toHaveBeenCalledWith('pondIdentity');
    expect(mockStored.get('signedOutByPond')).toBe(true);
  });

  it.each<[string, () => Promise<Response>]>([
    ['the Pond is restarting', async () => json({}, 503)],
    ['the Pond is busy', async () => json({}, 429)],
    ['the network dropped', async () => { throw new TypeError('Network request failed'); }],
  ])('keeps the pairing when the refresh could not complete: %s', async (_why, answer) => {
    await start();
    session = 'refused';
    refresh = answer;
    await act(async () => { await ask(); });
    await settle();
    expect(server).toMatchObject({ paired: true, signedOut: false, profileId: 'pairing-1' });
    expect(forgetMemberData).not.toHaveBeenCalled();
    expect(SecureStorage.remove).not.toHaveBeenCalled();
  });
});

it('keeps the pairing when the stream is refused while no credentials are loaded', async () => {
  await start();
  api.invalidateIdentity();
  await act(async () => { await WAYS[2][1](); });
  await settle();
  expect(server).toMatchObject({ paired: true, signedOut: false });
});

it('keeps the pairing when a request went out with no token', async () => {
  await start();
  api.invalidateIdentity();
  session = 'refused';
  await act(async () => { await WAYS[0][1](); });
  await settle();
  expect(server).toMatchObject({ paired: true, signedOut: false });
});

it('keeps a pairing that a request has just renewed when the stream is refused with the old token', async () => {
  await start();
  let refreshes = 0;
  refresh = async () => {
    refreshes++;
    session = 'good';
    return json({ accepted: true, session_token: 'session-2', refresh_token: 'refresh-2' });
  };
  session = 'refused';
  await act(async () => { await WAYS[0][1](); });
  // A second renewal would end the token the first brought, and this Pond would refuse it.
  refresh = async () => { refreshes++; return refused(); };
  await act(async () => { await WAYS[2][1](); });
  await settle();
  expect(refreshes).toBe(1);
  expect(server).toMatchObject({ paired: true, signedOut: false, token: 'session-2' });
  expect(forgetMemberData).not.toHaveBeenCalled();
});

it('clears once when several are refused together', async () => {
  await start();
  session = 'refused';
  await act(async () => { await Promise.all(WAYS.map(([, ask]) => ask())); });
  await settle();
  expect(server.signedOut).toBe(true);
  expect(forgetMemberData).toHaveBeenCalledTimes(1);
});

it('leaves a pairing being staged alone', async () => {
  await start();
  await act(async () => { await server.stagePairing({ ...profile, localUrls: ['https://192.168.1.3:4443'] }, mockPin); });
  await act(async () => server.revoke());
  await settle();
  expect(server).toMatchObject({ paired: true, signedOut: false });
  expect(forgetMemberData).not.toHaveBeenCalled();
  await act(async () => { await server.cancelPairing(); });
});

it('does not say the Pond signed out a phone its owner unpaired', async () => {
  await start();
  // The Pond lets go, and a request already out is refused before the phone has forgotten it.
  jest.spyOn(api, 'handshakeRevoke').mockImplementation(async () => server.revoke());
  await act(async () => { await server.unpair(); });
  await settle();
  expect(server).toMatchObject({ paired: false, signedOut: false });
  expect(mockStored.has('signedOutByPond')).toBe(false);
});

describe('Unpair with a session that has expired', () => {
  /** The sessions the Pond was asked to release; it takes only the renewed one. */
  let asked: string[];
  const pondThatRefusesTheFirst = () => {
    asked = [];
    const usual = globalThis.fetch as unknown as (url: string) => Promise<Response>;
    Object.defineProperty(globalThis, 'fetch', {
      value: async (url: string, init?: { body?: string }) => {
        if (!url.endsWith('/handshake/revoke')) return usual(url);
        const { token } = JSON.parse(init!.body!) as { token: string };
        asked.push(token);
        return token === 'session-1' ? json({ error: 'invalid_token' }, 401) : json({ revoked: true });
      },
      configurable: true, writable: true,
    });
  };

  it('renews it and still tells the Pond', async () => {
    await start();
    pondThatRefusesTheFirst();
    refresh = async () => json({ accepted: true, session_token: 'session-new', refresh_token: 'refresh-new' });
    await act(async () => { await server.unpair(); });
    await settle();
    expect(asked).toEqual(['session-1', 'session-new']);
    expect(server).toMatchObject({ paired: false, signedOut: false });
    expect(forgetMemberData).toHaveBeenCalledTimes(1);
  });

  it('forgets the Pond when the renewal is refused too', async () => {
    await start();
    pondThatRefusesTheFirst();
    await act(async () => { await server.unpair(); });
    await settle();
    expect(asked).toEqual(['session-1']);
    expect(server).toMatchObject({ paired: false, signedOut: false });
  });

  it.each<[string, () => Promise<Response>]>([
    ['the Pond is restarting', async () => json({}, 503)],
    ['the network dropped', async () => { throw new TypeError('Network request failed'); }],
  ])('keeps the pairing when the renewal gets no answer: %s', async (_why, answer) => {
    await start();
    pondThatRefusesTheFirst();
    refresh = answer;
    await act(async () => { await expect(server.unpair()).rejects.toBeInstanceOf(Error); });
    await settle();
    expect(server).toMatchObject({ paired: true, signedOut: false, profileId: 'pairing-1' });
    expect(forgetMemberData).not.toHaveBeenCalled();
  });
});

it('still says why after a restart, until the phone is paired again', async () => {
  mockStored.set('signedOutByPond', true);
  jest.mocked(loadPairedProfile).mockResolvedValue({ saved: null, upgrade: false });
  await start();
  expect(server).toMatchObject({ hydrated: true, paired: false, signedOut: true });
  await act(async () => {
    await server.adoptPairing(profile, mockPin, { accepted: true, session_token: 's2', refresh_token: 'r2' } as Parameters<typeof server.adoptPairing>[2]);
  });
  await settle();
  expect(server).toMatchObject({ paired: true, signedOut: false });
  expect(Storage.remove).toHaveBeenCalledWith('signedOutByPond');
  expect(mockStored.has('signedOutByPond')).toBe(false);
});
