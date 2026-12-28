/** Removing somebody says beforehand that their phones are signed out, and afterwards which were. */

import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import AddUsersScreen from '@/app/(stack)/add-users';
import { ThemeProvider } from '@/providers/theme-provider';
import '@/services/i18n';
import { setCaller } from '@/view-models/use-caller';

const mockAsk = jest.fn(async (_question: { message: string }) => true);
const mockRemove = jest.fn(async () => undefined);
let mockRemoved: string[] | null = null;
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => mockAsk }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/components/patterns/member-face', () => ({ MemberFace: () => null }));
jest.mock('@/components/patterns/member-picture-sheet', () => ({ MemberPictureSheet: () => null }));
jest.mock('@/view-models/use-content-state', () => ({ useContentState: () => 'ready' }));
jest.mock('@/view-models/use-pull-to-refresh', () => ({ usePullToRefresh: () => ({ refreshing: false, onRefresh: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/view-models/use-profiles', () => ({
  useProfiles: () => ({
    data: { profiles: [{ id: 'ada', display_name: 'Ada', avatar_emoji: '' }] },
    loading: false, failed: false, error: null, removed: mockRemoved,
    actions: { add: jest.fn(), remove: mockRemove, showPicture: jest.fn(), refresh: jest.fn() },
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
const words = (node: ReactTestInstance): string => node.children.map((n) => (typeof n === 'string' ? n : words(n))).join(' ');
const draw = () => act(async () => {
  setCaller({ memberId: 'grace', role: 'owner' });
  tree = create(<ThemeProvider><AddUsersScreen /></ThemeProvider>);
});
afterEach(() => act(async () => { tree.unmount(); setCaller(undefined); }));

it('warns that their phones and dashboards are signed out', async () => {
  await draw();
  const button = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.icon === 'trash')[0];
  await act(async () => button.props.onPress());
  expect(mockAsk.mock.calls[0][0].message).toContain('Their phones and dashboards are signed out of your Pond straight away.');
  expect(mockRemove).toHaveBeenCalledWith('ada');
});

it('shows what became of them', async () => {
  mockRemoved = ['Signed out of your Pond: Ada’s phone.'];
  await draw();
  expect(words(tree.root)).toContain('Signed out of your Pond: Ada’s phone.');
});
