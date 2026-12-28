/**
 * Messages on their way to the Pond: when each goes, when it asks, and that none goes twice or is
 * lost. The Pond, the clock and the phone's storage are fakes; the turns are `ChatRuns` itself.
 */

import { ApiError, PondApiClient } from '@/services/api-client';
import { ChatOutbox, ID_LIFE_MS, MAX_ITEMS, next, type OutboxItem, type OutboxSettled, type Outgoing } from '@/services/chat-outbox';
import { ChatRuns } from '@/services/chat-runs';
import { askAnsweredIn, resetAnsweredAsks } from '@/services/answered-asks';
import type { ChatFrame, ChatSend, ChatStreamRequest } from '@/services/types';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));

const PIN = 'pin-1';
const MINUTE = 60_000;
const offline = () => new TypeError('Network request failed');

type Frames = (frame: ChatFrame) => void;

interface Disk {
  record: string | null;
  owner: string | null;
}
/** What the phone keeps once this Pond has said it is Ada's. */
const ADA = JSON.stringify({ pin: PIN, member: 'ada' });

/** A Pond, a phone and the outbox between them. A new outbox on the same `disk` is the app started again. */
function setUp(disk: Disk = { record: null, owner: ADA }) {
  const clock = { now: 1_000_000_000 };
  let ids = 0;
  const pond = {
    streamChat: jest.fn<Promise<void>, [ChatStreamRequest, Frames, AbortSignal?, (() => boolean)?]>(),
    reattachRun: jest.fn(),
    cancelRun: jest.fn(async () => undefined),
    activeRun: jest.fn(async () => null),
    listSessionMessages: jest.fn(async () => []),
    findSend: jest.fn<Promise<ChatSend | null>, [string]>(async () => null),
    stopSend: jest.fn<Promise<ChatSend>, [string]>(async (id) => send(id, 'removed')),
    deleteSession: jest.fn<Promise<void>, [string]>(async () => undefined),
    deviceSelf: jest.fn(async () => ({ role: 'member', profile: { id: 'ada' } }) as never),
  };
  const app = { front: Promise.resolve() };
  const runs = new ChatRuns({ api: pond, onScreen: () => true, untilForeground: () => app.front, sleep: async () => undefined, keepCard: () => undefined });
  const takes = { ids: true };
  const store = {
    read: jest.fn(async () => (disk.record ? JSON.parse(disk.record) : null)),
    write: jest.fn(async (saved: unknown) => {
      disk.record = JSON.stringify(saved);
    }),
    remove: jest.fn(async () => {
      disk.record = null;
    }),
  };
  const owner = {
    read: async () => (disk.owner ? JSON.parse(disk.owner) : null),
    write: async (said: unknown) => {
      disk.owner = JSON.stringify(said);
    },
    remove: async () => {
      disk.owner = null;
    },
  };
  const otherMember = jest.fn<void, [number]>();
  const confirmed = jest.fn<void, [string, string]>();
  const outbox = new ChatOutbox({
    api: pond, runs, store, owner, otherMember, confirmed, takesIds: async () => takes.ids,
    newId: () => `id-${(disk.record ?? '').length}-${++ids}`, now: () => clock.now, random: () => 0.5,
  });
  const settled: OutboxSettled[] = [];
  outbox.onSettled((event) => settled.push(event));
  return { clock, pond, runs, app, takes, store, disk, outbox, settled, otherMember, confirmed };
}

const send = (id: string, state: ChatSend['state'], more: Partial<ChatSend> = {}): ChatSend => ({
  client_message_id: id, state, session_id: 's1', user_message_id: null, run_id: null, epoch: null, batch_id: null, ...more,
});

const flush = async () => {
  for (let i = 0; i < 60; i += 1) await Promise.resolve();
};

const out = (text: string, more: Partial<Outgoing> = {}): Outgoing => ({
  pin: PIN, conversation: 's1', newChat: false, text, attachments: [], options: {}, ...more,
});

/** The Pond takes each message and answers at once. */
const answering = async (body: ChatStreamRequest, onFrame: Frames) => {
  const session_id = body.session_id;
  onFrame({ type: 'run_started', run_id: 'r1', session_id });
  onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm9', session_id });
  onFrame({ type: 'text', content: 'On it.' });
  onFrame({ done: true, session_id, user_message_id: 'm9' });
};

const states = (outbox: ChatOutbox) => outbox.all().map((i) => [i.text, i.state]);

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  resetAnsweredAsks();
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('what goes next', () => {
  const item = (more: Partial<OutboxItem>): OutboxItem => ({
    id: 'a', pin: PIN, conversation: 's1', newChat: false, text: 'x', options: {}, attachments: [],
    writtenAt: 0, attempted: false, state: 'waiting', auto: true, ...more,
  });
  const acts = (items: OutboxItem[], now: number) => next(items, now).map((s) => [s.item.id, s.act]);

  it('sends by itself up to ten minutes, and asks from then on', () => {
    expect(acts([item({ heldAt: 0 })], 10 * MINUTE - 1000)).toEqual([['a', 'send']]);
    expect(acts([item({ heldAt: 0 })], 10 * MINUTE)).toEqual([['a', 'ask']]);
  });

  it('asks when the clock was moved back', () => {
    expect(acts([item({ writtenAt: 5 * MINUTE })], 0)).toEqual([['a', 'ask']]);
  });

  it('counts from when the person last said to send it', () => {
    expect(acts([item({ heldAt: 0, approvedAt: 60 * MINUTE })], 65 * MINUTE)).toEqual([['a', 'send']]);
  });

  it('counts from the writing whatever it waited for, a reply to end or a lost connection', () => {
    expect(acts([item({ writtenAt: 0 })], 60 * MINUTE)).toEqual([['a', 'ask']]);
    expect(acts([item({ writtenAt: 0, heldAt: 55 * MINUTE })], 60 * MINUTE)).toEqual([['a', 'ask']]);
  });

  it('looks for one that was tried before anything else, however old', () => {
    expect(acts([item({ attempted: true, heldAt: 0 })], 60 * MINUTE)).toEqual([['a', 'look']]);
  });

  it('never sends one tried over thirty days ago under its old id', () => {
    const old = item({ attempted: true, cleared: true, approvedAt: ID_LIFE_MS });
    expect(acts([old], ID_LIFE_MS)).toEqual([['a', 'send']]);
    expect(acts([old], ID_LIFE_MS + 1)).toEqual([['a', 'ask']]);
  });

  it('goes oldest first in each conversation, and holds back what is behind one that asks', () => {
    const items = [item({ id: 'a', state: 'ask' }), item({ id: 'b' }), item({ id: 'c', conversation: 's2' }), item({ id: 'd', conversation: 's2' })];
    expect(acts(items, 0)).toEqual([['c', 'send']]);
  });

  it('is not held up by one that was refused or never confirmed', () => {
    expect(acts([item({ state: 'refused' }), item({ id: 'b', state: 'unconfirmed' }), item({ id: 'c' })], 0)).toEqual([['c', 'send']]);
  });
});

