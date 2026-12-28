/**
 * The Schedule tab with a list it has not read: one state block, never "none" beside "waiting for
 * your Pond", and never a zero for a list nobody counted.
 */

import '@/services/i18n';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { InkProvider } from '@jarida/ink/native';

import { UnifiedSchedulesView } from '@/components/patterns/unified-schedules';
import { InkChoice } from '@/components/ui/ink';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/services/haptics', () => ({ selectionTick: jest.fn().mockResolvedValue(undefined) }));
let mockConnection = 'local';
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, connectionState: mockConnection, isScreenReal: () => true }),
}));
jest.mock('@/components/patterns/schedule-form-sheet', () => ({ ScheduleFormSheet: () => null }));
jest.mock('@/components/patterns/automation-form-sheet', () => ({ AutomationFormSheet: () => null }));
jest.mock('@/components/patterns/visual-automation-sheet', () => ({ VisualAutomationSheet: () => null }));
jest.mock('@/components/patterns/schedule-card', () => ({ ScheduleCard: ({ schedule }: { schedule: { name: string } }) => schedule.name }));
jest.mock('@/components/patterns/automation-card', () => ({ AutomationCard: ({ rule }: { rule: { name: string } }) => rule.name }));
jest.mock('@/view-models/use-caller', () => ({ useRefusal: () => () => null }));
jest.mock('@/view-models/use-schedule-makers', () => ({ useScheduleMakers: () => ({ madeBy: () => null, oneOfSeveral: false }) }));

interface Read {
  names: string[];
  loading: boolean;
  failed: boolean;
  error: string | null;
}
const OK: Read = { names: [], loading: false, failed: false, error: null };
/** A request that got no answer: failed, with no sentence for it. */
const FAILED: Read = { ...OK, failed: true };
let mockSchedules = OK;
let mockRules = OK;
const mockActions = { refresh: jest.fn().mockResolvedValue(undefined) };
const mockItems = (read: Read) => read.names.map((name) => ({ id: name, name, kind: { type: 'agent_prompt' } }));
jest.mock('@/view-models/use-schedules', () => ({
  useSchedules: () => ({ ...mockSchedules, data: { schedules: mockItems(mockSchedules) }, actions: mockActions }),
}));
jest.mock('@/view-models/use-rules', () => ({
  useRules: () => ({ ...mockRules, data: { rules: mockItems(mockRules) }, actions: mockActions }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
const view = () => (
  <InkProvider>
    <UnifiedSchedulesView />
  </InkProvider>
);
async function show(schedules: Read, rules: Read, connection = 'local') {
  mockSchedules = schedules;
  mockRules = rules;
  mockConnection = connection;
  await act(async () => {
    if (tree) tree.update(view());
    else tree = create(view());
  });
}
afterEach(() => {
  act(() => tree.unmount());
  tree = undefined as unknown as ReactTestRenderer;
});

const words = (node: ReactTestInstance | string): string => (typeof node === 'string' ? node : node.children.map(words).join(' '));
const text = () => words(tree.root);
const times = (phrase: string) => text().split(phrase).length - 1;
const chips = () => tree.root.findAllByType(InkChoice).map((c) => c.props.children as string);
const pick = (at: number) => act(async () => tree.root.findAllByType(InkChoice)[at].props.onSelect());

const WAITING = 'Waiting for your Pond';
const FAILED_TITLE = 'This did not load';
const NO_SCHEDULES = 'No schedules yet';
const NO_RULES = 'No automations yet';

it('says once that it is waiting, and neither "none" nor a zero, when nothing was read', async () => {
  await show(FAILED, FAILED, 'offline');
  expect(times(WAITING)).toBe(1);
  expect(text()).not.toContain(NO_SCHEDULES);
  expect(text()).not.toContain(NO_RULES);
  expect(chips()).toEqual(['All', 'Clock', 'Automations']);
});

it('does not call schedules empty when only the automations were read', async () => {
  await show(FAILED, OK);
  expect(times(FAILED_TITLE)).toBe(1);
  expect(text()).not.toContain(NO_SCHEDULES);
  expect(chips()).toEqual(['All', 'Clock', 'Automations (0)']);
  await pick(1);
  expect(times(FAILED_TITLE)).toBe(1);
  expect(text()).not.toContain(NO_SCHEDULES);
  // The automations on their own were read, and there are none.
  await pick(2);
  expect(text()).toContain(NO_RULES);
  expect(text()).not.toContain(FAILED_TITLE);
});

it('keeps the cards it has and says which list did not arrive', async () => {
  await show({ ...OK, names: ['Morning briefing'] }, FAILED);
  expect(text()).toContain('Morning briefing');
  expect(times(FAILED_TITLE)).toBe(1);
  expect(text()).toMatch(/Automations\s+This did not load/);
  expect(chips()).toEqual(['All', 'Clock (1)', 'Automations']);
});

it('says there is nothing, with zeros, once both lists were read', async () => {
  await show(OK, OK);
  expect(text()).toContain(NO_SCHEDULES);
  expect(text()).not.toContain(FAILED_TITLE);
  expect(chips()).toEqual(['All (0)', 'Clock (0)', 'Automations (0)']);
});

it('keeps a list that was read when the Pond goes away', async () => {
  const read = { ...OK, names: ['Morning briefing'] };
  await show(read, { ...OK, names: ['Porch light'] });
  await show(read, { ...OK, names: ['Porch light'] }, 'offline');
  expect(text()).toContain('Morning briefing');
  expect(text()).toContain('Porch light');
  expect(text()).not.toContain(WAITING);
  expect(chips()).toEqual(['All (2)', 'Clock (1)', 'Automations (1)']);
});
