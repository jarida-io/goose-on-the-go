/**
 * The conversation over a Pond that takes message ids: what the person sees of a message until the
 * Pond has it, through the hook, the outbox and the runs together. Only the Pond's answers are fakes.
 */

import React from 'react';
import { act, create } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import { MAX_ITEMS, chatOutbox } from '@/services/chat-outbox';
import { chatRuns } from '@/services/chat-runs';
import { forgetAllThreads, looseThreads } from '@/services/chat-threads';
import i18n from '@/services/i18n';
import { rememberCapabilities, resetCapabilitiesCache } from '@/services/pond-capabilities';
import type { ChatFrame, ChatSend, ChatStreamRequest, SessionMessage } from '@/services/types';
import { useChat, type UseChat } from '@/view-models/use-chat';
import { setCaller } from '@/view-models/use-caller';

jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => jest.requireActual('node:crypto').randomBytes(n) }));

jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return {
    ...actual,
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
      answerOffer: jest.fn(),
    },
  };
});

const mockPaired = { pin: 'pin-1' };
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, isScreenReal: () => true, pairedPin: mockPaired.pin }),
}));

jest.mock('@/services/card-cache', () => ({
  cardsFor: () => Promise.resolve({}),
  rememberCard: () => Promise.resolve(),
  forgetCalls: () => Promise.resolve(),
}));

const pond = jest.mocked(api);
type Frames = (frame: ChatFrame) => void;

const row = (role: SessionMessage['role'], content: string, id: string, more: Partial<SessionMessage> = {}): SessionMessage => ({
  id, session_id: 's1', role, content, created_at: '2026-12-28T09:00:00Z', ...more,
});
const ASSISTANT = 'assistant' as const;
const HISTORY = [row('user', 'Hello', 'm1'), row(ASSISTANT, 'Hello, Ada.', 'm2')];

const send = (state: ChatSend['state'], more: Partial<ChatSend> = {}): ChatSend => ({
  client_message_id: 'x', state, session_id: 's1', user_message_id: null, run_id: null, epoch: null, batch_id: null, ...more,
});

/** Trees still up: a failed test's would go on drawing the next one's turns. */
const up = new Set<ReturnType<typeof create>>();

async function mount(incognito = false): Promise<{ readonly vm: UseChat; unmount: () => Promise<void> }> {
  let latest!: UseChat;
  const Probe = () => {
    latest = useChat(incognito);
    return null;
  };
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<Probe />);
  });
  up.add(tree);
  return {
    get vm() {
      return latest;
    },
    unmount: async () => {
      up.delete(tree);
      await act(async () => tree.unmount());
    },
  };
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 80)));
/** The first pause before a lost stream is picked up is a real 800 ms. */
async function until(is: () => boolean) {
  for (let i = 0; i < 40 && !is(); i += 1) await settle();
}
const contents = (chat: { readonly vm: UseChat }) => chat.vm.data.messages.map((m) => m.content);
const foot = (chat: { readonly vm: UseChat }) => chat.vm.data.queued.map((m) => [m.content, m.send?.state]);

async function openS1() {
  const chat = await mount();
  await act(async () => chat.vm.actions.open('s1', 'Lights'));
  await settle();
  return chat;
}

async function say(chat: { readonly vm: UseChat }, text: string) {
  await act(async () => {
    void chat.vm.actions.send(text);
  });
  await settle();
}

