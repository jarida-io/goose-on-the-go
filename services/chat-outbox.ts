/**
 * Chat messages on their way to the Pond, from Send until the Pond says it has them.
 *
 * Only for a Pond that takes a message's own id (`chat_sends`). Every attempt at one message carries
 * the same id, and the Pond takes an id once, so a message can be sent again after a dropped
 * connection without being asked twice. Whether it arrived is asked by that id; its words are never
 * compared with anything.
 *
 * What is only text is kept on the phone, so it survives closing the app. Pictures, recordings and
 * files stay in memory, and so does a message sent by voice, from a locked phone or in an incognito
 * conversation, which is never sent again by itself either.
 *
 * A message leaves only when the Pond says it was saved, that it answered a question, or what became
 * of it. A run being named proves nothing: the Pond names it before the message is saved.
 *
 * Nothing here logs what a message says.
 */

import { MAX_WAIT_MS } from '@/constants/waiting';

import { markAskAnswered } from './answered-asks';
import { ApiError, HeldBackError, alreadySent, api } from './api-client';
import { streamBody, type SendOptions } from './chat-body';
import { chatRuns, waitingAsks, type ChatRuns, type TurnEnd, type TurnHandle } from './chat-runs';
import { confirmThread, forgetAllThreads } from './chat-threads';
import i18n from './i18n';
import type { Attachment } from './media';
import { capabilitiesFor } from './pond-capabilities';
import { countPairing, waitedTooLong } from './said';
import { randomUuid } from './secure-random';
import { showSnackbar } from './snackbar';
import { Storage } from './storage';
import type { ChatSend } from './types';

/** What a Pond that takes message ids lists among its capabilities. */
export const TAKES_IDS = 'chat_sends';

/** Messages held at once. Past this a new one is refused and stays in the composer. */
export const MAX_ITEMS = 50;

/**
 * How long this phone sends a tried message again under its old id. Well inside the 90 days a Pond
 * keeps an id, after which "never seen" no longer proves a message was not taken.
 */
export const ID_LIFE_MS = 30 * 24 * 60 * 60_000;

/** The wait before trying again: doubling from the first to the last, each partly random. */
const FIRST_PAUSE_MS = 2_000;
const LAST_PAUSE_MS = 60_000;

/** How often the outbox looks at the clock while a message is on its way or waiting. */
const TICK_MS = 15_000;
/** Longer than this between two looks, and the app was asleep: nothing was followed meanwhile. */
const ASLEEP_MS = 45_000;
/** A clock set back by less than this is only being kept right. */
const CLOCK_SLACK_MS = 5_000;

const RECORD_VERSION = 1;

export type OutboxState =
  /** On its way now. */
  | 'sending'
  /** Goes by itself when it can. */
  | 'waiting'
  /** Waited too long to go without the person saying so again. */
  | 'ask'
  /** Not sent, and will not be unless the person sends it. */
  | 'refused'
  /** Being called off at the Pond. */
  | 'stopping'
  /** The Pond cannot say whether it has it. */
  | 'unconfirmed';

/** Why a message is `refused`, or why it asks. The screen words it. */
export interface OutboxReason {
  /** The refusal's status and code, or one of this phone's own: `not_sent`, `held_back`, `already_reached`, `expired`. */
  status?: number;
  code?: string;
  reason?: string;
  /** What the Pond said of the turn. */
  said?: string;
}

export interface OutboxItem {
  /** The message's own id, the same on every attempt. Changed words get a new one. */
  id: string;
  /** The Pond it was written for. */
  pin: string;
  /** The conversation's id, made on this phone until the Pond confirms a new one. */
  conversation: string;
  /** The Pond has no such conversation yet, so there is no history to read. */
  newChat: boolean;
  text: string;
  options: Omit<SendOptions, 'onText'>;
  /** Memory only. */
  attachments: Attachment[];
  /** When the person wrote these words. */
  writtenAt: number;
  /**
   * When this phone last knew it was in touch, before it first could not go. One only waiting for a
   * reply this phone is following has none. It says what is shown of it, not how long it may wait.
   */
  heldAt?: number;
  /** When the person last said to send it, or to send what is in `edit`. */
  approvedAt?: number;
  /** It may have reached the Pond, so the Pond is asked before it is sent again. */
  attempted: boolean;
  state: OutboxState;
  reason?: OutboxReason;
  /** Whose it is, or how long it has waited, cannot be told, so it goes only when the person says so. */
  unsure?: boolean;
  /** Memory only: the Pond took it while the person was changing its words, which are then a second message. */
  reached?: boolean;
  /** May be sent again without asking, and written to the phone when it is only text. */
  auto: boolean;
  /** Typed as the answer to Goose's waiting questions, so it need not wait for the turn that asks them. */
  answers?: boolean;
  /** Called off for these words, which are sent once the Pond has let go of the old ones. */
  edit?: string;
  /** Called off because the person deleted it. */
  deleted?: boolean;
  /** Memory only: the Pond said it never took it, since the last attempt. */
  cleared?: boolean;
  /** Memory only: tries since the last that got through, and when the next may be. */
  tries?: number;
  retryAt?: number;
}

/** What `submit` is given. */
export interface Outgoing {
  pin: string;
  conversation: string;
  newChat: boolean;
  text: string;
  attachments: Attachment[];
  options: SendOptions;
  /** When the person said it, if that was before now. */
  writtenAt?: number;
  /** See `OutboxItem.unsure`. */
  unsure?: boolean;
  /** Try it whatever was last heard of the connection: that came from a screen this one does not go by. */
  tryNow?: boolean;
  answers?: boolean;
  /** What the conversation is called, for the notice its reply may raise. */
  title?: string | null;
}

/** A turn that began for a message, to be drawn. */
export interface OutboxTurn {
  item: OutboxItem;
  handle: TurnHandle;
}

/** A message left, or changed conversation, without its own stream saying so. */
export interface OutboxSettled {
  item: OutboxItem;
  /** The Pond's id for the conversation. */
  session: string;
  /**
   * `running` its turn is on; `over` it finished; `unanswered` nothing answered it; `answer` it
   * answered a waiting question; `moved` the conversation is not this phone's, so what waited is
   * now in `session`, a new one.
   */
  how: 'running' | 'over' | 'unanswered' | 'answer' | 'moved';
  /** It had already reached the Pond when the person deleted or changed it. */
  late: boolean;
  userMessageId: string | null;
}

interface Saved {
  v: number;
  pin: string;
  items: OutboxItem[];
  /** Ids to call off, whose words are already gone from here. */
  stops: string[];
  /** Conversations deleted here that the Pond may have made without this phone hearing of it. */
  deletes: string[];
}