describe('sending', () => {
  it('gives the message an id, keeps it until the Pond has saved it, and resolves the reply', async () => {
    const { outbox, pond, disk } = setUp();
    let onFrame!: Frames;
    let end!: () => void;
    pond.streamChat.mockImplementation((_body, frames) => new Promise((resolve) => { onFrame = frames; end = resolve; }));
    const { item, reply } = await outbox.submit(out('Is the gate shut?'));
    await flush();
    expect(pond.streamChat.mock.calls[0][0]).toMatchObject({ client_message_id: item.id, session_id: 's1', resumable: true });

    onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1' });
    onFrame({ type: 'text', content: 'Yes.' });
    await flush();
    expect(outbox.get(item.id)?.state).toBe('sending');
    expect(disk.record).toContain('Is the gate shut?');

    onFrame({ type: 'message_saved', client_message_id: item.id, user_message_id: 'm1', session_id: 's1' });
    await flush();
    expect(outbox.all()).toEqual([]);
    expect(disk.record).toBeNull();
    onFrame({ done: true, session_id: 's1' });
    end();
    await expect(reply).resolves.toBe('Yes.');
  });

  it('has the attempt on the phone before it is on the wire', async () => {
    const { outbox, pond, disk } = setUp();
    pond.streamChat.mockImplementation(async (body, onFrame) => {
      expect(JSON.parse(disk.record as string).items[0]).toMatchObject({ attempted: true });
      await answering(body, onFrame);
    });
    await outbox.submit(out('Lights off'));
    await flush();
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(outbox.all()).toEqual([]);
  });

  it('keeps a message whose run started but was never saved, and looks before sending it again', async () => {
    const { outbox, pond, clock } = setUp();
    pond.streamChat.mockImplementationOnce(async (_body, onFrame) => {
      onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1' });
      throw offline();
    });
    pond.reattachRun.mockRejectedValue(new ApiError('gone', 404, null));
    const { item } = await outbox.submit(out('Lights off'));
    await flush();
    expect(states(outbox)).toEqual([['Lights off', 'waiting']]);
    expect(pond.findSend).not.toHaveBeenCalled();

    pond.streamChat.mockImplementation(answering);
    clock.now += 3_000;
    await jest.advanceTimersByTimeAsync(3_000);
    await flush();
    expect(pond.findSend).toHaveBeenCalledWith(item.id);
    expect(pond.streamChat.mock.calls.map(([body]) => body.client_message_id)).toEqual([item.id, item.id]);
    expect(outbox.all()).toEqual([]);
  });

  it('is looked up after the app was closed mid-send, before any resend', async () => {
    const first = setUp();
    first.pond.streamChat.mockImplementation(() => new Promise(() => {}));
    const { item } = await first.outbox.submit(out('Lights off'));
    await flush();

    const again = setUp(first.disk);
    again.clock.now = first.clock.now + MINUTE;
    again.pond.findSend.mockResolvedValue(send(item.id, 'answered', { user_message_id: 'm1' }));
    await again.outbox.open(PIN);
    await flush();
    expect(again.pond.findSend).toHaveBeenCalledWith(item.id);
    expect(again.pond.streamChat).not.toHaveBeenCalled();
    expect(again.outbox.all()).toEqual([]);
    expect(again.settled.map((s) => s.how)).toEqual(['over']);
  });

  it('counts the ten minutes from writing after a restart, and asks', async () => {
    const first = setUp();
    first.outbox.disconnected();
    await first.outbox.submit(out('Lights off'));
    await flush();
    const again = setUp(first.disk);
    again.clock.now = first.clock.now + 10 * MINUTE;
    await again.outbox.open(PIN);
    await flush();
    expect(states(again.outbox)).toEqual([['Lights off', 'ask']]);
    expect(again.pond.streamChat).not.toHaveBeenCalled();
  });

  it('asks at ten minutes even while the Pond is still out of reach, and Send approves all waiting there', async () => {
    const { outbox, pond, clock } = setUp();
    outbox.disconnected();
    const { item } = await outbox.submit(out('one'));
    await outbox.submit(out('two'));
    await flush();
    clock.now += 10 * MINUTE;
    await jest.advanceTimersByTimeAsync(10 * MINUTE);
    expect(states(outbox)).toEqual([['one', 'ask'], ['two', 'waiting']]);
    outbox.connected();
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    pond.streamChat.mockImplementation(answering);
    outbox.approve(item.id);
    await flush();
    expect(pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['one', 'two']);
  });

  it('waits for the Pond, then goes in order, one at a time', async () => {
    const { outbox, pond } = setUp();
    outbox.disconnected();
    await outbox.submit(out('one'));
    await outbox.submit(out('two'));
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    const ends: (() => void)[] = [];
    pond.streamChat.mockImplementation(async (body, onFrame) => {
      onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm', session_id: 's1' });
      await new Promise<void>((resolve) => ends.push(resolve));
      onFrame({ done: true, session_id: 's1' });
    });
    outbox.connected();
    await flush();
    expect(pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['one']);
    ends[0]();
    await flush();
    expect(pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['one', 'two']);
  });

  it.each([408, 429, 401, 503])('waits and tries again after a %i, no sooner than the Pond asked', async (status) => {
    const { outbox, pond, clock } = setUp();
    pond.streamChat.mockRejectedValueOnce(new ApiError('no', status, 30)).mockImplementation(answering);
    await outbox.submit(out('one'));
    await flush();
    expect(states(outbox)).toEqual([['one', 'waiting']]);
    clock.now += 29_000;
    await jest.advanceTimersByTimeAsync(29_000);
    expect(pond.findSend).not.toHaveBeenCalled();
    clock.now += 1_000;
    await jest.advanceTimersByTimeAsync(1_000);
    await flush();
    expect(pond.streamChat).toHaveBeenCalledTimes(2);
  });

  it('waits longer after each failure, even when every look succeeds', async () => {
    const { outbox, pond, clock } = setUp();
    pond.streamChat.mockRejectedValue(new ApiError('busy', 503, null));
    await outbox.submit(out('one'));
    for (let s = 0; s < 120; s += 1) {
      clock.now += 1_000;
      await jest.advanceTimersByTimeAsync(1_000);
      await flush();
    }
    expect(pond.streamChat.mock.calls.length).toBeLessThanOrEqual(7);
  });

  it('says it was refused, keeps the words, and sends it again under the same id only when told', async () => {
    const { outbox, pond } = setUp();
    pond.streamChat.mockRejectedValueOnce(new ApiError('too long', 400, null, null, { code: 'message_too_long' }));
    const { item } = await outbox.submit(out('one'));
    await flush();
    expect(outbox.get(item.id)).toMatchObject({ state: 'refused', reason: { status: 400, code: 'message_too_long' } });
    pond.streamChat.mockImplementation(answering);
    outbox.approve(item.id);
    await flush();
    expect(pond.streamChat.mock.calls.map(([body]) => body.client_message_id)).toEqual([item.id, item.id]);
  });

  it('starts a new conversation when the old one is not this phone\'s', async () => {
    const { outbox, pond, settled } = setUp();
    pond.streamChat.mockRejectedValueOnce(new ApiError('no such session', 404, null, null, { error: 'session_not_found' }));
    const { item } = await outbox.submit(out('one'));
    await flush();
    const moved = outbox.get(item.id);
    expect(moved).toMatchObject({ state: 'refused', newChat: true });
    expect(moved?.conversation).not.toBe('s1');
    expect(settled.map((s) => [s.how, s.session])).toEqual([['moved', moved?.conversation]]);
  });

  it('refuses nothing by itself but reports being full at fifty', async () => {
    const { outbox } = setUp();
    outbox.disconnected();
    for (let i = 0; i < MAX_ITEMS; i += 1) {
      expect(outbox.full).toBe(false);
      await outbox.submit(out(`n${i}`));
    }
    expect(outbox.full).toBe(true);
  });
});

