/**
 * Marking an answer good or bad, through the hook, the outbox and the runs together. Only the Pond's
 * answers are fakes.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import { chatOutbox } from '@/services/chat-outbox';
import { clearVotes, forgetAllThreads } from '@/services/chat-threads';
import i18n from '@/services/i18n';
import { rememberCapabilities, resetCapabilitiesCache } from '@/services/pond-capabilities';
import { currentSnackbar, resetSnackbar } from '@/services/snackbar';
import type { ChatFrame, ChatStreamRequest, SessionMessage } from '@/services/types';
import { setCaller } from '@/view-models/use-caller';
import { toMessage, useChat, type SendOptions, type UseChat } from '@/view-models/use-chat';

jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => jest.requireActual('node:crypto').randomBytes(n) }));

jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: {
    listSessionMessages: jest.fn(),
    listSessions: jest.fn(),
    activeRun: jest.fn(),
    reattachRun: jest.fn(),
    streamChat: jest.fn(),
    cancelRun: jest.fn(),
    findSend: jest.fn(),
    stopSend: jest.fn(),
    deviceSelf: jest.fn(),
    setMessageFeedback: jest.fn(),
  },
}));

jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, isScreenReal: () => true, pairedPin: 'pin-1' }),
}));

jest.mock('@/services/card-cache', () => ({
  cardsFor: () => Promise.resolve({}),
  rememberCard: () => Promise.resolve(),
  forgetCalls: () => Promise.resolve(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pond = jest.mocked(api);
type Frames = (frame: ChatFrame) => void;

const row = (role: SessionMessage['role'], content: string, id: string, more: Partial<SessionMessage> = {}): SessionMessage => ({
  id, session_id: 's1', role, content, created_at: '2026-12-28T09:00:00Z', ...more,
});
/** A conversation Ada has already marked good once. */
const history = (liked: boolean | null = true) => [
  row('user', 'How far is Naivasha?', 'm1', { liked: null }),
  row('assistant', 'About 20 km.', 'm2', { liked }),
];

let vm: UseChat;
let tree: ReactTestRenderer;
const App = () => {
  const chat = useChat();
  React.useEffect(() => {
    vm = chat;
  });
  return null;
};
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 80)));
const answer = () => vm.data.messages[vm.data.messages.length - 1];
const said = () => currentSnackbar()?.message ?? null;
const tap = async (liked: boolean) => {
  await act(async () => void vm.actions.vote(answer().id, liked));
  await settle();
};

async function openS1() {
  await act(async () => {
    tree = create(<App />);
  });
  await act(async () => vm.actions.open('s1'));
  await settle();
}

async function say(text: string, options?: SendOptions) {
  await act(async () => void vm.actions.send(text, undefined, options));
  await settle();
}

const answering = (done: Partial<ChatFrame>) => async (body: ChatStreamRequest, onFrame: Frames) => {
  onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1', seq: 1 });
  onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm3', session_id: 's1', seq: 2 });
  onFrame({ type: 'text', content: 'It is dry there.', seq: 3 });
  onFrame({ done: true, session_id: 's1', user_message_id: 'm3', seq: 4, ...done });
};

/** A vote the Pond has not answered yet, and the ways it can. */
function held() {
  const calls: { resolve: () => void; reject: (e: unknown) => void }[] = [];
  pond.setMessageFeedback.mockImplementation(() => new Promise<void>((resolve, reject) => calls.push({ resolve, reject })));
  return calls;
}

beforeEach(async () => {
  Object.values(pond).forEach((call) => jest.isMockFunction(call) && call.mockReset());
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'info').mockImplementation(() => {});
  forgetAllThreads();
  resetSnackbar();
  resetCapabilitiesCache();
  await chatOutbox.forget();
  chatOutbox.connected();
  await chatOutbox.open('pin-1');
  setCaller({ memberId: 'ada', role: 'member' });
  await rememberCapabilities('pin-1', ['chat_sends']);
  pond.listSessions.mockResolvedValue([]);
  pond.listSessionMessages.mockResolvedValue(history());
  pond.activeRun.mockResolvedValue(null);
  pond.findSend.mockResolvedValue(null);
  pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'ada' } } as never);
  pond.setMessageFeedback.mockResolvedValue(undefined);
});

