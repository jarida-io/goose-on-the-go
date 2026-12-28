/**
 * What this phone wrote and no Pond has, when the phone is linked to somebody or becomes somebody
 * else's. The caller is read by the app's own reader and the words are seen through the conversation;
 * only the Pond's answers and the pairing are fakes.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { HeldBackError, api } from '@/services/api-client';
import { chatOutbox } from '@/services/chat-outbox';
import { draftFor, forgetAllThreads, setDraft } from '@/services/chat-threads';
import i18n from '@/services/i18n';
import { rememberCapabilities, resetCapabilitiesCache } from '@/services/pond-capabilities';
import { currentSnackbar, resetSnackbar } from '@/services/snackbar';
import type { ChatFrame, ChatStreamRequest } from '@/services/types';
import { saidNow } from '@/services/said';
import { refreshCaller, useCallerReader } from '@/view-models/use-caller';
import { useChat, type UseChat } from '@/view-models/use-chat';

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
  },
}));

const mockPairing = { profileId: 'pairing-1' };
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, paired: true, profileId: mockPairing.profileId, isScreenReal: () => true, pairedPin: 'pin-1' }),
}));

jest.mock('@/services/card-cache', () => ({
  cardsFor: () => Promise.resolve({}),
  rememberCard: () => Promise.resolve(),
  forgetCalls: () => Promise.resolve(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pond = jest.mocked(api);
/** The Pond says whose phone this is from now on: a member's, or with null nobody's, in a home of one. */
const linkedTo = (member: string | null) =>
  pond.deviceSelf.mockResolvedValue(
    (member ? { role: 'member', profile: { id: member, display_name: member } } : { role: 'owner', profile: null }) as never,
  );

let vm: UseChat;
let tree: ReactTestRenderer;
const App = () => {
  useCallerReader();
  const chat = useChat();
  React.useEffect(() => {
    vm = chat;
  });
  return null;
};
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 80)));
const foot = () => vm.data.queued.map((m) => [m.content, m.send?.state]);
const said = () => currentSnackbar()?.message ?? null;

async function say(text: string) {
  await act(async () => void vm.actions.send(text));
  await settle();
}

/** Paired again with the same Pond, without unpairing first. */
async function pairAgain() {
  mockPairing.profileId = 'pairing-2';
  await act(async () => tree.update(<App />));
  await settle();
}

async function start(member: string | null, capabilities: string[]) {
  linkedTo(member);
  await rememberCapabilities('pin-1', capabilities);
  await act(async () => {
    tree = create(<App />);
  });
  await act(async () => vm.actions.open('s1'));
  await settle();
}

beforeEach(async () => {
  Object.values(pond).forEach((call) => jest.isMockFunction(call) && call.mockReset());
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'info').mockImplementation(() => {});
  mockPairing.profileId = 'pairing-1';
  forgetAllThreads();
  resetSnackbar();
  resetCapabilitiesCache();
  await chatOutbox.forget();
  chatOutbox.connected();
  await chatOutbox.open('pin-1');
  pond.listSessions.mockResolvedValue([]);
  pond.listSessionMessages.mockResolvedValue([]);
  pond.activeRun.mockResolvedValue(null);
  pond.findSend.mockResolvedValue(null);
  pond.streamChat.mockRejectedValue(new TypeError('Network request failed'));
});

afterEach(async () => {
  await act(async () => tree.unmount());
  await chatOutbox.forget();
  jest.restoreAllMocks();
});

