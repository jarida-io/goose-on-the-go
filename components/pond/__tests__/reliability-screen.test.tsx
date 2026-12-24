// The reliability page as a notice about a power cut opens it, with no other page of My Pond before
// it: the cut is on the page, and while My Pond is locked its lock is the whole one.

import '@/services/i18n';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import PondReliabilityScreen from '@/app/(stack)/pond-reliability';
import { ThemeProvider } from '@/providers/theme-provider';
import { ApiError, api } from '@/services/api-client';
import type { AdminReliability, AdminStatus } from '@/services/types';
import { resetAdminGates } from '@/view-models/use-admin-gate';

let mockParams: Record<string, string> = {};
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/haptics', () => ({ confirm: jest.fn(), reject: jest.fn(), tap: jest.fn(), selectionTick: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect: run } = jest.requireActual('react');
    run(effect, [effect]);
  },
}));
const server = { hydrated: true, online: true, real: true, pairedPin: 'sha256/pond', isScreenReal: () => true };
jest.mock('@/providers/server-provider', () => ({ useServer: () => server }));
jest.mock('@/services/kept-admin-key', () => ({
  ...jest.requireActual('@/services/kept-admin-key'),
  canKeepAdminKey: () => true,
  isAdminKeyKeptFor: async () => false,
}));
jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return { ...actual, api: { adminStatus: jest.fn(), adminReliability: jest.fn() } };
});

const pond = jest.mocked(api);
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LOCKED: AdminStatus = { card: 'present', unlocked: false, expires_at: null, idle_minutes: 15, retry_after: null, key: false, keys: true };
const report = (days: number): AdminReliability => ({
  days,
  notices: { queued: 0, woken: 0, fetched: 0, fetched_within_a_minute: 0, fetched_after_an_hour: 0, shown: 0, opened: 0, spoken: 0 },
  turns: { asked: 0, answered: 0 },
  phones: { paired: 1, test: 0, unseen: 0, with_push_token: 1 },
  stops: 0,
  outages: [{ kind: 'power', ended_at: '2026-12-10T09:00:00Z', lasted_secs: 7500 }],
  android_push_key: true,
  apple_push_key: true,
});

let tree: ReactTestRenderer;
async function open(params: Record<string, string>) {
  mockParams = params;
  await act(async () => {
    tree = create(<ThemeProvider><PondReliabilityScreen /></ThemeProvider>);
  });
  await act(async () => undefined);
}

function words(): string {
  const out: string[] = [];
  const walk = (n: ReactTestInstance | string) => {
    if (typeof n === 'string') out.push(n);
    else n.children.forEach(walk);
  };
  walk(tree.root);
  return out.join(' ');
}

beforeEach(() => {
  jest.clearAllMocks();
  resetAdminGates();
  pond.adminReliability.mockImplementation(async (days) => report(days));
});
afterEach(async () => act(async () => tree.unmount()));

it('shows the cut, when it ended and how long it lasted, over the 30 days a notice asks for', async () => {
  pond.adminStatus.mockResolvedValue({ ...LOCKED, unlocked: true });
  await open({ days: '30' });
  expect(pond.adminReliability.mock.calls).toEqual([[30]]);
  expect(words()).toMatch(/Power and internet cuts.*Power cut.*Back .*2 hours 5 minutes.*Notices/);
});

it('opens on 7 days from the menu', async () => {
  pond.adminStatus.mockResolvedValue({ ...LOCKED, unlocked: true });
  await open({});
  expect(pond.adminReliability.mock.calls).toEqual([[7]]);
});

it('draws the whole lock while My Pond is locked: the offer to keep a key, and the wait', async () => {
  pond.adminStatus.mockResolvedValue({ ...LOCKED, retry_after: 40 });
  pond.adminReliability.mockRejectedValue(new ApiError('admin → 403', 403, null, 'admin_locked', { error: 'admin_locked' }));
  await open({ days: '30' });
  expect(words()).toContain('Open My Pond with Face ID or fingerprint next time');
  expect(words()).toMatch(/40 s/);
});
