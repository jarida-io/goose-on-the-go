/**
 * Reading a Pond camera's live MJPEG stream (`GET /api/v1/camera/{id}/stream`): one long request
 * that carries every frame the camera produces, as `multipart/x-mixed-replace` parts of
 * `Content-Type: image/jpeg` with a `Content-Length`. One request instead of a snapshot per frame
 * keeps the live view inside the Pond's per-client rate limit (600 a minute for all traffic),
 * which polling at video rates would spend in seconds.
 */

/** Bytes of a part header's end, `\r\n\r\n`. */
const HEADER_END = [13, 10, 13, 10];
/** A part header longer than this is not a part header: the stream is not what it claims. */
const MAX_HEADER_BYTES = 1024;
/** A frame larger than this is refused rather than buffered without end. */
export const MAX_FRAME_BYTES = 4 * 1024 * 1024;

function indexOf(haystack: Uint8Array, needle: readonly number[], from = 0): number {
  outer: for (let i = from; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/** The runtime gives no streamed body to read, so a stream cannot be shown here at all. */
export class StreamUnsupportedError extends Error {}

export interface MjpegParser {
  push(chunk: Uint8Array): void;
}

/**
 * Splits pushed bytes into JPEG frames by each part's `Content-Length`, whatever the chunking.
 * Throws on a header it cannot read, so the caller drops the stream instead of showing garbage.
 */
export function createMjpegParser(onFrame: (jpeg: Uint8Array) => void): MjpegParser {
  // A part header is looked for in `head`; a frame's bytes are kept as the chunks they came in and
  // joined once, so a large frame (a C920's are ~95 KB) is not copied again for every chunk.
  let head: Uint8Array = new Uint8Array(0);
  let need: number | null = null;
  let pieces: Uint8Array[] = [];
  let have = 0;

  const takeFrame = (): Uint8Array => {
    const frame = new Uint8Array(need ?? 0);
    let at = 0;
    for (const piece of pieces) {
      const part = piece.subarray(0, frame.length - at);
      frame.set(part, at);
      at += part.length;
    }
    return frame;
  };

  return {
    push(chunk: Uint8Array) {
      let rest = chunk;
      while (rest.length > 0) {
        if (need === null) {
          const joined = new Uint8Array(head.length + rest.length);
          joined.set(head);
          joined.set(rest, head.length);
          const end = indexOf(joined, HEADER_END);
          if (end < 0) {
            if (joined.length > MAX_HEADER_BYTES) throw new Error('MJPEG part header too long');
            head = joined;
            return;
          }
          const header = String.fromCharCode(...joined.subarray(0, end));
          const length = /content-length:\s*(\d+)/i.exec(header);
          if (!length) throw new Error('MJPEG part has no Content-Length');
          need = Number(length[1]);
          if (need > MAX_FRAME_BYTES) throw new Error('MJPEG frame too large');
          head = new Uint8Array(0);
          pieces = [];
          have = 0;
          rest = joined.subarray(end + HEADER_END.length);
          continue;
        }
        const take = Math.min(need - have, rest.length);
        pieces.push(rest.subarray(0, take));
        have += take;
        rest = rest.subarray(take);
        if (have === need) {
          onFrame(takeFrame());
          need = null;
          pieces = [];
          have = 0;
        }
      }
    },
  };
}

/**
 * Reads `response`'s MJPEG body until it ends, handing each frame to `onFrame`. A stream that
 * sends nothing for `idleMs` is cancelled, as a dropped connection would otherwise hang. Resolves
 * when the stream ends; rejects when it is not a stream this can read.
 */
export async function readMjpeg(
  response: Response,
  onFrame: (jpeg: Uint8Array) => void,
  idleMs: number,
): Promise<void> {
  const body = response.body;
  if (!body) throw new StreamUnsupportedError('This runtime cannot read a streamed body');
  const reader = body.getReader();
  const parser = createMjpegParser(onFrame);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void reader.cancel().catch(() => {}), idleMs);
  };
  try {
    arm();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      arm();
      if (value) parser.push(value);
    }
  } finally {
    if (timer) clearTimeout(timer);
    reader.releaseLock();
  }
}
