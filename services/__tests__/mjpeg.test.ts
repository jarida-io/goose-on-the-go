import { createMjpegParser, MAX_FRAME_BYTES } from '@/services/mjpeg';

const enc = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

/** One part as the Pond writes it: boundary, headers, the JPEG, then CRLF. */
function part(jpeg: Uint8Array): Uint8Array {
  const head = enc(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`);
  const out = new Uint8Array(head.length + jpeg.length + 2);
  out.set(head);
  out.set(jpeg, head.length);
  out.set([13, 10], head.length + jpeg.length);
  return out;
}

const jpeg = (n: number, fill: number) => new Uint8Array(n).fill(fill);

function frames(stream: Uint8Array, chunk: number): Uint8Array[] {
  const out: Uint8Array[] = [];
  const parser = createMjpegParser((f) => out.push(f));
  for (let i = 0; i < stream.length; i += chunk) parser.push(stream.subarray(i, i + chunk));
  return out;
}

describe('createMjpegParser', () => {
  const a = jpeg(300, 0xaa);
  const b = jpeg(120, 0xbb);
  const stream = new Uint8Array([...part(a), ...part(b)]);

  it('gives each frame once, whole, however the bytes are chunked', () => {
    for (const chunk of [1, 7, 64, stream.length]) {
      const got = frames(stream, chunk);
      expect(got.map((f) => f.length)).toEqual([300, 120]);
      expect(got[0].every((x) => x === 0xaa)).toBe(true);
      expect(got[1].every((x) => x === 0xbb)).toBe(true);
    }
  });

  it('waits for the rest of a frame that has not all arrived', () => {
    const got = frames(part(a).subarray(0, 200), 50);
    expect(got).toEqual([]);
  });

  it('refuses a part with no length, an endless header, or a frame too large to hold', () => {
    const noLength = createMjpegParser(() => {});
    expect(() => noLength.push(enc('--frame\r\nContent-Type: image/jpeg\r\n\r\n'))).toThrow('Content-Length');
    const endless = createMjpegParser(() => {});
    expect(() => endless.push(enc('x'.repeat(2000)))).toThrow('too long');
    const huge = createMjpegParser(() => {});
    expect(() => huge.push(enc(`--frame\r\nContent-Length: ${MAX_FRAME_BYTES + 1}\r\n\r\n`))).toThrow('too large');
  });
});
