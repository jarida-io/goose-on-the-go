/**
 * Android may destroy the app's screen and keep its process, for the wake word or the background
 * connection. The assist overlay then runs with no ServerProvider, over the outbox that one left. Or the
 * screen is still there behind it, with what it last heard of the connection.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ServerProvider, useServer } from '../server-provider';
import { api } from '@/services/api-client';
import { chatOutbox } from '@/services/chat-outbox';
import { rememberCapabilities } from '@/services/pond-capabilities';
import type { ChatFrame, ChatStreamRequest } from '@/services/types';
import { useAssist, type UseAssist } from '@/view-models/use-assist';

const mockPin = `sha256/${'A'.repeat(43)}=`;
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => jest.requireActual('node:crypto').randomBytes(n) }));
jest.mock('@react-native-community/netinfo', () => ({
  configure: jest.fn(), addEventListener: jest.fn(() => () => undefined),
  fetch: jest.fn(async () => ({ type: 'wifi' })),
}));
jest.mock('@/services/pond-trust', () => ({ ...jest.requireActual('@/services/pond-trust'), configurePondTrust: jest.fn(async () => undefined) }));
jest.mock('@/services/discovery', () => ({ findPondAt: jest.fn(async () => null), findPondByHost: jest.fn(async () => null) }));
jest.mock('@/services/remote-access', () => ({
  hostsNetwork: () => false, pauseRemoteAccess: jest.fn(), remoteNodeRunning: () => false,
  cancelRemoteAccess: jest.fn(async () => undefined),
  restoreRemoteAccess: jest.fn(async () => undefined),
  resumeRemoteAccess: jest.fn(async () => false),
}));
jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: {
    // The app restored the pairing before its screen was destroyed.
    hasSession: true,
    setRecovery: jest.fn(), setAuthRevoked: jest.fn(), setOnTokensRotated: jest.fn(), setOnCapabilities: jest.fn(),
    invalidateIdentity: jest.fn(), setBaseUrl: jest.fn(), setToken: jest.fn(), setRefreshToken: jest.fn(),
    streamChat: jest.fn(), listSessions: jest.fn(async () => []), listSessionMessages: jest.fn(async () => []),
    activeRun: jest.fn(async () => null), findSend: jest.fn(async () => null),
    deviceSelf: jest.fn(async () => ({ role: 'member', profile: { id: 'ada' } })),
  },
  // The app never reaches the Pond.
  PondApiClient: jest.fn(() => ({ health: jest.fn(async () => ({ ok: false })) })),
}));
jest.mock('@/services/paired-profile', () => ({
  loadPairedProfile: jest.fn(async () => ({
    saved: {
      profile: { version: 2, host: 'naivasha.local', port: 4443, localUrls: ['https://192.168.1.2:4443'], remoteAccess: { mode: 'local' } },
      identity: { id: 'profile-1', pin: mockPin, session: 'session', refresh: 'refresh' },
    },
    upgrade: false,
  })),
  commitPairedProfile: jest.fn(),
}));
jest.mock('@/services/phone-assistant', () => ({
  closeAssist: jest.fn(async () => undefined), phoneLocked: () => false, unlockPhone: jest.fn(async () => true),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 80)));

it.each([
  ['closed', true],
  ['was left behind it', false],
])('sends what is said to the overlay after the app %s out of reach of its Pond', async (_how, closed) => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await rememberCapabilities(mockPin, ['chat_sends']);
  let state: string | undefined;
  const Child = () => {
    state = useServer().connectionState;
    return null;
  };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<ServerProvider><Child /></ServerProvider>);
  });
  await settle();
  expect(['local', 'remote']).not.toContain(state);
  const app = tree;
  if (closed) await act(async () => app.unmount());

  jest.mocked(api.streamChat).mockClear();
  jest.mocked(api.streamChat).mockImplementation(async (body: ChatStreamRequest, onFrame: (frame: ChatFrame) => void) => {
    const session_id = body.session_id as string;
    onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm1', session_id });
    onFrame({ type: 'text', content: 'It is shut.' });
    onFrame({ done: true, session_id });
  });
  let assist!: UseAssist;
  const Overlay = () => {
    assist = useAssist();
    return null;
  };
  await act(async () => {
    tree = create(<Overlay />);
  });
  await settle();
  expect(assist.data.link).toBe('ready');
  let reply: string | null = null;
  await act(async () => {
    reply = await assist.actions.send('Is the gate shut?', undefined, { voice: true });
  });
  expect(reply).toBe('It is shut.');
  expect(api.streamChat).toHaveBeenCalledTimes(1);

  await act(async () => tree.unmount());
  if (!closed) await act(async () => app.unmount());
  await chatOutbox.forget();
  jest.restoreAllMocks();
});
