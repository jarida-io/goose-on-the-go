/**
 * Where a notice lands: each screen shows the very thing the notice named, or says it is no longer
 * there. A route that only opened the right list left the reader to find it.
 */

import '@/services/i18n';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import GooseCardsScreen from '@/app/(stack)/goose-cards';
import GooseTodoScreen from '@/app/(stack)/goose-todo';
import ScheduleScreen from '@/app/(stack)/schedule';
import ScheduleDetailScreen from '@/app/(stack)/schedule-detail';
import SuggestionsScreen from '@/app/(stack)/suggestions';
import VisionEventsScreen from '@/app/(stack)/vision-events';
import { InkChip } from '@/components/ui/ink';
import { ThemeProvider } from '@/providers/theme-provider';
import { useVisionEvents } from '@/view-models/use-vision-events';

const mockPush = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};
const mockRouter = { push: mockPush, back: jest.fn(), setParams: mockSetParams };
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: () => undefined,
  useRouter: () => mockRouter,
  useNavigation: () => ({ setOptions: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, connectionState: 'local', isScreenReal: () => true }),
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn() }));
jest.mock('@/services/api-client', () => ({ api: { listProfiles: jest.fn().mockResolvedValue([]) } }));
jest.mock('@/services/haptics', () => ({ toggle: jest.fn(), selectionTick: jest.fn(), tap: jest.fn() }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));

// The parts below a screen that load native modules, or are another test's business.
jest.mock('@/components/patterns/unified-schedules', () => ({ UnifiedSchedulesView: () => null }));
jest.mock('@/components/patterns/schedule-form-sheet', () => ({ ScheduleFormSheet: () => null }));
jest.mock('@/components/patterns/schedule-run-row', () => ({ RunRow: () => null }));
jest.mock('@/components/patterns/vision-event-row', () => ({ VisionEventRow: () => null }));
jest.mock('@/components/patterns/vision-event-sheet', () => ({ VisionEventSheet: () => null }));
jest.mock('@/components/goose/idea-cards', () => ({ IdeaCardSetView: () => null }));
jest.mock('@/components/goose/hook-picker', () => ({ HookPicker: () => null }));
jest.mock('@/components/goose/send-to-chat', () => ({ SendToChat: () => null }));
jest.mock('@/components/goose/following', () => ({ GroupRow: () => null, InsetGroup: () => null }));
jest.mock('@/components/goose/todo-parts', () => ({ LocationSheet: () => null, hookIcon: () => 'bell', useHookWords: () => () => '' }));

let mockProposals: { id: string; summary: string; rationale: string; expires: string | null }[] = [];
let mockProposalsLoading = false;
jest.mock('@/view-models/use-proposals', () => ({
  useProposals: () => ({
    data: { rows: mockProposals }, loading: mockProposalsLoading, error: null, failed: false, deciding: null,
    actions: { refresh: jest.fn(), decide: jest.fn() },
  }),
}));
jest.mock('@/view-models/use-hub', () => ({ useHub: () => ({ hub: { ideaCards: true } }) }));
let mockCards: { id: string }[] = [];
jest.mock('@/view-models/use-idea-cards', () => ({
  useIdeaCards: () => ({ cards: mockCards, loading: false, failed: false, error: null, actions: { reload: jest.fn() } }),
}));
let mockTodo: { todo: null; missing: boolean } = { todo: null, missing: false };
jest.mock('@/view-models/use-todos', () => ({
  useTodo: () => mockTodo,
  useTodos: () => ({ sources: { places: [], watched: [] }, data: {}, access: null, actions: {} }),
}));
jest.mock('@/view-models/use-anchors', () => ({ useAnchor: () => ({ data: null }) }));
let mockExtras: { id: string; url: string }[] = [];
const extra = (id: string) => ({ id, url: 'rtsp://camera.test/1' });
jest.mock('@/view-models/use-pond-settings', () => ({
  usePondSettings: () => ({ settings: { vision_camera_id: 'main', vision_extra_cameras: mockExtras }, failed: false, error: null, actions: { refresh: jest.fn() } }),
}));
jest.mock('@/view-models/use-rules', () => ({ useCreateRule: () => ({ saving: false, create: jest.fn() }) }));
jest.mock('@/view-models/use-faces', () => ({ useFaces: () => ({ nameOf: () => null }) }));
jest.mock('@/view-models/use-vision-events', () => ({
  useVisionEvents: jest.fn(() => ({
    data: { events: [], filter: 'all', unacknowledged: 0 }, live: true, streamBlocked: false, loading: false, error: null, failed: false,
    acknowledging: null, actions: { refresh: jest.fn(), setFilter: jest.fn() },
  })),
}));