describe('a Pond that takes message ids', () => {
  it('keeps the words of a phone linked to nobody when it is linked, and asks before they go', async () => {
    await start(null, ['chat_sends']);
    await act(async () => chatOutbox.disconnected());
    await say('Feed the cat');
    linkedTo('ada');
    await act(async () => chatOutbox.connected());
    await act(async () => refreshCaller());
    await settle();
    expect(foot()).toEqual([['Feed the cat', 'ask']]);
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(said()).toBeNull();

    await act(async () => vm.actions.resend(vm.data.queued[0].id));
    await settle();
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the outbox asks first', false],
    ['the phone was paired again', true],
  ])('removes one member\'s words when the phone is another\'s, and says so: %s', async (_how, again) => {
    await start('ada', ['chat_sends']);
    await act(async () => chatOutbox.disconnected());
    await say('Feed the cat');
    linkedTo('brian');
    if (again) await pairAgain();
    await act(async () => chatOutbox.connected());
    await settle();
    expect(foot()).toEqual([]);
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(said()).toBe(i18n.t('chat.outbox.removedEarlier'));
  });

  it('says nothing when the earlier member had nothing waiting', async () => {
    await start('ada', ['chat_sends']);
    linkedTo('brian');
    await pairAgain();
    expect(said()).toBeNull();
  });
});

