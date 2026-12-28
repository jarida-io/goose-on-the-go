/**
 * Every screen with a list from the Pond, drawn over its real view-model with the client mocked:
 * a first read that got no answer is never "you have none", it is said once, and a read that
 * worked and found nothing still says so.
 */

import i18n from '@/services/i18n';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import AddUsers from '@/app/(stack)/add-users';
import Faces from '@/app/(stack)/faces';
import GooseAnchor from '@/app/(stack)/goose-anchor';
import GooseFacts from '@/app/(stack)/goose-facts';
import GooseIdea from '@/app/(stack)/goose-idea';
import GooseInterest from '@/app/(stack)/goose-interest';
import GooseSearch from '@/app/(stack)/goose-search';
import GooseSection from '@/app/(stack)/goose-section';
import GooseTodos from '@/app/(stack)/goose-todos';
import GooseWork from '@/app/(stack)/goose-work';
import PondConnections from '@/app/(stack)/pond-connections';
import PondTasks from '@/app/(stack)/pond-tasks';
import Sessions from '@/app/(stack)/sessions';
import Model from '@/app/(stack)/settings-model';
import ModelCatalog from '@/app/(stack)/settings-model-catalog';
import ModelHelper from '@/app/(stack)/settings-model-helper';
import ModelRole from '@/app/(stack)/settings-model-role';
import PromptTemplates from '@/app/(stack)/settings-prompt-templates';
import VoiceMatch from '@/app/(stack)/voice-match';
import SetupRooms from '@/app/(onboarding)/setup-rooms';
import { HubMyGoose } from '@/components/goose/hub-my-goose';
import { HubNews } from '@/components/goose/hub-news';
import { OlderIdeas } from '@/components/goose/older-ideas';
import { OlderMyGoose } from '@/components/goose/older-my-goose';
import { RoutineDevices } from '@/components/patterns/routine-devices';
import { InkSearchField, InkSegmented } from '@/components/ui/ink';
import { HUB_PARTS, type MeHub } from '@/models/hub';
import { ThemeProvider } from '@/providers/theme-provider';
import type { TranslationKey } from '@/services/i18n';
import { setCaller } from '@/view-models/use-caller';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/components/patterns/goose', () => ({ Goose: () => null }));
jest.mock('@/components/patterns/markdown', () => ({ Markdown: () => null }));
jest.mock('@/components/patterns/web-watch-guided-sheet', () => ({ WebWatchGuidedSheet: () => null }));
jest.mock('@/components/goose/send-to-chat', () => ({ SendToChat: () => null }));
jest.mock('@/components/goose/hub-picture', () => ({ HubPicture: () => null }));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn(), useChoice: () => jest.fn() }));
jest.mock('@/providers/chrome-provider', () => ({ useChromeScroll: () => ({ onScroll: () => {} }), useBottomBarInset: () => 0 }));
jest.mock('@/view-models/use-pull-to-refresh', () => ({
  usePullToRefresh: () => ({ refreshing: false, onRefresh: () => {} }),
  useReloadOnPull: () => {},
}));
jest.mock('@/services/haptics', () => new Proxy({}, { get: () => () => Promise.resolve() }));
jest.mock('@/services/install-id', () => ({ getInstallId: () => Promise.resolve('this-phone') }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: () => {}, back: () => {} },
    useRouter: () => ({ push: () => {} }),
    useNavigation: () => ({ setOptions: () => {} }),
    useIsFocused: () => true,
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
    useLocalSearchParams: () => ({ id: 'one', role: 'chat', category: 'tech' }),
    Stack,
  };
});
// One read on arrival, and no polling after it.
jest.mock('@/view-models/use-live', () => ({
  ...jest.requireActual('@/view-models/use-live'),
  useLive: (read: () => Promise<unknown>, _delay: unknown, enabled = true) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      if (enabled) void read();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled]);
  },
}));

jest.mock('@/view-models/use-admin-gate', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const { api } = jest.requireMock('@/services/api-client');
  const open = { gate: { phase: 'unlocked' }, source: { tasks: () => api.tasks() }, noteFailure: () => false, touch: () => {} };
  return {
    ...jest.requireActual('@/view-models/use-admin-gate'),
    useAdminGate: () => open,
    useAdminLoad: (load: () => Promise<void>) => useEffect(() => void load(), [load]),
  };
});