const mockRun = (id: string) => ({ id, schedule_id: 's1', status: 'completed', started_at: '2026-12-24T07:00:00Z', result: `answer ${id}` });
let mockRuns: ReturnType<typeof mockRun>[] = [];
const mockUseDetail = jest.fn();
jest.mock('@/view-models/use-schedule-detail', () => ({
  useScheduleDetail: (...args: unknown[]) => {
    mockUseDetail(...args);
    return {
      schedule: null, loading: false, missing: true, error: null, failed: false, notice: null,
      runs: { data: { runs: mockRuns }, loading: false, error: null, failed: false },
      actions: { refresh: jest.fn(), refreshRuns: jest.fn() },
    };
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
async function open(Screen: React.ComponentType, params: Record<string, string>) {
  mockParams = params;
  await act(async () => {
    tree = create(<ThemeProvider><Screen /></ThemeProvider>);
  });
}
const text = () =>
  tree.root
    .findAll((n) => typeof n.type === 'string' && typeof n.props.children === 'string')
    .map((n) => n.props.children as string)
    .join('\n');
/** The stand-ins drawn for a mocked part, told apart by a prop only it is given. */
const given = (prop: string) => tree.root.findAll((n) => typeof n.type === 'function' && prop in n.props).map((n) => n.props);

beforeEach(() => {
  jest.clearAllMocks();
  mockProposalsLoading = false;
  mockExtras = [];
});
afterEach(async () => act(async () => tree.unmount()));

describe('a suggestion', () => {
  const row = (id: string) => ({ id, summary: `Suggestion ${id}`, rationale: 'why', expires: null });
  const GONE = 'has been answered or has expired';

  it('is shown first', async () => {
    mockProposals = [row('p1'), row('p2')];
    await open(SuggestionsScreen, { id: 'p2' });
    expect(text().indexOf('Suggestion p2')).toBeLessThan(text().indexOf('Suggestion p1'));
    expect(text()).not.toContain(GONE);
  });

  it('is said to be answered or expired once it is not there, and not while the list loads', async () => {
    mockProposals = [row('p1')];
    await open(SuggestionsScreen, { id: 'p9' });
    expect(text()).toContain(GONE);
    await act(async () => tree.unmount());
    mockProposals = [];
    mockProposalsLoading = true;
    await open(SuggestionsScreen, { id: 'p9' });
    expect(text()).not.toContain(GONE);
  });

  it('is not missed when the page is opened from the menu', async () => {
    mockProposals = [];
    await open(SuggestionsScreen, {});
    expect(text()).not.toContain(GONE);
  });
});

describe('an idea card', () => {
  it('is handed to the set as the one to show first, or said to be gone', async () => {
    mockCards = [{ id: 'c1' }, { id: 'c2' }];
    await open(GooseCardsScreen, { card: 'c2' });
    expect(given('vm')[0].named).toEqual({ id: 'c2' });
    expect(text()).not.toContain('The idea you opened is no longer here');
    await act(async () => tree.unmount());
    await open(GooseCardsScreen, { card: 'c9' });
    expect(text()).toContain('The idea you opened is no longer here');
  });
});

describe('a reminder', () => {
  it('that has been deleted is said to be gone, rather than drawn as a blank form', async () => {
    mockTodo = { todo: null, missing: true };
    await open(GooseTodoScreen, { id: 't1' });
    expect(text()).toContain('This is no longer in your to-dos or reminders.');
  });
});

describe('what a camera saw', () => {
  it("is read from the camera the notice names, and the settings' own without one", async () => {
    await open(VisionEventsScreen, { camera: 'Back yard' });
    expect(useVisionEvents).toHaveBeenLastCalledWith('Back yard');
    await act(async () => tree.unmount());
    await open(VisionEventsScreen, {});
    expect(useVisionEvents).toHaveBeenLastCalledWith('main');
  });

  const choose = (camera: string) =>
    act(async () => tree.root.findAllByType(InkChip).find((chip) => chip.props.children === camera)?.props.onPress());

  it('starts on the camera the notice names among several, and moves to another when it is chosen', async () => {
    mockExtras = [extra('Back yard'), extra('Gate')];
    await open(VisionEventsScreen, { camera: 'Back yard' });
    expect(useVisionEvents).toHaveBeenLastCalledWith('Back yard');
    expect(tree.root.findAllByType(InkChip).filter((chip) => chip.props.selected).map((chip) => chip.props.children)).toContain('Back yard');
    await choose('main');
    expect(useVisionEvents).toHaveBeenLastCalledWith('main');
  });

  it("goes back to the camera the notice names, not the main one, when the chosen one is taken away", async () => {
    mockExtras = [extra('Gate')];
    await open(VisionEventsScreen, { camera: 'Back yard' });
    await choose('Gate');
    expect(useVisionEvents).toHaveBeenLastCalledWith('Gate');
    mockExtras = [extra('Shed')];
    await act(async () => tree.update(<ThemeProvider><VisionEventsScreen /></ThemeProvider>));
    expect(useVisionEvents).toHaveBeenLastCalledWith('Back yard');
  });

  it("is never another camera's when the name cannot be read", async () => {
    await open(VisionEventsScreen, { camera: 'x'.repeat(129) });
    expect(useVisionEvents).toHaveBeenLastCalledWith(null);
    expect(text()).toContain('no camera is shown in its place');
  });
});

describe('a schedule that ran', () => {
  it('goes on from the list to the schedule with the run it named', async () => {
    await open(ScheduleScreen, { schedule_id: 's1', run_id: 'r2' });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(stack)/schedule-detail', params: { id: 's1', run: 'r2' } });
    expect(mockSetParams).toHaveBeenCalledWith({ schedule_id: undefined, run_id: undefined });
  });

  it('shows the run, opened, though the schedule itself is gone', async () => {
    mockRuns = [mockRun('r1'), mockRun('r2')];
    await open(ScheduleDetailScreen, { id: 's1', run: 'r2' });
    expect(mockUseDetail).toHaveBeenLastCalledWith('s1', 'r2');
    expect(given('startOpen').map((p) => [p.run.id, p.startOpen])).toEqual([['r2', true]]);
    expect(text()).toContain('From the notification');
    expect(text()).not.toContain('no longer');
  });

  it('says the schedule is gone when its run is gone too', async () => {
    mockRuns = [];
    await open(ScheduleDetailScreen, { id: 's1', run: 'r2' });
    expect(text()).toContain('no longer');
  });
});
