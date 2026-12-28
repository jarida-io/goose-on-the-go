// One read for the whole app: every screen sees it, a failed read keeps it, and another pairing
// starts without it, so nobody is held to the role they had on a different Pond.

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import i18n from '@/services/i18n';
import { ApiError, api } from '@/services/api-client';
import { endedReport, keepEndedReport } from '@/services/long-task-cache';
import { chatOutbox } from '@/services/chat-outbox';
import { forgetPondImages } from '@/services/pond-images';
import { Storage } from '@/services/storage';
import { CALLER_MS, refreshCaller, refusedForRole, setCaller, useCallerReader, useRefusal } from '../use-caller';

jest.mock('@/services/pond-images', () => ({ forgetPondImages: jest.fn() }));
const mockServer = { hydrated: true, paired: true, profileId: 'home' };
jest.mock('@/providers/server-provider', () => ({ useServer: () => mockServer }));
jest.mock('@/services/api-client', () => ({
  ApiError: jest.requireActual('@/services/api-client').ApiError,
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

it('drops the pictures and reports it holds when the phone becomes a guest’s or nobody’s, and not for a member', () => {
  const forgotten = jest.mocked(forgetPondImages);
  setCaller(undefined);
  forgotten.mockClear();
  setCaller({ memberId: 'liz', role: 'member' });
  expect(forgotten).not.toHaveBeenCalled();
  keepEndedReport('task', 'the household’s');
  setCaller({ memberId: 'liz', role: 'guest' });
  expect(endedReport('task')).toBeNull();
  setCaller({ memberId: null, role: null });
  expect(forgotten).toHaveBeenCalledTimes(2);
  setCaller(undefined);
});

describe('a read the Pond refused for who the phone is', () => {
  it.each([
    ['a role', new ApiError('x', 403, null, 'no', { who_can_grant: 'owner', owners: ['Jerry'] }), "This phone can't do that. Ask Jerry."],
    ['nobody’s phone', new ApiError('x', 409, null, 'who_are_you: this phone is not linked to a member yet'), i18n.t('caller.unlinkedBody')],
  ])('is said, and who the phone is is read again: %s', async (_what, e, said) => {
    self.mockResolvedValue({ ...LIZ, role: 'guest' as never });
    await open();
    self.mockClear();
    expect(refusedForRole('test', e)).toBe(said);
    expect(self).toHaveBeenCalledTimes(1);
  });

  it('is not any other failure', async () => {
    await open();
    self.mockClear();
    for (const e of [new ApiError('x', 503, null), new ApiError('x', 403, null, 'off', { reason: 'cameras_disabled' }), new ApiError('x', 409, null, 'taken'), new Error('x')]) {
      expect(refusedForRole('test', e)).toBeNull();
    }
    expect(self).not.toHaveBeenCalled();
  });
});

// Written the next time offline, a message is only known to be this member's from what is kept here.
it('keeps whose phone this is for the messages written later, even when none waits', async () => {
  await chatOutbox.forget();
  await chatOutbox.open('pin-1');
  self.mockResolvedValue(LIZ);
  await open();
  await act(async () => jest.advanceTimersByTimeAsync(0));
  await expect(Storage.getJSON('chatMember')).resolves.toEqual({ pin: 'pin-1', member: 'liz' });
  await chatOutbox.forget();
  await expect(Storage.getJSON('chatMember')).resolves.toBeNull();
});
