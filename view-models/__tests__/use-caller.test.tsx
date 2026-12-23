// One read for the whole app: every screen sees it, a failed read keeps it, and another pairing
// starts without it, so nobody is held to the role they had on a different Pond.

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import '@/services/i18n';
import { api } from '@/services/api-client';
import { CALLER_MS, refreshCaller, useCallerReader, useRefusal } from '../use-caller';

const mockServer = { hydrated: true, paired: true, profileId: 'home' };
jest.mock('@/providers/server-provider', () => ({ useServer: () => mockServer }));
jest.mock('@/services/api-client', () => ({
  ApiError: class ApiError extends Error {},
  api: { deviceSelf: jest.fn() },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let why: string | null = null;
let tree: ReactTestRenderer;
function Reader() {
  useCallerReader();
  return null;
}
function Row() {
  const refusal = useRefusal();
  React.useEffect(() => {
    why = refusal('owner');
  });
  return null;
}
const App = () => (
  <>
    <Reader />
    <Row />
  </>
);
const self = jest.mocked(api.deviceSelf);
const LIZ = { device_id: 'phone', profile: { id: 'liz', display_name: 'Liz' }, role: 'member' as const };

beforeEach(() => {
  jest.useFakeTimers();
  self.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockServer.profileId = 'home';
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const open = () =>
  act(async () => {
    tree = create(<App />);
  });

it('tells every row why a member is refused what is the owner’s', async () => {
  self.mockResolvedValue(LIZ);
  await open();
  expect(why).toBe("Only your Pond's owner can change this.");
});

it('keeps the last answer through a failed read', async () => {
  self.mockResolvedValueOnce(LIZ).mockRejectedValue(new Error('offline'));
  await open();
  await act(async () => jest.advanceTimersByTimeAsync(CALLER_MS));
  expect(self).toHaveBeenCalledTimes(2);
  expect(why).not.toBeNull();
});

it('forgets the answer when another Pond is paired', async () => {
  self.mockResolvedValueOnce(LIZ).mockReturnValue(new Promise(() => {}));
  await open();
  expect(why).not.toBeNull();
  mockServer.profileId = 'cabin';
  await act(async () => tree.update(<App />));
  expect(why).toBeNull();
});

it('reads again at once when something has just linked the phone', async () => {
  self.mockResolvedValueOnce(LIZ).mockResolvedValue({ ...LIZ, role: 'owner' });
  await open();
  expect(why).not.toBeNull();
  await act(async () => refreshCaller());
  expect(why).toBeNull();
});

it('ignores an answer that arrives after another Pond is paired', async () => {
  let answer!: (self: typeof LIZ) => void;
  self.mockReturnValueOnce(new Promise((resolve) => (answer = resolve))).mockReturnValue(new Promise(() => {}));
  await open();
  mockServer.profileId = 'cabin';
  await act(async () => tree.update(<App />));
  await act(async () => answer(LIZ));
  expect(why).toBeNull();
});