describe('a message the Pond already has', () => {
  const repeat = (state: ChatSend['state'], more: Partial<ChatSend> = {}, after: number | null = null) =>
    new ApiError('already sent', 409, after, null, { error: 'already sent', code: 'already_sent', ...send('id', state, more) });

  it('follows the run that is answering it', async () => {
    const { outbox, pond, settled } = setUp();
    pond.streamChat.mockRejectedValue(repeat('running', { run_id: 'r7', epoch: 'e1' }));
    pond.reattachRun.mockImplementation(async (_run, _after, _epoch, onFrame: Frames) => {
      onFrame({ type: 'text', content: 'Shut.' });
      onFrame({ done: true, session_id: 's1' });
    });
    const { reply } = await outbox.submit(out('Is the gate shut?'));
    await expect(reply).resolves.toBe('Shut.');
    expect(pond.reattachRun.mock.calls[0].slice(0, 3)).toEqual(['r7', 0, 'e1']);
    expect(outbox.all()).toEqual([]);
    expect(settled.map((s) => s.how)).toEqual(['running']);
  });

  it('looks again, after two seconds, while the Pond is still taking it', async () => {
    const { outbox, pond, clock } = setUp();
    pond.streamChat.mockRejectedValue(repeat('starting', {}, 2));
    pond.findSend.mockImplementation(async (id) => send(id, 'answered'));
    await outbox.submit(out('one'));
    await flush();
    expect(pond.findSend).not.toHaveBeenCalled();
    clock.now += 2_000;
    await jest.advanceTimersByTimeAsync(2_000);
    await flush();
    expect(pond.findSend).toHaveBeenCalledTimes(1);
    expect(outbox.all()).toEqual([]);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
  });

  it('says when nothing answered it, and which saved message it is', async () => {
    const { outbox, pond, settled } = setUp();
    pond.streamChat.mockRejectedValue(repeat('unanswered', { user_message_id: 'm4' }));
    await outbox.submit(out('one'));
    await flush();
    expect(settled).toEqual([expect.objectContaining({ how: 'unanswered', userMessageId: 'm4' })]);
  });

  it('marks the question answered when that is what it did', async () => {
    const { outbox, pond, settled } = setUp();
    pond.streamChat.mockRejectedValue(repeat('question_answered', { batch_id: 'b1' }));
    await outbox.submit(out('about 30'));
    await flush();
    expect(askAnsweredIn('s1')).toEqual({ batchId: 'b1', text: 'about 30' });
    expect(settled.map((s) => s.how)).toEqual(['answer']);
  });

  it('is never sent again when a look gets a 404 that is not the Pond\'s word', async () => {
    const { outbox, pond, clock } = setUp();
    pond.streamChat.mockRejectedValueOnce(offline());
    pond.findSend.mockRejectedValue(new ApiError('not found', 404, null, 'not_found', { error: 'not_found' }));
    await outbox.submit(out('one'));
    await flush();
    clock.now += 5 * MINUTE;
    await jest.advanceTimersByTimeAsync(5 * MINUTE);
    await flush();
    expect(states(outbox)).toEqual([['one', 'unconfirmed']]);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
  });
});

describe('stopping, deleting and changing', () => {
  it('stops by id when no run was named, and again after a reconnect', async () => {
    const { outbox, pond, runs } = setUp();
    pond.streamChat.mockImplementation((_body, _frames, signal) => new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted')))));
    pond.stopSend.mockRejectedValueOnce(offline());
    const { item } = await outbox.submit(out('one'));
    await flush();
    await outbox.stop('s1', runs.forSession('s1')?.key as string);
    await flush();
    expect(pond.stopSend).toHaveBeenCalledWith(item.id);
    expect(pond.cancelRun).not.toHaveBeenCalled();
    expect(states(outbox)).toEqual([['one', 'stopping']]);
    outbox.disconnected();
    outbox.connected();
    await flush();
    expect(pond.stopSend).toHaveBeenCalledTimes(2);
    expect(outbox.all()).toEqual([]);
  });

  it('stops a saved message whose run could not be cancelled, once the Pond is back, whatever the time', async () => {
    const first = setUp();
    let id = '';
    first.pond.streamChat.mockImplementation((body, onFrame, signal) => {
      id = body.client_message_id as string;
      onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1' });
      onFrame({ type: 'message_saved', client_message_id: id, user_message_id: 'm1', session_id: 's1' });
      return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    first.pond.cancelRun.mockRejectedValue(offline());
    first.pond.stopSend.mockRejectedValue(offline());
    await first.outbox.submit(out('one'));
    await flush();
    await first.outbox.stop('s1', first.runs.forSession('s1')?.key as string);
    await flush();
    expect(first.disk.record).not.toContain('one');

    const again = setUp(first.disk);
    again.clock.now = first.clock.now + 60 * MINUTE;
    await again.outbox.open(PIN);
    await flush();
    expect(again.pond.stopSend).toHaveBeenCalledWith(id);
    expect(again.disk.record).toBeNull();
  });

  it('deletes one never tried without a word to the Pond', async () => {
    const { outbox, pond } = setUp();
    outbox.disconnected();
    const { item } = await outbox.submit(out('one'));
    outbox.remove(item.id);
    outbox.connected();
    await flush();
    expect(outbox.all()).toEqual([]);
    expect(pond.stopSend).not.toHaveBeenCalled();
    expect(pond.streamChat).not.toHaveBeenCalled();
  });

  /** A message tried once, whose stream was lost. */
  async function tried() {
    const all = setUp();
    all.pond.streamChat.mockRejectedValueOnce(offline()).mockImplementation(answering);
    const { item } = await all.outbox.submit(out('one'));
    await flush();
    return { ...all, item };
  }

  it('sends changed words under a new id once the Pond let go of the old ones', async () => {
    const { outbox, pond, item } = await tried();
    outbox.edit(item.id, 'one, please');
    await flush();
    expect(pond.stopSend).toHaveBeenCalledWith(item.id);
    expect(pond.streamChat).toHaveBeenCalledTimes(2);
    const [body] = pond.streamChat.mock.calls[1];
    expect(body.message).toBe('one, please');
    expect(body.client_message_id).not.toBe(item.id);
  });

  it('asks before sending changed words when the first ones already ran', async () => {
    const { outbox, pond, item, settled } = await tried();
    pond.stopSend.mockResolvedValue(send(item.id, 'answered', { user_message_id: 'm1' }));
    outbox.edit(item.id, 'one, please');
    await flush();
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(outbox.all()).toEqual([expect.objectContaining({ text: 'one, please', state: 'ask', reason: { code: 'already_reached' } })]);
    expect(settled).toEqual([expect.objectContaining({ how: 'over', late: true })]);
  });

  it('does not go while it is being changed', async () => {
    const { outbox, pond } = setUp();
    outbox.disconnected();
    const { item } = await outbox.submit(out('one'));
    const release = outbox.beginEdit(item.id);
    outbox.connected();
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    pond.streamChat.mockImplementation(answering);
    release();
    await flush();
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
  });

  it('drops a deleted conversation\'s messages, stopping what may have arrived', async () => {
    const { outbox, pond, item, disk } = await tried();
    outbox.forgetConversations(['s1']);
    await flush();
    expect(outbox.all()).toEqual([]);
    expect(pond.stopSend).toHaveBeenCalledWith(item.id);
    expect(disk.record).toBeNull();
  });
});

describe('what is kept on the phone', () => {
  it('writes no picture, recording or file, and nothing said by voice, locked or in incognito', async () => {
    const { outbox, disk } = setUp();
    outbox.disconnected();
    const picture = { id: 'p', kind: 'image' as const, uri: 'file:///p.jpg', name: 'p.jpg', mimeType: 'image/jpeg', base64: 'AAAA' };
    await outbox.submit(out('look at this', { attachments: [picture] }));
    await outbox.submit(out('spoken', { options: { voice: true } }));
    await outbox.submit(out('locked', { options: { locked: true } }));
    await outbox.submit(out('secret', { options: { incognito: true } }));
    await flush();
    expect(disk.record).toBeNull();
    await outbox.submit(out('typed'));
    await flush();
    expect(JSON.parse(disk.record as string).items.map((i: OutboxItem) => i.text)).toEqual(['typed']);
  });

  it('never sends a spoken message again by itself, and says it was not sent', async () => {
    const { outbox, pond, clock } = setUp();
    pond.streamChat.mockRejectedValueOnce(offline());
    const { reply, item } = await outbox.submit(out('spoken', { options: { voice: true } }));
    await expect(reply).resolves.toBeNull();
    clock.now += 5_000;
    await jest.advanceTimersByTimeAsync(5_000);
    await flush();
    expect(pond.findSend).toHaveBeenCalledWith(item.id);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(outbox.get(item.id)).toMatchObject({ state: 'refused', reason: { code: 'not_sent' } });
  });

  it('is empty after unpairing, a write in progress included', async () => {
    const { outbox, store, disk } = setUp();
    let release!: () => void;
    store.write.mockImplementationOnce(async (saved) => {
      await new Promise<void>((resolve) => { release = resolve; });
      disk.record = JSON.stringify(saved);
    });
    outbox.disconnected();
    await outbox.submit(out('one'));
    await flush();
    const gone = outbox.forget();
    release();
    await gone;
    await flush();
    expect(outbox.all()).toEqual([]);
    expect(disk.record).toBeNull();
  });

  it('is dropped when it was written for another Pond', async () => {
    const first = setUp();
    first.outbox.disconnected();
    await first.outbox.submit(out('one'));
    await flush();
    const again = setUp(first.disk);
    await again.outbox.open('pin-2');
    await flush();
    expect(again.outbox.all()).toEqual([]);
    expect(first.disk.record).toBeNull();
  });

  it('is dropped, unsent, when the phone became another member\'s while the Pond was away', async () => {
    const { outbox, pond, disk } = setUp();
    outbox.disconnected();
    await outbox.submit(out('one'));
    outbox.belongsTo('ada');
    await flush();
    pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'grace' } } as never);
    outbox.connected();
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(outbox.all()).toEqual([]);
    expect(disk.record).toBeNull();
  });

  it('is never written to the log', async () => {
    const { outbox, pond } = setUp();
    pond.streamChat.mockRejectedValueOnce(offline()).mockRejectedValueOnce(new ApiError('no', 400, null));
    const { item } = await outbox.submit(out('the key is under the fern'));
    await flush();
    outbox.approve(item.id);
    await flush();
    outbox.edit(item.id, 'the key is under the mat');
    await flush();
    const logged = JSON.stringify([...jest.mocked(console.info).mock.calls, ...jest.mocked(console.warn).mock.calls]);
    expect(logged).toContain('outbox');
    expect(logged).not.toMatch(/key|fern|mat\b/);
  });
});

