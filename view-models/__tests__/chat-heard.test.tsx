/**
 * The words heard in a voice note, which the Pond has saved in its note by the time the turn ends.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { api } from '@/services/api-client';
import { forgetAllThreads } from '@/services/chat-threads';
import type { ChatFrame, SessionMessage } from '@/services/types';
import { useChat, type UseChat } from '@/view-models/use-chat';

jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return {
    ...actual,
    api: {
      listSessionMessages: jest.fn(),
      listSessions: jest.fn(),
      streamChat: jest.fn(),
      reattachRun: jest.fn(),
      cancelRun: jest.fn(),
    },
  };
});
jest.mock('@/services/card-cache', () => ({
  cardsFor: jest.fn().mockResolvedValue({}),
  rememberCard: jest.fn().mockResolvedValue(undefined),
  forgetCalls: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, isScreenReal: () => true }),
}));

const pond = jest.mocked(api);

type OnFrame = (frame: ChatFrame) => void;

function row(over: Partial<SessionMessage>): SessionMessage {
  return {
    id: 'm1',
    session_id: 's1',
    role: 'user',
    content: '[Voice note]',
    created_at: '2026-10-22T09:00:00Z',
    ...over,
  };
}

interface Mounted {
  readonly vm: UseChat;
  unmount: () => Promise<void>;
}

async function mount(): Promise<Mounted> {
  let latest!: UseChat;
  const Probe = () => {
    latest = useChat();
    return null;
  };
  let tree!: ReactTestRenderer;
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

/** Let everything due in `ms` happen, and what it leads to. */
const pass = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers();
  forgetAllThreads();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  pond.listSessions.mockResolvedValue([]);
  pond.listSessionMessages.mockResolvedValue([]);
  pond.cancelRun.mockResolvedValue(undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const HEARD = { heard: { text: 'how far is Ndenderu', by: 'whisper' as const } };

function answers(done: Partial<ChatFrame>) {
  pond.streamChat.mockImplementation(async (_body, onFrame: OnFrame) => {
    onFrame({ type: 'text', content: 'About 20 km.', seq: 1 });
    onFrame({ done: true, session_id: 's1', user_message_id: 'm1', seq: 2, ...done });
  });
}

async function ask(screen: Mounted) {
  await act(async () => {
    void screen.vm.actions.send('hello');
  });
  await pass(100);
}

const ANSWER = row({ id: 'm2', role: 'assistant', content: 'About 20 km.' });

/** The conversation as the Pond saved it. */
const saved = () => [row({ note: HEARD }), ANSWER];

describe('the words heard in a voice note', () => {
  it('are put under the note as its turn ends, with one read', async () => {
    answers({ hearing: true });
    pond.listSessionMessages.mockResolvedValue(saved());
    const screen = await mount();
    await ask(screen);
    expect(screen.vm.data.messages.map((m) => m.note?.heard)).toEqual(['how far is Ndenderu', undefined]);

    await pass(60_000);
    expect(pond.listSessionMessages).toHaveBeenCalledTimes(1);
  });

  it('are read once more when the first read fails', async () => {
    answers({ hearing: true });
    pond.listSessionMessages.mockRejectedValueOnce(new Error('Network request failed')).mockResolvedValue(saved());
    const screen = await mount();
    await ask(screen);
    expect(screen.vm.data.messages[0].note).toBeUndefined();

    await pass(3_000);
    expect(screen.vm.data.messages.map((m) => m.note?.heard)).toEqual(['how far is Ndenderu', undefined]);
  });

  it('are given up on when that read fails too', async () => {
    answers({ hearing: true });
    pond.listSessionMessages.mockRejectedValue(new Error('Network request failed'));
    const screen = await mount();
    await ask(screen);
    await pass(120_000);
    expect(pond.listSessionMessages).toHaveBeenCalledTimes(2);
    expect(screen.vm.data.messages[0].note).toBeUndefined();
  });

  it('come with the conversation when it is reopened before the second read', async () => {
    answers({ hearing: true });
    pond.listSessionMessages.mockRejectedValueOnce(new Error('Network request failed')).mockResolvedValue(saved());
    const first = await mount();
    await ask(first);
    await first.unmount();
    const again = await mount();
    await act(async () => again.vm.actions.open('s1'));
    const shown = [
      ['m1', 'how far is Ndenderu'],
      ['m2', undefined],
    ];
    await pass(100);
    expect(again.vm.data.messages.map((m) => [m.id, m.note?.heard])).toEqual(shown);
    await pass(10_000);
    expect(again.vm.data.messages.map((m) => [m.id, m.note?.heard])).toEqual(shown);
  });

  it('are not looked for after a turn that says there are none', async () => {
    answers({ hearing: false });
    const screen = await mount();
    await ask(screen);
    await pass(120_000);
    expect(pond.listSessionMessages).not.toHaveBeenCalled();
  });
});
