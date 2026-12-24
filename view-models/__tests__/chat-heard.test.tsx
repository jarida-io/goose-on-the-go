/**
 * The words Goose made out in a voice note, which reach its conversation a little after the answer.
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

const HEARD = { heard: { text: 'how far is Ndenderu', by: 'model' as const } };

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

describe('the words heard in a voice note', () => {
  it('are put under the note when they come, without reopening the conversation', async () => {
    answers({ hearing: true });
    const screen = await mount();
    await ask(screen);
    expect(screen.vm.data.messages.map((m) => m.note)).toEqual([undefined, undefined]);

    await pass(3_000);
    expect(screen.vm.data.messages[0].note).toBeUndefined();
    pond.listSessionMessages.mockResolvedValue([row({ note: HEARD }), row({ id: 'm2', role: 'assistant', content: 'About 20 km.' })]);
    await pass(5_000);
    expect(screen.vm.data.messages.map((m) => m.note?.heard)).toEqual(['how far is Ndenderu', undefined]);

    const reads = pond.listSessionMessages.mock.calls.length;
    await pass(60_000);
    expect(pond.listSessionMessages).toHaveBeenCalledTimes(reads);
  });

  it('are put under the note when the conversation was reopened before they came', async () => {
    answers({ hearing: true });
    const first = await mount();
    await ask(first);
    const answer = row({ id: 'm2', role: 'assistant', content: 'About 20 km.' });
    pond.listSessionMessages.mockResolvedValue([row({}), answer]);
    await first.unmount();
    const again = await mount();
    await act(async () => again.vm.actions.open('s1'));
    await pass(1_000);
    // Read back from the Pond: the saved ids, and no words yet.
    expect(again.vm.data.messages.map((m) => [m.id, m.note])).toEqual([
      ['m1', undefined],
      ['m2', undefined],
    ]);

    pond.listSessionMessages.mockResolvedValue([row({ note: HEARD }), answer]);
    await pass(8_000);
    expect(again.vm.data.messages.map((m) => m.note?.heard)).toEqual(['how far is Ndenderu', undefined]);
  });

  it('are given up on when they do not come', async () => {
    answers({ hearing: true });
    const screen = await mount();
    await ask(screen);
    await pass(120_000);
    expect(pond.listSessionMessages).toHaveBeenCalledTimes(4);
    expect(screen.vm.data.messages[0].note).toBeUndefined();
  });

  it('are not looked for after a turn that says none are coming', async () => {
    answers({ hearing: false });
    const screen = await mount();
    await ask(screen);
    await pass(120_000);
    expect(pond.listSessionMessages).not.toHaveBeenCalled();
  });
});
