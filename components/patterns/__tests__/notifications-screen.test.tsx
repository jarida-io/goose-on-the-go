/** The notifications screen: a tap marks the row read and opens what the notice names, and nothing when it names none. */

import '@/services/i18n';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { InkProvider } from '@jarida/ink/native';

import NotificationsScreen from '@/app/(stack)/notifications';
import { GPressable } from '@/components/ui/g-pressable';
import { readNotices } from '@/models/notice';
import { openNotice } from '@/services/local-notifications';
import { setCaller } from '@/view-models/use-caller';

const mockMarkRead = jest.fn().mockResolvedValue(undefined);
let mockData = readNotices(null);

jest.mock('@/view-models/use-notices', () => ({
  useNotices: () => ({
    data: mockData,
    unread: mockData.filter((n) => !n.read).length,
    loading: false,
    failed: false,
    supported: true,
    error: null,
    actions: { reload: jest.fn(), markRead: mockMarkRead },
  }),
}));
jest.mock('@/view-models/use-content-state', () => ({
  useContentState: ({ hasContent }: { hasContent: boolean }) => (hasContent ? 'ready' : 'empty'),
}));
jest.mock('@/view-models/use-pull-to-refresh', () => ({ usePullToRefresh: () => ({ refreshing: false, onRefresh: () => {} }) }));
jest.mock('@/components/goose/hub-parts', () => {
  const { View, Text } = jest.requireActual('react-native');
  return {
    ScreenScroll: View,
    SectionHead: ({ title }: { title: string }) => <Text>{title}</Text>,
    useAgo: () => () => '5h ago',
  };
});
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/services/haptics', () => ({ selectionTick: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/local-notifications', () => ({
  openNotice: jest.fn(),
  noticeOpens: ({ data }: { data: { open?: string } | null }, refused: (need: string) => boolean) =>
    data?.open === 'chat' || (data?.open === 'vision_events' && !refused('member')),
}));

let tree!: ReactTestRenderer;
const render = async () => {
  await act(async () => {
    tree = create(
      <InkProvider>
        <NotificationsScreen />
      </InkProvider>,
    );
  });
};
const press = async (label: RegExp) => {
  const [target] = tree.root.findAll((n) => label.test(String(n.props.accessibilityLabel ?? '')) && typeof n.props.onPress === 'function');
  await act(async () => target.props.onPress());
};

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => jest.clearAllMocks());
afterEach(async () => act(async () => tree.unmount()));

it('opens what a notice names, and marks every notice its row stands for', async () => {
  const gate = { category: 'info', title: 'Late night gate alert', body: 'Camera c920 saw someone.', data: { open: 'chat' } };
  mockData = readNotices({ notifications: [{ id: 'a', ...gate }, { id: 'b', ...gate }, { id: 'c', category: 'alert', title: 'Low disk', body: '' }] });
  await render();

  await press(/^Unread, Late night gate alert, Camera c920 saw someone\., 2 times, 5h ago$/);
  expect(mockMarkRead).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'a' }), expect.objectContaining({ id: 'b' })]);
  // The whole notice: a quiet-hours summary is known by its id, not by its data.
  expect(openNotice).toHaveBeenCalledWith(expect.objectContaining({ id: 'a', data: { open: 'chat' } }), expect.any(Function));

  await press(/Low disk, Alert/);
  expect(mockMarkRead).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'c' })]);
  expect(openNotice).toHaveBeenCalledTimes(1);
});

it('opens a conversation once however often its row is tapped', async () => {
  let opened = () => {};
  jest.mocked(openNotice).mockImplementation(() => new Promise<void>((resolve) => (opened = resolve)));
  mockData = readNotices({ notifications: [{ id: 'a', title: 'Task done', body: 'Yes', data: { open: 'chat' } }] });
  await render();
  await press(/Task done/);
  await press(/Task done/);
  expect(openNotice).toHaveBeenCalledTimes(1);
  await act(async () => opened());
});

it('offers nothing to open on a notice with no screen: no arrow, not a button, its text whole, and a press marks it read', async () => {
  mockData = readNotices({
    notifications: [
      { id: 'a', title: 'Opens', body: 'Short', data: { open: 'chat' } },
      { id: 'b', title: 'A package', body: 'The camera saw a package.' },
      { id: 'c', title: 'Seen already', body: 'Read before.', read: true },
    ],
  });
  await render();
  const row = (label: RegExp) => tree.root.findAll((n) => n.type === GPressable && label.test(String(n.props.accessibilityLabel)))[0];
  const arrows = (label: RegExp) => row(label).findAll((n) => n.props.name === 'chevron-right').length;
  const lines = (body: string) => tree.root.findAll((n) => n.props.children === body && 'numberOfLines' in n.props)[0].props.numberOfLines;

  expect(row(/Opens/).props.accessibilityRole).toBe('button');
  expect(arrows(/Opens/)).toBeGreaterThan(0);
  expect(lines('Short')).toBe(12);

  expect(row(/A package/).props.accessibilityRole).toBe('text');
  expect(row(/A package/).props.accessibilityHint).toBe('Marks it as read');
  expect(arrows(/A package/)).toBe(0);
  expect(lines('The camera saw a package.')).toBeUndefined();
  await press(/A package/);
  expect(mockMarkRead).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'b' })]);
  expect(openNotice).not.toHaveBeenCalled();

  // Read and leading nowhere, there is nothing a press could do.
  expect(row(/Seen already/).props.onPress).toBeUndefined();
  expect(row(/Seen already/).props.accessibilityHint).toBeUndefined();
});

it('takes the arrow off a notice the moment its screen is not shown to whoever holds the phone', async () => {
  mockData = readNotices({ notifications: [{ id: 'a', title: 'Someone at the gate', body: 'c920', data: { open: 'vision_events' } }] });
  await render();
  const role = () => tree.root.findAll((n) => n.type === GPressable && /gate/.test(String(n.props.accessibilityLabel)))[0].props.accessibilityRole;
  expect(role()).toBe('button');
  await act(async () => setCaller({ memberId: 'sam', role: 'guest' }));
  expect(role()).toBe('text');
  await press(/gate/);
  expect(mockMarkRead).toHaveBeenCalled();
  expect(openNotice).not.toHaveBeenCalled();
  await act(async () => setCaller(undefined));
});

it('says there is nothing yet', async () => {
  mockData = readNotices(null);
  await render();
  expect(JSON.stringify(tree.toJSON())).toContain('No notifications yet');
});
