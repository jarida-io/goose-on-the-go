/**
 * The conversations this phone has open, held in memory while the app runs.
 *
 * The conversation screen is pushed over the wall and popped off it again, so
 * every visit used to start from nothing: the thread was read back from the
 * Pond and the screen was empty until it landed, and the composer's draft was
 * gone.
 *
 * So each conversation's thread lives here rather than in the screen, and the
 * screen shows whichever one it has open:
 *
 * - **Its messages**, shown the moment a conversation reopens while the Pond is
 *   asked again behind them.
 * - **The turn in flight**, if any. Its stream is held in `chat-runs.ts`, and
 *   it keeps writing into its own thread whoever is looking at it, so a reply
 *   that carries on in the background is still on screen, as far as it has
 *   got, when its conversation comes back into view.
 *
 * Drafts are kept beside the threads, by conversation, with one slot for a
 * conversation not yet started (`NEW_DRAFT`).
 *
 * A new conversation an older Pond never confirmed has no id of the Pond's, so
 * it is kept under one of this phone's and listed on the wall (`looseThreads`):
 * nothing else leads back to the only copy of what was written in it.
 *
 * Memory only, on purpose: this is a cache of what the Pond holds, not a
 * second record of it, and a cold start reads the Pond again. It is bounded,
 * least recently opened first, and goes with the pairing.
 */

import type { Message } from '@/models/chat';

import type { SendOptions } from './chat-body';
import { chatRuns } from './chat-runs';
import type { Attachment } from './media';
import { countHolder, currentHolder } from './said';

/** Threads kept. Past this, the ones opened least recently go first. */
export const MAX_THREADS = 20;

/** The draft slot for a conversation that has no id yet. */
export const NEW_DRAFT = '';

/** A turn streaming into this thread now. */
export interface ThreadTurn {
  /** The turn in `chat-runs.ts`, or a mock one that only this thread knows. */
  key: string;
  replyId: string;
  /** Settles when the turn has finished with this thread, however it ended. */
  done: Promise<void>;
}

/**
 * A message to a Pond that takes no message ids, which waited too long to be sent by itself or whose
 * turn ended with no sign the Pond has it.
 * This is the only copy, and it is sent again only by the person.
 */
export interface Unconfirmed {
  message: Message;
  /** `refused` when the Pond said no or it never left this phone, `unconfirmed` when nothing says either way. */
  state: 'refused' | 'unconfirmed';
  /** The refusal, or why this phone did not send it, in words. */
  why?: string;
  text: string;
  attachments: Attachment[];
  options: SendOptions;
}

export interface Thread {
  /** Who held the phone when it was made; see `isGone`. */
  holder: number;
  /** Null until the Pond has a new conversation. */
  session: string | null;
  /**
   * The id this phone gave a new conversation, until the Pond has it. There is no history to read
   * while this is set.
   */
  newId: string | null;
  messages: Message[];
  /** The Pond's title, or the one the linking screen passed. */
  title: string | null;
  turn: ThreadTurn | null;
  /** Turns already drawn here, by key, so one found twice is drawn once. */
  drawn: Set<string>;
  /** The read of its history in progress, which a turn is drawn after. */
  reading: Promise<unknown> | null;
  /** Kept through every re-read, until the person sends or dismisses them. */
  unconfirmed: Unconfirmed[];
  /** The saved message the Pond said nothing answered, if it said so. */
  unanswered: string | null;
  /** A turn whose connection was lost is being followed again, which is done once without progress. */
  chased: boolean;
  /** What Goose says it is doing right now, while a turn runs. */
  status: string | null;
  /** Counts turns started, so a read of history that a turn overtook can tell. */
  turns: number;
  /** Votes on their way to the Pond, by the saved answer: the last one tapped. */
  voting: Map<string, boolean | null>;
  /** Counts votes shown, so a read of history that one overtook can tell. */
  votes: number;
  /** Counts changes, for `useSyncExternalStore`. */
  version: number;
}

/** The conversation's id: the Pond's, or this phone's until the Pond has it. */
export function conversationOf(thread: Pick<Thread, 'session' | 'newId'>): string | null {
  return thread.session ?? thread.newId;
}

type Listener = () => void;

const threads = new Map<string, Thread>();
const drafts = new Map<string, string>();
const listeners = new Map<Thread, Set<Listener>>();
const looseListeners = new Set<Listener>();
const forgottenListeners = new Set<Listener>();

/** A conversation an older Pond never confirmed, by this phone's id for it, and what was written in it. */
export interface LooseThread {
  id: string;
  unconfirmed: readonly Unconfirmed[];
}
let loose: readonly LooseThread[] = [];

/**
 * The conversations that exist only here because an older Pond never confirmed their messages. The
 * same array until one changes. Incognito ones leave no trace on the wall.
 */
export const looseThreads = (): readonly LooseThread[] => loose;

export function watchLoose(listener: Listener): () => void {
  looseListeners.add(listener);
  return () => {
    looseListeners.delete(listener);
  };
}

/** Whether `id` is a conversation the Pond has never heard of, as far as this phone knows. */
export const isLoose = (id: string): boolean => loose.some((thread) => thread.id === id);

function recountLoose(): void {
  const next = [...threads.values()].flatMap<LooseThread>(({ session, newId, unconfirmed }) =>
    !session && newId && unconfirmed.some((u) => !u.options.incognito) ? [{ id: newId, unconfirmed }] : [],
  );
  if (next.length === loose.length && next.every((t, i) => t.id === loose[i].id && t.unconfirmed === loose[i].unconfirmed)) return;
  loose = next;
  looseListeners.forEach((listener) => listener());
}

