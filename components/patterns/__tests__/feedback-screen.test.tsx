// The Send feedback screen: what it says before the button, the diagnostics off until asked for, and
// the saved reports with their ways out.

import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import '@/services/i18n';
import FeedbackScreen from '@/app/(stack)/feedback';
import { ThemeProvider } from '@/providers/theme-provider';
import { api } from '@/services/api-client';
import { keepReport, listReports } from '@/services/feedback-reports';

const mockConfirm = jest.fn();
const mockListeners: Record<string, (e: unknown) => void> = {};
const mockNavigation = {
  addListener: (name: string, fn: (e: unknown) => void) => {
    mockListeners[name] = fn;
    return () => delete mockListeners[name];
  },
  dispatch: jest.fn(),
};

// lucide ships ES modules Jest does not transform; the glyph is not under test.
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useNavigation: () => mockNavigation }));
jest.mock('expo-device', () => ({ osName: 'Android', osVersion: '16' }));
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { fetch: jest.fn().mockResolvedValue({ isConnected: true }) } }));
jest.mock('@/services/clipboard', () => ({ copyText: jest.fn() }));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => mockConfirm }));
jest.mock('@/services/api-client', () => ({ ApiError: class extends Error {}, api: { systemInfo: jest.fn(), getSettings: jest.fn(), listLogs: jest.fn() } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;

const text = () =>
  tree.root
    .findAll((n) => typeof n.props.children === 'string')
    .map((n) => n.props.children as string)
    .join('\n');
const field = (label: string) => tree.root.findAllByType(TextInput).find((n) => n.props.accessibilityLabel === label);
const type = (label: string, words: string) => act(async () => field(label)!.props.onChangeText(words));
async function press(label: string) {
  const row = tree.root.find((n) => typeof n.props.onPress === 'function' && typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith(label));
  await act(async () => row.props.onPress());
}

async function render() {
  await act(async () => {
    tree = create(
      <ThemeProvider>
        <FeedbackScreen />
      </ThemeProvider>,
    );
  });
}

beforeEach(async () => {
  await AsyncStorage.clear();
  mockConfirm.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.mocked(api.systemInfo).mockResolvedValue({ hostname: 'pond', version: '2.3.1' });
  jest.mocked(api.getSettings).mockRejectedValue(new Error('no'));
  jest.mocked(api.listLogs).mockRejectedValue(new Error('no'));
});

afterEach(async () => {
  await act(async () => tree.unmount());
  jest.restoreAllMocks();
});

it('says that the issue is public and that nothing is posted until it is submitted', async () => {
  await render();
  expect(text()).toContain('The issue is public');
  expect(text()).toContain('you need a GitHub account');
  expect(text()).toContain('nothing is posted until you submit it there');
  expect(text()).toContain('Fill in "What happened, and what you expected" first.');
});

it('shows the diagnostics only once they are asked for, and says when the errors are missing', async () => {
  await render();
  expect(field('Diagnostics')).toBeUndefined();
  await press('Add diagnostics');
  expect(field('Diagnostics')!.props.value).toContain('Pond version: 2.3.1');
  expect(text()).toContain("Your Pond didn't share its recent errors");
});

it('says when the diagnostics are cut and shows the cut text', async () => {
  await render();
  await press('Add diagnostics');
  await type('Diagnostics', 'x'.repeat(9_000));
  expect(field('Diagnostics')!.props.value.length).toBeLessThan(8_000);
  expect(text()).toContain('the end of the diagnostics was cut');
});

it('asks before leaving what was written behind', async () => {
  await render();
  expect(mockListeners.beforeRemove).toBeUndefined();
  await type('What happened, and what you expected', 'It stops');
  mockConfirm.mockResolvedValue(false);
  const preventDefault = jest.fn();
  await act(async () => mockListeners.beforeRemove({ preventDefault, data: { action: {} } }));
  expect(preventDefault).toHaveBeenCalled();
  expect(mockNavigation.dispatch).not.toHaveBeenCalled();
});

it('opens a saved report to its whole text, and deletes it only once confirmed', async () => {
  await keepReport({ kind: 'problem', title: '', fields: { 'what-happened': 'It stops\nafter a minute' } });
  await render();
  await press('It stops');
  expect(text()).toContain('It stops\nafter a minute');

  mockConfirm.mockResolvedValueOnce(false);
  await press('Delete report');
  expect(await listReports()).toHaveLength(1);
  mockConfirm.mockResolvedValueOnce(true);
  await press('Delete report');
  expect(await listReports()).toHaveLength(0);
});

it('gives a saved report its text outside the row that opens it, and says when it is too long for a link', async () => {
  const words = `It stops\n${'w'.repeat(9_000)}`;
  await keepReport({ kind: 'problem', title: '', fields: { 'what-happened': words } });
  await render();
  const row = () => tree.root.find((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === 'It stops');
  expect(row().props.accessibilityState).toMatchObject({ expanded: false });
  expect(text()).not.toContain('too long');
  await press('It stops');
  expect(row().props.accessibilityState).toMatchObject({ expanded: true });
  expect(row().findAll((n) => n.props.selectable === true)).toEqual([]);
  expect(text()).toContain(words);
  expect(text()).toContain('Your report is too long to fill in for you');
});
