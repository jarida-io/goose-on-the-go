/**
 * Voting on a reply and correcting it, through the hook: on a reply read back from the Pond, and on
 * one that streamed in here, which is voted on under the id the Pond saved it as.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { api } from '@/services/api-client';
import '@/services/i18n';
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
      activeRun: jest.fn(),
      streamChat: jest.fn(),
      cancelRun: jest.fn(),
      voteOnReply: jest.fn(),
      correctReply: jest.fn(),
      undoReplyCorrection: jest.fn(),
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

function row(role: SessionMessage['role'], content: string, id: string): SessionMessage {
  return { id, session_id: 's1', role, content, created_at: '2026-12-15T10:00:00Z' };
}

async function mount(): Promise<{ readonly vm: UseChat; unmount: () => Promise<void> }> {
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

const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 80)));

const reply = (chat: { vm: UseChat }) => chat.vm.data.messages.find((m) => m.role === 'assistant')!;

beforeEach(() => {
  jest.clearAllMocks();
  forgetAllThreads();
  pond.listSessions.mockResolvedValue([]);
  pond.activeRun.mockResolvedValue(null);
  pond.voteOnReply.mockResolvedValue(undefined);
  pond.undoReplyCorrection.mockResolvedValue(undefined);
});

async function opened() {
  pond.listSessionMessages.mockResolvedValue([row('user', 'Turn on the TV', 'm1'), row('assistant', 'Done.', 'm2')]);
  const chat = await mount();
  await act(async () => chat.vm.actions.open('s1', 'TV'));
  await flush();
  return chat;
}

describe('voting on a reply', () => {
  it('votes, clears the vote with the same thumb, and takes a vote back that was not kept', async () => {
    const chat = await opened();
    const id = reply(chat).id;

    await act(async () => chat.vm.actions.vote(id, false));
    expect(pond.voteOnReply).toHaveBeenLastCalledWith('s1', 'm2', false);
    expect(reply(chat).liked).toBe(false);

    await act(async () => chat.vm.actions.vote(id, false));
    expect(pond.voteOnReply).toHaveBeenLastCalledWith('s1', 'm2', null);
    expect(reply(chat).liked).toBeNull();

    pond.voteOnReply.mockRejectedValueOnce(new Error('offline'));
    await act(async () => chat.vm.actions.vote(id, true));
    await flush();
    expect(reply(chat).liked).toBeNull();
    expect(chat.vm.error).toBeTruthy();
    await chat.unmount();
  });
});

describe('correcting a reply', () => {
  it('shows the lesson Goose kept, and undoes it', async () => {
    const correction = { text: 'the bedroom one', lesson: { id: 'l1', text: 'When asked "Turn on the TV": the bedroom one' } };
    pond.correctReply.mockResolvedValue({ correction });
    const chat = await opened();
    const id = reply(chat).id;

    await act(async () => chat.vm.actions.correct(id, 'the bedroom one'));
    expect(pond.correctReply).toHaveBeenCalledWith('s1', 'm2', 'the bedroom one');
    expect(reply(chat)).toMatchObject({ correction, liked: false });

    await act(async () => chat.vm.actions.undoCorrection(id));
    expect(pond.undoReplyCorrection).toHaveBeenCalledWith('s1', 'm2');
    expect(reply(chat).correction).toBeNull();
    await chat.unmount();
  });

  it('rejects when the correction was not kept, so the box can say so', async () => {
    pond.correctReply.mockRejectedValue(new Error('offline'));
    const chat = await opened();
    await expect(chat.vm.actions.correct(reply(chat).id, 'the bedroom one')).rejects.toThrow('offline');
    expect(reply(chat).correction).toBeNull();
    await chat.unmount();
  });
});

describe('a reply that streamed in here', () => {
  async function answered(replies: string[]) {
    let turn = 0;
    pond.streamChat.mockImplementation(async (...args: unknown[]) => {
      const onFrame = args[args.length - 2] as (frame: ChatFrame) => void;
      onFrame({ type: 'run_started', run_id: `r${turn}`, session_id: 's1', epoch: 'e1', seq: 1 });
      onFrame({ type: 'text', content: replies[turn++], seq: 2 });
      onFrame({ done: true, session_id: 's1', seq: 3 });
    });
    const chat = await mount();
    for (let i = 0; i < replies.length; i += 1) {
      await act(async () => void chat.vm.actions.send('Turn on the TV'));
      await flush();
    }
    return chat;
  }

  it('reads nothing back until it is voted on, then votes where the Pond saved it', async () => {
    const chat = await answered(['Done.']);
    expect(pond.listSessionMessages).not.toHaveBeenCalled();

    pond.listSessionMessages.mockResolvedValue([row('user', 'Turn on the TV', 'm1'), row('assistant', 'Done.', 'm2')]);
    await act(async () => chat.vm.actions.vote(reply(chat).id, true));
    expect(pond.voteOnReply).toHaveBeenCalledWith('s1', 'm2', true);
    expect(reply(chat)).toMatchObject({ savedId: 'm2', liked: true });
    await chat.unmount();
  });

  it('finds an earlier reply by its words, never the newest in its place', async () => {
    const chat = await answered(['Living room TV is on.', 'Bedroom TV is on.']);
    pond.listSessionMessages.mockResolvedValue([
      row('user', 'Turn on the TV', 'm1'),
      row('assistant', 'Living room TV is on.', 'm2'),
      row('user', 'Turn on the TV', 'm3'),
      row('assistant', 'Bedroom TV is on.', 'm4'),
    ]);
    const first = chat.vm.data.messages.find((m) => m.content === 'Living room TV is on.')!;
    await act(async () => chat.vm.actions.vote(first.id, false));
    expect(pond.voteOnReply).toHaveBeenCalledWith('s1', 'm2', false);

    await chat.unmount();
  });

  it('leaves an earlier reply unvoted rather than guess which saved one it is', async () => {
    const chat = await answered(['Living room TV is on.', 'Bedroom TV is on.']);
    pond.listSessionMessages.mockResolvedValue([row('assistant', 'Bedroom TV is on, with steps.', 'm4')]);
    const first = chat.vm.data.messages.find((m) => m.content === 'Living room TV is on.')!;
    await act(async () => chat.vm.actions.vote(first.id, true));

    expect(pond.voteOnReply).not.toHaveBeenCalled();
    expect(chat.vm.data.messages.find((m) => m.id === first.id)!.liked ?? null).toBeNull();
    expect(chat.vm.error).toBeTruthy();
    await chat.unmount();
  });
});