/** A thread for a conversation not yet saved, or not yet read. */
export function newThread(session: string | null = null, title: string | null = null): Thread {
  return {
    holder: currentHolder(),
    session,
    newId: null,
    messages: [],
    title,
    turn: null,
    drawn: new Set(),
    reading: null,
    unconfirmed: [],
    unanswered: null,
    chased: false,
    status: null,
    turns: 0,
    voting: new Map(),
    votes: 0,
    version: 0,
  };
}

/** The thread kept for a conversation, marked as just opened. */
export function threadFor(session: string): Thread | undefined {
  const thread = threads.get(session);
  if (thread) {
    threads.delete(session);
    threads.set(session, thread);
  }
  return thread;
}

/**
 * Keep a thread under its conversation's id, once it has one. A thread whose
 * turn is still running is never the one evicted: it would go on writing into
 * a thread nobody could reopen. Nor is one holding a message the Pond may not
 * have, since this is the only copy. One that was forgotten is not taken back.
 */
export function keepThread(thread: Thread): void {
  const id = conversationOf(thread);
  if (!id || isGone(thread)) return;
  threads.delete(id);
  threads.set(id, thread);
  for (const [other, kept] of threads) {
    if (threads.size <= MAX_THREADS) break;
    if (kept !== thread && !kept.turn && kept.unconfirmed.length === 0) threads.delete(other);
  }
  recountLoose();
}

/** The Pond has the conversation, under the id it chose. */
export function adoptThread(thread: Thread, session: string): void {
  if (thread.session === session) return;
  if (thread.newId && thread.newId !== session) {
    moveDraft(thread.newId, session);
    forgetThreads([thread.newId]);
  }
  thread.session = session;
  thread.newId = null;
  keepThread(thread);
}

/**
 * The Pond said it has the conversation this phone called `conversation`. Told for every one, since
 * no screen may be showing it, and its history is read only once this is known.
 */
export function confirmThread(conversation: string, session: string): void {
  const thread = threads.get(conversation);
  if (!thread || thread.session === session) return;
  adoptThread(thread, session);
  changed(thread);
}

/** Tell whoever is showing `thread` that it changed. */
export function changed(thread: Thread): void {
  thread.version += 1;
  listeners.get(thread)?.forEach((listener) => listener());
  recountLoose();
}

/** Show `liked` as this member's vote on the saved answer `id`. */
export function showVote(thread: Thread, id: string, liked: boolean | null): void {
  thread.messages = thread.messages.map((m) => (m.vote?.id === id ? { ...m, vote: { id, liked } } : m));
  thread.votes += 1;
  changed(thread);
}

/** The member's votes were erased on the Pond, so none is shown in a conversation already read. */
export function clearVotes(): void {
  for (const thread of new Set([...threads.values(), ...listeners.keys()])) {
    thread.messages = thread.messages.map((m) => (m.vote?.liked != null ? { ...m, vote: { ...m.vote, liked: null } } : m));
    thread.votes += 1;
    changed(thread);
  }
}

/** Hear about changes to `thread`. Returns the way to stop. */
export function watchThread(thread: Thread, listener: Listener): () => void {
  let set = listeners.get(thread);
  if (!set) {
    set = new Set();
    listeners.set(thread, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(thread);
  };
}

/** The half-written message for a conversation, or `NEW_DRAFT`'s. */
export function draftFor(key: string): string {
  return drafts.get(key) ?? '';
}

export function setDraft(key: string, text: string): void {
  if (text) drafts.set(key, text);
  else drafts.delete(key);
}

/** A new conversation was named: what is being written in it moves with it. */
export function moveDraft(from: string, to: string): void {
  const text = drafts.get(from);
  drafts.delete(from);
  if (text) drafts.set(to, text);
}

/** Deleted conversations take their thread and draft with them. */
export function forgetThreads(sessions: string[]): void {
  for (const id of sessions) {
    threads.delete(id);
    drafts.delete(id);
  }
  recountLoose();
}

/**
 * Messages this phone holds for a Pond that takes no ids, by id, until the Pond is heard to have
 * them. The conversation keeps them; this is only so that they can be counted when they go.
 */
const unheard = new Set<string>();

/** Hold `id` as not heard of yet. Returns the way to let go of it. */
export function holdUnheard(id: string): () => void {
  unheard.add(id);
  return () => {
    unheard.delete(id);
  };
}

/** Hear of everything here being forgotten, so that a screen showing some of it stops. */
export function onForgotten(listener: Listener): () => void {
  forgottenListeners.add(listener);
  return () => {
    forgottenListeners.delete(listener);
  };
}

/** Whether `thread` was forgotten: nothing in it is sent, kept or shown any more. */
export const isGone = (thread: Pick<Thread, 'holder'>): boolean => thread.holder !== currentHolder();

/**
 * Everything here is somebody else's from now on: signing out, another Pond, or the phone being
 * another member's. Returns how many messages went that no Pond is known to have.
 */
export function forgetAllThreads(): number {
  const held = new Set([...threads.values(), ...listeners.keys()]);
  const gone = [...held].reduce((count, thread) => count + (isGone(thread) ? 0 : thread.unconfirmed.length), unheard.size);
  countHolder();
  chatRuns.dropAll();
  threads.clear();
  drafts.clear();
  unheard.clear();
  recountLoose();
  forgottenListeners.forEach((listener) => listener());
  return gone;
}