/** Whose phone the Pond with this pin last said this is. */
interface Owner {
  pin: string;
  member: string | null;
}

export interface OutboxDeps {
  api: Pick<typeof api, 'findSend' | 'stopSend' | 'deviceSelf' | 'deleteSession'>;
  runs: Pick<ChatRuns, 'start' | 'followRun' | 'forSession' | 'get' | 'stop' | 'resume' | 'following' | 'mayStillRun' | 'doubt'>;
  takesIds: (pin: string) => Promise<boolean>;
  /** This phone went from one member to another, and this many of the first one's messages were dropped. */
  otherMember: (dropped: number) => void;
  /** The Pond has the conversation this phone called `conversation`, under the id `session`. */
  confirmed: (conversation: string, session: string) => void;
  store: { read: () => Promise<unknown>; write: (saved: Saved) => Promise<void>; remove: () => Promise<void> };
  owner: { read: () => Promise<Owner | null>; write: (owner: Owner) => Promise<void>; remove: () => Promise<void> };
  newId: () => string;
  now: () => number;
  random: () => number;
}

/** What is to be done now about one message. */
export interface Step {
  item: OutboxItem;
  act: 'stop' | 'look' | 'send' | 'ask';
}

/** Whether its id is too old for the Pond's "never seen" to mean anything. */
export function idExpired(item: Pick<OutboxItem, 'attempted' | 'writtenAt'>, now: number): boolean {
  return item.attempted && now - item.writtenAt > ID_LIFE_MS;
}

/** When the person last wrote it or said to send it, which is what its wait is counted from. */
const saidAt = (item: OutboxItem): number => item.approvedAt ?? item.writtenAt;

/** Whether it has waited too long to go by itself, whatever it waited for. */
function tooLong(item: OutboxItem, now: number): boolean {
  return item.unsure === true || waitedTooLong(saidAt(item), now);
}

/** Whether a phone the Pond had said was `before`'s is somebody else's. One linked to nobody is still its user's once linked. */
function isAnother(before: string | null | undefined, now: string | null): boolean {
  return typeof before === 'string' && before !== now;
}

/** How many of these somebody still meant to send. */
const meant = (items: OutboxItem[]) => items.filter((i) => !i.deleted).length;

/** A deletion the Pond has nothing left to do for. */
function alreadyGone(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

/** The messages of each conversation still to go, in the order they go. */
function lines(items: OutboxItem[]): OutboxItem[][] {
  const by = new Map<string, OutboxItem[]>();
  for (const item of items) {
    // Neither holds up what was written after it: nothing more happens to it unless the person acts.
    if (item.state === 'refused' || item.state === 'unconfirmed') continue;
    by.set(item.conversation, [...(by.get(item.conversation) ?? []), item]);
  }
  // An answer goes before what was queued behind the turn that is waiting for it.
  return [...by.values()].map((line) => [...line.filter((i) => i.answers), ...line.filter((i) => !i.answers)]);
}

/**
 * What to do now, at most one thing in each conversation: oldest first, and nothing past a message
 * that is on its way, waiting to try again, or asking the person.
 */
export function next(items: OutboxItem[], now: number): Step[] {
  return lines(items).flatMap<Step>(([item]) => {
    if (item.state === 'sending' || item.state === 'ask') return [];
    if (item.retryAt !== undefined && now < item.retryAt) return [];
    if (item.state === 'stopping') return [{ item, act: 'stop' }];
    if (item.attempted && !item.cleared) return [{ item, act: 'look' }];
    return [{ item, act: idExpired(item, now) || tooLong(item, now) ? 'ask' : 'send' }];
  });
}

/** An answer from something that does not know these ids: an older Pond, which proves nothing. */
function knowsNoIds(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 405) && e.body !== null;
}

/** Whether a refused attempt is worth another: the Pond was busy or not reached, not saying no. */
function passing(e: unknown): boolean {
  if (!(e instanceof ApiError)) return true;
  // A page in place of the Pond's answer (a hotel's sign-in page) comes as a 404 with nothing in it.
  return e.isRetryable || e.status === 401 || e.status === 408 || (e.status === 404 && e.body === null);
}

const failureOf = (e: unknown) => (e instanceof ApiError ? e.status : 'network');

/** States in which nothing more is on its way until the person acts, or at all. */
const AT_REST: readonly OutboxState[] = ['ask', 'refused', 'stopping', 'unconfirmed'];

/** What only the app's memory holds about a message: who is waiting for its reply. */
interface Waiting {
  title: string | null;
  onText?: (text: string) => void;
  settle: (reply: string | null) => void;
}

