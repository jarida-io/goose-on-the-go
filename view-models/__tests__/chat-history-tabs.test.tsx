/** A phone linked to nobody is offered only the tabs it can have conversations in, whichever one was open. */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import '@/services/i18n';
import { api } from '@/services/api-client';
import { setCaller } from '../use-caller';
import { TAB_SURFACES, useChatHistory, type UseChatHistory } from '../use-chat-history';

jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: { listSessions: jest.fn(), listSessionMessages: jest.fn() },
}));
jest.mock('@/services/storage', () => ({
  ...jest.requireActual('@/services/storage'),
  Storage: { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue(undefined) },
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