afterEach(async () => {
  await act(async () => tree?.unmount());
  await chatOutbox.forget();
  jest.restoreAllMocks();
});

describe('a saved answer', () => {
  it('has a vote only where the Pond sends the key, and only an answer has one', () => {
    expect(toMessage(row('assistant', 'Hello.', 'm2'))?.vote).toBeUndefined();
    expect(toMessage(row('assistant', 'Hello.', 'm2', { liked: null }))?.vote).toEqual({ id: 'm2', liked: null });
    expect(toMessage(row('assistant', 'Hello.', 'm2', { liked: false }))?.vote).toEqual({ id: 'm2', liked: false });
    expect(toMessage(row('user', 'Hello.', 'm1', { liked: null }))?.vote).toBeUndefined();
  });

  it('has no vote when the reply was cut short, which the Pond refuses as a missing answer', () => {
    const cut = toMessage(row('assistant', 'About 20', 'm2', { liked: null, note: { interrupted: true } }));
    expect(cut).toMatchObject({ content: 'About 20', note: { interrupted: true } });
    expect(cut?.vote).toBeUndefined();
  });

  it('is marked, changed, and unmarked by a second tap', async () => {
    pond.listSessionMessages.mockResolvedValue(history(null));
    await openS1();
    await tap(true);
    await tap(false);
    await tap(false);
    expect(pond.setMessageFeedback.mock.calls).toEqual([['s1', 'm2', true], ['s1', 'm2', false], ['s1', 'm2', null]]);
    expect(answer().vote).toEqual({ id: 'm2', liked: null });
    expect(said()).toBeNull();
  });
});

describe('an answer that has just arrived', () => {
  it.each<[string, string, SendOptions | undefined]>([
    ['through the outbox', 'chat_sends', undefined],
    ['by voice', 'chat_sends', { voice: true }],
    ['from a Pond that takes no message ids', 'routines', undefined],
  ])('is voted on by the id the Pond saved it under: %s', async (_how, capability, options) => {
    await rememberCapabilities('pin-1', [capability]);
    pond.streamChat.mockImplementation(answering({ assistant_message_id: 'm4' }));
    await openS1();
    await say('And the weather?', options);
    expect(answer()).toMatchObject({ content: 'It is dry there.', vote: { id: 'm4', liked: null } });
    expect(answer().id).not.toBe('m4');
    await tap(true);
    expect(pond.setMessageFeedback.mock.calls).toEqual([['s1', 'm4', true]]);
    expect(answer().vote?.liked).toBe(true);
  });

  it('is voted on the same way when its run was picked up on opening the conversation', async () => {
    pond.listSessionMessages.mockResolvedValue([...history(), row('user', 'And the weather?', 'm3', { liked: null })]);
    pond.activeRun.mockResolvedValue({ run_id: 'r1', state: 'running', epoch: 'e1' } as never);
    pond.reattachRun.mockImplementation(async (_run, _after, _epoch, onFrame: Frames) => {
      onFrame({ type: 'text', content: 'It is dry there.', seq: 3 });
      onFrame({ done: true, session_id: 's1', assistant_message_id: 'm4', seq: 4 });
    });
    await openS1();
    expect(answer()).toMatchObject({ content: 'It is dry there.', vote: { id: 'm4', liked: null } });
    await tap(false);
    expect(pond.setMessageFeedback.mock.calls).toEqual([['s1', 'm4', false]]);
  });

  it('cannot be voted on when the Pond did not name it', async () => {
    pond.streamChat.mockImplementation(answering({}));
    await openS1();
    await say('And the weather?');
    expect(answer().content).toBe('It is dry there.');
    expect(answer().vote).toBeUndefined();
    await tap(true);
    expect(pond.setMessageFeedback).not.toHaveBeenCalled();
  });
});

