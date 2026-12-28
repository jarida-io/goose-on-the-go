/** What a person sees when the Pond signed their phone out: back to the tabs' gate, and why. */

import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import Welcome from '@/app/(onboarding)/welcome';
import PondPairingScreen from '@/app/(stack)/pond-pairing';
import { ThemeProvider } from '@/providers/theme-provider';
import '@/services/i18n';
import { SignedOutSync } from '../signed-out-sync';

let mockServer: Record<string, unknown>;
const mockRouter = { push: jest.fn(), replace: jest.fn(), canGoBack: () => false, dismissTo: jest.fn() };
jest.mock('@/providers/server-provider', () => ({ useServer: () => mockServer }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter, useFocusEffect: jest.fn(), Stack: { Screen: () => null },
}));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/components/ui/accent-icon', () => ({ AccentIcon: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: 'SafeAreaView',
}));
jest.mock('@/components/patterns/pond-list', () => ({ PondList: () => null }));
jest.mock('@/components/setup/nearby-ponds', () => ({ NearbyPonds: () => null }));
jest.mock('@/components/setup/phone-name', () => ({ PhoneName: () => null }));
jest.mock('@/components/setup/pairing-wait', () => ({ PairingWait: () => null }));
jest.mock('@/view-models/use-nearby-ponds', () => ({
  useNearbyPonds: () => ({ data: { fresh: [], joinable: [], ble: 'idle', network: 'done' }, error: null, actions: {} }),
}));
jest.mock('@/view-models/use-find-pond', () => ({
  useFindPond: () => ({ data: { ponds: [], phase: { kind: 'idle' }, phoneName: '' }, actions: {} }),
}));
jest.mock('@/view-models/use-discovery', () => ({
  useDiscovery: () => ({ ponds: [], phase: 'done', data: { ponds: [] }, error: null, actions: {}, rescan: jest.fn() }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
const words = (node: ReactTestInstance): string => node.children.map((n) => (typeof n === 'string' ? n : words(n))).join(' ');
const draw = async (element: React.ReactElement) => {
  await act(async () => { tree = create(<ThemeProvider>{element}</ThemeProvider>); });
};
beforeEach(() => { mockServer = { hydrated: true, signedOut: false, profileId: '', serverUrl: '', cancelPairing: jest.fn(async () => undefined) }; mockRouter.dismissTo.mockClear(); });
afterEach(async () => act(async () => tree.unmount()));

describe.each([['first run', <Welcome key="w" />], ['pairing', <PondPairingScreen key="p" />]])('%s', (_name, screen) => {
  it('says why, and only to a phone the Pond signed out', async () => {
    await draw(screen);
    expect(words(tree.root)).not.toContain('Your Pond signed this phone out');
    await act(async () => tree.unmount());
    mockServer.signedOut = true;
    await draw(screen);
    // The Pond's 401 gives no reason, and a month unused ends a session too, so no removal is claimed.
    const said = words(tree.root);
    expect(said).toContain('Your Pond signed this phone out. This can happen when you or this phone are removed');
    expect(said).toContain('has not been used for a month');
    expect(said).not.toContain('This happens when');
  });
});

describe('the way back to the tabs', () => {
  const become = async (next: Record<string, unknown>) => {
    mockServer = { ...mockServer, ...next };
    await act(async () => tree.update(<SignedOutSync />));
  };

  it('is taken once, when it happens', async () => {
    await act(async () => { tree = create(<SignedOutSync />); });
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    await become({ signedOut: true });
    await become({ signedOut: true });
    expect(mockRouter.dismissTo.mock.calls).toEqual([['/(tabs)']]);
  });

  it('is not taken by a phone that starts signed out', async () => {
    mockServer = { ...mockServer, hydrated: false };
    await act(async () => { tree = create(<SignedOutSync />); });
    await become({ hydrated: true, signedOut: true });
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
  });
});