export class ChatOutbox {
  private items: OutboxItem[] = [];
  private stops: string[] = [];
  private deletes: string[] = [];
  private pin: string | null = null;
  private member: string | null | undefined = undefined;
  private loaded: Promise<void> = Promise.resolve();
  /** Reads and writes of the record, one at a time. */
  private disk: Promise<void> = Promise.resolve();
  /** Counts forgettings, so a write or answer begun before one is dropped. */
  private era = 0;
  /** Assumed until told: the assist overlay has nothing to tell it. */
  private up = true;
  /** This phone is still the member's whose messages these are, as asked since the last reconnect. */
  private checked = false;
  private checkPauses = 0;
  private checkAt = 0;
  /** `stops` and `deletes` are being told to the Pond now, or not before `choresAt`. */
  private choresBusy = false;
  private chorePauses = 0;
  private choresAt = 0;
  /** When the clock was last looked at. */
  private tickAt: number | null = null;
  /** When this phone last knew it was in touch with the Pond. */
  private seenAt = 0;
  /** The app slept, so being connected is only what was true before it did. */
  private stale = false;
  /** Counts the times whose phone this is came into doubt, so an answer asked for before one is not taken for a new one. */
  private doubts = 0;
  /** What was here when the phone was paired again, until the Pond has said whose it is. */
  private beforePairing = new Set<string>();
  /** Paired again, and the new token not set yet: anything asked now is refused as a phone let go. */
  private untilToken = false;
  /** The turn each message on its way is in. */
  private turnKeys = new Map<string, string>();
  private waiting = new Map<string, Waiting>();
  /** Conversations with a step in progress. */
  private busy = new Set<string>();
  /** Being changed by the person, so not to go meanwhile. */
  private editing = new Set<string>();
  private watched = new Set<string>();
  private listeners = new Set<() => void>();
  private turnListeners = new Set<(turn: OutboxTurn) => void>();
  private settledListeners = new Set<(settled: OutboxSettled) => void>();
  private connectedListeners = new Set<() => void>();
  private kicked = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private deps: OutboxDeps) {}

  // Reading

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Every message here, oldest first. The same array until one changes. */
  all = (): OutboxItem[] => this.items;

  get(id: string): OutboxItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  /** Whether `conversation` exists only on this phone so far. */
  isNew(conversation: string): boolean {
    return this.items.some((i) => i.conversation === conversation && i.newChat);
  }

  get full(): boolean {
    return this.items.length >= MAX_ITEMS;
  }

  /** Hear of each turn that begins for a message here. */
  onTurn = (listener: (turn: OutboxTurn) => void): (() => void) => {
    this.turnListeners.add(listener);
    return () => {
      this.turnListeners.delete(listener);
    };
  };

  /** Hear of each message that settles without its own stream saying so. */
  onSettled = (listener: (settled: OutboxSettled) => void): (() => void) => {
    this.settledListeners.add(listener);
    return () => {
      this.settledListeners.delete(listener);
    };
  };

  /** Hear of the Pond being in reach again. */
  onConnected = (listener: () => void): (() => void) => {
    this.connectedListeners.add(listener);
    return () => {
      this.connectedListeners.delete(listener);
    };
  };

  // The pairing and the connection

  /** Read what was kept for this Pond. What was kept for another is dropped. */
  open(pin: string): Promise<void> {
    if (this.pin === pin) return this.loaded;
    this.clear();
    this.pin = pin;
    const { era } = this;
    this.loaded = this.disk = this.disk.then(async () => {
      if (era !== this.era) return;
      try {
        const [saved, owner] = await Promise.all([this.deps.store.read() as Promise<Saved | null>, this.deps.owner.read()]);
        if (era !== this.era) return;
        const said = this.member;
        const kept = owner?.pin === pin ? owner.member : undefined;
        if (said === undefined) this.member = kept;
        if (!saved) return;
        if (saved.v !== RECORD_VERSION || saved.pin !== pin || !Array.isArray(saved.items)) {
          await this.deps.store.remove();
          console.info('[outbox] dropped messages kept for another Pond');
          return;
        }
        if (said !== undefined && isAnother(kept, said)) {
          await this.deps.store.remove();
          console.info('[outbox] dropped messages kept for another member');
          this.deps.otherMember(meant(saved.items));
          return;
        }
        this.stops = Array.isArray(saved.stops) ? saved.stops : [];
        this.deletes = Array.isArray(saved.deletes) ? saved.deletes : [];
        const now = this.deps.now();
        // The Pond has said whose phone this is since, and nothing says who wrote these.
        const nobodys = said !== undefined && said !== kept;
        this.items = saved.items.map((item) => {
          const heldAt = item.heldAt ?? item.writtenAt;
          const unsure = item.unsure || nobodys || saidAt(item) > now;
          return { ...item, state: item.state === 'sending' ? 'waiting' : item.state, heldAt, ...(unsure ? { unsure } : {}) };
        });
        // What it was answering when the app closed may still be going.
        for (const item of this.items) if (!item.newChat) this.deps.runs.doubt(item.conversation);
        if (this.items.length > 0) console.info('[outbox] read back waiting messages', { count: this.items.length });
        this.emit();
      } catch (e) {
        console.warn('[outbox] could not read waiting messages', e instanceof Error ? e.name : 'unknown');
      }
    });
    void this.loaded.then(() => this.kick());
    return this.loaded;
  }

  /** Unpaired, or the phone is someone else's now: nothing of it stays, a write in progress included. */
  forget(): Promise<void> {
    this.pin = null;
    this.untilToken = false;
    this.clear();
    void this.write('forget whose phone this is', this.deps.owner.remove);
    return this.erase();
  }

  /**
   * Paired again with the same Pond, perhaps by somebody else. Nothing already here goes until the
   * Pond has said whose phone this is. Told before the new pairing is used, so nothing is asked until
   * `tokenReady`.
   */
  pairedAgain(): void {
    countPairing();
    this.beforePairing = new Set(this.items.map((i) => i.id));
    this.checked = false;
    this.doubts += 1;
    this.untilToken = true;
    this.holdAll(() => true);
  }

  /** The pairing's token is set, so the Pond can be asked again. */
  tokenReady(): void {
    if (!this.untilToken) return;
    this.untilToken = false;
    this.kick();
  }

  /** The Pond can be reached: try everything again now, whatever was thought before. */
  connected(): void {
    this.beat();
    this.up = true;
    this.stale = false;
    this.checkPauses = 0;
    this.checkAt = 0;
    this.chorePauses = 0;
    this.choresAt = 0;
    this.items = this.items.map((i) => ({ ...i, tries: undefined, retryAt: undefined }));
    this.kick();
    this.connectedListeners.forEach((listener) => listener());
  }

  disconnected(): void {
    if (!this.up) return;
    this.beat();
    this.up = false;
    this.checked = false;
    this.markHeld();
    this.kick();
  }

  /**
   * Who the Pond says this phone belongs to. Messages written by another member go. Those written
   * before it named one are asked about: nothing tells whose they are.
   */
  belongsTo(member: string | null): void {
    const { pin } = this;
    if (!pin || this.member === member) return;
    if (isAnother(this.member, member)) {
      const dropped = meant(this.items);
      console.info('[outbox] this phone is another member\'s now; dropping waiting messages', { count: this.items.length });
      this.clear();
      this.member = member;
      void this.erase();
      this.deps.otherMember(dropped);
    } else {
      this.member = member;
      if (this.items.length > 0) {
        console.info('[outbox] messages were written before the Pond said whose phone this is; asking', { count: this.items.length });
        this.change((i) => i.state === 'waiting' || i.state === 'sending' || i.edit !== undefined, { unsure: true });
        void this.save();
        this.kick();
      }
    }
    // Kept even when nothing waits: the next message may be written before the Pond can say again.
    void this.write('keep whose phone this is', () => this.deps.owner.write({ pin, member }));
  }

  // What the person does

  /**
   * Send a message, or keep it until it can go. `reply` settles with the whole reply, or null when
   * its first attempt brought none.
   */
  async submit(out: Outgoing): Promise<{ item: OutboxItem; reply: Promise<string | null> }> {
    const opened = this.open(out.pin);
    const { era } = this;
    await opened;
    if (out.tryNow) this.connected();
    this.beat();
    const { onText, ...options } = out.options;
    const now = this.deps.now();
    const auto = !options.voice && !options.locked && !options.incognito;
    const item: OutboxItem = {
      id: this.deps.newId(),
      pin: out.pin,
      conversation: out.conversation,
      newChat: out.newChat,
      text: out.text,
      options,
      attachments: out.attachments,
      writtenAt: out.writtenAt ?? now,
      attempted: false,
      state: 'waiting',
      auto,
      ...(out.unsure ? { unsure: true } : {}),
      ...(out.answers ? { answers: true } : {}),
    };
    if (era !== this.era) {
      console.warn('[outbox] the phone changed hands before a message was kept; dropping it');
      return { item, reply: Promise.resolve(null) };
    }
    // Nobody would hear the answer later, and it is never sent by itself.
    if (!auto && !this.up) Object.assign(item, { state: 'refused', reason: { code: 'not_sent' } });
    const reply = new Promise<string | null>((settle) => {
      this.waiting.set(item.id, { title: out.title ?? null, onText, settle });
    });
    if (item.state === 'refused') this.settleReply(item.id, null);
    this.items = [...this.items, item];
    this.emit();
    void this.save();
    this.kick();
    return { item, reply };
  }

  /** Send it, and whatever waits with it in that conversation, as if just written, or written `at`. */
  approve(id: string, at?: number): void {
    const item = this.get(id);
    const now = this.deps.now();
    if (!item || item.state === 'sending' || item.state === 'stopping') return;
    if (idExpired(item, now)) {
      this.change(id, { state: 'ask', reason: { code: 'expired' } });
      return;
    }
    this.items = this.items.map((i) => {
      const alongside = i.conversation === item.conversation && (i.state === 'ask' || i.state === 'waiting') && !idExpired(i, now);
      if (i.id !== id && !alongside) return i;
      return { ...i, state: 'waiting', reason: undefined, unsure: undefined, approvedAt: at ?? now, tries: undefined, retryAt: undefined, cleared: undefined };
    });
    this.emit();
    void this.save();
    this.kick();
  }

  /** Delete it. One that may have reached the Pond is called off there first. */
  remove(id: string): void {
    const item = this.get(id);
    if (!item) return;
    if (!item.attempted) {
      this.drop(id);
      return;
    }
    this.callOff(id, { deleted: true, edit: undefined });
  }

  /** Let go of one the Pond cannot say anything about. */
  dismiss(id: string): void {
    if (this.get(id)?.state === 'unconfirmed') this.drop(id);
  }

  /** The person is changing it, until the returned release is called. */
  beginEdit(id: string): () => void {
    this.editing.add(id);
    return () => {
      if (!this.editing.delete(id)) return;
      // Left as it was, it is only what the Pond already has.
      if (this.get(id)?.reached) this.drop(id);
      this.kick();
    };
  }

  /**
   * Send it with other words, under a new id. One that may have reached the Pond is called off first.
   * False when it is no longer here, so the words are still the caller's to keep.
   */
  edit(id: string, text: string): boolean {
    const item = this.get(id);
    if (!item) {
      console.warn('[outbox] a message was gone before its new words were saved');
      return false;
    }
    if (item.reached) {
      this.replace(item, text, { state: 'ask', reason: { code: 'already_reached' } });
      void this.save();
    } else if (item.attempted) this.callOff(id, { edit: text, deleted: undefined });
    else {
      this.replace(item, text, { approvedAt: this.deps.now() });
      void this.save();
      this.kick();
    }
    return true;
  }

  /**
   * Stop the turn `key` in `conversation`, and drop what was only queued behind it. If the Pond
   * cannot be told now, it is told when it can be reached, whatever the time by then.
   */
  async stop(conversation: string | null, key: string): Promise<void> {
    const queued = this.items.filter(
      (i) => i.conversation === conversation && i.state === 'waiting' && !i.attempted && i.heldAt === undefined,
    );
    queued.forEach((i) => this.drop(i.id));
    const { era } = this;
    const id = this.deps.runs.get(key)?.clientId ?? null;
    if (id && this.get(id)) {
      this.callOff(id, {});
      return;
    }
    const told = await this.deps.runs.stop(key);
    if (told || !id || era !== this.era) return;
    this.stops = [...this.stops, id].slice(-MAX_ITEMS);
    void this.save();
    this.kick();
  }

  /**
   * The conversations were deleted: their messages go, and what may have reached the Pond is called
   * off. One the Pond may have made meanwhile is deleted there too, now or when it can be reached.
   */
  forgetConversations(conversations: string[]): void {
    const gone = this.items.filter((i) => conversations.includes(i.conversation));
    if (gone.length === 0) return;
    this.stops = [...this.stops, ...gone.filter((i) => i.attempted).map((i) => i.id)].slice(-MAX_ITEMS);
    const made = new Set(gone.filter((i) => i.newChat && i.attempted).map((i) => i.conversation));
    this.deletes = [...this.deletes, ...made].slice(-MAX_ITEMS);
    gone.forEach((i) => this.settleReply(i.id, null));
    this.items = this.items.filter((i) => !gone.includes(i));
    console.info('[outbox] dropped the messages of deleted conversations', { count: gone.length });
    this.emit();
    void this.save();
    this.kick();
  }

  /** The Pond has no such conversation any more. What waits for it starts it again under the same id. */
  startAgain(conversation: string): void {
    this.change((i) => i.conversation === conversation, { newChat: true });
    void this.save();
  }

  /**
   * Ask the Pond now about the message at the head of a conversation, if it may have reached it, so
   * one that did is not drawn as waiting beside its saved copy. Settles once asked, or at once.
   */
  async look(conversation: string): Promise<void> {
    if (this.pin) await this.loaded;
    const [step] = next(
      this.items.filter((i) => i.conversation === conversation).map((i) => ({ ...i, retryAt: undefined })),
      this.deps.now(),
    );
    if (!this.up || this.untilToken || step?.act !== 'look' || this.busy.has(conversation)) return;
    await this.run(step);
  }

  // The work

  /** See to whatever is due, once the caller has finished. */
  private kick(): void {
    if (this.kicked) return;
    this.kicked = true;
    void Promise.resolve().then(async () => {
      this.kicked = false;
      await this.pass();
    });
  }

  private async pass(): Promise<void> {
    if (!this.pin) return;
    await this.loaded;
    this.beat();
    this.markHeld();
    this.settleStuck();
    if (this.untilToken) return;
    if (this.up) void this.doChores();
    if (this.up && !(await this.stillTheirs())) {
      // A spoken message is not kept for whenever the Pond answers.
      this.markHeld();
      return this.wake();
    }
    for (const step of next(this.items, this.deps.now())) {
      const { item, act } = step;
      if (this.busy.has(item.conversation) || this.editing.has(item.id)) continue;
      if (act === 'ask') this.ask(item);
      else if (this.up && !(act === 'send' && this.behindReply(item))) {
        void this.run(step);
      }
    }
    // What is behind one that just began to ask waits for the person too.
    this.settleStuck();
    this.wake();
  }

  /** Leave it to the person. One that is never sent by itself was not sent, and says so. */
  private ask(item: OutboxItem): void {
    const expired = idExpired(item, this.deps.now());
    if (!item.auto && !expired) {
      this.refuse(item, { code: 'held_back' });
      return;
    }
    this.change(item.id, { state: 'ask', ...(expired ? { reason: { code: 'expired' } } : {}) });
    void this.save();
  }

  /** Nobody is kept waiting for the reply to a message that waits for the person, or for too long. */
  private settleStuck(): void {
    const now = this.deps.now();
    for (const line of lines(this.items)) {
      let asking = false;
      for (const item of line) {
        asking ||= item.state === 'ask';
        if (item.state !== 'sending' && (asking || tooLong(item, now))) this.settleReply(item.id, null);
      }
    }
  }

  /**
   * Look at the clock. Timers stop while the app sleeps, so a long gap since the last look is time in
   * which no reply was followed, whatever the connection still says. A clock set back makes every
   * age and pause measured against it wrong.
   */
  private beat(): void {
    const now = this.deps.now();
    const before = this.tickAt ?? now;
    this.tickAt = now;
    const going = (i: OutboxItem) => i.state === 'waiting' || i.state === 'sending' || i.edit !== undefined;
    if (now < before - CLOCK_SLACK_MS) {
      this.checkAt = 0;
      this.choresAt = 0;
      this.change(() => true, { retryAt: undefined });
      if (this.items.some(going)) {
        console.info('[outbox] the clock was set back; asking before sending what waits');
        this.change(going, { unsure: true });
        void this.save();
      }
    } else if (now - before > ASLEEP_MS) {
      this.checked = false;
      this.doubts += 1;
      if (this.items.some(going)) {
        this.stale = true;
        this.holdAll(going);
      }
    }
    if (this.up && !this.stale && this.checkPauses === 0) this.seenAt = now;
  }

  /** Since when one that cannot go has been held: when this phone was last in touch, or its writing. */
  private heldSince(item: OutboxItem): number {
    return item.heldAt ?? Math.max(item.writtenAt, Math.min(this.seenAt, this.deps.now()));
  }

  private holdAll(which: (item: OutboxItem) => boolean): void {
    if (!this.items.some((i) => which(i) && i.heldAt === undefined)) return;
    this.items = this.items.map((i) => (which(i) ? { ...i, heldAt: this.heldSince(i) } : i));
    this.emit();
    void this.save();
  }

  /**
   * Note since when each message could not go: the Pond is out of reach, the reply it waits for is not
   * being followed, or one ahead of it is held. One that is never sent by itself is refused instead.
   */
  private markHeld(): void {
    const now = this.deps.now();
    const away = !this.up || this.checkPauses > 0;
    const held = new Set<string>();
    const refused: OutboxItem[] = [];
    for (const line of lines(this.items)) {
      const running = this.deps.runs.forSession(line[0].conversation);
      let blocked = away || (running !== null && !this.deps.runs.following(running.key));
      for (const item of line) {
        if (blocked && item.state === 'waiting') held.add(item.id);
        blocked ||= item.state === 'ask' || item.state === 'stopping' || item.heldAt !== undefined;
        const stuck = held.has(item.id) && (away || now - this.heldSince(item) > ASLEEP_MS);
        if (!stuck || item.auto) continue;
        // One already tried is looked for first, which says the same if the Pond never took it.
        if (!item.attempted && item.approvedAt === undefined) refused.push(item);
        else this.settleReply(item.id, null);
      }
    }
    this.holdAll((i) => held.has(i.id));
    refused.forEach((item) => this.refuse(item, { code: 'not_sent' }));
  }

  /**
   * Whether these are still this member's to send. Asked once after each reconnect or sleep, before
   * anything is sent by itself: the phone may have been linked to someone else meanwhile.
   */
  private async stillTheirs(): Promise<boolean> {
    const old = (i: OutboxItem) => i.state !== 'sending' && this.mayHaveChangedHands(i);
    if (this.checked || !this.items.some(old)) return true;
    if (this.deps.now() < this.checkAt) return false;
    const { era, doubts } = this;
    try {
      const self = await this.deps.api.deviceSelf();
      if (era !== this.era) return false;
      this.beat();
      if (doubts !== this.doubts) {
        // Said before the sleep or the new pairing, so it is no longer known to be so.
        this.kick();
        return false;
      }
      this.checked = true;
      this.checkPauses = 0;
      this.stale = false;
      // An older Pond names no role, and then says nothing of whose phone this is.
      if (self.role !== undefined) this.belongsTo(self.profile?.id ?? null);
      else this.change((i) => this.beforePairing.has(i.id) || (old(i) && i.approvedAt === undefined), { unsure: true });
      this.beforePairing.clear();
      return era === this.era;
    } catch (e) {
      if (era !== this.era) return false;
      console.warn('[outbox] could not ask whose phone this is; waiting', failureOf(e));
      this.checkPauses += 1;
      this.checkAt = this.deps.now() + this.pause(this.checkPauses, e);
      return false;
    }
  }

  /** Whether it is old enough for the phone to have become somebody else's since it was written. */
  private mayHaveChangedHands(item: OutboxItem): boolean {
    return item.heldAt !== undefined || item.attempted || this.deps.now() - item.writtenAt > ASLEEP_MS;
  }

  /**
   * Whether `item` may still go after something was waited for: the app may have slept through the
   * wait, or lost the Pond. When not, the next pass asks what has to be asked.
   */
  private mayStillGo(item: OutboxItem): boolean {
    this.beat();
    this.markHeld();
    const current = this.get(item.id);
    if (!current || !this.up || tooLong(current, this.deps.now())) return false;
    return this.checked || !this.mayHaveChangedHands({ ...current, attempted: item.attempted });
  }

  /**
   * Tell the Pond what was given up on here, one at a time: messages to stop, then conversations to
   * delete, so a message still on its way cannot make its conversation again.
   */
  private async doChores(): Promise<void> {
    const { era } = this;
    if (this.choresBusy || this.deps.now() < this.choresAt) return;
    this.choresBusy = true;
    try {
      while (this.stops.length + this.deletes.length > 0) {
        const [id] = this.stops;
        const [conversation] = this.deletes;
        const what = id === undefined ? 'delete a conversation' : 'stop a message';
        try {
          if (id === undefined) await this.deps.api.deleteSession(conversation);
          else await this.deps.api.stopSend(id);
          console.info(`[outbox] told the Pond to ${what}`);
        } catch (e) {
          if (era !== this.era) return;
          if (id === undefined && alreadyGone(e)) console.info('[outbox] the Pond never made a deleted conversation');
          else if (passing(e)) {
            console.warn(`[outbox] could not tell the Pond to ${what}; trying again later`, failureOf(e));
            this.chorePauses += 1;
            this.choresAt = this.deps.now() + this.pause(this.chorePauses, e);
            this.wake();
            return;
          } else console.warn(`[outbox] the Pond would not ${what}`, failureOf(e));
        }
        if (era !== this.era) return;
        this.chorePauses = 0;
        if (id === undefined) this.deletes = this.deletes.filter((c) => c !== conversation);
        else this.stops = this.stops.filter((s) => s !== id);
        void this.save();
      }
    } finally {
      this.choresBusy = false;
    }
  }

  /** Whether a reply is still coming in its conversation, which it waits for. */
  private behindReply(item: OutboxItem): boolean {
    const running = this.deps.runs.forSession(item.conversation);
    if (!running) return false;
    const reply = this.deps.runs.get(running.key)?.reply;
    if (item.answers && reply && waitingAsks(reply).size > 0) return false;
    if (!this.watched.has(running.key)) {
      this.watched.add(running.key);
      const { conversation } = item;
      void running.ended.then((end) => {
        this.watched.delete(running.key);
        if (end.outcome === 'lost') this.lostTrack(conversation, end.gone);
        this.kick();
      });
    }
    return true;
  }

  /** The connection to the reply they wait for went, so from here on their wait counts. */
  private lostTrack(conversation: string, gone: boolean): void {
    const behind = this.items.filter((i) => i.conversation === conversation && i.state === 'waiting');
    this.holdAll((i) => behind.includes(i));
    // Following it again at once would go round and round on a connection that keeps dropping.
    if (!gone && behind.length > 0) this.pauseItem(behind[0]);
  }

  private async run({ item, act }: Step): Promise<void> {
    this.busy.add(item.conversation);
    try {
      if (act === 'stop') await this.stopOne(item);
      else if (act === 'look') await this.lookFor(item);
      else await this.sendOne(item);
    } finally {
      this.busy.delete(item.conversation);
      this.kick();
    }
  }

  private async lookFor(item: OutboxItem): Promise<void> {
    const { era } = this;
    let send: ChatSend | null;
    try {
      send = await this.deps.api.findSend(item.id);
    } catch (e) {
      if (era === this.era) this.unanswerable(item, e);
      return;
    }
    if (era !== this.era || this.get(item.id)?.state !== 'waiting') return;
    if (send) {
      this.settle(item, send);
      return;
    }
    console.info('[outbox] the Pond never took a message; it is safe to send');
    // Nobody is waiting to hear the answer to these any more.
    if (!item.auto && item.approvedAt === undefined) this.refuse(item, { code: 'not_sent' });
    else this.change(item.id, { cleared: true, retryAt: undefined });
  }

  private async sendOne(item: OutboxItem): Promise<void> {
    const { era } = this;
    if (!(await this.deps.takesIds(item.pin))) {
      if (era !== this.era) return;
      // The Pond was rolled back, so nothing is sent to it by itself any more.
      console.warn('[outbox] this Pond no longer takes message ids; asking before sending');
      this.ask(item);
      return;
    }
    if (era !== this.era || this.get(item.id)?.state !== 'waiting') return;
    if (this.deps.runs.mayStillRun(item.conversation)) {
      const turn = await this.deps.runs.resume(item.conversation, this.waiting.get(item.id)?.title);
      if (era !== this.era || this.get(item.id)?.state !== 'waiting') return;
      if (turn) {
        console.info('[outbox] the Pond is still answering in that conversation; a message waits for it');
        return;
      }
      if (this.deps.runs.mayStillRun(item.conversation)) {
        this.holdAll((i) => i.id === item.id);
        this.pauseItem(item);
        return;
      }
    }
    // The person opened it to change it while the Pond was being asked.
    if (this.editing.has(item.id)) return;
    this.change(item.id, { state: 'sending', attempted: true, cleared: undefined, retryAt: undefined });
    // On the phone before it is on the wire: closed in between, the app asks before sending it again.
    await this.save();
    if (era !== this.era || this.get(item.id)?.state !== 'sending') return;
    // Never on the wire, so it is as it was before this attempt.
    const putBack = () => {
      console.info('[outbox] too much changed before a message left; starting over with it');
      this.change(item.id, { state: 'waiting', attempted: item.attempted, cleared: item.cleared });
      void this.save();
    };
    if (!this.mayStillGo(item)) {
      putBack();
      return;
    }
    const going = this.get(item.id) as OutboxItem;

    const extra = this.waiting.get(item.id);
    let taken!: () => void;
    const reached = new Promise<void>((resolve) => {
      taken = resolve;
    });
    const handle = this.deps.runs.start({
      body: streamBody(going.text, going.attachments, going.options, going.conversation, going.id),
      title: extra?.title,
      onText: extra?.onText,
      onTaken: (session) => {
        if (era === this.era) this.taken(going, session);
        taken();
      },
      // Asked again as it leaves: the phone's place, and a token, may be waited for until then.
      mayGo: () => era === this.era && this.get(item.id)?.state === 'sending' && this.mayStillGo(item),
    });
    console.info('[outbox] sending a message', { attachments: going.attachments.length });
    this.turnKeys.set(item.id, handle.key);
    this.turnListeners.forEach((listener) => listener({ item: going, handle }));
    const ended = handle.ended.then((end) => {
      this.turnKeys.delete(item.id);
      if (era !== this.era) return;
      if (end.error instanceof HeldBackError && this.get(item.id)?.state === 'sending') putBack();
      else this.ended(going, end);
    });
    // Once the Pond has it, what follows waits for the reply itself, which may be asking a question.
    await Promise.race([reached, ended]);
  }

  /** The Pond has it, so it is no longer this phone's to keep. */
  private taken(item: OutboxItem, session: string | null): void {
    console.info('[outbox] the Pond has a message');
    this.stale = false;
    this.confirm(item.conversation, session ?? item.conversation);
    this.letGo(item.id);
    void this.save();
  }

  /** The Pond has it. While its words are being changed it stays, so the change is not lost. */
  private letGo(id: string): void {
    if (this.editing.has(id)) {
      this.change(id, { state: 'ask', reason: { code: 'already_reached' }, reached: true });
      return;
    }
    this.items = this.items.filter((i) => i.id !== id);
    this.emit();
  }

  /** How the stream of an attempt ended. */
  private ended(item: OutboxItem, end: TurnEnd): void {
    if (end.answered !== undefined) {
      const session = end.sessionId ?? item.conversation;
      markAskAnswered(session, { batchId: end.answered, text: item.text });
      this.say({ item, session, how: 'answer', late: false, userMessageId: null });
    }
    if (end.taken) {
      this.settleReply(item.id, end.outcome === 'done' && end.answered === undefined ? end.reply.content : null);
      return;
    }
    // Called off, deleted or changed while it was on its way: `stopOne` finds out what became of it.
    if (this.get(item.id)?.state !== 'sending') return;
    const send = alreadySent(end.error);
    if (send) {
      this.settle(item, send, end.error);
      return;
    }
    this.settleReply(item.id, null);
    if (end.errorText) {
      this.refuse(item, { said: end.errorText });
    } else if (end.error instanceof ApiError && !passing(end.error)) {
      const { status, body } = end.error;
      const { code, reason } = (body ?? {}) as { code?: unknown; reason?: unknown };
      const why = {
        status,
        ...(typeof code === 'string' ? { code } : {}),
        ...(typeof reason === 'string' ? { reason } : {}),
      };
      if (status === 404) this.moveAway(item, why);
      else this.refuse(item, why);
    } else {
      console.warn('[outbox] a message did not go; it waits', failureOf(end.error));
      this.hold(item, end.error);
    }
  }

  /** The Pond said what became of a message. */
  private settle(item: OutboxItem, send: ChatSend, cause?: unknown): void {
    const session = send.session_id ?? item.conversation;
    if (send.state === 'starting' || (send.state === 'running' && !send.run_id)) {
      this.hold(item, cause);
      return;
    }
    console.info('[outbox] the Pond already had a message', { state: send.state });
    const late = item.edit !== undefined || item.deleted === true;
    if (send.state === 'removed') {
      this.settleReply(item.id, null);
      // Its wait goes on from when the new words were saved, which may be long ago.
      if (item.edit !== undefined) this.replace(item, item.edit, { writtenAt: saidAt(item), ...(item.unsure ? { unsure: true } : {}) });
      else this.drop(item.id);
      void this.save();
      return;
    }
    const title = this.waiting.get(item.id)?.title;
    this.confirm(item.conversation, session);
    // Its first words ran, so the changed ones are a second message, and only the person can want that.
    if (item.edit !== undefined) this.replace(item, item.edit, { state: 'ask', reason: { code: 'already_reached' }, conversation: session, newChat: false });
    else if (late) {
      this.items = this.items.filter((i) => i.id !== item.id);
      this.emit();
    } else this.letGo(item.id);
    void this.save();

    const settled = { item, session, late, userMessageId: send.user_message_id };
    if (send.state === 'question_answered') {
      markAskAnswered(session, { batchId: send.batch_id, text: item.text });
      this.settleReply(item.id, null);
      this.say({ ...settled, how: 'answer' });
      return;
    }
    const how = send.state === 'running' ? 'running' : send.state === 'unanswered' ? 'unanswered' : 'over';
    if (!send.run_id) {
      this.settleReply(item.id, null);
      this.say({ ...settled, how });
      return;
    }
    const running = how === 'running';
    const turn =
      (running && this.deps.runs.forSession(session)) ||
      this.deps.runs.followRun(session, send.run_id, send.epoch ?? undefined, { title, replay: !running });
    const { era } = this;
    void turn.ended.then((end) => {
      this.settleReply(item.id, end.outcome === 'done' ? end.reply.content : null);
      // Read again once its cards are kept, so the saved conversation is drawn with them.
      if (!running && era === this.era) this.say({ ...settled, how });
    });
    if (running) this.say({ ...settled, how });
  }

  private async stopOne(item: OutboxItem): Promise<void> {
    const { era } = this;
    let send: ChatSend;
    try {
      send = await this.deps.api.stopSend(item.id);
    } catch (e) {
      if (era === this.era) this.unanswerable(item, e);
      return;
    }
    const current = this.get(item.id);
    if (era !== this.era || !current) return;
    // Stopping is cooperative: until the turn has let go, the answer is to ask again.
    if (send.state === 'running' || send.state === 'starting') this.pauseItem(current);
    else this.settle(current, send);
  }

  /** A look or a stop that got no answer. */
  private unanswerable(item: OutboxItem, e: unknown): void {
    if (knowsNoIds(e)) {
      console.warn('[outbox] this Pond cannot say what became of a message', failureOf(e));
      this.change(item.id, { state: 'unconfirmed', text: item.edit ?? item.text, edit: undefined, deleted: undefined });
      void this.save();
      return;
    }
    console.warn('[outbox] could not ask the Pond about a message; trying again later', failureOf(e));
    this.pauseItem(item, e);
  }

  // The list

  private callOff(id: string, how: Pick<OutboxItem, 'edit' | 'deleted'>): void {
    const item = this.get(id);
    if (!item) return;
    // New words are the person's say to send them, until something makes that unsure again.
    const approved = how.edit === undefined ? {} : { approvedAt: this.deps.now() };
    this.change(id, { ...how, ...approved, state: 'stopping', unsure: undefined, tries: undefined, retryAt: undefined });
    const key = this.turnKeys.get(id);
    if (key) void this.deps.runs.stop(key);
    void this.save();
    this.kick();
  }

  /** Back to waiting, to be looked for before it is sent again. */
  private hold(item: OutboxItem, cause?: unknown): void {
    this.change(item.id, {
      state: 'waiting',
      heldAt: this.heldSince(this.get(item.id) ?? item),
      // The person's word covers one attempt at a message that is never sent by itself.
      ...(item.auto ? {} : { approvedAt: undefined }),
    });
    this.pauseItem(item, cause);
    void this.save();
  }

  private refuse(item: OutboxItem, reason: OutboxReason): void {
    console.warn('[outbox] a message was not sent', { status: reason.status, code: reason.code });
    this.change(item.id, { state: 'refused', reason, approvedAt: undefined });
    void this.save();
  }

  /**
   * The conversation is not this phone's to write in. What waits there goes to a new one, each only if
   * the person sends it: without what came before, it may not mean what it did.
   */
  private moveAway(item: OutboxItem, why: OutboxReason): void {
    const session = this.deps.newId();
    const behind = this.items.filter(
      (i) => i.id !== item.id && i.conversation === item.conversation && (i.state === 'waiting' || i.state === 'ask'),
    );
    this.change((i) => i.conversation === item.conversation, { conversation: session, newChat: true });
    this.say({ item, session, how: 'moved', late: false, userMessageId: null });
    [item, ...behind].forEach((i) => this.refuse(i, why));
  }

  /** The Pond has the conversation, under the id it chose. */
  private confirm(conversation: string, session: string): void {
    this.change((i) => i.conversation === conversation, { conversation: session, newChat: false });
    this.deps.confirmed(conversation, session);
  }

  /** The same place in the line, other words, a new id. */
  private replace(item: OutboxItem, text: string, more: Partial<OutboxItem>): void {
    const { edit: _edit, deleted: _deleted, heldAt: _heldAt, reason: _reason, unsure: _unsure, reached: _reached, cleared: _cleared, tries: _tries, retryAt: _retryAt, ...rest } = item;
    const fresh: OutboxItem = {
      ...rest,
      id: this.deps.newId(),
      text,
      writtenAt: this.deps.now(),
      attempted: false,
      state: 'waiting',
      ...more,
    };
    this.settleReply(item.id, null);
    this.items = this.items.map((i) => (i.id === item.id ? fresh : i));
    this.emit();
  }

  private drop(id: string): void {
    this.settleReply(id, null);
    this.items = this.items.filter((i) => i.id !== id);
    this.emit();
    void this.save();
    this.kick();
  }

  private change(which: string | ((item: OutboxItem) => boolean), fields: Partial<OutboxItem>): void {
    const matches = typeof which === 'string' ? (i: OutboxItem) => i.id === which : which;
    const changing = this.items.filter(matches);
    if (changing.length === 0) return;
    this.items = this.items.map((i) => (matches(i) ? { ...i, ...fields } : i));
    // One the Pond took while its words were being changed is still being answered.
    if (fields.state && AT_REST.includes(fields.state) && !fields.reached) changing.forEach((i) => this.settleReply(i.id, null));
    this.emit();
  }

  private pauseItem(item: OutboxItem, cause?: unknown): void {
    const tries = (this.get(item.id)?.tries ?? 0) + 1;
    this.change(item.id, { tries, retryAt: this.deps.now() + this.pause(tries, cause) });
  }

  /** How long to wait before try number `tries`, never less than the Pond asked for. */
  private pause(tries: number, cause?: unknown): number {
    const most = Math.min(LAST_PAUSE_MS, FIRST_PAUSE_MS * 2 ** (tries - 1));
    const wait = Math.max(FIRST_PAUSE_MS, most / 2 + (this.deps.random() * most) / 2);
    const asked = cause instanceof ApiError ? (cause.retryAfterSecs ?? 0) * 1000 : 0;
    return Math.max(wait, asked);
  }

  /** Come back when the next wait is over: a pause, the ten minutes a message may wait, or the next look at the clock. */
  private wake(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const now = this.deps.now();
    const times = lines(this.items).flatMap(([item]) => {
      if (item.state === 'sending' || item.state === 'ask') return [];
      const limit = item.attempted ? [] : [saidAt(item) + MAX_WAIT_MS];
      return [...(this.up && item.retryAt !== undefined ? [item.retryAt] : []), ...limit];
    });
    if (lines(this.items).some(([item]) => item.state !== 'ask')) times.push(now + TICK_MS);
    if (this.up && this.stops.length + this.deletes.length > 0) times.push(this.choresAt);
    if (this.up && !this.checked && this.items.length > 0) times.push(this.checkAt);
    const due = times.filter((at) => at > now);
    if (due.length === 0) return;
    this.timer = setTimeout(() => this.kick(), Math.min(...due) - now);
  }

  private settleReply(id: string, reply: string | null): void {
    const waiting = this.waiting.get(id);
    this.waiting.delete(id);
    waiting?.settle(reply);
  }

  private say(settled: OutboxSettled): void {
    this.settledListeners.forEach((listener) => listener(settled));
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }

  // The record

  private clear(): void {
    this.era += 1;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const id of [...this.waiting.keys()]) this.settleReply(id, null);
    this.items = [];
    this.stops = [];
    this.deletes = [];
    this.member = undefined;
    this.checked = false;
    this.checkPauses = 0;
    this.checkAt = 0;
    this.choresAt = 0;
    this.stale = false;
    this.busy.clear();
    this.editing.clear();
    this.beforePairing.clear();
    this.emit();
  }

  /** One write at a time, in the order they were asked for. */
  private write(what: string, work: () => Promise<void>): Promise<void> {
    this.disk = this.disk.then(async () => {
      try {
        await work();
      } catch (e) {
        console.warn(`[outbox] could not ${what}`, e instanceof Error ? e.name : 'unknown');
      }
    });
    return this.disk;
  }

  /** Queued behind any write in progress, so what is left is nothing. */
  private erase(): Promise<void> {
    return this.write('erase waiting messages', this.deps.store.remove);
  }

  private save(): Promise<void> {
    const { era } = this;
    return this.write('keep waiting messages', async () => {
      if (era !== this.era || !this.pin) return;
      const written = (i: OutboxItem) => i.auto && i.attachments.length === 0;
      const items = this.items
        .filter((i) => written(i) && !i.reached)
        .map(({ cleared: _cleared, tries: _tries, retryAt: _retryAt, ...kept }) => kept);
      // A picture or a spoken message is not written down, but that it is to be stopped is.
      const stops = [...this.stops, ...this.items.filter((i) => i.state === 'stopping' && !written(i)).map((i) => i.id)];
      if (items.length + stops.length + this.deletes.length === 0) await this.deps.store.remove();
      else await this.deps.store.write({ v: RECORD_VERSION, pin: this.pin, items, stops, deletes: this.deletes });
    });
  }
}

/** The one the app uses. Tests build their own with fakes. */
export const chatOutbox = new ChatOutbox({
  api,
  runs: chatRuns,
  takesIds: async (pin) => (await capabilitiesFor(pin))?.includes(TAKES_IDS) ?? false,
  otherMember: (dropped) => {
    // What is held for an older Pond, the conversations read and the drafts were the earlier member's too.
    if (dropped + forgetAllThreads() > 0) showSnackbar({ message: i18n.t('chat.outbox.removedEarlier') });
  },
  confirmed: confirmThread,
  store: {
    read: () => Storage.getJSON<Saved>('chatOutbox'),
    write: (saved) => Storage.setJSON('chatOutbox', saved),
    remove: () => Storage.remove('chatOutbox'),
  },
  owner: {
    read: () => Storage.getJSON<Owner>('chatMember'),
    write: (owner) => Storage.setJSON('chatMember', owner),
    remove: () => Storage.remove('chatMember'),
  },
  newId: randomUuid,
  now: () => Date.now(),
  random: Math.random,
});