describe('time in which the phone followed nothing', () => {
  type All = ReturnType<typeof setUp>;
  const SECOND = 1_000;

  /** The app in front for `ms`, its clock and its timers moving together. */
  async function awake({ clock }: All, ms: number) {
    for (let gone = 0; gone < ms; gone += 5 * SECOND) {
      clock.now += 5 * SECOND;
      await jest.advanceTimersByTimeAsync(5 * SECOND);
    }
    await flush();
  }

  /** The Pond takes the first message and answers it until told how that ends. */
  async function answeringOne(all: All, first: Partial<Outgoing> = {}) {
    let onFrame!: Frames;
    let finish!: () => void;
    let drop!: () => void;
    all.pond.streamChat.mockImplementationOnce((body, frames) => {
      onFrame = frames;
      frames({ type: 'run_started', run_id: 'r1', session_id: 's1' });
      frames({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm1', session_id: 's1' });
      return new Promise<void>((resolve, reject) => {
        finish = () => {
          onFrame({ done: true, session_id: 's1' });
          resolve();
        };
        drop = () => reject(offline());
      });
    });
    all.pond.streamChat.mockImplementation(answering);
    await all.outbox.submit(out('one', first));
    await flush();
    return { finish: () => finish(), drop: () => drop() };
  }
  const sent = ({ pond }: All) => pond.streamChat.mock.calls.map(([body]) => body.message);

  it('sends what waited under ten minutes for a reply, and asks about what waited longer', async () => {
    const quick = setUp();
    const first = await answeringOne(quick);
    await quick.outbox.submit(out('two'));
    await awake(quick, 9 * MINUTE);
    first.finish();
    await flush();
    expect(sent(quick)).toEqual(['one', 'two']);

    const all = setUp();
    const { finish } = await answeringOne(all);
    await all.outbox.submit(out('two'));
    await awake(all, 20 * MINUTE);
    finish();
    await flush();
    expect(sent(all)).toEqual(['one']);
    expect(states(all.outbox)).toEqual([['two', 'ask']]);
  });

  it('asks before sending what waited behind a reply while the app slept for hours', async () => {
    const all = setUp();
    const { drop } = await answeringOne(all);
    await all.outbox.submit(out('Open the gate'));
    await awake(all, MINUTE);
    all.pond.reattachRun.mockRejectedValue(new ApiError('gone', 404, null));
    all.clock.now += 5 * 60 * MINUTE;
    drop();
    await flush();
    await awake(all, MINUTE);
    expect(sent(all)).toEqual(['one']);
    expect(states(all.outbox)).toEqual([['Open the gate', 'ask']]);
  });

  it('asks as well when the reply itself was still there to be picked up after the sleep', async () => {
    const all = setUp();
    const { finish } = await answeringOne(all);
    await all.outbox.submit(out('Open the gate'));
    await awake(all, MINUTE);
    all.clock.now += 60 * MINUTE;
    finish();
    await flush();
    expect(sent(all)).toEqual(['one']);
    expect(states(all.outbox)).toEqual([['Open the gate', 'ask']]);
  });

  it('counts the time a dropped reply waits for the app to come back, though the app kept running', async () => {
    const all = setUp();
    const { drop } = await answeringOne(all);
    await all.outbox.submit(out('Open the gate'));
    let toFront!: () => void;
    all.app.front = new Promise((resolve) => { toFront = resolve; });
    all.pond.reattachRun.mockImplementation(async (_run, _after, _epoch, onFrame: Frames) => onFrame({ done: true, session_id: 's1' }));
    drop();
    await awake(all, 12 * MINUTE);
    toFront();
    await awake(all, MINUTE);
    expect(sent(all)).toEqual(['one']);
    expect(states(all.outbox)).toEqual([['Open the gate', 'ask']]);
  });

  it('asks after hours asleep when the connection is only found lost on waking', async () => {
    const all = setUp();
    await answeringOne(all);
    await all.outbox.submit(out('Open the gate'));
    await awake(all, MINUTE);
    all.clock.now += 5 * 60 * MINUTE;
    all.outbox.disconnected();
    all.outbox.connected();
    await flush();
    expect(states(all.outbox)).toEqual([['Open the gate', 'ask']]);
  });

  it('asks when a send that was on the wire is found to have failed hours later', async () => {
    const all = setUp();
    let fail!: () => void;
    all.pond.streamChat.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = () => reject(offline()); }));
    all.pond.streamChat.mockImplementation(answering);
    await all.outbox.submit(out('Open the gate'));
    await awake(all, MINUTE);
    all.clock.now += 5 * 60 * MINUTE;
    fail();
    await flush();
    await awake(all, MINUTE);
    expect(all.pond.findSend).toHaveBeenCalled();
    expect(sent(all)).toEqual(['Open the gate']);
    expect(states(all.outbox)).toEqual([['Open the gate', 'ask']]);
  });

  it('asks whose phone it is again after a sleep, though the connection never went', async () => {
    const all = setUp();
    const { finish } = await answeringOne(all);
    await all.outbox.submit(out('two'));
    await awake(all, MINUTE);
    all.pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'grace' } } as never);
    all.clock.now += 5 * MINUTE;
    finish();
    await flush();
    expect(sent(all)).toEqual(['one']);
    expect(all.outbox.all()).toEqual([]);
  });

  it('asks at once when the clock is set back while a message waits to be tried again', async () => {
    const all = setUp();
    all.pond.streamChat.mockRejectedValueOnce(offline()).mockImplementation(answering);
    const { item } = await all.outbox.submit(out('Open the gate'));
    await flush();
    all.clock.now -= 60 * MINUTE;
    await awake(all, MINUTE);
    // Looked for straight away rather than in an hour, and then left to the person.
    expect(all.pond.findSend).toHaveBeenCalledWith(item.id);
    expect(states(all.outbox)).toEqual([['Open the gate', 'ask']]);
    await awake(all, 70 * MINUTE);
    expect(sent(all)).toEqual(['Open the gate']);
  });

  it('tells the Pond to stop a message at once though the clock was set back during the pause', async () => {
    const all = setUp();
    all.pond.streamChat.mockRejectedValueOnce(offline());
    all.pond.stopSend.mockRejectedValueOnce(offline());
    const { item } = await all.outbox.submit(out('Open the gate'));
    await flush();
    all.outbox.remove(item.id);
    await flush();
    all.clock.now -= 60 * MINUTE;
    await awake(all, MINUTE);
    expect(all.pond.stopSend).toHaveBeenCalledTimes(2);
    expect(all.outbox.all()).toEqual([]);
  });

  it.each([['voice'], ['locked'], ['incognito']] as const)('says a %s message queued behind a reply was not sent once the connection drops', async (how) => {
    const all = setUp();
    await answeringOne(all);
    const { reply } = await all.outbox.submit(out('Open the gate', { options: { [how]: true } }));
    await awake(all, MINUTE);
    all.outbox.disconnected();
    await flush();
    await expect(reply).resolves.toBeNull();
    expect(all.outbox.all()).toEqual([expect.objectContaining({ state: 'refused', reason: { code: 'not_sent' } })]);
    await awake(all, 9 * MINUTE);
    all.outbox.connected();
    await awake(all, MINUTE);
    expect(sent(all)).toEqual(['one']);
  });

  it('still sends an incognito message queued behind a reply it followed', async () => {
    const all = setUp();
    const { finish } = await answeringOne(all);
    await all.outbox.submit(out('two', { options: { incognito: true } }));
    await awake(all, 2 * MINUTE);
    finish();
    await flush();
    expect(sent(all)).toEqual(['one', 'two']);
  });
});

