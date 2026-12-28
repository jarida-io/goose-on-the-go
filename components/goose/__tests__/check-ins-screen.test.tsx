/**
 * The check-in screen: any question can be skipped or taken back, a save the Pond refused keeps
 * what was tapped, and an unlinked phone is shown how to link itself.
 */

import '@/services/i18n';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { InkProvider } from '@jarida/ink/native';

import GooseCheckInsScreen from '@/app/(stack)/goose-check-ins';
import { NO_CHECK_INS, NO_PLAN } from '@/models/check-ins';
import type { UseCheckIns } from '@/view-models/use-check-ins';

jest.mock('@/services/haptics', () => ({ selectionTick: jest.fn().mockResolvedValue(undefined), tap: jest.fn().mockResolvedValue(undefined), toggle: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: () => undefined, useRouter: () => ({ push: mockPush }) }));
jest.mock('@/view-models/use-caller', () => ({ refreshCaller: jest.fn() }));

const mockAnswer = jest.fn();
const mockSavePlan = jest.fn();
const mockRemoveAll = jest.fn();
let mockVm: Partial<UseCheckIns>;
jest.mock('@/view-models/use-check-ins', () => ({ useCheckIns: () => mockVm }));
jest.mock('@/view-models/use-content-state', () => ({ useContentState: () => 'ready' }));
jest.mock('@/view-models/use-pull-to-refresh', () => ({ usePullToRefresh: () => ({}) }));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn() }));
jest.mock('@/components/goose/hub-parts', () => {
  const { View } = jest.requireActual('react-native');
  return { RoundButton: View, ScreenScroll: View, SectionHead: View };
});

function vm(change: Partial<UseCheckIns> = {}): Partial<UseCheckIns> {
  return {
    data: { ...NO_CHECK_INS, plan: { ...NO_PLAN, questions: ['sleep', 'pain'] }, today: { date: '2026-12-23', entry: null }, yesterday: { date: '2026-12-22', entry: null } },
    linked: true,
    month: '2026-12',
    monthState: 'ready',
    loading: false,
    failed: false,
    error: null,
    actions: { reload: jest.fn(), step: jest.fn(), savePlan: mockSavePlan, answer: mockAnswer, remove: jest.fn(), removeAll: mockRemoveAll },
    ...change,
  };
}

let tree: ReactTestRenderer;
const screen = () => (
  <InkProvider>
    <GooseCheckInsScreen />
  </InkProvider>
);
async function show(change?: Partial<UseCheckIns>) {
  mockVm = vm(change);
  await act(async () => {
    tree = create(screen());
  });
}
/** What the next poll brings. */
async function poll(change: Partial<UseCheckIns['data']>) {
  mockVm = { ...mockVm, data: { ...mockVm.data!, ...change } };
  await act(async () => tree.update(screen()));
}
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.clearAllMocks();
});

const words = (node: ReactTestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : words(c))).join('');
/** The innermost thing that can be pressed and says exactly `label`. */
const button = (label: string) => tree.root.findAll((n) => typeof n.props.onPress === 'function' && words(n) === label).pop()!;
const press = (label: string) => act(async () => void (await button(label).props.onPress()));
const off = (label: string) => tree.root.findAll((n) => words(n) === label && n.props.disabled === true).length > 0;

it('takes an answer back when it is tapped again, and will not save nothing', async () => {
  await show();
  expect(off('Save')).toBe(true);
  await press('Good');
  expect(off('Save')).toBe(false);
  await press('Good');
  expect(off('Save')).toBe(true);
});

it('sends only what was answered, and keeps it on screen when the Pond refuses', async () => {
  await show();
  mockAnswer.mockResolvedValue(false);
  await press('Severe');
  await press('Save');
  expect(mockAnswer).toHaveBeenCalledWith('2026-12-23', { pain: 5 }, '');
  expect(off('Save')).toBe(false);
});

