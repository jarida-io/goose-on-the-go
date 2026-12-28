/** A guest reads the morning news, and is not offered to start or run it, which the Pond refuses them. */

import '@/services/i18n';
import React from 'react';
import { registerIcons } from '@jarida/ink';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import type { Caller } from '@/models/caller';
import type { Brief } from '@/models/my-goose';
import { ThemeProvider } from '@/providers/theme-provider';
import { setCaller } from '@/view-models/use-caller';
import { OlderNews } from '../older-news';

let mockBriefs: Brief[] = [];
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/components/patterns/markdown', () => ({ Markdown: ({ source }: { source: string }) => source }));
jest.mock('@/view-models/use-briefs', () => ({
  useBriefs: () => ({ data: { briefs: mockBriefs, asking: mockBriefs.length }, loading: false, error: null, starting: false, actions: {} }),
}));
jest.mock('@/services/haptics', () => ({
  selectionTick: jest.fn().mockResolvedValue(undefined),
  tap: jest.fn().mockResolvedValue(undefined),
  toggle: jest.fn().mockResolvedValue(undefined),
  confirm: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const Glyph = () => null;
registerIcons({ refresh: Glyph, 'file-text': Glyph });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GUEST: Caller = { memberId: 'sam', role: 'guest' };
const MEMBER: Caller = { memberId: 'liz', role: 'member' };
const BRIEF: Brief = { scheduleId: 's', name: 'Morning news', prompt: 'the news', text: 'Rain by noon.', at: '2026-12-20T07:00:00Z', earlier: [] };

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
const buttons = () => tree.root.findAll((n) => typeof n.type !== 'string' && typeof n.props.onPress === 'function', { deep: false }).length;

async function draw(caller: Caller, briefs: Brief[]) {
  mockBriefs = briefs;
  await act(async () => {
    setCaller(caller);
    tree = create(
      <ThemeProvider>
        <OlderNews />
      </ThemeProvider>,
    );
  });
}

it('says why a guest cannot start it', async () => {
  await draw(GUEST, []);
  expect(text()).toContain('Someone who lives here can start the morning news.');
  expect(buttons()).toBe(0);
});

it('shows a guest what was written, with nothing to run', async () => {
  await draw(GUEST, [BRIEF]);
  expect(text()).toContain('Rain by noon.');
  expect(buttons()).toBe(0);
});

it('offers a member both', async () => {
  await draw(MEMBER, []);
  expect(buttons()).toBe(1);
  await act(async () => tree.unmount());
  await draw(MEMBER, [BRIEF]);
  expect(buttons()).toBe(1);
});