describe('an app that sleeps while a message is only waiting on an answer before it goes', () => {
  /** "one" written in a conversation the Pond may still be answering in, a minute before the connection is back. */
  async function backAfterAMinute() {
    const all = setUp();
    all.pond.streamChat.mockImplementation(answering);
    all.outbox.disconnected();
    await all.outbox.submit(out('one'));
    await flush();
    all.clock.now += 30_000;
    return all;
  }
  /** A request that stays out until it is answered. */
  function pending<T>(ask: jest.Mock, answer: T): () => void {
    let settle!: (value: T) => void;
    ask.mockImplementationOnce(() => new Promise<T>((resolve) => { settle = resolve; }));
    return () => settle(answer);
  }
  const ADA_SELF = { role: 'member', profile: { id: 'ada' } };

  it.each([['the answer is read first', false], ['a timer runs first', true]])('asks when the active run was being looked for: %s', async (_how, timerFirst) => {
    const { outbox, pond, runs, clock } = await backAfterAMinute();
    runs.doubt('s1');
    const answer = pending(pond.activeRun, null);
    outbox.connected();
    await flush();
    expect(pond.activeRun).toHaveBeenCalledTimes(1);
    clock.now += 180 * MINUTE;
    if (timerFirst) await jest.advanceTimersByTimeAsync(15_000);
    answer();
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(states(outbox)).toEqual([['one', 'ask']]);
    expect(pond.deviceSelf).toHaveBeenCalledTimes(2);
  });

  it.each([['the answer is read first', false], ['a timer runs first', true]])('asks whose phone it is again after a short sleep with that question out: %s', async (_how, timerFirst) => {
    const { outbox, pond, clock } = await backAfterAMinute();
    const answer = pending(pond.deviceSelf, ADA_SELF as never);
    outbox.connected();
    await flush();
    clock.now += 5 * MINUTE;
    // Linked to Grace meanwhile: the answer still out was given before that.
    pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'grace' } } as never);
    if (timerFirst) await jest.advanceTimersByTimeAsync(15_000);
    answer();
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(outbox.all()).toEqual([]);
  });

  it('asks about a message just written too, when the phone slept with the member check out', async () => {
    const { outbox, pond, clock } = await backAfterAMinute();
    // Each message that comes in while the Pond is being asked asks it too.
    const answers = [pending(pond.deviceSelf, ADA_SELF as never), pending(pond.deviceSelf, ADA_SELF as never)];
    outbox.connected();
    await flush();
    await outbox.submit(out('two', { conversation: 's2' }));
    await flush();
    expect(pond.deviceSelf).toHaveBeenCalledTimes(2);
    clock.now += 180 * MINUTE;
    answers.forEach((answer) => answer());
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(states(outbox)).toEqual([['one', 'ask'], ['two', 'ask']]);
  });

  it('asks when the phone slept while the attempt was being written down, and does not take it for tried', async () => {
    const { outbox, pond, store, clock } = setUp();
    pond.streamChat.mockImplementation(answering);
    const write = store.write.getMockImplementation() as (saved: unknown) => Promise<void>;
    store.write.mockImplementation(async (saved) => {
      await write(saved);
      if ((saved as { items: OutboxItem[] }).items[0]?.state === 'sending' && clock.now === 1_000_000_000) clock.now += 180 * MINUTE;
    });
    const { item } = await outbox.submit(out('one'));
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(outbox.get(item.id)).toMatchObject({ state: 'ask', attempted: false });
  });

  it('still sends after a short sleep, once the Pond has said again whose phone it is', async () => {
    const { outbox, pond, runs, clock } = await backAfterAMinute();
    runs.doubt('s1');
    const answer = pending(pond.activeRun, null);
    outbox.connected();
    await flush();
    clock.now += 5 * MINUTE;
    answer();
    await flush();
    expect(pond.deviceSelf).toHaveBeenCalledTimes(2);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(outbox.all()).toEqual([]);
  });
});