it('answers for yesterday when that is the day chosen', async () => {
  await show();
  mockAnswer.mockResolvedValue(true);
  await press('Yesterday');
  await press('Bad');
  await press('Save');
  expect(mockAnswer).toHaveBeenCalledWith('2026-12-22', { sleep: 2 }, '');
});

it('keeps what was tapped while another day is open, and past midnight', async () => {
  await show();
  await press('Severe');
  await press('Yesterday');
  expect(off('Save')).toBe(true);
  await press('Today');
  expect(off('Save')).toBe(false);

  await poll({ today: { date: '2026-12-24', entry: null }, yesterday: { date: '2026-12-23', entry: null } });
  mockAnswer.mockResolvedValue(true);
  await press('Save');
  expect(mockAnswer).toHaveBeenCalledWith('2026-12-23', { pain: 5 }, '');
});

it('shows what another phone saved, unless something here is not saved yet', async () => {
  await show();
  const today = { date: '2026-12-23', entry: { id: 'c1', askedOn: '2026-12-23', answers: { sleep: 4 as const }, note: null } };
  await poll({ today });
  expect(off('Save changes')).toBe(false);
  await press('Good');
  expect(off('Save changes')).toBe(true);
  await poll({ today: { ...today, entry: { ...today.entry, answers: { sleep: 1 as const } } } });
  expect(off('Save changes')).toBe(true);
});

it('drops nothing typed while a save is out, for either day', async () => {
  await show();
  const settle: ((kept: boolean) => void)[] = [];
  mockAnswer.mockImplementation(() => new Promise<boolean>((done) => settle.push(done)));
  await press('Severe');
  await press('Save');
  await press('Yesterday');
  await press('Bad');
  // Today was kept: the member stays on yesterday, with what they tapped there.
  await act(async () => settle[0](true));
  expect(off('Save')).toBe(false);
  await press('Save');
  expect(mockAnswer).toHaveBeenLastCalledWith('2026-12-22', { sleep: 2 }, '');
  await press('Today');
  await press('Good');
  await press('Save');
  await act(async () => settle[1](true));
  // Yesterday's save ending does not open today's card, whose own save is still out.
  expect(off('Good')).toBe(true);
  await act(async () => settle[2](false));
  expect(off('Good')).toBe(false);
  expect(off('Save')).toBe(false);
});

it('lets go of a tap taken back, so the day on the Pond shows', async () => {
  await show();
  await press('Good');
  await press('Good');
  await poll({ today: { date: '2026-12-23', entry: { id: 'c1', askedOn: '2026-12-23', answers: { sleep: 4 }, note: null } } });
  expect(off('Save changes')).toBe(false);
});

it('never saves deleted answers again, or one whose question is not shown', async () => {
  const today = { date: '2026-12-23', entry: { id: 'c1', askedOn: '2026-12-23', answers: { sleep: 4 as const, pain: 5 as const }, note: 'private' } };
  await show();
  await poll({ today });
  await press('Bad');
  mockRemoveAll.mockResolvedValue(true);
  await press('Delete all my answers');
  await poll({ today: { date: '2026-12-23', entry: null } });
  expect(off('Save')).toBe(true);

  await press('Severe');
  await poll({ plan: { ...NO_PLAN, questions: ['sleep'] } });
  expect(button('Severe')).toBeDefined();
});

it('says a month could not be read, and never that it is empty', async () => {
  await show({ monthState: 'failed' });
  expect(words(tree.root)).toContain('That month could not be read.');
  expect(words(tree.root)).not.toContain('Nothing for this month.');
  await press('Try again');
  expect(mockVm.actions!.reload).toHaveBeenCalled();
});

it('asks nothing of a phone linked to nobody, and takes it to pairing', async () => {
  await show({ linked: false });
  await press('Pair this phone again');
  expect(mockPush).toHaveBeenCalledWith('/(stack)/pond-pairing');
  expect(button('Save')).toBeUndefined();
});