/** The Pond saves the message and answers it. */
const answering = (reply: string) => async (body: ChatStreamRequest, onFrame: Frames) => {
  const session_id = body.session_id as string;
  onFrame({ type: 'run_started', run_id: 'r1', session_id, seq: 1 });
  onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm3', session_id, seq: 2 });
  onFrame({ type: 'text', content: reply, seq: 3 });
  onFrame({ done: true, session_id, user_message_id: 'm3', seq: 4 });
};

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(async () => {
  mockPaired.pin = 'pin-1';
  jest.resetAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'info').mockImplementation(() => {});
  forgetAllThreads();
  await chatOutbox.forget();
  chatOutbox.connected();
  resetCapabilitiesCache();
  // As the app does on starting: the pairing's messages opened, then the Pond asked whose phone this is.
  await chatOutbox.open('pin-1');
  setCaller({ memberId: 'ada', role: 'member' });
  await rememberCapabilities('pin-1', ['chat_sends']);
  pond.listSessions.mockResolvedValue([]);
  pond.listSessionMessages.mockResolvedValue(HISTORY);
  pond.activeRun.mockResolvedValue(null);
  pond.cancelRun.mockResolvedValue(undefined);
  pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'ada' } } as never);
  pond.findSend.mockResolvedValue(null);
  pond.stopSend.mockResolvedValue(send('removed'));
});

afterEach(async () => {
  await act(async () => up.forEach((tree) => tree.unmount()));
  up.clear();
  await chatOutbox.forget();
  jest.restoreAllMocks();
});