describe('how long ago the words were said', () => {
  /** "one" tried once, then changed to "two" with the Pond out of reach. */
  async function changedAway() {
    const all = setUp();
    all.pond.streamChat.mockRejectedValueOnce(offline()).mockImplementation(answering);
    const { item } = await all.outbox.submit(out('one'));
    await flush();
    all.outbox.disconnected();
    all.outbox.edit(item.id, 'two');
    await flush();
    return all;
  }

  it('counts changed words from when they were saved, not from when the Pond let go of the old ones', async () => {
    const { outbox, pond, clock } = await changedAway();
    clock.now += 180 * MINUTE;
    await jest.advanceTimersByTimeAsync(15_000);
    outbox.connected();
    await flush();
    expect(pond.stopSend).toHaveBeenCalledTimes(1);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(states(outbox)).toEqual([['two', 'ask']]);
  });

  it('sends words changed under ten minutes ago, however old the ones they replace', async () => {
    const all = setUp();
    all.pond.streamChat.mockRejectedValueOnce(offline()).mockImplementation(answering);
    const { item } = await all.outbox.submit(out('one'));
    await flush();
    all.outbox.disconnected();
    all.clock.now += 8 * MINUTE;
    all.outbox.edit(item.id, 'two');
    all.clock.now += 8 * MINUTE;
    all.outbox.connected();
    await flush();
    expect(all.pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['one', 'two']);
  });

  it('does so after the app was closed until the next day', async () => {
    const first = await changedAway();
    const again = setUp(first.disk);
    again.clock.now = first.clock.now + 20 * 60 * MINUTE;
    again.pond.streamChat.mockImplementation(answering);
    await again.outbox.open(PIN);
    await flush();
    expect(again.pond.stopSend).toHaveBeenCalledTimes(1);
    expect(again.pond.streamChat).not.toHaveBeenCalled();
    expect(states(again.outbox)).toEqual([['two', 'ask']]);
  });

  it('asks about changed words when the clock was set back while the old ones were being called off', async () => {
    const { outbox, pond, clock } = await changedAway();
    clock.now -= 60 * MINUTE;
    await jest.advanceTimersByTimeAsync(15_000);
    clock.now += 61 * MINUTE;
    outbox.connected();
    await flush();
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(states(outbox)).toEqual([['two', 'ask']]);
  });

  it('counts from when it was said, though it only got here now', async () => {
    const { outbox, pond, clock } = setUp();
    await outbox.submit(out('one', { writtenAt: clock.now - 10 * MINUTE }));
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(states(outbox)).toEqual([['one', 'ask']]);
  });
});

describe('the last look at the clock', () => {
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  afterEach(() => {
    if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
  });

  /** The app's own client under the outbox, with only the network faked, and a place that stays out until given. */
  function overTheWire() {
    const all = setUp();
    const wire: string[] = [];
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async (_url: string, init: { body: string }) => {
        wire.push(JSON.parse(init.body).message);
        throw offline();
      },
    });
    const client = new PondApiClient('https://pond.test:4000');
    let give!: () => void;
    client.setTurnPlace(() => new Promise((resolve) => { give = () => resolve(undefined); }));
    all.pond.streamChat.mockImplementation((...args) => client.streamChat(...args));
    return { ...all, wire, give: () => give() };
  }

  it('comes after the wait for the phone\'s place, so what the app slept on there asks', async () => {
    const { outbox, clock, wire, give } = overTheWire();
    const { item } = await outbox.submit(out('one'));
    await flush();
    expect(outbox.get(item.id)?.state).toBe('sending');
    clock.now += 180 * MINUTE;
    give();
    await flush();
    expect(wire).toEqual([]);
    expect(outbox.get(item.id)).toMatchObject({ state: 'ask', attempted: false });
  });

  it('lets it go when nothing changed meanwhile', async () => {
    const { outbox, wire, give } = overTheWire();
    await outbox.submit(out('one'));
    await flush();
    give();
    await flush();
    expect(wire).toEqual(['one']);
  });

  it('holds it when the phone was paired again meanwhile, and drops it once that is somebody else', async () => {
    const { outbox, pond, wire, give, otherMember } = overTheWire();
    await outbox.submit(out('one'));
    await flush();
    pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'grace' } } as never);
    outbox.pairedAgain();
    outbox.tokenReady();
    give();
    await flush();
    expect(wire).toEqual([]);
    expect(outbox.all()).toEqual([]);
    expect(otherMember).toHaveBeenCalledWith(1);
  });
});

describe('the reply somebody waits for', () => {
  const settledTo = async (reply: Promise<string | null>) => {
    let value: string | null | undefined;
    void reply.then((v) => { value = v; });
    await flush();
    return value;
  };

  it('settles, and the message is not sent, when the app slept on a spoken one', async () => {
    const { outbox, pond, runs, clock } = setUp();
    runs.doubt('s1');
    let answer!: () => void;
    pond.activeRun.mockImplementationOnce(() => new Promise((resolve) => { answer = () => resolve(null); }));
    const { reply, item } = await outbox.submit(out('one', { options: { voice: true } }));
    await flush();
    clock.now += 180 * MINUTE;
    answer();
    await expect(settledTo(reply)).resolves.toBeNull();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(outbox.get(item.id)).toMatchObject({ state: 'refused', reason: { code: 'held_back' } });
  });

  it('settles for one that asks, and for what waits behind it', async () => {
    const { outbox, clock } = setUp();
    outbox.disconnected();
    const one = await outbox.submit(out('one'));
    const two = await outbox.submit(out('two'));
    expect(await settledTo(one.reply)).toBeUndefined();
    clock.now += 10 * MINUTE;
    await jest.advanceTimersByTimeAsync(10 * MINUTE);
    expect(await settledTo(one.reply)).toBeNull();
    expect(await settledTo(two.reply)).toBeNull();
  });

  it('settles for a spoken one the Pond was still taking when the connection went', async () => {
    const { outbox, pond } = setUp();
    pond.streamChat.mockRejectedValue(new ApiError('already sent', 409, null, null, { code: 'already_sent', ...send('id', 'starting') }));
    const { reply } = await outbox.submit(out('one', { options: { voice: true } }));
    expect(await settledTo(reply)).toBeUndefined();
    outbox.disconnected();
    expect(await settledTo(reply)).toBeNull();
  });

  it('settles, and nothing is kept, when the phone changed hands before the message was', async () => {
    const { outbox, pond } = setUp();
    pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'grace' } } as never);
    await outbox.open(PIN);
    const submitting = outbox.submit(out('one'));
    outbox.belongsTo('ada');
    outbox.belongsTo('grace');
    const { reply } = await submitting;
    expect(await settledTo(reply)).toBeNull();
    expect(outbox.all()).toEqual([]);
    expect(pond.streamChat).not.toHaveBeenCalled();
  });

  it('settles for one already too old without waiting for the Pond to say whose phone this is', async () => {
    const { outbox, pond, clock } = setUp();
    pond.deviceSelf.mockReturnValue(new Promise(() => undefined));
    const { reply } = await outbox.submit(out('one', { writtenAt: clock.now - 10 * MINUTE }));
    expect(await settledTo(reply)).toBeNull();
  });
});

describe('a message to be tried whatever was last heard of the connection', () => {
  it('is tried each time, though the last try got nowhere', async () => {
    const { outbox, pond } = setUp();
    outbox.disconnected();
    await outbox.submit(out('typed', { conversation: 's2' }));
    pond.deviceSelf.mockRejectedValueOnce(offline());
    const spoken = { options: { voice: true }, tryNow: true };
    const first = await outbox.submit(out('one', spoken));
    await expect(first.reply).resolves.toBeNull();
    expect(pond.streamChat).not.toHaveBeenCalled();
    pond.streamChat.mockImplementation(answering);
    const { reply } = await outbox.submit(out('two', spoken));
    await expect(reply).resolves.toBe('On it.');
  });

  it('tries at once what paused after a failure, when the connection is said to be back', async () => {
    const { outbox, pond } = setUp();
    pond.streamChat.mockRejectedValueOnce(offline()).mockImplementation(answering);
    await outbox.submit(out('one'));
    await flush();
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    outbox.connected();
    await flush();
    expect(pond.streamChat).toHaveBeenCalledTimes(2);
  });
});

it('says which conversation the Pond confirmed, and under what id', async () => {
  const { outbox, pond, confirmed } = setUp();
  pond.streamChat.mockImplementation((body, onFrame) => answering({ ...body, session_id: 's9' }, onFrame));
  await outbox.submit(out('one', { conversation: 'c1', newChat: true }));
  await flush();
  expect(confirmed).toHaveBeenCalledWith('c1', 's9');
});