let mockConnection = 'local';
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, connectionState: mockConnection, serverUrl: 'http://pond', isScreenReal: () => true, retryNow: () => {} }),
}));

const mockHub = {} as MeHub;
jest.mock('@/view-models/use-hub', () => ({ useHub: () => ({ state: 'served', served: true, hub: mockHub, recheck: () => Promise.resolve() }) }));
Object.assign(mockHub, Object.fromEntries(HUB_PARTS.map((part) => [part, true])), { version: 1, cards: [], checkIns: true, ideaCards: true });

const mockFeed = { state: 'idle', stories: [], digest: null, lastWrittenAt: null, blocked: null };
/** What each read answers on a Pond that has nothing; a list, unless it is named here. */
const mockNothing: Record<string, unknown> = {
  portrait: null,
  news: mockFeed,
  newsFor: mockFeed,
  hookSources: { places: [], sources: [] },
  ideas: { ideas: [], state: 'idle' },
  ideaCards: { cards: [], set: { state: 'none', madeAt: null, ahead: null } },
  facts: { facts: [], limit: 40 },
  captures: { settings: {}, captures: [] },
  listFaces: { available: true, people: [], defaultThreshold: 0.5, faceOnly: false },
  voicePrints: { model: { state: 'ready', progress: null, credit: '' }, members: [] },
  modelMemoryStatus: null,
  diskUsage: null,
  matterStatus: null,
  listSuggestions: { suggestions: [] },
  connections: { wifi: { ssid: null, state: 'disconnected' }, bluetooth: { state: 'ready' }, can_change: { allowed: true, reason: null } },
  bluetoothDevices: { powered: true, discoverable: false, devices: [] },
  wifiNetworks: { networks: [] },
  deviceSelf: { device_id: 'phone', profile: { id: 'ada', display_name: 'Ada' }, role: 'member' },
  anchor: {
    id: 'one', kind: 'trip', title: 'Diani', state: 'active', mine: true, place: null, startsAt: null, endsAt: null,
    sharedBy: null, shares: [], facts: [], deliverables: [], job: null,
  },
};
/** The reads that get no answer: all of them, or the ones named. */
let mockDown: 'all' | string[] = [];
/** The reads the Pond keeps for its owner. */
let mockOwnerOnly: string[] = [];
jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: new Proxy(
    {},
    {
      get: (_api, read: string) => () =>
        mockDown === 'all' || mockDown.includes(read)
          ? Promise.reject(new TypeError('Network request failed'))
          : mockOwnerOnly.includes(read)
          ? Promise.reject(new (jest.requireActual('@/services/api-client').ApiError)('refused', 403, null, null, { who_can_grant: 'owner' }))
          : Promise.resolve(read in mockNothing ? mockNothing[read] : []),
    },
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
let page: React.ReactElement;
const wrapped = () => <ThemeProvider>{React.cloneElement(page)}</ThemeProvider>;
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

async function draw(element: React.ReactElement, down: 'all' | string[], connection: 'local' | 'offline') {
  mockDown = down;
  mockConnection = connection;
  page = element;
  await act(async () => {
    setCaller({ memberId: 'ada', role: 'member' });
    tree = create(wrapped());
  });
  await settle();
}
/** The Pond goes away with the page open. */
async function drop() {
  mockConnection = 'offline';
  await act(async () => tree.update(wrapped()));
}
beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    setCaller(undefined);
  });
  mockOwnerOnly = [];
  jest.restoreAllMocks();
});

const words = (node: ReactTestInstance | string): string => (typeof node === 'string' ? node : node.children.map(words).join(' '));
const text = () => words(tree.root);
const times = (phrase: string) => text().split(phrase).length - 1;
const WAITING = 'Waiting for your Pond';
const FAILED = 'This did not load';
const press = (label: string) =>
  act(async () => {
    const found = tree.root.findAll((n) => typeof n.props.onPress === 'function' && (n.props.accessibilityLabel === label || words(n).trim() === label));
    await found[0].props.onPress();
  });

const Routine = () => <RoutineDevices value={{}} onChange={() => {}} />;
const Hub = () => <HubMyGoose hub={mockHub} />;

// That page's words are written in the page, not in the catalogue.
const NOT_CONNECTED = 'Not connected';
const NO_BLUETOOTH = 'No Bluetooth devices';
type Phrase = TranslationKey | { words: string };