describe('a message to a Pond that takes ids', () => {
  it('is drawn with its answer, and nothing is left at the foot', async () => {
    pond.streamChat.mockImplementation(answering('They are on.'));
    const chat = await openS1();
    await say(chat, 'Lights on');
    expect(contents(chat)).toEqual(['Hello', 'Hello, Ada.', 'Lights on', 'They are on.']);
    expect(foot(chat)).toEqual([]);
    expect(pond.streamChat.mock.calls[0][0].client_message_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    await chat.unmount();
  });

  it('waits at the foot when the Pond cannot be reached, on reopening too, and goes when it can', async () => {
    const chat = await openS1();
    await act(async () => chatOutbox.disconnected());
    await say(chat, 'Lights on');
    expect(contents(chat)).toEqual(['Hello', 'Hello, Ada.']);
    expect(foot(chat)).toEqual([['Lights on', 'waiting']]);
    expect(chat.vm.error).toBeNull();
    await chat.unmount();

    const again = await openS1();
    expect(foot(again)).toEqual([['Lights on', 'waiting']]);
    pond.streamChat.mockImplementation(answering('They are on.'));
    await act(async () => chatOutbox.connected());
    await settle();
    expect(contents(again)).toEqual(['Hello', 'Hello, Ada.', 'Lights on', 'They are on.']);
    expect(foot(again)).toEqual([]);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    await again.unmount();
  });

  it('draws one bubble when the Pond is already answering it', async () => {
    pond.streamChat.mockRejectedValue(
      new ApiError('already sent', 409, null, null, { code: 'already_sent', ...send('running', { run_id: 'r7', epoch: 'e1', user_message_id: 'm3' }) }),
    );
    pond.reattachRun.mockImplementation(async (_run, _after, _epoch, onFrame: Frames) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      onFrame({ type: 'text', content: 'They are on.', seq: 3 });
      onFrame({ done: true, session_id: 's1', seq: 4 });
    });
    const chat = await openS1();
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'Lights on', 'm3')]);
    await say(chat, 'Lights on');
    await settle();
    expect(contents(chat)).toEqual(['Hello', 'Hello, Ada.', 'Lights on', 'They are on.']);
    expect(foot(chat)).toEqual([]);
    await chat.unmount();
  });

  it('is not drawn as waiting beside its saved copy when the conversation is opened', async () => {
    const chat = await openS1();
    pond.streamChat.mockRejectedValueOnce(new TypeError('Network request failed'));
    await say(chat, 'Lights on');
    expect(foot(chat)).toEqual([['Lights on', 'waiting']]);
    await chat.unmount();

    pond.findSend.mockResolvedValue(send('answered', { user_message_id: 'm3' }));
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'Lights on', 'm3'), row(ASSISTANT, 'They are on.', 'm4')]);
    const again = await openS1();
    expect(contents(again)).toEqual(['Hello', 'Hello, Ada.', 'Lights on', 'They are on.']);
    expect(foot(again)).toEqual([]);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    await again.unmount();
  });

  it('starts a new conversation under an id of this phone, whose history is not read until the Pond has it', async () => {
    const chat = await mount();
    await act(async () => chatOutbox.disconnected());
    await say(chat, 'Plan a picnic');
    const id = chat.vm.data.conversation as string;
    expect(chat.vm.data.sessionId).toBeNull();
    await chat.unmount();

    const again = await mount();
    await act(async () => again.vm.actions.open(id));
    await settle();
    expect(foot(again)).toEqual([['Plan a picnic', 'waiting']]);
    expect(pond.listSessionMessages).not.toHaveBeenCalled();
    pond.streamChat.mockImplementation(answering('Where?'));
    await act(async () => chatOutbox.connected());
    await settle();
    expect(pond.streamChat.mock.calls[0][0].session_id).toBe(id);
    expect(again.vm.data.sessionId).toBe(id);
    expect(contents(again)).toEqual(['Plan a picnic', 'Where?']);
    await again.unmount();
  });

  it.each([
    ['answered', 'the screen is left'],
    ['answered', 'another conversation is started'],
    ['still being answered', 'the screen is left'],
  ])('reads back a new conversation whose first message went and is %s while %s', async (how, away) => {
    const chat = await mount();
    await act(async () => chatOutbox.disconnected());
    await say(chat, 'Plan a picnic');
    const id = chat.vm.data.conversation as string;
    if (away === 'the screen is left') await chat.unmount();
    else await act(async () => chat.vm.actions.newConversation());

    let finish = () => {};
    pond.streamChat.mockImplementation(async (body, onFrame) => {
      onFrame({ type: 'run_started', run_id: 'r1', session_id: id, seq: 1 });
      onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm1', session_id: id, seq: 2 });
      onFrame({ type: 'text', content: 'Where?', seq: 3 });
      if (how !== 'answered') await new Promise<void>((resolve) => { finish = resolve; });
      onFrame({ done: true, session_id: id, user_message_id: 'm1', seq: 4 });
    });
    const asked = row('user', 'Plan a picnic', 'm1');
    pond.listSessionMessages.mockResolvedValue(how === 'answered' ? [asked, row(ASSISTANT, 'Where?', 'm2')] : [asked]);
    await act(async () => chatOutbox.connected());
    await settle();
    expect(chatOutbox.all()).toEqual([]);

    const again = away === 'the screen is left' ? await mount() : chat;
    await act(async () => again.vm.actions.open(id));
    await settle();
    expect(again.vm.data.sessionId).toBe(id);
    expect(contents(again)).toEqual(['Plan a picnic', 'Where?']);
    expect(foot(again)).toEqual([]);
    await act(async () => finish());
    await settle();
    await again.unmount();
  });

  it('asks before sending what the phone slept on while the Pond was asked about a running turn', async () => {
    const chat = await openS1();
    await act(async () => chatOutbox.disconnected());
    await say(chat, 'Open the gate');
    // As every cold start does for what waits.
    chatRuns.doubt('s1');
    let answer!: () => void;
    pond.activeRun.mockImplementationOnce(() => new Promise((resolve) => { answer = () => resolve(null); }));
    pond.streamChat.mockImplementation(answering('It is open.'));
    // The screen looks for the turn on reconnecting too, so the outbox alone is connected here.
    await chat.unmount();
    await act(async () => chatOutbox.connected());
    await settle();
    const now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now + 3 * 60 * 60_000);
    await act(async () => answer());
    await settle();
    expect(pond.streamChat).not.toHaveBeenCalled();
    const again = await openS1();
    expect(foot(again)).toEqual([['Open the gate', 'ask']]);
    await again.unmount();
  });

  it('shows each refused or waiting message with its own words', async () => {
    const chat = await openS1();
    pond.streamChat.mockRejectedValueOnce(new ApiError('no', 415, null)).mockRejectedValueOnce(new TypeError('Network request failed'));
    await say(chat, 'one');
    await say(chat, 'two');
    expect(foot(chat)).toEqual([['one', 'refused'], ['two', 'waiting']]);
    expect(chat.vm.data.queued.map((m) => m.send?.why)).toEqual([i18n.t('chat.composer.unsupported'), undefined]);
    expect(chat.vm.error).toBeNull();
    await chat.unmount();
  });

  it('takes a typed answer to a waiting question beside the turn that asked', async () => {
    let turn!: Frames;
    let end!: () => void;
    pond.streamChat
      .mockImplementationOnce(async (body, onFrame) => {
        turn = onFrame;
        onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1', seq: 1 });
        onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm3', session_id: 's1', seq: 2 });
        onFrame({ type: 'tool_call', id: 'a1', tool: 'giap-questions__ask', input: { questions: [{ header: 'Budget', text: 'What budget?', options: ['Low', 'High'] }] }, seq: 3 });
        await new Promise<void>((resolve) => { end = resolve; });
      })
      .mockImplementationOnce(async (_body, onFrame) => {
        onFrame({ type: 'question_answered', batch_id: 'b1', session_id: 's1' });
        onFrame({ done: true, question_answered: true, session_id: 's1' });
      });
    const chat = await openS1();
    await say(chat, 'Plan the trip');
    await say(chat, 'about 30');
    expect(pond.streamChat).toHaveBeenCalledTimes(2);
    expect(chat.vm.data.messages.filter((m) => m.role === 'user').map((m) => [m.content, m.answersAsk ?? false])).toEqual([
      ['Hello', false], ['Plan the trip', false], ['about 30', true],
    ]);
    expect(chat.vm.data.messages.filter((m) => m.role === ASSISTANT)).toHaveLength(2);
    expect(foot(chat)).toEqual([]);
    await act(async () => {
      turn({ done: true, session_id: 's1', seq: 4 });
      end();
    });
    await settle();
    await chat.unmount();
  });

  it('offers to ask again what nothing answered, as a new message', async () => {
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'Lights on', 'm3', { note: { interrupted: true } } as never)]);
    const chat = await openS1();
    expect(chat.vm.data.askAgainId).toBe('m3');
    pond.streamChat.mockImplementation(answering('They are on.'));
    await act(async () => chat.vm.actions.askAgain('m3'));
    await settle();
    expect(pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['Lights on']);
    expect(chat.vm.data.askAgainId).toBeNull();
    await chat.unmount();
  });

  it('says Goose did not finish, and offers to ask again, when a turn fails while it is watched', async () => {
    const chat = await openS1();
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'Lights on', 'm3')]);
    pond.streamChat.mockImplementation(async (body, onFrame) => {
      onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1', seq: 1 });
      onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm3', session_id: 's1', seq: 2 });
      onFrame({ error: 'The model stopped.', seq: 3 });
    });
    await say(chat, 'Lights on');
    expect(chat.vm.data).toMatchObject({ unfinishedId: 'm3', askAgainId: 'm3' });
    await chat.unmount();
  });

  it('says it on opening a conversation that ends in a question nothing is answering', async () => {
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'Lights on', 'm3')]);
    const chat = await openS1();
    expect(chat.vm.data).toMatchObject({ unfinishedId: 'm3', askAgainId: 'm3' });
    await chat.unmount();
  });

  it('does not say it when the Pond could not be asked whether a turn is running', async () => {
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'Lights on', 'm3')]);
    pond.activeRun.mockRejectedValue(new TypeError('Network request failed'));
    const chat = await openS1();
    expect(chat.vm.data.unfinishedId).toBeNull();
    await chat.unmount();
  });

  it('says it of a message with a picture, without offering to ask its words alone', async () => {
    const images = [{ id: 'i1', url: '/x', mime_type: 'image/jpeg' }];
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'What is this?', 'm3', { images } as never)]);
    const chat = await openS1();
    expect(chat.vm.data).toMatchObject({ unfinishedId: 'm3', askAgainId: null });
    await chat.unmount();
  });

  /** A turn the Pond saved, whose connection drops and cannot be picked up again. */
  function lose() {
    pond.streamChat.mockImplementationOnce(async (body, onFrame) => {
      onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1', seq: 1 });
      onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm3', session_id: 's1', seq: 2 });
      throw new TypeError('Network request failed');
    });
    pond.reattachRun.mockRejectedValueOnce(new ApiError('restarting', 503, null));
  }
  const pickedUp = async (_run: string, _after: number, _epoch: unknown, onFrame: Frames) => {
    onFrame({ type: 'text', content: 'They are on.', seq: 3 });
    onFrame({ done: true, session_id: 's1', seq: 4 });
  };

  it('follows a turn whose connection was lost, once the history is read again', async () => {
    const chat = await openS1();
    lose();
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'Lights on', 'm3')]);
    pond.activeRun.mockResolvedValue({ run_id: 'r1', state: 'running', epoch: 'e1' } as never);
    pond.reattachRun.mockImplementation(pickedUp as never);
    await say(chat, 'Lights on');
    await until(() => contents(chat).at(-1) === 'They are on.');
    await settle();
    expect(contents(chat)).toEqual(['Hello', 'Hello, Ada.', 'Lights on', 'They are on.']);
    expect(chat.vm.error).toBeNull();
    await chat.unmount();
  });

  it('follows it once the Pond is back, when it could not be asked at the time', async () => {
    const chat = await openS1();
    lose();
    pond.listSessionMessages.mockRejectedValueOnce(new TypeError('Network request failed'));
    await say(chat, 'Lights on');
    await until(() => chatRuns.mayStillRun('s1'));
    await settle();
    await act(async () => chatOutbox.disconnected());
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'Lights on', 'm3')]);
    pond.activeRun.mockResolvedValue({ run_id: 'r1', state: 'running', epoch: 'e1' } as never);
    pond.reattachRun.mockImplementation(pickedUp as never);
    await act(async () => chatOutbox.connected());
    await until(() => contents(chat).at(-1) === 'They are on.');
    expect(contents(chat)).toEqual(['Hello', 'Hello, Ada.', 'Lights on', 'They are on.']);
    await chat.unmount();
  });

  it('follows the turn that was waiting on the question a message answered', async () => {
    const chat = await openS1();
    pond.streamChat.mockImplementation(async (_body, onFrame) => {
      onFrame({ type: 'question_answered', batch_id: 'b1', session_id: 's1' });
      onFrame({ done: true, question_answered: true, session_id: 's1' });
    });
    pond.activeRun.mockResolvedValue({ run_id: 'r1', state: 'running', epoch: 'e1' } as never);
    pond.reattachRun.mockImplementation(pickedUp as never);
    await say(chat, 'about 30');
    await settle();
    expect(contents(chat)).toEqual(['Hello', 'Hello, Ada.', 'about 30', 'They are on.']);
    await chat.unmount();
  });

  it('says when changed words have no message left to go into, so they are not lost', async () => {
    pond.streamChat.mockImplementation(answering('They are on.'));
    const chat = await openS1();
    await act(async () => chatOutbox.disconnected());
    await say(chat, 'Lights on');
    const [{ id }] = chat.vm.data.queued;
    await act(async () => chatOutbox.connected());
    await settle();
    expect(chat.vm.actions.change(id, 'Lights off')).toBe(false);
    await chat.unmount();
  });

  it('does not send a message written for another Pond to the one paired now', async () => {
    const chat = await openS1();
    await act(async () => chatOutbox.disconnected());
    await say(chat, 'Lights on');
    const [{ id }] = chat.vm.data.queued;
    mockPaired.pin = 'pin-2';
    await rememberCapabilities('pin-2', ['routines']);
    await act(async () => chat.vm.actions.dismissError());
    await act(async () => chat.vm.actions.open('s1'));
    await settle();
    await act(async () => chat.vm.actions.resend(id));
    await settle();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(chat.vm.error).toBe(i18n.t('chat.outbox.otherPond'));
    await chat.unmount();
  });

  it('sends what an offer asks into the conversation it was taken in, whatever is on screen by then', async () => {
    const offer = { noticed: 'It is late.', action: 'Lock up', prompt: 'Lock the doors', state: 'open' };
    pond.listSessionMessages.mockResolvedValue([row('user', 'Hello', 'm1'), row(ASSISTANT, 'Good evening.', 'm2', { note: { suggestion: offer } } as never)]);
    let taken!: () => void;
    pond.answerOffer.mockImplementation(() => new Promise((resolve) => { taken = () => resolve({ state: 'done' } as never); }));
    pond.streamChat.mockImplementation(answering('Locked.'));
    const chat = await openS1();
    await act(async () => {
      void chat.vm.actions.answerOffer('m2', true);
    });
    await act(async () => chat.vm.actions.newConversation());
    await act(async () => taken());
    await settle();
    expect(pond.streamChat.mock.calls.map(([body]) => [body.message, body.session_id])).toEqual([['Lock the doors', 's1']]);
    expect(contents(chat)).toEqual([]);
    await chat.unmount();
  });

  it('keeps an incognito message off the phone', async () => {
    const chat = await mount(true);
    pond.streamChat.mockRejectedValue(new TypeError('Network request failed'));
    await say(chat, 'A surprise');
    expect(chatOutbox.all().map((i) => i.auto)).toEqual([false]);
    await chat.unmount();
  });
});