describe('paired again with the same Pond', () => {
  /** "one" waits behind a reply in a conversation, seconds after it was written. */
  async function waitingBehind() {
    const all = setUp();
    let finish!: () => void;
    all.pond.streamChat.mockImplementationOnce((body, onFrame) => {
      onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm1', session_id: 's1' });
      return new Promise((resolve) => { finish = () => { onFrame({ done: true, session_id: 's1' }); resolve(); }; });
    });
    all.pond.streamChat.mockImplementation(answering);
    await all.outbox.submit(out('first'));
    const { item } = await all.outbox.submit(out('one'));
    await flush();
    return { ...all, item, finish: () => finish() };
  }

  it.each([
    ['Ada, whose it is', { role: 'member', profile: { id: 'ada' } }, 2, []],
    ['Grace', { role: 'member', profile: { id: 'grace' } }, 1, []],
    ['nobody an older Pond can name', {}, 1, [['one', 'ask']]],
  ])('sends what waited only once it is known whose phone it is: %s', async (_who, self, times, left) => {
    const { outbox, pond, item, finish } = await waitingBehind();
    outbox.approve(item.id);
    pond.deviceSelf.mockResolvedValue(self as never);
    pond.deviceSelf.mockClear();
    outbox.pairedAgain();
    finish();
    outbox.connected();
    await flush();
    // Without a token the Pond answers as to a phone it let go, which would unpair this one.
    expect(pond.deviceSelf).not.toHaveBeenCalled();
    outbox.tokenReady();
    await flush();
    expect(pond.deviceSelf).toHaveBeenCalled();
    expect(pond.streamChat).toHaveBeenCalledTimes(times);
    expect(states(outbox)).toEqual(left);
  });
});

describe('whose messages these are', () => {
  /** The app started for the first time after pairing, before this Pond ever said whose phone it is. */
  const unknown = () => setUp({ record: null, owner: null });

  it('asks about what was written before the Pond first said, and never adopts it', async () => {
    const { outbox, pond } = unknown();
    outbox.disconnected();
    await outbox.submit(out('one'));
    pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'grace' } } as never);
    outbox.connected();
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(states(outbox)).toEqual([['one', 'ask']]);
  });

  it('keeps the member after the last message goes, so one written offline on the next start is theirs', async () => {
    const first = unknown();
    first.pond.streamChat.mockRejectedValueOnce(offline()).mockImplementation(answering);
    const { item } = await first.outbox.submit(out('one'));
    await flush();
    first.outbox.disconnected();
    first.outbox.connected();
    await flush();
    first.outbox.approve(item.id);
    await flush();
    expect(first.outbox.all()).toEqual([]);
    expect(first.disk.record).toBeNull();

    const again = setUp(first.disk);
    again.outbox.disconnected();
    await again.outbox.submit(out('Ada\'s words'));
    await flush();
    again.pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'grace' } } as never);
    again.outbox.connected();
    await flush();
    expect(again.pond.streamChat).not.toHaveBeenCalled();
    expect(again.outbox.all()).toEqual([]);
    expect(again.disk.record).toBeNull();
  });

  /** What the phone keeps once this Pond has said it is linked to nobody. */
  const NOBODY = JSON.stringify({ pin: PIN, member: null });

  it('keeps what a phone linked to nobody wrote when it is linked, and asks before sending it', async () => {
    const { outbox, pond, disk, otherMember } = setUp({ record: null, owner: NOBODY });
    outbox.disconnected();
    await outbox.submit(out('one'));
    outbox.connected();
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    expect(states(outbox)).toEqual([['one', 'ask']]);
    expect(disk.record).toContain('one');
    expect(JSON.parse(disk.owner as string)).toEqual({ pin: PIN, member: 'ada' });
    expect(otherMember).not.toHaveBeenCalled();
  });

  it('asks again about a message on the wire when the phone was linked, if it did not arrive', async () => {
    const { outbox, pond, clock } = setUp({ record: null, owner: NOBODY });
    let fail!: () => void;
    pond.streamChat.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = () => reject(offline()); }));
    await outbox.submit(out('one'));
    await flush();
    outbox.belongsTo('ada');
    fail();
    await flush();
    clock.now += 5_000;
    await jest.advanceTimersByTimeAsync(5_000);
    await flush();
    expect(pond.findSend).toHaveBeenCalledTimes(1);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(states(outbox)).toEqual([['one', 'ask']]);
  });

  it('asks about new words too, when the phone was linked while the old ones were being called off', async () => {
    const { outbox, pond } = setUp({ record: null, owner: NOBODY });
    pond.deviceSelf.mockResolvedValue({ role: 'owner', profile: null } as never);
    pond.streamChat.mockRejectedValueOnce(offline());
    const { item } = await outbox.submit(out('one'));
    await flush();
    let removed!: () => void;
    pond.stopSend.mockImplementationOnce((id) => new Promise((resolve) => { removed = () => resolve(send(id, 'removed')); }));
    outbox.edit(item.id, 'two');
    await flush();
    outbox.belongsTo('ada');
    pond.deviceSelf.mockResolvedValue({ role: 'member', profile: { id: 'ada' } } as never);
    removed();
    await flush();
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(states(outbox)).toEqual([['two', 'ask']]);
  });

  it.each([
    ['nobody', NOBODY, [['one', 'ask']], []],
    ['another member', JSON.stringify({ pin: PIN, member: 'grace' }), [], [[1]]],
  ])('reads back what %s wrote after the Pond has said it is Ada\'s', async (_who, owner, kept, told) => {
    const first = setUp({ record: null, owner });
    first.outbox.disconnected();
    await first.outbox.submit(out('one'));
    await flush();
    const again = setUp(first.disk);
    const opened = again.outbox.open(PIN);
    again.outbox.belongsTo('ada');
    await opened;
    await flush();
    expect(states(again.outbox)).toEqual(kept);
    expect(again.otherMember.mock.calls).toEqual(told);
    expect(again.pond.streamChat).not.toHaveBeenCalled();
  });

  it('forgets the member with the pairing', async () => {
    const { outbox, disk } = setUp();
    await outbox.open(PIN);
    await outbox.forget();
    await flush();
    expect(disk.owner).toBeNull();
  });
});

describe('a conversation that is no longer this phone\'s', () => {
  it('sends nothing that waited in it to the new one until the person says so, each by itself', async () => {
    const { outbox, pond } = setUp();
    outbox.disconnected();
    await outbox.submit(out('one'));
    const { item: two } = await outbox.submit(out('two'));
    pond.streamChat.mockRejectedValueOnce(new ApiError('no such session', 404, null, null, { error: 'session_not_found' }));
    pond.streamChat.mockImplementation(answering);
    outbox.connected();
    await flush();
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    expect(outbox.all().map((i) => [i.text, i.state, i.reason?.status])).toEqual([['one', 'refused', 404], ['two', 'refused', 404]]);
    outbox.approve(two.id);
    await flush();
    expect(pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['one', 'two']);
  });
});

