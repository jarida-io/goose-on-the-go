/** What a message sent to Goose becomes on the wire, however and whenever it is sent. */

import { composeMessage, type Attachment } from './media';
import type { Said } from './said';
import type { AnswerShape, ChatStreamRequest } from './types';

export interface SendOptions {
  /** Spoken rather than read: a shorter answer, no reasoning passage. */
  voice?: boolean;
  /** Asked from a locked phone (the orb over the lock screen): the Pond answers with no personal data. */
  locked?: boolean;
  /** A research question: the Pond starts a long task on it rather than answering in the turn. */
  research?: boolean;
  /** How much the research should write; read only with `research`. */
  answer?: AnswerShape;
  /** A card the member sent to chat with this turn; the Pond reads it and Goose's notes on it. */
  card?: { kind: string; id: string };
  /** Kept nowhere afterwards, so not on this phone either: never written down, nor sent again by itself. */
  incognito?: boolean;
  /** When the person said it, for words that took time to get here. Otherwise it is now. */
  said?: Said;
  /** The reply so far, each time it grows — voice mode speaks it as it comes. */
  onText?: (text: string) => void;
}

/** What `/chat/stream` is sent for a turn; `deep_research` only when it is research, as older Ponds expect. */
export function streamBody(
  text: string,
  attachments: Attachment[],
  options: SendOptions,
  sessionId: string | null,
  clientMessageId?: string,
): ChatStreamRequest {
  const images = attachments.filter((a) => a.kind === 'image' && a.base64);
  const audio = attachments.filter((a) => a.kind === 'audio' && a.base64);
  const documents = attachments.filter((a) => a.kind === 'document' && a.base64);
  // A spoken turn's words ride beside its recording, so the Pond sends its model one or the other.
  const spoken = audio.some((a) => a.heardAs);
  return {
    message: spoken ? '' : composeMessage(text, attachments),
    ...(sessionId ? { session_id: sessionId } : {}),
    ...(clientMessageId ? { client_message_id: clientMessageId } : {}),
    ...(images.length ? { images: images.map((a) => ({ data: a.base64 as string, mime_type: a.mimeType })) } : {}),
    ...(audio.length
      ? {
          audio: audio.map((a) => ({
            data: a.base64 as string,
            mime_type: a.mimeType,
            ...(a.durationMs === undefined ? { name: a.name } : {}),
            ...(a.heardAs ? { heard_as: a.heardAs } : {}),
          })),
        }
      : {}),
    ...(documents.length
      ? { documents: documents.map((a) => ({ data: a.base64 as string, mime_type: a.mimeType, name: a.name })) }
      : {}),
    voice_mode: Boolean(options.voice),
    resumable: true,
    ...(options.locked ? { device_locked: true } : {}),
    ...(options.research ? { deep_research: true } : {}),
    ...(options.research && options.answer && options.answer !== 'auto' ? { deep_research_answer: options.answer } : {}),
    ...(options.card ? { card: { kind: options.card.kind, id: options.card.id } } : {}),
  };
}