/** Each page, and what it says when there is nothing. */
const PAGES: [string, React.ComponentType, Phrase[]][] = [
  ['To-dos', GooseTodos, ['goose.todos.emptyTitle']],
  ['Faces', Faces, ['faces.emptyTitle']],
  ['Voice Match', VoiceMatch, ['voiceMatch.emptyTitle']],
  ['News', HubNews, ['goose.news.emptyTitle']],
  ['Work', GooseWork, ['goose.work.waitingEmpty', 'goose.work.logEmpty']],
  ['Prompt templates', PromptTemplates, ['promptTemplates.emptyTitle']],
  ['People', AddUsers, ['people.empty']],
  ['Conversations', Sessions, ['sessions.emptyTitle']],
  ['One interest', GooseInterest, ['goose.interest.notFollowing']],
  ['One section', GooseSection, ['goose.section.emptyTitle']],
  ['One idea', GooseIdea, ['goose.ideas.missing']],
  ['A model role', ModelRole, ['models.library.noCandidates']],
  ['One model', Model, ['models.library.empty']],
  ['A helper model', ModelHelper, ['models.library.empty']],
  ['The model catalogue', ModelCatalog, ['models.library.noResults']],
  ['Setup rooms', SetupRooms, ['setupRooms.rooms.none']],
  ['Routine devices', Routine, ['schedule.form.noSwitchable']],
  ['Older ideas', OlderIdeas, ['myGoose.ideas.emptyTitle']],
  ['Older My Goose', OlderMyGoose, ['myGoose.quiet']],
  ['Wi-Fi and Bluetooth', PondConnections, [{ words: NOT_CONNECTED }, { words: NO_BLUETOOTH }]],
];
const none = (phrases: Phrase[]) => phrases.map((p) => (typeof p === 'string' ? i18n.t(p as 'people.empty') : p.words));

// First, while the model list, which every Models page shares, has never been read.
it.each(PAGES)('%s says once that it is waiting when the first read got no answer', async (_name, Page, keys) => {
  await draw(<Page />, 'all', 'offline');
  expect(times(WAITING)).toBe(1);
  expect(text()).not.toContain(FAILED);
  for (const phrase of none(keys)) expect(text()).not.toContain(phrase);
});

it.each(PAGES)('%s says once that it did not load when the Pond is there', async (_name, Page, keys) => {
  await draw(<Page />, 'all', 'local');
  expect(times(FAILED)).toBe(1);
  for (const phrase of none(keys)) expect(text()).not.toContain(phrase);
});

it.each(PAGES)('%s says there is nothing once that was read', async (_name, Page, keys) => {
  await draw(<Page />, [], 'local');
  expect(times(FAILED) + times(WAITING)).toBe(0);
  for (const phrase of none(keys)) expect(text()).toContain(phrase);
});

it.each([
  ['Faces', Faces, 'faces.emptyTitle'],
  ['Voice Match', VoiceMatch, 'voiceMatch.emptyTitle'],
] as [string, React.ComponentType, TranslationKey][])('%s shows one block when an empty list loses its Pond', async (_name, Page, key) => {
  await draw(<Page />, [], 'local');
  await drop();
  expect(times(WAITING)).toBe(1);
  expect(text()).not.toContain(none([key])[0]);
});

it('shows one block for news that had said why there is none, when the Pond goes away', async () => {
  mockNothing.news = { ...mockFeed, blocked: 'web_search' };
  await draw(<HubNews />, [], 'local');
  mockNothing.news = mockFeed;
  expect(text()).toContain(i18n.t('goose.news.blockedSearchTitle'));
  await drop();
  expect(times(WAITING)).toBe(1);
  expect(text()).not.toContain(i18n.t('goose.news.blockedSearchTitle'));
});

describe('counts', () => {
  it('leaves the numbers off long tasks until they are read', async () => {
    const numbers = () => tree.root.findByType(InkSegmented).props.options.map((o: { meta?: string }) => o.meta);
    await draw(<PondTasks />, 'all', 'local');
    expect(numbers()).toEqual([undefined, undefined, undefined]);
    await act(async () => tree.unmount());
    await draw(<PondTasks />, [], 'local');
    expect(numbers()).toEqual(['0', '0', '0']);
  });

  it('leaves the numbers off To-dos until they are read', async () => {
    const tabs = () => tree.root.findByType(InkSegmented).props.options.map((o: { label: string }) => o.label);
    await draw(<GooseTodos />, 'all', 'local');
    expect(tabs()).toEqual(['Open', 'Done']);
    await act(async () => tree.root.findByType(InkSegmented).props.onChange('done'));
    expect(text()).not.toContain(i18n.t('goose.todos.noneDone'));
    await act(async () => tree.unmount());
    await draw(<GooseTodos />, [], 'local');
    expect(tabs()).toEqual(['Open, 0', 'Done, 0']);
  });
});

