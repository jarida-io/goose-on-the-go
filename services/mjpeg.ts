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

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b;
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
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
  let buffer: Uint8Array = new Uint8Array(0);
  let need: number | null = null;

  return {
    push(chunk: Uint8Array) {
      buffer = concat(buffer, chunk);
      for (;;) {
        if (need === null) {
          const end = indexOf(buffer, HEADER_END);
          if (end < 0) {
            if (buffer.length > MAX_HEADER_BYTES) throw new Error('MJPEG part header too long');
            return;
          }
          const header = String.fromCharCode(...buffer.subarray(0, end));
          const length = /content-length:\s*(\d+)/i.exec(header);
          if (!length) throw new Error('MJPEG part has no Content-Length');
          need = Number(length[1]);
          if (need > MAX_FRAME_BYTES) throw new Error('MJPEG frame too large');
          buffer = buffer.subarray(end + HEADER_END.length);
        }
        if (buffer.length < need) return;
        onFrame(buffer.slice(0, need));
        buffer = buffer.subarray(need);
        need = null;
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