describe('a vote the Pond does not keep', () => {
  it.each<[string, unknown, string]>([
    ['a phone linked to nobody', new ApiError('no', 409, null, null, { reason: 'not_linked' }), i18n.t('chat.reply.voteNotLinked')],
    ['a guest', new ApiError('no', 403, null), i18n.t('chat.reply.voteNotAllowed')],
    ['only the owner may', new ApiError('no', 403, null, null, { who_can_grant: 'owner', owners: ['Grace'] }), i18n.t('errors.ownerOnlyNamed', { owner: 'Grace' })],
    ['the Pond out of reach', new TypeError('Network request failed'), i18n.t('chat.reply.voteOffline')],
    ['an answer deleted since', new ApiError('no', 404, null), i18n.t('chat.reply.voteGone')],
    ['a Pond that failed', new ApiError('no', 500, null), i18n.t('chat.reply.voteFailed')],
  ])('goes back to what it was and says why: %s', async (_why, error, words) => {
    pond.setMessageFeedback.mockRejectedValue(error);
    await openS1();
    await tap(false);
    expect(answer().vote?.liked).toBe(true);
    expect(said()).toBe(words);
    // Not queued: the Pond coming back sends nothing.
    await act(async () => chatOutbox.connected());
    await settle();
    expect(pond.setMessageFeedback).toHaveBeenCalledTimes(1);
  });
});

describe('votes that overlap', () => {
  it('sends one at a time and ends on the last tap', async () => {
    const calls = held();
    await openS1();
    await tap(false);
    expect(answer().vote?.liked).toBe(false);
    await tap(true);
    expect(pond.setMessageFeedback).toHaveBeenCalledTimes(1);
    await act(async () => calls[0].resolve());
    expect(pond.setMessageFeedback.mock.calls.map(([, , liked]) => liked)).toEqual([false, true]);
    await act(async () => calls[1].resolve());
    expect(answer().vote?.liked).toBe(true);
  });

  it('keeps a vote made while the conversation was being read again', async () => {
    await openS1();
    let read!: (rows: SessionMessage[]) => void;
    pond.listSessionMessages.mockImplementationOnce(() => new Promise((resolve) => { read = resolve; }));
    await act(async () => vm.actions.open('s1'));
    await settle();
    await tap(false);
    await act(async () => read(history(true)));
    await settle();
    expect(answer().vote?.liked).toBe(false);
  });
});

describe('when the phone changes hands', () => {
  it('shows Brian none of Ada\'s votes, and sends none of them as his', async () => {
    const calls = held();
    await openS1();
    await tap(false);
    await tap(true);
    pond.listSessionMessages.mockResolvedValue(history(null));
    await act(async () => setCaller({ memberId: 'brian', role: 'member' }));
    expect(vm.data.messages).toEqual([]);
    await act(async () => calls[0].reject(new TypeError('Network request failed')));
    await settle();
    expect(said()).toBeNull();
    await act(async () => vm.actions.open('s1'));
    await settle();
    expect(answer().vote).toEqual({ id: 'm2', liked: null });
    expect(pond.setMessageFeedback).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['another member\'s', () => setCaller({ memberId: 'brian', role: 'member' }), null],
    ['paired again', () => chatOutbox.pairedAgain(), i18n.t('chat.reply.voteFailed')],
  ])('does not send a later tap once the phone is %s', async (_how, change, words) => {
    const calls = held();
    await openS1();
    await tap(false);
    await tap(true);
    await act(async () => change());
    await act(async () => calls[0].resolve());
    await settle();
    expect(pond.setMessageFeedback.mock.calls).toEqual([['s1', 'm2', false]]);
    expect(said()).toBe(words);
  });
});

it('shows no vote in an open conversation once they were all deleted', async () => {
  await openS1();
  expect(answer().vote?.liked).toBe(true);
  await act(async () => clearVotes());
  expect(answer().vote).toEqual({ id: 'm2', liked: null });
});
