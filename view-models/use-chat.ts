/**
 * The conversation with Goose.
 *
 * Follows the view-model contract in docs/ARCHITECTURE.md: the screen renders
 * `data` and calls `actions`, and never touches the network itself.
 *
 * Two sources feed `messages`. Opening an existing conversation reads it back
 * from the Pond, which is the only way history survives the app being closed;
 * sending appends locally first so the message appears under the thumb that
 * sent it, then builds the reply as it streams. The Pond persists both, so a
 * reload agrees with what was on screen.
 *
 * Every turn streams (`POST /api/v1/chat/stream`). `/chat` answers whole and
 * drops pictures and voice mode on the floor, and a reader watching nothing
 * happen for a minute has no way to tell thinking from broken. On the stream
 * they see each tool Goose calls as it calls it, and the answer as it is
 * written.
 *
 * Turns are resumable. A phone locks, walks out of Wi-Fi range, backgrounds
 * the app; a turn tied to the connection would be cancelled by any of them and
 * its question deleted from the history. A resumable one keeps running on the
 * Pond, and `chat-runs.ts` holds its stream, so leaving the conversation leaves
 * the turn running and reopening it shows the reply where it has got to.
 *
 * One turn runs at a time, and what is sent meanwhile queues behind it rather
 * than being refused: the composer never has to wait for the model.
 *
 * A Pond that takes message ids gets every message through `chat-outbox.ts`,
 * which keeps it until the Pond has it and sends it again when that is safe.
 * An older Pond gets it once, through `turn-queue.ts`; whether it arrived may
 * then be unknown, and only the person sends it again. Either way a message
 * the Pond may not have says so on its own bubble, at the foot of the thread.
 *
 * A conversation's thread is not this hook's. It lives in `chat-threads.ts`,
 * and the hook shows whichever one is open, so a conversation left and reopened
 * comes back as it was while the Pond is read again behind it, and a turn
 * writes into its own thread whichever conversation is on screen by then.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import type { BubblePosition } from '@/components/ui/ink';

import type { Message, SendNote, ToolCall } from '@/models/chat';
import { isAskTool } from '@/models/questions';
import { derivedTitle } from '@/models/chat-title';
import { readNote, withOfferState } from '@/models/message-note';
import { VOICE_MARKS } from '@/models/voice-mark';
import { toolWords, humanizeTool } from '@/constants/tools';
import { useServer, type MigrationScreen } from '@/providers/server-provider';
import { ApiError, HeldBackError, alreadySent, api } from '@/services/api-client';
import { cardsFor, forgetCalls, type CardsByCall } from '@/services/card-cache';
import { streamBody, type SendOptions } from '@/services/chat-body';
import { chatOutbox, TAKES_IDS, type OutboxItem, type OutboxReason, type OutboxSettled } from '@/services/chat-outbox';
import { chatRuns, questionAnswered, type TurnHandle } from '@/services/chat-runs';
import { markAskAnswered } from '@/services/answered-asks';
import {
  adoptThread as adopt,
  changed,
  conversationOf,
  forgetThreads,
  holdUnheard,
  isGone,
  keepThread,
  newThread,
  onForgotten,
  showVote,
  threadFor,
  watchThread,
  type Thread,
  type Unconfirmed,
} from '@/services/chat-threads';
import type { Attachment } from '@/services/media';
import { capabilitiesFor } from '@/services/pond-capabilities';
import { saidNow, standing, type Said } from '@/services/said';
import { randomUuid } from '@/services/secure-random';
import { showSnackbar } from '@/services/snackbar';
import type { ChatFrame, SessionMessage } from '@/services/types';
import { describeApiError, describeRoleRefusal, logFailure, refusalReason } from '@/view-models/describe-error';
import { createTurnQueue } from '@/view-models/turn-queue';
import { MOCK_RESEARCH_REPLY, MOCK_TASK_REPLY } from '@/models/long-tasks-mock';
import { mockTaskStart } from '@/view-models/use-long-task';
import { researchRefusal } from '@/view-models/use-deep-research';
import { useCapabilityOf } from '@/view-models/use-pond-capability';

/** How much of a long conversation is worth reading back on open. */
const HISTORY_LIMIT = 100;
/** When a voice note's words are read after its answer: at once, and once more if that read fails. */
const HEARD_READS_MS = [0, 3_000];
/** How far back the note can be: its turn saves a row for each tool result after it. */
const HEARD_AMONG_LAST = 40;

/**
 * Whether a failure is the request being given up on rather than refused.
 *
 * React Native's abort surfaces as a plain Error whose text names the native
 * frame that threw — `FetchRequestCanceledException … NativeResponse.swift` —
 * so `name === 'AbortError'` alone does not catch it.
 */
function isAbort(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  if (e.name === 'AbortError') return true;
  return /cancel|abort/i.test(e.message);
}

/**
 * What the reader is told about a turn that failed. Never the failure's own text: an ApiError's
 * message is the route and status (`POST /api/v1/agent/chat/stream → 500`) and a dropped
 * connection's is the platform's ("Network request failed"), and both used to land on screen.
 * They go to the log instead.
 */
export function describeTurnError(e: unknown, t: TFunction): string {
  logFailure('chat', 'turn failed', e);
  return turnErrorWords(e, t);
}

function turnErrorWords(e: unknown, t: TFunction): string {
  if (e instanceof HeldBackError) return t('chat.outbox.heldBack');
  const research = researchRefusal(e);
  if (research === 'off') return t('chat.research.refusedOff');
  if (research === 'unidentified') return t('chat.research.unidentified');
  if (e instanceof ApiError) {
    const code = (e.body as { code?: unknown } | null)?.code;
    if (code === 'audio_unsupported') return t('chat.voiceNote.modelCannotHear');
    if (code === 'audio_not_ready') return t('chat.voiceNote.addOnNotReady');
    if (code === 'audio_invalid') return t('chat.voiceNote.unreadable');
    if (code === 'voice_note_no_words') return t('chat.voiceNote.noWords');
    if (code === 'voice_note_untranscribed') return t('chat.voiceNote.untranscribed');
    if (code === 'audio_too_long') return t('chat.composer.audioTooLong');
    if (code === 'audio_too_large') return t('chat.composer.audioTooLargeForPond');
    if (code === 'document_invalid') return t('chat.composer.pdfInvalid');
    if (code === 'document_no_text') return t('chat.composer.pdfNoText');
    if (code === 'document_too_large') return t('chat.composer.pdfTooLargeForPond');
    if (e.status === 503) return t('chat.busy');
    if (e.status === 413) return t('chat.composer.tooLarge');
    if (e.status === 415) return t('chat.composer.unsupported');
    return describeApiError(e) ?? t('chat.failed');
  }
  if (isAbort(e)) return t('chat.timedOut');
  return t('chat.failed');
}

