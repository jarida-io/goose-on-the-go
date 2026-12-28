/**
 * A phone linked to nobody sees one explanation, and the way to link it, where a page is kept for
 * one person. Until the Pond has said who the phone is, and for a member, the page itself shows.
 */

import '@/services/i18n';
import React from 'react';
import { registerIcons } from '@jarida/ink';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import MyGooseTab from '@/app/(tabs)/goose';
import GooseNews from '@/app/(stack)/goose-news';
import Reminders from '@/app/(stack)/reminders';
import Saved from '@/app/(stack)/saved';
import SavedItem from '@/app/(stack)/saved-item';
import WebWatch from '@/app/(stack)/web-watch';
import WebWatches from '@/app/(stack)/web-watches';
import type { Caller } from '@/models/caller';
import { api } from '@/services/api-client';
import { ThemeProvider } from '@/providers/theme-provider';
import { setCaller } from '@/view-models/use-caller';

const mockPush = jest.fn();
const mockRead = jest.fn();
/** Every page's view-model: reading is noted, and nothing has arrived. */
const mockPage = () => {
  mockRead();
  return { loading: true, error: null, data: { watches: [], items: [], collections: [], collection: null }, actions: {} };
};

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn() }));
jest.mock('expo-web-browser', () => ({}));
jest.mock('@/components/goose/send-to-chat', () => ({ SendToChat: () => null }));
jest.mock('@/components/patterns/markdown', () => ({ Markdown: () => null }));
jest.mock('@/components/goose/hub-my-goose', () => ({ HubMyGoose: () => null }));
jest.mock('@/components/goose/older-my-goose', () => ({ OlderMyGoose: () => null }));
jest.mock('@/components/goose/hub-news', () => ({ HubNews: () => null }));
jest.mock('@/components/goose/older-news', () => ({ OlderNews: () => null }));
jest.mock('@/components/goose/places', () => ({ PlacesList: () => null, SavePlaceHere: () => null }));
jest.mock('@/components/goose/todo-parts', () => ({ LocationSheet: () => null, openTodo: jest.fn() }));
jest.mock('@/components/goose/hub-parts', () => ({ ScreenScroll: () => null, SectionHead: () => null, RoundButton: () => null }));
jest.mock('@/view-models/use-content-state', () => ({ useContentState: () => 'loading' }));
jest.mock('@/view-models/use-hub', () => ({ useHub: () => ({ ...mockPage(), state: 'absent' }) }));
jest.mock('@/view-models/use-web-watches', () => ({ WATCH_INTERVALS: [], useWebWatches: () => mockPage(), useWebWatch: () => mockPage() }));
jest.mock('@/view-models/use-saved-items', () => ({ useSavedItems: () => mockPage(), useSavedItem: () => mockPage() }));
jest.mock('@/view-models/use-todos', () => ({
  useTodos: () => ({ ...mockPage(), data: { asking: [], upcoming: [], offers: [], done: [], open: [] }, sources: { places: [] } }),
}));
jest.mock('@/services/haptics', () => ({
  selectionTick: jest.fn().mockResolvedValue(undefined),
  tap: jest.fn().mockResolvedValue(undefined),
  toggle: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({ id: 'one' }),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const Glyph = () => null;
registerIcons({ users: Glyph, link: Glyph, bell: Glyph, eye: Glyph, folder: Glyph });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const drawn: ReactTestRenderer[] = [];
afterEach(() =>
  act(() => {
    drawn.splice(0).forEach((tree) => tree.unmount());
    setCaller(undefined);
  }),
);
const self = jest.spyOn(api, 'deviceSelf');
beforeEach(() => {
  jest.clearAllMocks();
  self.mockReturnValue(new Promise(() => {}));
});

async function draw(Page: React.ComponentType, caller: Caller | undefined): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    setCaller(caller);
    tree = create(
      <ThemeProvider>
        <Page />
      </ThemeProvider>,
    );
  });
  drawn.push(tree);
  return tree;
}

function words(node: ReactTestInstance | string): string {
  return typeof node === 'string' ? node : node.children.map(words).join(' ');
}

const TITLE = "This phone isn't linked to anyone here";
const SEVERAL: Caller = { memberId: null, role: null };
const ALONE: Caller = { memberId: null, role: 'owner' };

const PAGES: [string, React.ComponentType][] = [
  ['My Goose', MyGooseTab],
  ['News', GooseNews],
  ['Reminders', Reminders],
  ['Web watches', WebWatches],
  ['One watch', WebWatch],
  ['Saved', Saved],
  ['One saved card', SavedItem],
];

it.each(PAGES)('%s says the phone is linked to nobody, and asks the Pond for nothing', async (_name, Page) => {
  const tree = await draw(Page, SEVERAL);
  expect(words(tree.root)).toContain(TITLE);
  expect(mockRead).not.toHaveBeenCalled();
});

it.each(PAGES)('%s shows itself to a member, and before the Pond has said who this is', async (_name, Page) => {
  for (const caller of [undefined, { memberId: 'liz', role: 'guest' as const }]) {
    const tree = await draw(Page, caller);
    expect(words(tree.root)).not.toContain(TITLE);
  }
  expect(mockRead).toHaveBeenCalled();
});

// In a home of one the Pond reads My Goose as the one member's, and still keeps no watches or cards for the phone.
it('follows the Pond in a home of one', async () => {
  expect(words((await draw(MyGooseTab, ALONE)).root)).not.toContain(TITLE);
  expect(words((await draw(WebWatches, ALONE)).root)).toContain(TITLE);
  expect(words((await draw(Saved, ALONE)).root)).toContain(TITLE);
});

it('offers pairing again, which links the phone', async () => {
  const tree = await draw(WebWatches, SEVERAL);
  const [button] = tree.root.findAll((n) => typeof n.props.onPress === 'function' && words(n).includes('Pair this phone again'));
  await act(async () => button.props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/(stack)/pond-pairing');
});

it('gives way to the page once the phone is linked', async () => {
  self.mockResolvedValue({ device_id: 'phone', profile: { id: 'liz', display_name: 'Liz' }, role: 'member' });
  const tree = await draw(WebWatches, SEVERAL);
  expect(words(tree.root)).not.toContain(TITLE);
});
