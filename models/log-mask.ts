/**
 * What an error from the Pond's log may say in a public report (goose-in-a-pond#966).
 *
 * The mask is an allowlist. Before the first colon a word is kept when it is one the Pond's own log
 * lines are written with (`constants/log-words.ts`), and a number when it is a short one on its own,
 * such as an HTTP status. After it only a fault with a known name is. Everything else is hidden: names
 * in any script, what somebody said, addresses, ids, tokens, paths. Quotes, JSON and `key=value` are
 * hidden first and whole, because the words inside them can be ordinary ones.
 */

import { KNOWN_FAULTS, LOG_NAMES, LOG_WORDS } from '@/constants/log-words';
import type { LogEntry } from '@/services/types';

export const HIDDEN = '[hidden]';
/** Stands for a hidden span while a line is read. A NUL cannot come from a log line: it is removed first. */
const GAP = '\u0000';

/** Read before masking, so one huge line cannot hold up the screen. */
const MAX_READ = 2_000;
const MAX_LINE = 240;
/** Errors in a report, after repeats are folded together. */
const MAX_ERRORS = 10;

/** After one of these and a colon come a person's own words, so not even a known fault is read from them. */
const SPOKEN = /\b(said|says|asked|heard|transcript|utterance|reply|prompt|message|text|query|title|name|content|spoken|speech|note|fact|answer|question|user|member|body|subject)\s*:.*$/i;

/** Words that join others: a sentence from a home has as many of them as a log line, so they do not count. */
const JOINING = new Set(['a', 'an', 'and', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'into', 'is', 'it', 'of', 'on', 'or', 'over', 'that', 'the', 'this', 'to', 'was', 'with']);

/** A number after one of these can be a door code or somebody's address. */
const NUMBERED = new Set(['pin', 'code', 'unit', 'block', 'number', 'key', 'token']);