describe('My Goose', () => {
  const quiet = () => i18n.t('goose.say.quiet');

  it('is quiet only when every part was read', async () => {
    await draw(<Hub />, 'all', 'offline');
    expect(times(WAITING)).toBe(1);
    expect(text()).not.toContain(quiet());
    await act(async () => tree.unmount());
    // The to-dos are what would need the member, and they did not arrive.
    await draw(<Hub />, ['todos', 'todoOffers', 'interests'], 'local');
    expect(times(FAILED)).toBe(1);
    expect(text()).not.toContain(quiet());
  });

  it.each([
    ['goose.find.plans', 'goose.plans.empty'],
    ['goose.find.todos', 'goose.todos.emptyHub'],
    ['goose.find.ideas', 'goose.ideaCards.empty'],
  ] as [TranslationKey, TranslationKey][])('says %s did not load rather than %s', async (chip, empty) => {
    await draw(<Hub />, 'all', 'local');
    await press(none([chip])[0]);
    expect(times(FAILED)).toBe(1);
    expect(text()).not.toContain(none([empty])[0]);
    await act(async () => tree.unmount());
    await draw(<Hub />, [], 'local');
    await press(none([chip])[0]);
    expect(text()).toContain(none([empty])[0]);
  });
});

it('says one of the two lists of work is missing beside the other', async () => {
  mockNothing.engineJobs = [{ id: 'j', subject: 'Diani plan', outcome: '', state: 'done', objections: [], createdAt: null, finishedAt: null }];
  await draw(<GooseWork />, ['intentions'], 'local');
  delete mockNothing.engineJobs;
  expect(text()).toContain('Diani plan');
  expect(times(FAILED)).toBe(1);
  expect(text()).not.toContain(i18n.t('goose.work.waitingEmpty'));
});

it('says the rules did not load on a fact sheet that did', async () => {
  await draw(<GooseFacts />, ['dontList'], 'local');
  expect(times(FAILED)).toBe(1);
  expect(text()).not.toContain(i18n.t('goose.dont.empty'));
});

it('says nothing matches only of lists it has read', async () => {
  const search = () => act(async () => tree.root.findByType(InkSearchField).props.onChange('zebra'));
  const nothing = i18n.t('goose.search.none', { query: 'zebra' });
  await draw(<GooseSearch />, ['newsHistory'], 'local');
  await search();
  expect(times(FAILED)).toBe(1);
  expect(text()).not.toContain(nothing);
  await act(async () => tree.unmount());
  await draw(<GooseSearch />, [], 'local');
  await search();
  expect(text()).toContain(nothing);
});

it('offers another try, not "nobody else", in the share sheet when the people did not load', async () => {
  await draw(<GooseAnchor />, ['listProfiles'], 'local');
  await press(i18n.t('goose.anchor.share'));
  await settle();
  expect(times(FAILED)).toBe(1);
  expect(text()).not.toContain(i18n.t('goose.anchor.shareNobody'));
  // A sheet cannot be pulled.
  expect(text()).not.toContain(i18n.t('contentState.pullHint'));
  mockDown = [];
  await press(i18n.t('common.retry'));
  expect(text()).toContain(i18n.t('goose.anchor.shareNobody'));
});

it('does not call the Bluetooth list empty when only that read failed', async () => {
  await draw(<PondConnections />, ['bluetoothDevices'], 'local');
  expect(text()).toContain(NOT_CONNECTED);
  expect(times(FAILED)).toBe(1);
  expect(text()).not.toContain(NO_BLUETOOTH);
});

it('does not call a Bluetooth list the Pond keeps from this phone empty, or a failure to load', async () => {
  mockOwnerOnly = ['bluetoothDevices'];
  await draw(<PondConnections />, [], 'local');
  expect(times(i18n.t('contentState.refusedTitle'))).toBe(1);
  expect(text()).not.toContain(FAILED);
  expect(text()).not.toContain(NO_BLUETOOTH);
});
