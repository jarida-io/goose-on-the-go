/** A phone linked to nobody is offered only the tabs it can have conversations in, whichever one was open. */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import '@/services/i18n';
import { api } from '@/services/api-client';
import { chatOutbox } from '@/services/chat-outbox';
import { forgetAllThreads, keepThread, newThread } from '@/services/chat-threads';
import { rememberCapabilities } from '@/services/pond-capabilities';
import { setCaller } from '../use-caller';
import { TAB_SURFACES, useChatHistory, type UseChatHistory } from '../use-chat-history';

jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: { hasSession: true, listSessions: jest.fn(), listSessionMessages: jest.fn(), deleteSession: jest.fn(), stopSend: jest.fn(), streamChat: jest.fn(), deviceSelf: jest.fn() },
}));
jest.mock('@/services/storage', () => ({
  ...jest.requireActual('@/services/storage'),
  Storage: { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue(undefined),
    getJSON: jest.fn().mockResolvedValue(null), setJSON: jest.fn().mockResolvedValue(undefined), remove: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('expo-router', () => ({ useIsFocused: () => true }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sessions = jest.mocked(api.listSessions);
let vm: UseChatHistory;
let tree: ReactTestRenderer;
function Probe() {
  const now = useChatHistory();
  React.useEffect(() => {
    vm = now;
  });
  return null;
}

beforeEach(async () => {
  sessions.mockReset().mockResolvedValue([]);
  await act(async () => {
    tree = create(<Probe />);
  });
});
afterEach(() =>
  act(() => {
    tree.unmount();
    setCaller(undefined);
  }),
);

it('leaves a tab that can hold nothing when the Pond says the phone is linked to nobody', async () => {
  await act(async () => vm.actions.setTab('room'));
  expect(vm.data.tab).toBe('room');
  sessions.mockClear();
  await act(async () => setCaller({ memberId: null, role: null }));
  expect(vm.data.tabs).toEqual(['all', 'phone']);
  expect(vm.data.tab).toBe('phone');
  expect(sessions).toHaveBeenLastCalledWith(TAB_SURFACES.phone);
  expect(vm.loading).toBe(false);
});

// A guest whose voice the Pond knows has conversations of their own in the room.
it('keeps every tab for a guest, and before the Pond has said who this is', async () => {
  await act(async () => vm.actions.setTab('room'));
  await act(async () => setCaller({ memberId: 'sam', role: 'guest' }));
  expect(vm.data.tabs).toContain('room');
  expect(vm.data.tab).toBe('room');
});

it.each(['remove', 'removeMany'] as const)('deletes on the Pond too a conversation it may have made before the connection went (%s)', async (how) => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.mocked(api.streamChat).mockRejectedValue(new TypeError('Network request failed'));
  jest.mocked(api.stopSend).mockResolvedValue({} as never);
  jest.mocked(api.deleteSession).mockReset().mockResolvedValue(undefined);
  await rememberCapabilities('pin-1', ['chat_sends']);
  await act(async () => {
    await chatOutbox.submit({ pin: 'pin-1', conversation: 'c1', newChat: true, text: 'Plan a picnic', attachments: [], options: {} });
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(vm.data.cards.map((c) => c.id)).toEqual(['c1']);
  await act(async () => {
    if (how === 'remove') await vm.actions.remove('c1');
    else await vm.actions.removeMany(['c1']);
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(api.deleteSession).toHaveBeenCalledWith('c1');
  expect(vm.data.cards).toEqual([]);
  await chatOutbox.forget();
  jest.restoreAllMocks();
});

it('lists a conversation an older Pond never confirmed as not confirmed, and deletes it here alone', async () => {
  const thread = newThread();
  thread.newId = 'c2';
  thread.unconfirmed = [{ message: { id: 'q', role: 'user', content: 'Is it raining?', timestamp: 1 }, state: 'unconfirmed', text: 'Is it raining?', attachments: [], options: {} }];
  await act(async () => keepThread(thread));
  expect(vm.data.sections.map((s) => [s.key, s.data.map((c) => [c.opens, c.title])])).toEqual([['unconfirmed', [['c2', 'Is it raining?']]]]);
  jest.mocked(api.deleteSession).mockClear();
  await act(async () => void (await vm.actions.remove('c2')));
  expect(vm.data.cards).toEqual([]);
  expect(api.deleteSession).not.toHaveBeenCalled();
  forgetAllThreads();
});

it('shows the next holder of the phone nothing of the last one\'s list, one still being read included', async () => {
  const theirs = (id: string, title: string) => ({ id, title, preview: title, message_count: 1, updated_at: '2026-12-28T09:00:00Z', surface: 'mobile', started_here: true }) as never;
  sessions.mockResolvedValue([theirs('s1', 'Naivasha trip')]);
  await act(async () => vm.actions.refresh());
  expect(vm.data.cards.map((c) => c.opens)).toEqual(['s1']);

  let late!: () => void;
  sessions.mockImplementationOnce(() => new Promise((resolve) => { late = () => resolve([theirs('s1', 'Naivasha trip')]); }));
  await act(async () => void vm.actions.refresh());
  sessions.mockResolvedValue([theirs('s2', 'Bread')]);
  await act(async () => void forgetAllThreads());
  await act(async () => late());
  expect(vm.data.cards.map((c) => c.opens)).toEqual(['s2']);
});