function hideSpans(line: string): string {
  return line
    // From the first brace to the last, so nested JSON goes as one; unclosed, to the end.
    .replace(/\{(?:.*\}|.*$)/, GAP)
    .replace(/"(?:\\.|[^"\\])*(?:"|\\?$)/g, GAP)
    .replace(/`[^`]*(?:`|$)/g, GAP)
    .replace(/[“”„«»‹›].*[“”„«»‹›]|[“”„«»‹›].*$/g, GAP)
    // An apostrophe inside a word neither opens nor closes a quote.
    .replace(/(^|[^A-Za-z0-9])['‘](?:[^'’]|['’](?=[A-Za-z0-9]))*(?:['’]|$)/g, `$1${GAP}`)
    // A value may be several words, so it runs to the next key.
    .replace(/([A-Za-z_][\w.]*)\s*=\s*.*?(?=\s[A-Za-z_][\w.]*\s*=|$)/g, `$1=${GAP}`)
    .replace(SPOKEN, `$1: ${GAP}`)
    // Groups of digits that belong together: phone numbers, spaced codes, coordinates, addresses, times.
    .replace(/\+?\d(?:[\s().,/:-]*\d)+/g, (run) => (/^\d{1,3}$/.test(run) ? run : GAP));
}

function isFixedWord(word: string, first: boolean): boolean {
  if (LOG_NAMES.has(word) || LOG_WORDS.has(word)) return true;
  return first && /^[A-Z][a-z']+$/.test(word) && LOG_WORDS.has(word.toLowerCase());
}

/**
 * `cart_pass_failed` and `re-reading` are read part by part. A number stays only after a word that is
 * shown and does not make it a code or an address; `before` is that word, or empty.
 */
function isFixedToken(token: string, first: boolean, before: string): boolean {
  let last = before;
  return token.split(/[_-]/).every((part, i) => {
    if (/^\d{1,3}(?:ms|s|%)?$/.test(part)) return last !== '' && !NUMBERED.has(last);
    last = part.toLowerCase();
    return isFixedWord(part, first && i === 0);
  });
}

/** The words before the first colon. Mostly hidden, they are hidden whole: a sentence's few ordinary words still tell. */
function maskOpening(opening: string): string {
  const tokens = opening.split(' ').filter(Boolean);
  let hidden = 0;
  let before = '';
  const shown = tokens.map((token, i) => {
    const [, open, core, close] = /^([([]*)(.*?)([)\],.;!?]*)$/.exec(token) ?? ['', '', token, ''];
    if (!core) return token;
    if (/^[-–—]+$/.test(core)) return token;
    if (isFixedToken(core, i === 0, before)) {
      if (!JOINING.has(core.toLowerCase())) before = core.toLowerCase();
      return open + core + close;
    }
    before = '';
    hidden += 1;
    const key = /^([a-z_]+)=\u0000$/.exec(core)?.[1];
    if (key && isFixedToken(key, false, '')) return `${key}=${HIDDEN}`;
    return HIDDEN + close.replace(/[^,.;]/g, '');
  });
  const telling = tokens.filter((token) => !JOINING.has(token.toLowerCase())).length;
  if (hidden > 0 && hidden * 2 >= telling && !shown.some((s) => s.includes('='))) return HIDDEN;
  return shown.join(' ').replace(/\[hidden\](?:[,.;]? \[hidden\])+/g, HIDDEN);
}

/** The faults with a fixed name in `text`, in that fixed wording; nothing else of it is repeated. */
function knownFaults(text: string): string {
  const found = KNOWN_FAULTS.flatMap(([pattern, name]) => (pattern.test(text) ? [name] : []));
  const os = /\bos error (\d{1,3})\b/i.exec(text)?.[1];
  const status = /\b(?:HTTP|status(?: code)?) ([1-5]\d\d)\b/i.exec(text)?.[1];
  if (os) found.push(`os error ${os}`);
  if (status) found.push(`HTTP ${status}`);
  return found.join(', ');
}

const oneLine = (text: string): string => text.slice(0, MAX_READ).replace(/[\s\u0000]+/g, ' ').trim();

/**
 * `text` with everything but the Pond's fixed wording hidden, on one line. After the first colon comes
 * what the Pond was given (a member, a device, a memory), which can be all ordinary words, so only a
 * known fault is read from there.
 */
export function maskLogText(text: string): string {
  const [opening, ...rest] = hideSpans(oneLine(text)).split(':');
  const given = rest.join(':').trim();
  const masked = [maskOpening(opening), given && (knownFaults(given) || HIDDEN)]
    .filter(Boolean)
    .join(': ')
    .replace(/^\[hidden\]: \[hidden\]$/, HIDDEN);
  return masked.length > MAX_LINE ? `${masked.slice(0, MAX_LINE).replace(/\s\S*$/, '')} ...` : masked;
}

/** The part of the Pond that wrote the line: a module path fixed in its source, never text from a home. */
export function logSource(source: string): string {
  return source.length <= 80 && /^[a-z][a-z0-9_]*(?:::[a-z][a-z0-9_]*)*$/.test(source) ? source : HIDDEN;
}

/** The two fields worth reading: `kind` is the Pond's own name for a fault, `error` its cause, which can quote anything. */
function causes(metadata: string | null): string[] {
  if (!metadata) return [];
  try {
    const fields = JSON.parse(metadata) as Record<string, unknown> | null;
    return [
      typeof fields?.kind === 'string' ? maskLogText(fields.kind) : '',
      typeof fields?.error === 'string' ? knownFaults(hideSpans(oneLine(fields.error))) : '',
    ];
  } catch {
    // Metadata that is not JSON is one more variable part, so it stays out.
    return [];
  }
}

/** The Pond's errors, newest first, one line each, with repeats counted rather than listed. */
export function errorLines(entries: LogEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.level.toUpperCase() !== 'ERROR') continue;
    const said = [maskLogText(entry.message), ...causes(entry.metadata)].filter((part) => part && part !== HIDDEN);
    const line = `${logSource(entry.source)}: ${said.join(' | ') || HIDDEN}`;
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return [...counts].slice(0, MAX_ERRORS).map(([line, count]) => (count > 1 ? `${line} (x${count})` : line));
}
