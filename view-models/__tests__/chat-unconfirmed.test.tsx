/**
 * An ordinary message whose turn ends before the Pond names a run for it. The Pond may have it or
 * not, so it is never sent again from here, and it stays on screen until the saved conversation
 * holds it.
 */

import React from 'react';
import { act, create } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import { forgetAllThreads } from '@/services/chat-threads';
import i18n from '@/services/i18n';
import { StreamStalledError } from '@/services/sse';
import type { ChatFrame, SessionMessage } from '@/services/types';
import { useChat, type UseChat } from '@/view-models/use-chat';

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

async function mount(): Promise<{ readonly vm: UseChat; unmount: () => Promise<void> }> {
  let latest!: UseChat;
  const Probe = () => {
    latest = useChat();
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
  ])('stays on screen, and on reopening, when %s and the Pond never got it', async (_why, error) => {
    // The same words were said before, so finding them in the history proves nothing.
    const chat = await sendInto('yes', error);
    expect(contents(chat)).toEqual(['yes', 'Done.', 'yes']);
    expect(chat.vm.error).toBe(i18n.t('chat.sendUnconfirmed'));
    expect(chat.vm.data.streaming).toBe(false);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    await chat.unmount();

    const again = await mount();
    await act(async () => again.vm.actions.open('s1'));
    await settle();
    expect(contents(again)).toEqual(['yes', 'Done.', 'yes']);
    await again.unmount();
  });

  it('is followed when the Pond did take it, and the warning goes', async () => {
    pond.listSessionMessages.mockResolvedValueOnce(HISTORY).mockResolvedValue([...HISTORY, row('user', 'yes', 'm3')]);
    pond.activeRun.mockResolvedValue({
      run_id: 'r1',
      session_id: 's1',
      state: 'running',
      started_at: '2026-12-28T09:00:00Z',
      first_seq: 1,
      last_seq: 1,
      epoch: 'e1',
    });
    pond.reattachRun.mockImplementation(async (_run, _after, _epoch, onFrame: (frame: ChatFrame) => void) => {
      onFrame({ type: 'text', content: 'On it.', seq: 2 });
      onFrame({ done: true, session_id: 's1', seq: 3 });
    });
    const chat = await sendInto('yes', new StreamStalledError(60_000));
    await settle();
    expect(contents(chat)).toEqual(['yes', 'Done.', 'yes', 'On it.']);
    expect(chat.vm.error).toBeNull();
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    await chat.unmount();
  });

  it('stays, with no empty reply under it, in a conversation the Pond has not named', async () => {
    const chat = await mount();
    pond.streamChat.mockRejectedValueOnce(new StreamStalledError(60_000));
    await act(async () => {
      void chat.vm.actions.send('Is it raining?');
    });
    await settle();
    expect(contents(chat)).toEqual(['Is it raining?']);
    expect(chat.vm.error).toBe(i18n.t('chat.sendUnconfirmed'));
    await chat.unmount();
  });

  it('is still there on reopening when the Pond refused it', async () => {
    const chat = await sendInto('Turn it on', new ApiError('POST /api/v1/chat/stream', 503, null));
    expect(chat.vm.error).toBe(i18n.t('chat.busy'));
    await chat.unmount();
    const again = await mount();
    await act(async () => again.vm.actions.open('s1'));
    await settle();
    expect(contents(again)).toEqual(['yes', 'Done.', 'Turn it on']);
    await again.unmount();
  });

  it('is matched to its saved row when a file went with it', async () => {
    pond.listSessionMessages
      .mockResolvedValueOnce(HISTORY)
      .mockResolvedValue([...HISTORY, row('user', 'Sum this up\n\nlist.txt:\n```\nmilk\n```', 'm3'), row('assistant', 'Milk.', 'm4')]);
    const chat = await mount();
    await act(async () => chat.vm.actions.open('s1'));
    await settle();
    pond.streamChat.mockRejectedValueOnce(new StreamStalledError(60_000));
    await act(async () => {
      void chat.vm.actions.send('Sum this up', [
        { id: 'f1', kind: 'text', uri: '', name: 'list.txt', mimeType: 'text/plain', text: 'milk' },
      ]);
    });
    await settle();
    expect(chat.vm.data.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(chat.vm.error).toBeNull();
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

  it('is never taken for another message when it has no words', async () => {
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
    expect(chat.vm.data.messages.map((m) => m.id).slice(0, 3)).toEqual(['m1', 'm2', 'm3']);
    expect(chat.vm.data.messages[3]?.voice).toBeDefined();
    expect(chat.vm.error).toBe(i18n.t('chat.sendUnconfirmed'));
    await chat.unmount();
  });

  it('keeps the second of two unconfirmed messages when the Pond saved only one', async () => {
    const chat = await sendInto('lights on', new TypeError('Network request failed'));
    pond.streamChat.mockRejectedValueOnce(new TypeError('Network request failed'));
    pond.listSessionMessages.mockResolvedValue([...HISTORY, row('user', 'lights on', 'm3')]);
    await act(async () => {
      void chat.vm.actions.send('lights on');
    });
    await settle();
    expect(contents(chat)).toEqual(['yes', 'Done.', 'lights on', 'lights on']);
    await chat.unmount();
  });

  it('is looked for again when the connection was still down at the first look', async () => {
    const chat = await mount();
    await act(async () => chat.vm.actions.open('s1'));
    await settle();
    pond.streamChat.mockRejectedValueOnce(new TypeError('Network request failed'));
    pond.listSessionMessages
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValue([...HISTORY, row('user', 'lights on', 'm3'), row(HISTORY[1].role, 'They are on.', 'm4')]);
    await act(async () => {
      void chat.vm.actions.send('lights on');
    });
    await settle();
    expect(chat.vm.error).toBe(i18n.t('chat.sendUnconfirmed'));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 3_100)));
    await settle();
    expect(contents(chat)).toEqual(['yes', 'Done.', 'lights on', 'They are on.']);
    expect(chat.vm.error).toBeNull();
    await chat.unmount();
  });
});