describe('a turn the Pond may still be running', () => {
  /** "one" taken and being answered, "two" behind it, and the app closed. */
  async function closedMidReply() {
    const first = setUp();
    first.pond.streamChat.mockImplementationOnce((body, onFrame) => {
      onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1' });
      onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm1', session_id: 's1' });
      return new Promise(() => {});
    });
    await first.outbox.submit(out('one'));
    await first.outbox.submit(out('two'));
    await flush();
    const again = setUp(first.disk);
    again.clock.now = first.clock.now + MINUTE;
    again.pond.streamChat.mockImplementation(answering);
    return again;
  }

  it('is followed after a restart, and the next message waits for it', async () => {
    const { outbox, pond } = await closedMidReply();
    let finish!: () => void;
    pond.activeRun.mockResolvedValue({ run_id: 'r1', state: 'running', epoch: 'e1' } as never);
    pond.reattachRun.mockImplementation((_run, _after, _epoch, onFrame: Frames) => new Promise<void>((resolve) => {
      finish = () => {
        onFrame({ done: true, session_id: 's1' });
        resolve();
      };
    }));
    await outbox.open(PIN);
    await flush();
    expect(pond.activeRun).toHaveBeenCalledWith('s1');
    expect(pond.streamChat).not.toHaveBeenCalled();
    finish();
    await flush();
    expect(pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['two']);
  });

  it('keeps the next message back while the Pond cannot be asked about it', async () => {
    const { outbox, pond, clock } = await closedMidReply();
    pond.activeRun.mockRejectedValueOnce(offline());
    await outbox.open(PIN);
    await flush();
    expect(pond.streamChat).not.toHaveBeenCalled();
    clock.now += 5_000;
    await jest.advanceTimersByTimeAsync(5_000);
    await flush();
    expect(pond.activeRun).toHaveBeenCalledTimes(2);
    expect(pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['two']);
  });

  it('is looked for when its connection was lost, before the next message goes', async () => {
    const { outbox, pond, clock } = setUp();
    let drop!: () => void;
    pond.streamChat.mockImplementationOnce((body, onFrame) => {
      onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1' });
      onFrame({ type: 'message_saved', client_message_id: body.client_message_id, user_message_id: 'm1', session_id: 's1' });
      return new Promise((_resolve, reject) => { drop = () => reject(offline()); });
    });
    pond.streamChat.mockImplementation(answering);
    pond.reattachRun.mockRejectedValueOnce(offline()).mockRejectedValueOnce(offline()).mockRejectedValueOnce(offline());
    await outbox.submit(out('one'));
    await outbox.submit(out('two'));
    await flush();
    pond.activeRun.mockResolvedValue({ run_id: 'r1', state: 'running', epoch: 'e1' } as never);
    let finish!: () => void;
    pond.reattachRun.mockImplementation((_run, _after, _epoch, onFrame: Frames) => new Promise<void>((resolve) => {
      finish = () => {
        onFrame({ done: true, session_id: 's1' });
        resolve();
      };
    }));
    drop();
    await flush();
    clock.now += 5_000;
    await jest.advanceTimersByTimeAsync(5_000);
    await flush();
    expect(pond.activeRun).toHaveBeenCalledWith('s1');
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
    finish();
    await flush();
    expect(pond.streamChat.mock.calls.map(([body]) => body.message)).toEqual(['one', 'two']);
  });
});

describe('changing words the Pond turns out to have', () => {
  /** A failed send being looked for, opened for editing before the Pond answers. */
  async function editingWhileLooking() {
    const all = setUp();
    all.pond.streamChat.mockRejectedValueOnce(offline()).mockImplementation(answering);
    const { item } = await all.outbox.submit(out('one'));
    await flush();
    let answer!: (send: ChatSend) => void;
    all.pond.findSend.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const looking = all.outbox.look('s1');
    await flush();
    const release = all.outbox.beginEdit(item.id);
    answer(send(item.id, 'answered', { user_message_id: 'm1' }));
    await looking;
    await flush();
    return { ...all, item, release };
  }

  it('keeps the new words, and asks before sending them', async () => {
    const { outbox, pond, item, release } = await editingWhileLooking();
    expect(outbox.edit(item.id, 'one, please')).toBe(true);
    release();
    await flush();
    expect(outbox.all()).toEqual([expect.objectContaining({ text: 'one, please', state: 'ask', reason: { code: 'already_reached' } })]);
    expect(outbox.all()[0].id).not.toBe(item.id);
    expect(pond.streamChat).toHaveBeenCalledTimes(1);
  });

  it('lets it go when the words were left as they were', async () => {
    const { outbox, release, disk } = await editingWhileLooking();
    release();
    await flush();
    expect(outbox.all()).toEqual([]);
    expect(disk.record).toBeNull();
  });

  it('says so when the message is gone altogether', async () => {
    const { outbox, pond } = setUp();
    pond.streamChat.mockImplementation(answering);
    const { item } = await outbox.submit(out('one'));
    await flush();
    expect(outbox.edit(item.id, 'one, please')).toBe(false);
  });
});

describe('giving up on what may have reached the Pond', () => {
  const picture = { id: 'p', kind: 'image' as const, uri: 'file:///p.jpg', name: 'p.jpg', mimeType: 'image/jpeg', base64: 'AAAA' };

  it('still stops a deleted picture after the app was closed, keeping none of its words', async () => {
    const first = setUp();
    first.pond.streamChat.mockRejectedValue(offline());
    const { item } = await first.outbox.submit(out('look at this', { attachments: [picture] }));
    await flush();
    first.outbox.disconnected();
    first.outbox.remove(item.id);
    await flush();
    expect(first.disk.record).not.toContain('look at this');

    const again = setUp(first.disk);
    await again.outbox.open(PIN);
    await flush();
    expect(again.pond.stopSend).toHaveBeenCalledWith(item.id);
    expect(again.disk.record).toBeNull();
  });

  it('deletes a conversation the Pond may have made, once it can be reached, after stopping its message', async () => {
    const first = setUp();
    first.pond.streamChat.mockRejectedValue(offline());
    const { item } = await first.outbox.submit(out('Plan a picnic', { conversation: 'c1', newChat: true }));
    await flush();
    first.outbox.disconnected();
    first.outbox.forgetConversations(['c1']);
    await flush();

    const again = setUp(first.disk);
    const told: string[] = [];
    again.pond.stopSend.mockImplementation(async (id) => {
      told.push(id);
      return send(id, 'removed');
    });
    again.pond.deleteSession.mockImplementation(async (id) => {
      told.push(id);
      throw new ApiError('no such session', 404, null);
    });
    await again.outbox.open(PIN);
    await flush();
    expect(told).toEqual([item.id, 'c1']);
    expect(again.disk.record).toBeNull();
  });

  it('has nothing to delete there when the message never left the phone', async () => {
    const { outbox, pond } = setUp();
    outbox.disconnected();
    await outbox.submit(out('Plan a picnic', { conversation: 'c1', newChat: true }));
    outbox.forgetConversations(['c1']);
    outbox.connected();
    await flush();
    expect(pond.deleteSession).not.toHaveBeenCalled();
  });
});

it('keeps a message the Pond took back, with its words and its id', async () => {
  const { outbox, pond } = setUp();
  pond.streamChat.mockImplementationOnce(async (_body, onFrame) => {
    onFrame({ type: 'run_started', run_id: 'r1', session_id: 's1' });
    onFrame({ error: 'That conversation is not yours any more.' });
    onFrame({ done: true, session_id: 's1' });
  });
  const { item } = await outbox.submit(out('one'));
  await flush();
  expect(outbox.get(item.id)).toMatchObject({ text: 'one', state: 'refused', reason: { said: 'That conversation is not yours any more.' } });
  pond.streamChat.mockImplementation(answering);
  outbox.approve(item.id);
  await flush();
  expect(pond.streamChat.mock.calls.map(([body]) => body.client_message_id)).toEqual([item.id, item.id]);
});

it('sends nothing by itself to a Pond that stopped taking ids', async () => {
  const { outbox, pond, takes } = setUp();
  outbox.disconnected();
  await outbox.submit(out('one'));
  takes.ids = false;
  outbox.connected();
  await flush();
  expect(pond.streamChat).not.toHaveBeenCalled();
  expect(states(outbox)).toEqual([['one', 'ask']]);
});
