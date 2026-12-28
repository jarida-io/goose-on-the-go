/**
 * A Pond that takes no message ids, and a message whose turn ends before the Pond names a run for
 * it. The Pond may have it or not, so it is never sent again by itself, and it stays on its own
 * bubble, "Not confirmed", until the person sends or dismisses it. Its words prove nothing.
 */

import React from 'react';
import { act, create } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import { forgetAllThreads, looseThreads } from '@/services/chat-threads';
import i18n from '@/services/i18n';
import { StreamStalledError } from '@/services/sse';
import type { ChatFrame, SessionMessage } from '@/services/types';
import { useChat, type UseChat } from '@/view-models/use-chat';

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
    },
  };
});

jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, isScreenReal: () => true }),
}));

jest.mock('@/services/card-cache', () => ({
  cardsFor: () => Promise.resolve({}),
  rememberCard: () => Promise.resolve(),
  forgetCalls: () => Promise.resolve(),
}));

const pond = jest.mocked(api);

const row = (role: SessionMessage['role'], content: string, id: string): SessionMessage => ({
  id,
  session_id: 's1',
  role,
  content,
  created_at: '2026-12-28T09:00:00Z',
});
const HISTORY = [row('user', 'yes', 'm1'), row('assistant', 'Done.', 'm2')];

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
  return {
    get vm() {
      return latest;
    },
    unmount: async () => {
      await act(async () => tree.unmount());
    },
  };
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 80)));

const contents = (chat: { readonly vm: UseChat }) => chat.vm.data.messages.map((m) => m.content);
/** What is under the thread: each message's words and where it stands. */
const foot = (chat: { readonly vm: UseChat }) => chat.vm.data.queued.map((m) => [m.content, m.send?.state]);

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  jest.resetAllMocks();
  forgetAllThreads();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  pond.listSessions.mockResolvedValue([]);
  pond.listSessionMessages.mockResolvedValue(HISTORY);
  pond.activeRun.mockResolvedValue(null);
  pond.cancelRun.mockResolvedValue(undefined);
});

afterEach(() => jest.restoreAllMocks());

/** The saved conversation open, and `text` sent into a turn that ends with `error`. */
async function sendInto(text: string, error: unknown) {
  const chat = await mount();
  await act(async () => chat.vm.actions.open('s1', 'Lights'));
  await settle();
  pond.streamChat.mockRejectedValueOnce(error);
  await act(async () => {
    void chat.vm.actions.send(text);
  });
  await settle();
  return chat;
}

