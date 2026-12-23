/** What an empty Chat tab says to somebody the Pond holds little for: a phone linked to nobody, and a guest. */

import '@/services/i18n';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import Conversations from '@/app/(tabs)/chat/index';
import type { Caller } from '@/models/caller';
import { ThemeProvider } from '@/providers/theme-provider';
import { setCaller } from '@/view-models/use-caller';
import type { HistoryTab } from '@/view-models/use-chat-history';

let mockTab: HistoryTab = 'phone';
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/providers/chrome-provider', () => ({
  useBottomBarInset: () => 0,
  useChromeRestore: () => jest.fn(),
  useChromeScroll: () => ({ onScroll: jest.fn(), scrollEventThrottle: 16 }),
}));
jest.mock('@/view-models/use-chat-history', () => ({
  useChatHistory: () => ({
    data: { cards: [], sections: [], total: 0, query: '', filter: 'all', tab: mockTab, tabs: ['all', mockTab], view: 'grid' },
    loading: false,
    failed: false,
    error: null,
    actions: { refresh: jest.fn() },
  }),
}));
jest.mock('@/view-models/use-content-state', () => ({ useContentState: () => 'empty' }));
jest.mock('@/components/patterns/conversation-list', () => ({ ConversationList: () => null }));
jest.mock('@/components/patterns/conversation-wall', () => ({
  WALL_GUTTER: 0,
  ConversationWall: ({ header, empty }: { header: React.ReactNode; empty: React.ReactNode }) => (
    <>
      {header}
      {empty}
    </>
  ),
}));
jest.mock('@/components/patterns/chrome-puck', () => ({ PUCK_SIZE: 0, ChromePuck: () => null }));
jest.mock('@/components/patterns/chrome-pill', () => ({ ChromePill: () => null }));
jest.mock('@/components/patterns/wall-dock', () => ({ DOCK_GAP: 0, WallDock: () => null }));
jest.mock('@/components/patterns/wall-menu', () => ({ WallMenu: () => null }));
jest.mock('@/components/patterns/wall-selection-bar', () => ({ WallSelectionBar: () => null }));
jest.mock('@/services/haptics', () => ({ tap: jest.fn(), toggle: jest.fn(), selectionTick: jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useFocusEffect: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    setCaller(undefined);
  });
  jest.restoreAllMocks();
});

async function read(tab: HistoryTab, caller: Caller | undefined): Promise<string> {
  mockTab = tab;
  await act(async () => {
    setCaller(caller);
    tree = create(
      <ThemeProvider>
        <Conversations />
      </ThemeProvider>,
    );
  });
  const text = (node: ReactTestInstance | string): string => (typeof node === 'string' ? node : node.children.map(text).join(' '));
  return text(tree.root);
}

it('says a phone is linked to nobody rather than that there are no conversations', async () => {
  expect(await read('phone', { memberId: null, role: null })).toContain("This phone isn't linked to anyone here");
});

it('promises a guest only their own from another screen', async () => {
  expect(await read('other', { memberId: 'sam', role: 'guest' })).toContain('Conversations you start on another screen');
});

it('tells a guest which of the room’s conversations they would see', async () => {
  expect(await read('room', { memberId: 'sam', role: 'guest' })).toContain('when it knows your voice');
});

it('reads as before to a member, and before the Pond has said who this is', async () => {
  expect(await read('room', { memberId: 'liz', role: 'member' })).toContain('What is said to your Pond out loud');
  await act(async () => tree.unmount());
  expect(await read('phone', undefined)).not.toContain('linked');
});