/** The Pond's answer for a conversation that is gone, or that this phone may not read. */
function isMissing(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

/** Statuses a tunnel or proxy gives for a request the Pond may still have taken. */
const NO_VERDICT = [408, 502, 504];

/** Whether the Pond itself turned a message away, or it never left: the only failures after which it is safe to send again. */
function wasRefused(e: unknown): boolean {
  return e instanceof HeldBackError || (e instanceof ApiError && !NO_VERDICT.includes(e.status));
}

/** Why a vote was not kept, in words. */
function voteErrorWords(e: unknown, t: TFunction): string {
  if (refusalReason(e) === 'not_linked') return t('chat.reply.voteNotLinked');
  if (!(e instanceof ApiError)) return t('chat.reply.voteOffline');
  if (e.status === 403) return describeRoleRefusal(e) ?? t('chat.reply.voteNotAllowed');
  if (e.status === 404) return t('chat.reply.voteGone');
  return t('chat.reply.voteFailed');
}

/** A tool row's `content` parsed as the JSON blob it stores, or null for an older, bare row. */
function readRow(content: string): Record<string, unknown> | null {
  try {
    const blob: unknown = JSON.parse(content);
    return typeof blob === 'object' && blob !== null && !Array.isArray(blob) ? (blob as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** A tool row's `content` is a JSON blob around the result; this is the result. */
export function toolResultText(content: string): string {
  const blob = readRow(content);
  return typeof blob?.content === 'string' ? blob.content : content;
}

/**
 * The stub a tool row holds in place of a result the Pond does not keep, or
 * null for a row holding its whole result. The marker sits inside the stored
 * JSON, and the Pond's contract also allows it on the message itself.
 */
export function keptStubOf(m: SessionMessage): string | null {
  if (m.role !== 'tool') return null;
  const blob = readRow(m.content);
  if (blob?.transient !== true && m.transient !== true) return null;
  const stub = (typeof blob?.content === 'string' ? blob.content : m.content).trim();
  return stub || null;
}

/**
 * A stored message as the screen draws it.
 *
 * `tool` rows are dropped: they are the transcript of Goose calling something,
 * addressed to the model rather than to the reader. Their results reach the
 * screen through `fromHistory`, folded into the call that asked for them.
 */
/** What the Pond saves on a user row in place of a PDF, with its name. */
const DOCUMENT_MARK = /^\[Document: (.+)\]$/;
/** And for an audio file, with its name. */
const AUDIO_FILE_MARK = /^\[Audio: (.+)\]$/;

export function toMessage(m: SessionMessage): Message | null {
  if (m.role === 'tool') return null;
  const message: Message = {
    id: m.id,
    role: m.role,
    content: m.content,
    timestamp: Date.parse(m.created_at) || Date.now(),
  };
  // The Pond keeps marks where a recording or a PDF was, not the file: a recording reads back as a
  // note with nothing to play, and a PDF as its name, as it was shown when it was sent.
  if (m.role === 'user') {
    const lines = m.content.split('\n');
    const audioFile = lines.map((line) => AUDIO_FILE_MARK.exec(line)?.[1]).find(Boolean);
    if (lines.some((line) => DOCUMENT_MARK.test(line))) message.withFile = true;
    if (audioFile) message.voice = { uri: '', durationMs: 0, name: audioFile };
    else if (lines.some((line) => VOICE_MARKS.includes(line))) message.voice = { uri: '', durationMs: 0 };
    message.content = lines
      .filter((line) => !VOICE_MARKS.includes(line) && !AUDIO_FILE_MARK.test(line))
      .map((line) => DOCUMENT_MARK.exec(line)?.[1] ?? line)
      .join('\n');
  }
  if (m.images?.length) {
    message.images = m.images.map((image) => ({
      id: image.id,
      uri: image.url,
      local: false,
      mimeType: image.mime_type,
    }));
  }
  if (m.thinking?.length) message.thinking = m.thinking;
  const note = readNote(m.note);
  if (note) message.note = note;
  // A Pond older than votes leaves the key out, and there is then nothing to vote with. It takes
  // no vote on a reply cut short.
  if (m.role === 'assistant' && m.liked !== undefined && !note?.interrupted) message.vote = { id: m.id, liked: m.liked };
  return message;
}

/**
 * Whether a saved conversation ends in a question nothing has answered: the Pond
 * saves the question before its turn starts and the answer only once it has finished.
 */
export function endsUnanswered(rows: SessionMessage[]): boolean {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (rows[i].role === 'user') return true;
    if (rows[i].role === 'assistant') return false;
  }
  return false;
}

/**
 * A saved conversation, as a reader would recount it.
 *
 * The Pond stores a turn as `user`, then a `tool` row per result, then one
 * `assistant` row holding the whole answer and every call it made. The results
 * come first and the calls after, so they are gathered in one pass and matched
 * to their calls in the next. An assistant row with no words and no calls said
 * nothing, and is left out.
 *
 * The Pond saves no cards, so `cards` is what this phone kept of them, by call.
 * A result the Pond kept only as a stub comes back as that stub, with no card.
 */
export function fromHistory(rows: SessionMessage[], cards: CardsByCall = {}): Message[] {
  const results = new Map<string, string>();
  const stubs = new Map<string, string>();
  for (const row of rows) {
    if (row.role !== 'tool' || !row.tool_call_id) continue;
    const stub = keptStubOf(row);
    if (stub) stubs.set(row.tool_call_id, stub);
    else results.set(row.tool_call_id, toolResultText(row.content));
  }

  const out: Message[] = [];
  for (const row of rows) {
    // System rows are the Pond talking to the model.
    if ((row.role as string) === 'system') continue;
    const message = toMessage(row);
    if (!message) continue;
    if (row.role === 'assistant' && row.tool_calls?.length) {
      message.tools = row.tool_calls.map<ToolCall>((call) => {
        const tool: ToolCall = {
          id: call.id,
          name: call.name,
          args: call.arguments,
          status: 'ok',
          result: results.get(call.id),
        };
        const stub = stubs.get(call.id);
        if (stub) {
          tool.kept = stub;
          return tool;
        }
        const card = cards[call.id];
        if (card) tool.card = card;
        return tool;
      });
    }
    if (row.role === 'assistant' && !message.content.trim() && !message.tools?.length && !message.note) continue;
    out.push(message);
  }
  return out;
}

/**
 * Where each message sits in its run of same-speaker turns.
 *
 * Ink draws a bubble's tail from this, so four consecutive turns from one
 * speaker read as a single block rather than four identical shapes. It lives
 * here rather than in the screen because it shapes data, and because a screen
 * that imports Ink cannot be unit-tested without a native transform.
 */
export function positionsFor(messages: Message[]): BubblePosition[] {
  return messages.map((m, i) => {
    const samePrev = i > 0 && messages[i - 1].role === m.role;
    const sameNext = i < messages.length - 1 && messages[i + 1].role === m.role;
    if (samePrev && sameNext) return 'middle';
    if (samePrev) return 'last';
    if (sameNext) return 'first';
    return 'only';
  });
}

/** `read` with the votes `shown` has, for a read that began before the newest of them reached the Pond. */
function withVotesOf(shown: Message[], read: Message[]): Message[] {
  const votes = new Map(shown.flatMap(({ vote }) => (vote ? [[vote.id, vote] as const] : [])));
  return read.map((m) => (m.vote ? { ...m, vote: votes.get(m.vote.id) ?? m.vote } : m));
}

/**
 * The title a conversation on screen would be given, from its first question.
 * Null when the thread may not begin at the beginning — a long one is read back
 * from its most recent end — or nothing has been asked in words yet.
 */
export function titleFromThread(messages: Message[]): string | null {
  if (messages.length >= HISTORY_LIMIT) return null;
  const first = messages.find((m) => m.role === 'user' && m.content.trim());
  return first ? derivedTitle(first.content) || null : null;
}

/**
 * What Goose is doing, in words: under the thinking quips before the answer,
 * and beside the spinner under it after. `review_status` is the Pond reviewing
 * an answer it has already sent, when review mode is on — still the turn, and
 * anything queued behind it waits for it.
 */
export function statusFor(frame: ChatFrame, t: TFunction): string | null {
  if ((frame.type === 'status' || frame.type === 'review_status') && frame.content) return frame.content;
  if (frame.type === 'tool_call' && frame.tool) {
    const words = toolWords(frame.tool);
    if (words?.doing) return t(words.doing);
    return t('chat.tools.using', { tool: words ? t(words.label) : humanizeTool(frame.tool) });
  }
  return null;
}

export { derivedTitle, streamBody, type SendOptions };

export interface UseChat {
  data: {
    messages: Message[];
    /**
     * What this phone has written and the Pond does not have yet, as far as is known, in the order it
     * will go. Each says where it has got to in its `send` note.
     */
    queued: Message[];
    sessionId: string | null;
    /** The conversation's id before the Pond has it too; null until something is sent in a new one. */
    conversation: string | null;
    /** The saved message nothing answered, if that is how the conversation ends. */
    unfinishedId: string | null;
    /** The same message when the person may ask it again: its words alone say all that was sent. */
    askAgainId: string | null;
    /**
     * What the conversation is called: the Pond's title, or until it has one
     * the title it will give it. Null for a conversation nothing has been
     * asked in yet.
     */
    title: string | null;
    /** A turn is in flight. */
    streaming: boolean;
    /** What Goose says it is doing right now, when it has said. */
    status: string | null;
    /** Changes each turn, so a quip is chosen once per turn rather than per render. */
    turnSeed: number;
  };
  loading: boolean;
  error: string | null;
  actions: {
    /**
     * Send now, or once the turns ahead of it have settled. Resolves with the
     * whole reply, or null when nothing was sent, it failed, or it was taken
     * back while it waited.
     */
    send: (text: string, attachments?: Attachment[], options?: SendOptions) => Promise<string | null>;
    /** Whether another message can be held. When not, says so in `error`. */
    hasRoom: () => boolean;
    /** Delete a message that has not gone, or let go of one nobody can account for. */
    unqueue: (id: string) => void;
    /** Send one that asks, was refused, or was never confirmed. */
    resend: (id: string) => void;
    /** Send one with other words. False when it is gone, so the words are still the caller's to keep. */
    change: (id: string, text: string) => boolean;
    /** The person is changing one, so it does not go meanwhile. Returns the way to let it go. */
    beginChange: (id: string) => () => void;
    /** Ask a saved message nothing answered again, as a new one. */
    askAgain: (id: string) => void;
    /** Stop the turn in flight and drop what is queued behind it. What already arrived stays. */
    stop: () => void;
    /** Start afresh. A turn still running carries on where it was asked, unwatched. */
    newConversation: () => void;
    /**
     * The conversation is on screen until the returned release is called, so a
     * turn that ends meanwhile is not announced to the person reading it.
     */
    watch: () => () => void;
    /**
     * Read an existing conversation back from the Pond. `title` is what the
     * screen that linked here already calls it, shown until the Pond says
     * otherwise.
     */
    open: (sessionId: string, title?: string) => void;
    /**
     * Answer what a message offers. Taking it sends the offer's prompt as the person's own turn
     * in this conversation; passing it over only records that.
     */
    answerOffer: (messageId: string, take: boolean) => Promise<void>;
    /** Mark an answer good or bad; the mark it already has takes it back. One the Pond does not keep reverts and says why. */
    vote: (messageId: string, liked: boolean) => Promise<void>;
    /** Give the conversation on screen a name. Resolves to why it was refused, or null once it is named. */
    rename: (title: string) => Promise<string | null>;
    /** Ask Goose to name the conversation on screen. Resolves as `rename` does. */
    nameForMe: () => Promise<string | null>;
    dismissError: () => void;
  };
}

/**
 * A turn as the queue holds it: a question to ask, or a turn already running
 * that opening the conversation found — asked before the app was last closed.
 * Either belongs to the thread it was made in, whichever conversation is on
 * screen by the time it runs, and the second goes through the queue too, so
 * what is sent meanwhile waits behind it.
 */
type Job =
  | {
      kind: 'ask';
      thread: Thread;
      question: Message;
      text: string;
      attachments: Attachment[];
      options: SendOptions;
      said: Said;
      /** Lets go of its place among what no Pond is known to have. */
      heard: () => void;
    }
  | {
      kind: 'follow';
      thread: Thread;
      handle: TurnHandle;
      question?: Message;
      plain?: Pick<Unconfirmed, 'text' | 'attachments' | 'options'>;
    };

const pendingReply = (id: string): Message => ({
  id,
  role: 'assistant',
  content: '',
  timestamp: Date.now(),
  pending: true,
});

/**
 * The question a turn asks, drawn once, when it is sent. A queued one shows as
 * it will be asked, pictures and all, so the picture is never re-bound to a
 * later question.
 */
function questionFor(id: string, text: string, attachments: Attachment[]): Message {
  const images = attachments.filter((a) => a.kind === 'image' && a.base64);
  const files = attachments.filter((a) => a.kind === 'text' || a.kind === 'document');
  // A spoken turn reads as its words; only a voice note shows as a note.
  const note = attachments.find((a) => a.kind === 'audio' && !a.heardAs);
  return {
    id,
    role: 'user',
    content: [text, ...files.map((f) => f.name)].filter(Boolean).join('\n'),
    timestamp: Date.now(),
    ...(note
      ? { voice: { uri: note.uri, durationMs: note.durationMs ?? 0, ...(note.durationMs ? {} : { name: note.name }) } }
      : {}),
    images: images.map((a) => ({
      id: a.id,
      uri: a.uri,
      local: true,
      mimeType: a.mimeType,
      width: a.width,
      height: a.height,
    })),
  };
}

/** An outbox message as its bubble, under the message's own id so it keeps its place when it goes. */
const questionOf = (item: OutboxItem): Message => questionFor(item.id, item.text, item.attachments);

/** Why a message was not sent, or asks first, in words. */
function reasonWords({ status, code, reason, said }: OutboxReason, t: TFunction): string {
  if (said) return said;
  if (code === 'not_sent') return t('chat.outbox.notSentByItself');
  if (code === 'held_back') return t('chat.outbox.heldBack');
  if (code === 'already_reached') return t('chat.outbox.alreadyReached');
  if (code === 'expired') return t('chat.outbox.expired');
  if (status === 404) return t('chat.outbox.notYours');
  return turnErrorWords(new ApiError('refused', status ?? 0, null, null, { code, reason }), t);
}

/** What an outbox message's bubble says of it. */
function outboxNote(item: OutboxItem, t: TFunction): SendNote {
  const { state } = item;
  const mayAct = state === 'waiting' || state === 'ask' || state === 'refused';
  return {
    // One with nothing holding it up is only behind the reply before it.
    state: state === 'waiting' && item.heldAt === undefined ? 'queued' : state,
    ...(item.reason ? { why: reasonWords(item.reason, t) } : {}),
    canSend: state === 'unconfirmed' || ((state === 'ask' || state === 'refused') && item.reason?.code !== 'expired'),
    ...(mayAct && item.text ? { edit: item.text } : {}),
    ...(mayAct && item.attachments.length > 0 ? { keepOpen: true } : {}),
  };
}

/** The `ask` call the turn running in a thread is waiting on, if it is waiting on one. */
export function waitingAsk(th: Pick<Thread, 'turn' | 'messages'>): ToolCall | null {
  const replyId = th.turn?.replyId;
  const reply = replyId ? th.messages.find((m) => m.id === replyId) : undefined;
  return reply?.tools?.find((t) => t.status === 'running' && isAskTool(t.name)) ?? null;
}

/**
 * What a conversation needs to know about the connection: whether the saved pairing has been read
 * back, and whether chat talks to the Pond or to its mock.
 */
export interface ChatConnection {
  hydrated: boolean;
  isScreenReal: (screen: MigrationScreen) => boolean;
  /** The paired Pond, whose capabilities say whether it takes message ids. */
  pairedPin?: string | null;
  /** This tree reached the Pond by itself, so what the app's screen last heard of the connection does not count. */
  ownConnection?: boolean;
  /** Nothing said here is written to the phone, or sent again by itself. */
  incognito?: boolean;
}

export function useChat(incognito = false): UseChat {
  return useChatOn({ ...useServer(), incognito });
}

/**
 * A conversation over a connection handed in, for a React tree with no ServerProvider: the
 * assist overlay (`components/assist/`), which restores the pairing itself.
 */
export function useChatOn({ hydrated, isScreenReal, pairedPin = null, ownConnection = false, incognito = false }: ChatConnection): UseChat {
  const { t } = useTranslation();

  // The conversation on screen. Its thread lives in `chat-threads.ts`, not
  // here, so leaving the screen does not take the thread with it.
  const [thread, setThread] = useState<Thread>(() => newThread());
  const viewRef = useRef(thread);
  const subscribe = useCallback((listener: () => void) => watchThread(thread, listener), [thread]);
  useSyncExternalStore(subscribe, () => thread.version);

  const [queued, setQueued] = useState<Message[]>([]);
  const [turnSeed, setTurnSeed] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [watched, setWatched] = useState(false);

  const localId = useRef(0);
  const nextLocalId = () => `local-${Date.now().toString(36)}-${++localId.current}`;

  // Read fresh at delivery time rather than at send time, so a reply always
  // reflects whatever the toggle is when it actually lands.
  const isScreenRealRef = useRef(isScreenReal);
  useEffect(() => {
    isScreenRealRef.current = isScreenReal;
  }, [isScreenReal]);

  /** The thread a turn run from here is streaming into, if any. */
  const activeRef = useRef<Thread | null>(null);
  const mountedRef = useRef(true);

  const show = useCallback((next: Thread) => {
    viewRef.current = next;
    setThread(next);
  }, []);

  /** Whatever is said about a thread is said only while it is the one on screen. */
  const sayFor = useCallback((th: Thread, message: string | null) => {
    if (viewRef.current === th) setError(message);
  }, []);

  // Handed `runJob` below, and handed it again whenever it changes, so a
  // queued turn runs through the current one. Replaced with a new
  // conversation, so its first question does not wait for the last one's answer.
  const makeQueue = useCallback(
    () =>
      createTurnQueue<Job>((waiting) =>
        setQueued(waiting.flatMap((w) => (w.kind === 'ask' ? [w.question] : []))),
      ),
    [],
  );
  const [queue, setQueue] = useState(makeQueue);

  // Leaving the screen lets the turn go rather than stopping it: it carries on
  // in `chatRuns`, still writing into its thread, and the wall and the
  // reopened conversation read it there. What is queued behind it is still
  // sent, in the background. Only voice mode stops, since nobody is listening.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const turn = activeRef.current?.turn;
      if (turn) chatRuns.mute(turn.key);
    };
  }, []);

  const conversation = conversationOf(thread);
  useEffect(() => {
    if (!watched || !conversation) return;
    return chatRuns.view(conversation);
  }, [watched, conversation]);

  /**
   * The Pond's own title for a conversation. It has no route for one
   * conversation, so this reads the list the wall reads. A failure leaves the
   * bar as it was.
   */
  const refreshTitle = useCallback(async (th: Thread) => {
    const id = th.session;
    if (!id) return;
    try {
      const named = (await api.listSessions()).find((s) => s.id === id)?.title?.trim();
      if (named) {
        th.title = named;
        changed(th);
      }
    } catch {
      // The title already shown stands.
    }
  }, []);

  /**
   * The Pond has no such conversation for this phone: deleted since, or not this phone's to read,
   * which it answers the same way. What was kept of it goes, but for what the Pond never took, and the
   * next message starts a new conversation rather than failing in this one again. What waits to be
   * sent starts it again under the id it had.
   */
  const leave = useCallback(
    (th: Thread) => {
      if (!th.session) return;
      console.info('[chat] the Pond has no such conversation for this phone; starting afresh', { kind: 'conversation_not_here' });
      const id = th.session;
      forgetThreads([id]);
      th.session = null;
      th.title = null;
      th.messages = [];
      if (chatOutbox.all().some((item) => item.conversation === id)) {
        chatOutbox.startAgain(id);
        th.newId = id;
        keepThread(th);
      }
      changed(th);
      sayFor(th, t('chat.notHere'));
    },
    [sayFor, t],
  );

  /**
   * Read a thread back from the Pond. `loud` is a thread with nothing to show
   * yet: it shows the loading state and says when the read fails. Otherwise the
   * kept thread stays up, and a failed read leaves it there; the offline banner
   * already says whether the Pond can be reached.
   *
   * The Pond is asked first about a message it may already have, so one that arrived is not drawn as
   * waiting beside its saved copy.
   *
   * A read that a turn overtook is dropped. The turn's own messages are newer
   * than the history the read began with. Resolves to how the conversation ends
   * when the read was shown, else null.
   */
  const reload = useCallback(
    (th: Thread, loud: boolean): Promise<'answered' | 'unanswered' | null> => {
      const id = th.session;
      if (!id) return Promise.resolve(null);
      const read = async () => {
        const { turns, votes } = th;
        if (loud) setLoading(true);
        try {
          await chatOutbox.look(id);
          const [rows, cards] = await Promise.all([api.listSessionMessages(id, HISTORY_LIMIT), cardsFor(id)]);
          if (th.turn || th.turns !== turns) return null;
          const read = fromHistory(rows, cards);
          th.messages = th.votes === votes && th.voting.size === 0 ? read : withVotesOf(th.messages, read);
          // A card kept before the Pond marked its result transient goes too.
          const stale = rows.flatMap((row) =>
            row.tool_call_id && cards[row.tool_call_id] && keptStubOf(row) ? [row.tool_call_id] : [],
          );
          void forgetCalls(id, stale);
          keepThread(th);
          changed(th);
          return endsUnanswered(rows) ? 'unanswered' : 'answered';
        } catch (e) {
          // A turn sent meanwhile holds the question, and says for itself how it was answered.
          if (th.turn || th.turns !== turns) return null;
          if (isMissing(e)) leave(th);
          else if (loud) sayFor(th, describeTurnError(e, t));
          else console.warn('[chat] re-reading a kept conversation failed; showing what was kept', e instanceof ApiError ? e.status : 'network');
          return null;
        } finally {
          if (loud && viewRef.current === th) setLoading(false);
        }
      };
      const reading = read().finally(() => {
        if (th.reading === reading) th.reading = null;
      });
      th.reading = reading;
      return reading;
    },
    [leave, sayFor, t],
  );

  /**
   * Put the words heard in a voice note under it, as the message the reply `replyId` answered. The
   * Pond saves them in the note of row `rowId` before it ends the turn, so one read finds them, and a
   * second is made only when the first fails. A conversation read back since has them already.
   */
  const showHeard = useCallback(async (th: Thread, rowId: string, replyId: string) => {
    for (const wait of HEARD_READS_MS) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      const id = th.session;
      if (!id) return;
      try {
        const rows = await api.listSessionMessages(id, HEARD_AMONG_LAST);
        const heard = readNote(rows.find((row) => row.id === rowId)?.note)?.heard;
        const asked = th.messages.findIndex((m) => m.id === replyId) - 1;
        if (!heard || th.messages[asked]?.role !== 'user') return;
        th.messages = th.messages.map((m, i) => (i === asked ? { ...m, note: { ...m.note, heard } } : m));
        keepThread(th);
        changed(th);
        return;
      } catch (e) {
        console.warn('[chat] could not read what Goose heard', e instanceof ApiError ? e.status : 'network');
      }
    }
  }, []);

  /**
   * Pick up a turn still running in a conversation: one this phone holds, or one asked before the
   * app was last closed. A conversation the Pond does not have yet can only have the first. Resolves
   * whether one is running, or null when the Pond could not be asked.
   */
  const pickUp = useCallback(
    async (th: Thread): Promise<boolean | null> => {
      const id = conversationOf(th);
      if (!id) return false;
      const handle = th.session
        ? await chatRuns.resume(id, th.title ?? titleFromThread(th.messages))
        : chatRuns.forSession(id);
      if (!handle) return chatRuns.mayStillRun(id) ? null : false;
      if (th.turn || th.drawn.has(handle.key)) return true;
      // Its answer is coming after all.
      if (viewRef.current === th) setError((said) => (said === t('chat.lostConnection') ? null : said));
      const clientId = chatRuns.get(handle.key)?.clientId;
      const item = clientId ? chatOutbox.get(clientId) : undefined;
      void queue.submit({ kind: 'follow', thread: th, handle, question: item && questionOf(item) });
      return true;
    },
    [queue, t],
  );

  /**
   * Read a thread back, follow the turn still running in it however its history ends, since a message
   * can be taken before an earlier answer is saved, and note a question that nothing is answering.
   */
  const catchUp = useCallback(
    async (th: Thread, loud: boolean): Promise<'answered' | 'unanswered' | null> => {
      const ends = await reload(th, loud);
      if (!ends && th.session) return null;
      const running = await pickUp(th);
      if (ends === 'unanswered' && running === false && !th.turn) {
        const last = th.messages[th.messages.length - 1];
        th.unanswered = last?.role === 'user' ? last.id : null;
        changed(th);
      }
      return ends;
    },
    [pickUp, reload],
  );

  /**
   * Keep a message a Pond that takes no ids is not known to have, at the foot of its conversation.
   * The Pond may never have named that, so it is then kept under an id of this phone's, or nothing
   * leads back to it.
   */
  const keepUnconfirmed = useCallback((th: Thread, entry: Unconfirmed) => {
    th.unconfirmed = [...th.unconfirmed, entry];
    if (!conversationOf(th) && !entry.options.incognito) {
      th.newId = randomUuid();
      keepThread(th);
    }
    changed(th);
  }, []);

  /**
   * Draw a turn `chat-runs.ts` holds into its thread until it ends, then settle
   * the reply however it ended. The thread is written whether or not anyone is
   * looking at it, so a conversation reopened mid-answer shows the reply as far
   * as it has got. `question` is the message it answers, when it was sent from here; `plain` is what
   * that was, for a Pond that takes no ids, where nothing else keeps it, and `heard` is called once
   * the Pond is heard to have it.
   */
  const drive = useCallback(
    async (
      th: Thread,
      replyId: string,
      handle: TurnHandle,
      question?: Message,
      plain?: Pick<Unconfirmed, 'text' | 'attachments' | 'options'>,
      heard?: () => void,
    ): Promise<string | null> => {
      let finish!: () => void;
      th.drawn.add(handle.key);
      th.turn = {
        key: handle.key,
        replyId,
        done: new Promise<void>((resolve) => {
          finish = resolve;
        }),
      };
      th.status = null;
      changed(th);
      activeRef.current = th;

      let drawn: unknown = null;
      // An error frame already said, so a redraw does not bring back one that was dismissed.
      let said: string | null = null;
      const draw = () => {
        const live = chatRuns.get(handle.key);
        if (!live || live === drawn) return;
        drawn = live;
        if (live.named || live.reply.content) heard?.();
        th.messages = th.messages
          // The history may have been read after the Pond saved the question that is already drawn here.
          // With none drawn here, the saved one is the only one.
          .filter((x) => !question || !live.saved || x.id !== live.saved)
          .map((x) => (x.id === replyId ? { ...live.reply, id: replyId } : x));
        th.status = live.status ? statusFor(live.status, t) : null;
        // A new conversation is not there to be read until the Pond has a message in it.
        if (live.sessionId && (live.taken || !live.clientId)) adopt(th, live.sessionId);
        if (live.errorText && live.errorText !== said) {
          said = live.errorText;
          sayFor(th, live.errorText);
        }
        changed(th);
      };
      const unsubscribe = chatRuns.subscribe(draw);
      draw();
      const end = await handle.ended;
      unsubscribe();

      // Its own bubble says how a message that did not get through stands, so the thread lets go of it.
      const loose = question !== undefined && !end.taken && end.outcome !== 'stopped';
      const ours = question !== undefined && !plain;
      const nothing = !end.reply.content && !end.reply.tools?.length;
      if (end.answered !== undefined || (ours && !end.taken) || ((end.error || !end.taken) && nothing)) {
        // Nothing arrived, or the message answered a question: there is no reply to show.
        th.messages = th.messages.filter((x) => x.id !== replyId);
      } else {
        th.messages = th.messages.map((x) => (x.id === replyId ? { ...end.reply, id: replyId } : x));
      }
      if (ours && !end.taken && !alreadySent(end.error)) {
        // The outbox has it still, and shows it at the foot.
        th.messages = th.messages.filter((x) => x.id !== question.id);
      } else if (plain && question && loose) {
        const refused = wasRefused(end.error) || Boolean(end.errorText);
        logFailure('chat', refused ? 'the Pond refused a message' : 'the Pond did not confirm a message', end.error);
        th.messages = th.messages.filter((x) => x.id !== question.id);
        keepUnconfirmed(th, {
          ...plain,
          message: question,
          state: refused ? 'refused' : 'unconfirmed',
          ...(refused ? { why: end.errorText ?? turnErrorWords(end.error, t) } : {}),
        });
        sayFor(th, null);
      } else if (plain && end.outcome === 'stopped' && !end.named) {
        sayFor(th, t('chat.outbox.mayStillWork'));
      } else if (end.error && end.taken && end.outcome !== 'stopped') {
        sayFor(th, describeTurnError(end.error, t));
      }
      if (end.sessionId && end.taken) adopt(th, end.sessionId);
      th.turn = null;
      th.status = null;
      changed(th);
      if (activeRef.current === th) activeRef.current = null;
      finish();
      if (ours && !end.taken) return null;
      if (plain && loose && !wasRefused(end.error) && !end.errorText) {
        // What the Pond saved is read back, so the person can see whether it is there before sending it again.
        void catchUp(th, false);
        return null;
      }
      if (isMissing(end.error)) {
        leave(th);
        return null;
      }
      if (end.hearing) void showHeard(th, end.hearing, replyId);
      if (end.outcome === 'done') {
        // A saved turn is when the Pond names a new conversation, and its
        // re-titling job may since have named an old one better.
        void refreshTitle(th);
      } else if (end.taken && (end.outcome === 'lost' || end.stale || end.outcome === 'failed')) {
        // A run aged out of the Pond's memory has finished; the saved copy is the answer.
        if (end.outcome === 'lost' && !end.gone) sayFor(th, t('chat.lostConnection'));
        // One lost twice with nothing heard between waits for the connection, not for another try.
        const again = end.outcome !== 'lost' || !th.chased || !nothing;
        th.chased = end.outcome === 'lost';
        void (again ? catchUp : reload)(th, false).then((ends) => {
          // An older Pond may drop the question of a turn that failed. A saved one ends the history.
          if (!plain || !question || !end.errorText || ends !== 'answered') return;
          keepUnconfirmed(th, { ...plain, message: question, state: 'unconfirmed' });
        });
      }
      return end.outcome === 'done' ? end.reply.content : null;
    },
    [catchUp, keepUnconfirmed, leave, refreshTitle, reload, sayFor, showHeard, t],
  );

  const runJob = useCallback(
    async (job: Job): Promise<string | null> => {
      const th = job.thread;
      // A turn already running in this thread finishes first: one
      // conversation answers one question at a time.
      while (th.turn) await th.turn.done;
      if (isGone(th)) return null;

      if (job.kind === 'follow') {
        const { handle, question: asked, plain } = job;
        if (th.drawn.has(handle.key)) return null;
        const replyId = nextLocalId();
        th.turns += 1;
        const drawn = asked && !th.messages.some((m) => m.id === asked.id) ? [asked] : [];
        th.messages = [...th.messages, ...drawn, pendingReply(replyId)];
        return drive(th, replyId, handle, asked, plain);
      }

      const { text: trimmed, attachments, options, said, heard } = job;
      const mayGo = () => standing(said) === 'goes';
      if (!mayGo()) {
        console.warn('[chat] a message waited too long, or the phone was paired again; not sending it by itself');
        keepUnconfirmed(th, {
          text: trimmed, attachments, options, message: job.question, state: 'refused', why: t('chat.outbox.heldBack'),
        });
        return null;
      }
      const reply = pendingReply(nextLocalId());
      // Stamped when it is asked, which for a queued one is not when it was written.
      const question: Message = { ...job.question, timestamp: Date.now() };

      th.turns += 1;
      th.messages = [...th.messages, question, reply];
      changed(th);
      sayFor(th, null);
      setTurnSeed(Date.now());

      if (!isScreenRealRef.current('chat')) {
        let finish!: () => void;
        th.turn = {
          key: `mock-${reply.id}`,
          replyId: reply.id,
          done: new Promise<void>((resolve) => {
            finish = resolve;
          }),
        };
        changed(th);
        await new Promise((resolve) => setTimeout(resolve, 700));
        // Research, or a message asking for a long task, starts one in the mock Pond, so its card can be seen.
        const tools = options.research
          ? [mockTaskStart(trimmed, 'research', options.answer)]
          : /\blong task\b/i.test(trimmed)
            ? [mockTaskStart(trimmed)]
            : undefined;
        const content = options.research
          ? MOCK_RESEARCH_REPLY
          : tools
            ? MOCK_TASK_REPLY
            : `Working on it. (${trimmed.length} characters received — this is a mock response.)`;
        th.messages = th.messages.map((x) => (x.id === reply.id ? { ...x, content, tools, pending: false } : x));
        th.turn = null;
        changed(th);
        finish();
        return content;
      }

      const handle = chatRuns.start({
        body: streamBody(trimmed, attachments, options, th.session),
        title: th.title ?? titleFromThread(th.messages),
        onText: mountedRef.current ? options.onText : undefined,
        mayGo,
      });
      return drive(th, reply.id, handle, question, { text: trimmed, attachments, options }, heard);
    },
    [drive, keepUnconfirmed, sayFor, t],
  );

  useEffect(() => {
    queue.runWith(runJob);
  }, [queue, runJob]);

  /** Draw the turn the outbox began for a message, once what is already being drawn or read is done. */
  const begin = useCallback(
    async (th: Thread, item: OutboxItem, handle: TurnHandle) => {
      if (item.answers) {
        // Sent beside the turn that is asking. Taken as its answer, it has no turn of its own to draw.
        if (th.turn) await Promise.race([th.turn.done, handle.ended]);
        if (!chatRuns.get(handle.key) && (await handle.ended).answered !== undefined) return;
      }
      while (th.turn || th.reading) await (th.turn?.done ?? th.reading);
      if (isGone(th)) return;
      if (th.drawn.has(handle.key)) return;
      const question = questionOf(item);
      const reply = pendingReply(nextLocalId());
      th.turns += 1;
      th.messages = [...th.messages.filter((m) => m.id !== item.id), question, reply];
      sayFor(th, null);
      setTurnSeed(Date.now());
      await drive(th, reply.id, handle, question);
    },
    [drive, sayFor],
  );

  /** The Pond said what became of a message, other than on the stream that is being drawn. */
  const settled = useCallback(
    async (th: Thread, { item, session, how, late, userMessageId }: OutboxSettled) => {
      if (how === 'moved') {
        forgetThreads([item.conversation]);
        th.session = null;
        th.newId = session;
        th.title = null;
        th.messages = [];
        keepThread(th);
        changed(th);
        sayFor(th, t('chat.notHere'));
        return;
      }
      if (how === 'answer') {
        // Kept in the result of the `ask`, never as a row of its own.
        const shown = th.messages.some((m) => m.id === item.id) ? th.messages : [...th.messages, questionOf(item)];
        th.messages = shown.map((m) => (m.id === item.id ? { ...m, answersAsk: true } : m));
        changed(th);
        // The turn that asked goes on, and this phone may have lost it.
        if (!th.turn) void pickUp(th);
        return;
      }
      adopt(th, session);
      if (how === 'unanswered') th.unanswered = userMessageId;
      changed(th);
      if (late && item.deleted) sayFor(th, t('chat.outbox.alreadyReached'));
      // A read that asked about the message is still to read the history, which now has it.
      if (th.reading) await th.reading;
      else await reload(th, false);
      if (how === 'running') void pickUp(th);
    },
    [pickUp, reload, sayFor, t],
  );

  useEffect(() => {
    const offTurn = chatOutbox.onTurn(({ item, handle }) => {
      const th = viewRef.current;
      if (conversationOf(th) === item.conversation) void begin(th, item, handle);
    });
    const offSettled = chatOutbox.onSettled((event) => {
      const th = viewRef.current;
      const id = conversationOf(th);
      if (id && (id === event.item.conversation || id === event.session)) void settled(th, event);
    });
    const offConnected = chatOutbox.onConnected(() => {
      const th = viewRef.current;
      if (!th.session || th.turn || !chatRuns.mayStillRun(th.session)) return;
      th.chased = false;
      void catchUp(th, false);
    });
    return () => {
      offTurn();
      offSettled();
      offConnected();
    };
  }, [begin, catchUp, settled]);

  const open = useCallback(
    (id: string, hint?: string) => {
      if (!hydrated) return;
      const named = hint?.trim() || null;
      const kept = threadFor(id);
      const th = kept ?? newThread(id, named);
      // Reopening keeps the title it had rather than blanking it while the
      // list is read again; a title from the linking screen is newer.
      if (named) th.title = named;
      // Written here and not taken by the Pond yet, so there is nothing of it to read back. A kept
      // thread has its session as soon as the Pond confirms anything in it, screen or no screen.
      if (chatOutbox.isNew(id) || (kept && !kept.session && kept.unconfirmed.length > 0)) {
        th.session = null;
        th.newId = id;
      } else {
        adopt(th, id);
      }
      keepThread(th);
      show(th);
      setError(null);
      setLoading(false);
      if (!th.title) void refreshTitle(th);
      // A turn is writing into it now: what is kept is already current.
      if (th.turn) return;
      th.chased = false;
      void catchUp(th, th.messages.length === 0);
    },
    [catchUp, hydrated, refreshTitle, show],
  );

  /** Queue a message for a Pond that takes no ids, counted among what no Pond has until it is heard of. */
  const ask = useCallback(
    (job: Omit<Extract<Job, { kind: 'ask' }>, 'kind' | 'heard'>) => {
      const heard = holdUnheard(job.question.id);
      return queue.submit({ ...job, kind: 'ask', heard }).finally(heard);
    },
    [queue],
  );

  /**
   * A message typed while the turn waits on Goose's questions. It goes now rather than behind the
   * turn: the Pond takes it as the answer, says so in a two-frame stream and starts no turn, and the
   * waiting turn carries on in its own stream. Should the batch have closed meanwhile, the Pond
   * starts an ordinary turn and names its run, which is followed and drawn behind the waiting one.
   * It is sent again only when the Pond refused it. For a Pond that takes no ids; the outbox does
   * the same for one that does.
   */
  const answerWaiting = useCallback(
    async (th: Thread, session: string, question: Message, text: string, options: SendOptions, said: Said): Promise<string | null> => {
      th.messages = [...th.messages, question];
      changed(th);
      const seen: { answered?: string | null; first?: ChatFrame; run?: TurnHandle } = {};
      const reading = new AbortController();
      let refused = false;
      try {
        await api.streamChat(
          streamBody(text, [], options, session),
          (frame) => {
            const said = questionAnswered(frame);
            if (said !== undefined) {
              seen.answered = seen.answered ?? said;
              return;
            }
            seen.first ??= frame;
            if (frame.type !== 'run_started' || !frame.run_id || seen.run) return;
            // The run outlives its reader, so it is read where a drop can be picked up again.
            seen.run = chatRuns.followRun(frame.session_id ?? session, frame.run_id, frame.epoch, { title: th.title });
            reading.abort();
          },
          reading.signal,
          () => standing(said) === 'goes',
        );
        refused = Boolean(seen.first && !seen.first.type && seen.first.error);
      } catch (e) {
        if (!seen.run) logFailure('chat', 'answer to waiting questions failed', e);
        refused = wasRefused(e);
      }
      if (seen.answered !== undefined) {
        // Kept in the result of the `ask`, never as a row of its own.
        th.messages = th.messages.map((m) => (m.id === question.id ? { ...m, answersAsk: true } : m));
        changed(th);
        markAskAnswered(session, { batchId: seen.answered, text });
        return null;
      }
      if (seen.run) {
        return queue.submit({ kind: 'follow', thread: th, handle: seen.run, question, plain: { text, attachments: [], options } });
      }
      th.messages = th.messages.filter((m) => m.id !== question.id);
      if (!refused) {
        // The Pond may have taken it, so sending it again is the person's call.
        keepUnconfirmed(th, { message: question, state: 'unconfirmed', text, attachments: [], options });
        // It may have started a turn of its own, seen once the one that asked has let go of the thread.
        void Promise.resolve(th.turn?.done).then(() => catchUp(th, false));
        return null;
      }
      // Refused: the bubble moves to the queue, and the message is asked as an ordinary turn.
      changed(th);
      return ask({ thread: th, question, text, attachments: [], options, said });
    },
    [ask, catchUp, keepUnconfirmed, queue],
  );

  /** To a Pond that takes no ids: sent once, and known to have arrived only if its turn shows it. */
  const sendPlain = useCallback(
    (th: Thread, text: string, attachments: Attachment[], options: SendOptions, said: Said) => {
      const question = questionFor(nextLocalId(), text, attachments);
      if (text && attachments.length === 0 && th.session && isScreenRealRef.current('chat') && waitingAsk(th)) {
        return answerWaiting(th, th.session, question, text, options, said);
      }
      return ask({ thread: th, question, text, attachments, options, said });
    },
    [answerWaiting, ask],
  );

  const hasRoom = useCallback(() => {
    if (!chatOutbox.full) return true;
    setError(t('chat.outbox.full'));
    return false;
  }, [t]);

  /** `accepted` is called once the message has a place, before it is on its way. */
  const sendTo = useCallback(
    async (th: Thread, text: string, attachments: Attachment[] = [], given: SendOptions = {}, accepted?: () => void): Promise<string | null> => {
      const trimmed = text.trim();
      if (!trimmed && attachments.length === 0) return null;
      const { said = saidNow(), ...rest } = given;
      // Said here, before either way of sending, so an older Pond's leftovers are not kept either.
      const options: SendOptions = incognito ? { ...rest, incognito } : rest;
      const takesIds = pairedPin && isScreenRealRef.current('chat') && (await capabilitiesFor(pairedPin))?.includes(TAKES_IDS);
      // Whoever wrote it, or whoever's conversation this was, has given up the phone since.
      if (isGone(th) || standing(said) === 'gone') return null;
      if (!takesIds) {
        accepted?.();
        return sendPlain(th, trimmed, attachments, options, said);
      }
      if (!hasRoom()) return null;
      accepted?.();
      if (!conversationOf(th)) {
        th.newId = randomUuid();
        keepThread(th);
        changed(th);
      }
      const { reply } = await chatOutbox.submit({
        pin: pairedPin,
        conversation: conversationOf(th) as string,
        newChat: !th.session,
        text: trimmed,
        attachments,
        options: {
          ...options,
          onText: mountedRef.current ? options.onText : undefined,
        },
        writtenAt: said.at,
        unsure: standing(said) === 'asks',
        tryNow: ownConnection,
        answers: trimmed !== '' && attachments.length === 0 && waitingAsk(th) !== null,
        title: th.title ?? titleFromThread(th.messages) ?? (derivedTitle(trimmed) || null),
      });
      return reply;
    },
    [hasRoom, incognito, ownConnection, pairedPin, sendPlain],
  );

  const send = useCallback(
    (text: string, attachments?: Attachment[], options?: SendOptions) => sendTo(viewRef.current, text, attachments, options),
    [sendTo],
  );

  const answerOffer = useCallback(
    async (messageId: string, take: boolean) => {
      const th = viewRef.current;
      const said = saidNow();
      const id = th.session;
      const offer = th.messages.find((m) => m.id === messageId)?.note?.offer;
      if (!id || !offer || offer.state !== 'open') return;
      try {
        const answer = await api.answerOffer(id, messageId, take);
        const state = answer?.state === 'done' || answer?.state === 'dismissed' ? answer.state : take ? 'done' : 'dismissed';
        th.messages = th.messages.map((m) => (m.id === messageId && m.note ? { ...m, note: withOfferState(m.note, state) } : m));
        changed(th);
        // The person may have opened another conversation since; the offer was taken in this one.
        if (take) void sendTo(th, (typeof answer?.prompt === 'string' && answer.prompt.trim()) || offer.prompt, [], { said });
      } catch (e) {
        // Answered already, here or on another screen: the saved message says how.
        if (e instanceof ApiError && e.status === 409) {
          await reload(th, false);
          return;
        }
        sayFor(th, describeTurnError(e, t));
      }
    },
    [reload, sayFor, sendTo, t],
  );

  const vote = useCallback(
    async (messageId: string, liked: boolean) => {
      const th = viewRef.current;
      const said = saidNow();
      const session = th.session;
      const rated = th.messages.find((m) => m.id === messageId)?.vote;
      if (!session || !rated) return;
      const { id } = rated;
      const wanted = rated.liked === liked ? null : liked;
      const underway = th.voting.has(id);
      th.voting.set(id, wanted);
      showVote(th, id, wanted);
      // One request at a time, then the newest tap, so a slow answer never undoes a later one.
      if (underway) return;
      let kept = rated.liked;
      let failure: string | null = null;
      try {
        for (let next = th.voting.get(id); next !== undefined && next !== kept; next = th.voting.get(id)) {
          // The next request would go as whoever has the phone now.
          if (standing(said) !== 'goes') {
            console.warn('[chat] the phone was paired again or changed hands; a rating was not sent');
            failure = t('chat.reply.voteFailed');
            break;
          }
          await api.setMessageFeedback(session, id, next);
          kept = next;
          console.info('[chat] a rating was saved');
        }
      } catch (e) {
        logFailure('chat', 'a rating was not saved', e);
        failure = voteErrorWords(e, t);
      }
      th.voting.delete(id);
      if (isGone(th)) return;
      showVote(th, id, kept);
      if (failure) showSnackbar({ message: failure, tone: 'danger' });
    },
    [t],
  );

  const unqueue = useCallback(
    (id: string) => {
      const th = viewRef.current;
      const item = chatOutbox.get(id);
      if (item?.state === 'unconfirmed') chatOutbox.dismiss(id);
      else if (item) chatOutbox.remove(id);
      else if (th.unconfirmed.some((u) => u.message.id === id)) {
        th.unconfirmed = th.unconfirmed.filter((u) => u.message.id !== id);
        changed(th);
      } else queue.remove((job) => job.kind === 'ask' && job.question.id === id);
    },
    [queue],
  );

  const resend = useCallback(
    async (id: string) => {
      const th = viewRef.current;
      const said = saidNow();
      const kept = th.unconfirmed.find((u) => u.message.id === id);
      if (kept) {
        // The only copy, so it goes once the new one has a place.
        void sendTo(th, kept.text, kept.attachments, kept.options, () => unqueue(id));
        return;
      }
      const item = chatOutbox.get(id);
      if (!item) return;
      if (item.pin !== pairedPin) {
        console.warn('[chat] a message written for another Pond was not sent');
        sayFor(th, t('chat.outbox.otherPond'));
        return;
      }
      const takesIds = (await capabilitiesFor(item.pin))?.includes(TAKES_IDS);
      if (isGone(th)) return;
      if (takesIds) {
        chatOutbox.approve(id, said.at);
        return;
      }
      // The Pond was rolled back and knows no ids, so it gets this one as an older Pond gets any.
      unqueue(id);
      void sendPlain(th, item.text, item.attachments, item.options, said);
    },
    [pairedPin, sayFor, sendPlain, sendTo, t, unqueue],
  );

  const change = useCallback((id: string, text: string) => {
    const words = text.trim();
    return words === '' || chatOutbox.edit(id, words);
  }, []);

  const beginChange = useCallback((id: string) => chatOutbox.beginEdit(id), []);

  const askAgain = useCallback(
    (id: string) => {
      const th = viewRef.current;
      const asked = th.messages.find((m) => m.id === id);
      if (asked) void sendTo(th, asked.content);
    },
    [sendTo],
  );

  const stop = useCallback(() => {
    // A run waiting to be drawn is already going at the Pond, so it is kept in sight.
    queue.remove((job) => job.kind === 'ask');
    const th = viewRef.current;
    if (th.turn) void chatOutbox.stop(conversationOf(th), th.turn.key);
  }, [queue]);

  // Starting another conversation is not stopping this one. A reply still being
  // written carries on into its thread. What the outbox holds still goes; only
  // what an older Pond has not been asked yet is dropped, as stopping drops it.
  const newConversation = useCallback(() => {
    queue.clear();
    setQueue(makeQueue());
    const turn = viewRef.current.turn;
    if (turn) chatRuns.mute(turn.key);
    show(newThread());
    setError(null);
    setLoading(false);
    setTurnSeed(Date.now());
  }, [makeQueue, queue, show]);

  // What is on screen, queued or being answered was the last holder's.
  useEffect(() => onForgotten(newConversation), [newConversation]);

  /**
   * Both write the name to the Pond first and show it only once the Pond has it, so the bar never
   * names a conversation something the wall will not. A hand-typed name is one the Pond's idle
   * renaming leaves alone; asking Goose replaces even that, since asking is consent.
   */
  const rename = useCallback(
    async (title: string): Promise<string | null> => {
      const th = viewRef.current;
      const next = title.trim();
      if (!th.session) return t('chat.rename.notYet');
      if (!next) return t('chat.rename.nameRequired');
      try {
        await api.renameSession(th.session, next);
      } catch (e) {
        logFailure('chat', 'conversation not renamed', e);
        return describeApiError(e) ?? t('chat.rename.failed');
      }
      th.title = next;
      changed(th);
      return null;
    },
    [t],
  );

  const nameForMe = useCallback(async (): Promise<string | null> => {
    const th = viewRef.current;
    if (!th.session) return t('chat.rename.notYet');
    try {
      const result = await api.retitleSession(th.session);
      const named = result.title?.trim();
      if (result.outcome !== 'retitled' || !named) {
        console.warn(`[chat] goose kept the name outcome=${result.outcome} reason=${result.reason ?? 'none'}`);
        return t('chat.rename.kept');
      }
      th.title = named;
      changed(th);
      return null;
    } catch (e) {
      logFailure('chat', 'conversation not named by goose', e);
      return describeApiError(e) ?? t('chat.rename.failed');
    }
  }, [t]);

  const dismissError = useCallback(() => setError(null), []);

  const watch = useCallback(() => {
    setWatched(true);
    return () => setWatched(false);
  }, []);

  const held = useSyncExternalStore(chatOutbox.subscribe, chatOutbox.all);
  const { messages, unconfirmed } = thread;
  const foot = useMemo<Message[]>(() => {
    const drawn = new Set(messages.map((m) => m.id));
    return [
      ...unconfirmed.map(({ message, state, why }) => ({ ...message, send: { state, ...(why ? { why } : {}), canSend: true } })),
      ...held
        .filter((item) => conversation !== null && item.conversation === conversation && !drawn.has(item.id))
        .map((item) => ({ ...questionOf(item), timestamp: item.writtenAt, send: outboxNote(item, t) })),
      ...queued.map((message) => ({ ...message, send: { state: 'queued' as const } })),
    ];
  }, [conversation, held, messages, queued, t, unconfirmed]);

  // A message sent with a picture, a recording or a file cannot be asked again from its words alone.
  const takesIds = useCapabilityOf(pairedPin, TAKES_IDS);
  const last = messages[messages.length - 1];
  const plainWords = last?.role === 'user' && last.content !== '' && !last.images?.length && !last.voice && !last.withFile;
  const cutShort = last?.role === 'user' && (last.note?.interrupted === true || last.id === thread.unanswered);
  const unfinishedId = takesIds && cutShort && thread.turn === null && foot.length === 0 ? last.id : null;
  const askAgainId = plainWords ? unfinishedId : null;

  return {
    data: {
      messages,
      queued: foot,
      conversation,
      unfinishedId,
      askAgainId,
      sessionId: thread.session,
      title: thread.title ?? titleFromThread([...messages, ...foot]),
      streaming: thread.turn !== null,
      status: thread.status,
      turnSeed,
    },
    loading,
    error,
    actions: {
      send,
      hasRoom,
      unqueue,
      resend: (id) => void resend(id),
      change,
      beginChange,
      askAgain,
      stop,
      newConversation,
      open,
      answerOffer,
      vote,
      rename,
      nameForMe,
      dismissError,
      watch,
    },
  };
}