describe('an older Pond', () => {
  it('leaves nothing unconfirmed of one member for the next, paired without unpairing, and says so', async () => {
    await start('ada', ['routines']);
    await say('Feed the cat');
    expect(foot()).toEqual([['Feed the cat', 'unconfirmed']]);
    linkedTo('brian');
    await pairAgain();
    expect(foot()).toEqual([]);
    expect(said()).toBe(i18n.t('chat.outbox.removedEarlier'));
  });

  it('keeps them for the same member paired again', async () => {
    await start('ada', ['routines']);
    await say('Feed the cat');
    await pairAgain();
    expect(foot()).toEqual([['Feed the cat', 'unconfirmed']]);
    expect(said()).toBeNull();
  });

  it('keeps them when a phone linked to nobody is linked, for the person to send', async () => {
    await start(null, ['routines']);
    await say('Feed the cat');
    linkedTo('ada');
    await act(async () => refreshCaller());
    await settle();
    expect(foot()).toEqual([['Feed the cat', 'unconfirmed']]);
    expect(said()).toBeNull();
  });

  type Frames = (frame: ChatFrame) => void;
  /** Ada's first message is being answered and her second waits behind it. What reaches the Pond is in `sent`. */
  async function queuedBehind() {
    await start('ada', ['routines']);
    const sent: string[] = [];
    let end!: () => void;
    pond.streamChat.mockImplementation(async (body: ChatStreamRequest, onFrame: Frames) => {
      sent.push(body.message);
      onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1' });
      if (sent.length === 1) await new Promise<void>((resolve) => { end = resolve; });
      onFrame({ type: 'text', content: 'Done.' });
      onFrame({ done: true, session_id: 's1' });
    });
    await say('Feed the cat');
    await say('And the dog');
    expect(foot()).toEqual([['And the dog', 'queued']]);
    return { sent, end: () => act(async () => end()) };
  }

  it('never sends as Brian what Ada queued behind a reply, and says it went', async () => {
    const { sent, end } = await queuedBehind();
    linkedTo('brian');
    await pairAgain();
    await end();
    await settle();
    expect(sent).toEqual(['Feed the cat']);
    expect(foot()).toEqual([]);
    expect(vm.data.messages).toEqual([]);
    expect(said()).toBe(i18n.t('chat.outbox.removedEarlier'));
  });

  it('does not send it either when the reply ends before the Pond has said whose phone it is', async () => {
    const { sent, end } = await queuedBehind();
    // As the provider does before it uses the new pairing.
    await act(async () => chatOutbox.pairedAgain());
    await end();
    await settle();
    expect(sent).toEqual(['Feed the cat']);
    expect(foot()).toEqual([['And the dog', 'refused']]);
    linkedTo('brian');
    await pairAgain();
    expect(foot()).toEqual([]);
  });

  it('asks about what waited behind a reply for hours', async () => {
    const { sent, end } = await queuedBehind();
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now + 180 * 60_000);
    await end();
    await settle();
    clock.mockRestore();
    expect(sent).toEqual(['Feed the cat']);
    expect(foot()).toEqual([['And the dog', 'refused']]);
    expect(vm.data.queued[0].send?.why).toBe(i18n.t('chat.outbox.heldBack'));
  });

  it('has the clock looked at as a message leaves, and keeps one that was held back', async () => {
    await start('ada', ['routines']);
    pond.streamChat.mockImplementation(async (_body, _onFrame, _signal, mayGo) => {
      expect(mayGo?.()).toBe(true);
      const now = Date.now();
      const clock = jest.spyOn(Date, 'now').mockImplementation(() => now + 180 * 60_000);
      const may = mayGo?.();
      clock.mockRestore();
      if (!may) throw new HeldBackError();
    });
    await say('Feed the cat');
    expect(foot()).toEqual([['Feed the cat', 'refused']]);
  });

  it('shows Brian nothing of a message that was on the wire when the phone became his, and says it went', async () => {
    await start('ada', ['routines']);
    let fail!: () => void;
    pond.streamChat.mockImplementation(() => new Promise((_resolve, reject) => { fail = () => reject(new TypeError('Network request failed')); }));
    await say('Feed the cat');
    linkedTo('brian');
    await pairAgain();
    expect(said()).toBe(i18n.t('chat.outbox.removedEarlier'));
    await act(async () => fail());
    await settle();
    await act(async () => vm.actions.open('s1'));
    await settle();
    expect(foot()).toEqual([]);
    expect(vm.data.messages).toEqual([]);
  });

  it('reads back a conversation once the Pond, updated since, has confirmed something in it', async () => {
    await start('ada', ['routines']);
    await act(async () => vm.actions.newConversation());
    await say('Feed the cat');
    const id = vm.data.conversation as string;
    await rememberCapabilities('pin-1', ['chat_sends']);
    await act(async () => chatOutbox.disconnected());
    await say('And the dog');
    await act(async () => vm.actions.newConversation());
    pond.streamChat.mockImplementation(async (body: ChatStreamRequest, onFrame: Frames) => {
      onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm1', session_id: body.session_id });
      onFrame({ done: true, session_id: body.session_id });
    });
    await act(async () => chatOutbox.connected());
    await settle();
    pond.listSessionMessages.mockResolvedValue([
      { id: 'm1', session_id: id, role: 'user', content: 'And the dog', created_at: '2026-12-28T09:00:00Z' },
    ] as never);
    await act(async () => vm.actions.open(id));
    await settle();
    expect(vm.data.sessionId).toBe(id);
    expect(vm.data.messages.map((m) => m.content)).toEqual(['And the dog']);
    expect(foot()).toEqual([['Feed the cat', 'unconfirmed']]);
  });
});

describe('whatever the Pond', () => {
  it('leaves Brian neither Ada\'s drafts nor the conversation she had open', async () => {
    pond.listSessionMessages.mockResolvedValue([
      { id: 'm1', session_id: 's1', role: 'user', content: 'Feed the cat', created_at: '2026-12-28T09:00:00Z' },
    ] as never);
    await start('ada', ['chat_sends']);
    setDraft('s1', 'And the d');
    expect(vm.data.messages).toHaveLength(1);
    linkedTo('brian');
    await act(async () => refreshCaller());
    await settle();
    expect(draftFor('s1')).toBe('');
    expect(vm.data.messages).toEqual([]);
    expect(vm.data.conversation).toBeNull();
  });

  it.each([['chat_sends'], ['routines']])('sends nothing Ada said that was only heard once the phone was Brian\'s (%s)', async (capability) => {
    await start('ada', [capability]);
    const spoken = saidNow();
    linkedTo('brian');
    await act(async () => refreshCaller());
    let reply: string | null | undefined;
    await act(async () => {
      reply = await vm.actions.send('Feed the cat', [], { voice: true, said: spoken });
    });
    expect(reply).toBeNull();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(foot()).toEqual([]);
  });
});