it('gives an older Pond no id and sends it nothing again by itself', async () => {
  await rememberCapabilities('pin-1', ['routines']);
  pond.streamChat.mockRejectedValue(new TypeError('Network request failed'));
  const chat = await openS1();
  await say(chat, 'Lights on');
  await act(async () => {
    chatOutbox.disconnected();
    chatOutbox.connected();
  });
  await settle();
  expect(pond.streamChat).toHaveBeenCalledTimes(1);
  expect(pond.streamChat.mock.calls[0][0]).not.toHaveProperty('client_message_id');
  expect(pond.findSend).not.toHaveBeenCalled();
  expect(foot(chat)).toEqual([['Lights on', 'unconfirmed']]);
  await chat.unmount();
});

it('keeps an incognito message to an older Pond off the wall and out of the composer', async () => {
  await rememberCapabilities('pin-1', ['routines']);
  pond.streamChat.mockRejectedValue(new TypeError('Network request failed'));
  const chat = await mount(true);
  await say(chat, 'A surprise');
  expect(foot(chat)).toEqual([['A surprise', 'unconfirmed']]);
  await chat.unmount();
  expect(looseThreads()).toEqual([]);
});

it('keeps a message no Pond confirmed when there is no room to send it again', async () => {
  await rememberCapabilities('pin-1', ['routines']);
  pond.streamChat.mockRejectedValue(new TypeError('Network request failed'));
  const chat = await openS1();
  await say(chat, 'Lights on');
  const [{ id }] = chat.vm.data.queued;
  // The Pond is updated, and other conversations fill the phone while it is away.
  await rememberCapabilities('pin-1', ['chat_sends']);
  chatOutbox.disconnected();
  for (let i = 0; i < MAX_ITEMS; i += 1) {
    await chatOutbox.submit({ pin: 'pin-1', conversation: 's2', newChat: false, text: `n${i}`, attachments: [], options: {} });
  }
  await act(async () => chat.vm.actions.resend(id));
  await settle();
  expect(foot(chat)).toEqual([['Lights on', 'unconfirmed']]);
  expect(chat.vm.error).toBe(i18n.t('chat.outbox.full'));
  await chat.unmount();
});