describe('a message the Pond did not confirm', () => {
  it.each([
    ['no headers came', new StreamStalledError(60_000)],
    ['the network failed', new TypeError('Network request failed')],
    ['the request failed some other way', new Error('stream was reset')],
  ])('says so on its own bubble, and still does on reopening, when %s', async (_why, error) => {
    const chat = await sendInto('yes', error);
    expect(contents(chat)).toEqual(['yes', 'Done.']);
    expect(foot(chat)).toEqual([['yes', 'unconfirmed']]);
    expect(chat.vm.error).toBeNull();
    expect(chat.vm.data.streaming).toBe(false);
    await chat.unmount();

    const again = await mount();
    await act(async () => again.vm.actions.open('s1'));
    await settle();
    expect(foot(again)).toEqual([['yes', 'unconfirmed']]);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(pond.streamChat.mock.calls[0][0]).not.toHaveProperty('client_message_id');
    await again.unmount();
  });

  it('is not taken as arrived because a saved message says the same', async () => {
    pond.listSessionMessages.mockResolvedValueOnce(HISTORY).mockResolvedValue([...HISTORY, row('user', 'yes', 'm3'), row(HISTORY[1].role, 'Fine.', 'm4')]);
    const chat = await sendInto('yes', new StreamStalledError(60_000));
    expect(contents(chat)).toEqual(['yes', 'Done.', 'yes', 'Fine.']);
    expect(foot(chat)).toEqual([['yes', 'unconfirmed']]);
    await chat.unmount();
  });

  it('goes once more when the person sends it again, and goes away when dismissed', async () => {
    const chat = await sendInto('Turn it on', new TypeError('Network request failed'));
    pond.streamChat.mockRejectedValueOnce(new TypeError('Network request failed'));
    await act(async () => chat.vm.actions.resend(chat.vm.data.queued[0].id));
    await settle();
    expect(pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['Turn it on', 'Turn it on']);
    expect(foot(chat)).toEqual([['Turn it on', 'unconfirmed']]);
    await act(async () => chat.vm.actions.unqueue(chat.vm.data.queued[0].id));
    expect(foot(chat)).toEqual([]);
    await chat.unmount();
  });

  it('keeps two apart, each with its own state', async () => {
    const chat = await sendInto('Turn it on', new TypeError('Network request failed'));
    pond.streamChat.mockRejectedValueOnce(new ApiError('POST /api/v1/chat/stream', 503, null));
    await act(async () => {
      void chat.vm.actions.send('And the porch');
    });
    await settle();
    expect(foot(chat)).toEqual([['Turn it on', 'unconfirmed'], ['And the porch', 'refused']]);
    expect(chat.vm.data.queued[0].send?.why).toBeUndefined();
    expect(chat.vm.data.queued[1].send?.why).toBe(i18n.t('chat.busy'));
    await chat.unmount();
  });

  it('keeps a voice note with no words when another message was saved meanwhile', async () => {
    const chat = await mount();
    await act(async () => chat.vm.actions.open('s1'));
    await settle();
    pond.streamChat.mockRejectedValueOnce(new TypeError('Network request failed'));
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'lights on', 'm3')]);
    await act(async () => {
      void chat.vm.actions.send('', [
        { id: 'v1', kind: 'audio', uri: '', name: 'note.wav', mimeType: 'audio/wav', base64: 'AAAA', durationMs: 900 },
      ]);
    });
    await settle();
    expect(chat.vm.data.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(chat.vm.data.queued[0]).toMatchObject({ voice: { durationMs: 900 }, send: { state: 'unconfirmed' } });
    await chat.unmount();
  });

  /** A first message, with a voice note, in a new conversation the Pond never named. */
  async function sendFirst(incognito = false) {
    const chat = await mount(incognito);
    pond.streamChat.mockRejectedValueOnce(new StreamStalledError(60_000));
    await act(async () => {
      void chat.vm.actions.send('Is it raining?', [
        { id: 'v1', kind: 'audio', uri: 'file:///note.wav', name: 'note.wav', mimeType: 'audio/wav', base64: 'AAAA', durationMs: 900 },
      ]);
    });
    await settle();
    expect(foot(chat)).toEqual([['Is it raining?', 'unconfirmed']]);
    return chat;
  }

  it.each([
    ['the screen is left', false],
    ['another conversation is started', true],
  ])('keeps a conversation the Pond never named, recording and all, when %s', async (_how, startsAnother) => {
    const chat = await sendFirst();
    if (startsAnother) {
      await act(async () => chat.vm.actions.newConversation());
      expect(foot(chat)).toEqual([]);
    }
    await chat.unmount();

    const [kept] = looseThreads();
    const again = await mount();
    pond.listSessionMessages.mockClear();
    await act(async () => again.vm.actions.open(kept.id));
    await settle();
    expect(again.vm.data.queued[0]).toMatchObject({ content: 'Is it raining?', voice: { durationMs: 900 }, send: { state: 'unconfirmed' } });
    // The Pond has no conversation by this phone's id for it.
    expect(pond.listSessionMessages).not.toHaveBeenCalled();
    await again.unmount();
  });

  it('keeps nothing of an incognito conversation the Pond never named', async () => {
    const chat = await sendFirst(true);
    await chat.unmount();
    expect(looseThreads()).toEqual([]);
  });

  it('follows the turn that is running though the history ends in an earlier answer', async () => {
    pond.activeRun.mockResolvedValueOnce(null).mockResolvedValue({ run_id: 'r8', state: 'running', epoch: 'e1' } as never);
    pond.reattachRun.mockImplementation(async (_run, _after, _epoch, onFrame) => {
      onFrame({ type: 'text', content: 'It is on.', seq: 1 });
      onFrame({ done: true, session_id: 's1', seq: 2 });
    });
    const chat = await sendInto('Turn it on', new TypeError('Network request failed'));
    await settle();
    expect(contents(chat)).toEqual(['yes', 'Done.', 'It is on.']);
    await chat.unmount();
  });

  it('says the Pond may still be working when it was stopped before a run was named', async () => {
    const chat = await mount();
    await act(async () => chat.vm.actions.open('s1'));
    await settle();
    pond.streamChat.mockImplementationOnce((_body, _onFrame, signal) =>
      new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted')))),
    );
    await act(async () => {
      void chat.vm.actions.send('Turn it off');
    });
    await act(async () => chat.vm.actions.stop());
    await settle();
    expect(chat.vm.error).toBe(i18n.t('chat.outbox.mayStillWork'));
    await chat.unmount();
  });

  it('does not come back once it was stopped, after the Pond had named its run', async () => {
    const chat = await mount();
    await act(async () => chat.vm.actions.open('s1'));
    await settle();
    pond.streamChat.mockImplementationOnce(async (_body, onFrame, signal) => {
      onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1', epoch: 'e1', seq: 1 });
      await new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    await act(async () => {
      void chat.vm.actions.send('Turn it off');
    });
    await settle();
    await act(async () => chat.vm.actions.stop());
    await settle();
    await chat.unmount();

    const again = await mount();
    await act(async () => again.vm.actions.open('s1'));
    await settle();
    expect(contents(again)).toEqual(['yes', 'Done.']);
    await again.unmount();
  });
});
