/** Debug, for somebody who may look and not change; and the link to it, which a release build cannot open. */

import '@/services/i18n';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import Debug from '@/app/(stack)/debug';
import Developer from '@/app/(stack)/developer';
import { InkSwitch } from '@/components/ui/ink';
import type { Caller } from '@/models/caller';
import { ThemeProvider } from '@/providers/theme-provider';
import { setCaller } from '@/view-models/use-caller';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/components/patterns/server-status', () => ({ ServerStatus: () => null }));
jest.mock('@/components/patterns/conversation-telemetry', () => ({ TelemetryCard: () => null, TurnsSheet: () => null }));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn() }));
jest.mock('@/providers/server-provider', () => ({ MIGRATION_SCREENS: [], useServer: () => ({ serverUrl: 'https://pond' }) }));
jest.mock('@/view-models/use-debug', () => ({
  useDebug: () => ({
    data: {
      testPond: true, debug: false, items: [], timings: [], deviceNames: new Map(), skipped: 0, stream: 'refused',
      chat: { model_id: 'gguf/new-model', rollback: { model_id: 'gguf/steady-model' } },
    },
    busy: { debug: false, rollback: false },
    actions: {},
  }),
}));
jest.mock('@/view-models/use-conversation-telemetry', () => ({ useConversationTelemetry: () => ({ data: {} }), useConversationTurns: () => ({}) }));
jest.mock('@/view-models/use-model-library', () => ({ roleLabelKey: () => 'debug.models.none', useModelLibrary: () => ({ models: [] }) }));
jest.mock('@/services/haptics', () => ({ tap: jest.fn(), toggle: jest.fn(), selectionTick: jest.fn() }));
jest.mock('expo-router', () => ({ Redirect: () => null, useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const world = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean; __DEV__?: boolean };
world.IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    setCaller(undefined);
  });
  world.__DEV__ = true;
  jest.restoreAllMocks();
});

async function draw(Page: React.ComponentType, caller?: Caller): Promise<string> {
  await act(async () => {
    setCaller(caller);
    tree = create(
      <ThemeProvider>
        <Page />
      </ThemeProvider>,
    );
  });
  const text = (node: ReactTestInstance | string): string => (typeof node === 'string' ? node : node.children.map(text).join(' '));
  return text(tree.root);
}
const ROLLBACK = 'Back to';

it('shows a guest the switch and the model without a way to change them, and says why', async () => {
  const said = await draw(Debug, { memberId: 'sam', role: 'guest' });
  expect(tree.root.findByType(InkSwitch).props.disabled).toBe(true);
  expect(said).toContain("Only your Pond's owner can change this.");
  expect(said).toContain('Only people who live here');
  expect(said).toContain("Only your Pond's owner can read its log.");
  expect(said).not.toContain(ROLLBACK);
});

it('leaves a member the way back to the last model, as the Pond does', async () => {
  expect(await draw(Debug, { memberId: 'liz', role: 'member' })).toContain(ROLLBACK);
  expect(tree.root.findByType(InkSwitch).props.disabled).toBe(true);
});

it('leaves the owner both', async () => {
  expect(await draw(Debug, { memberId: 'jerry', role: 'owner' })).toContain(ROLLBACK);
  expect(tree.root.findByType(InkSwitch).props.disabled).toBe(false);
});

it('links to Debug only from a build that can open it', async () => {
  expect(await draw(Developer)).toContain('Debug');
  await act(async () => tree.unmount());
  world.__DEV__ = false;
  expect(await draw(Developer)).not.toContain('Debug');
});
