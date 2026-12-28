/** The Pond's first guess at a title keeps this many words, and this many characters. */
const TITLE_WORDS = 6;
const TITLE_CHARS = 60;

const unquote = (s: string) => s.replace(/^"+|"+$/g, '').replace(/^'+|'+$/g, '');

/**
 * The title the Pond gives a conversation after its first reply, made the same
 * way (`derive_title_from_text` in pond-core's chat service): the first six
 * words of the first question, quotes trimmed, sixty characters at most. Kept
 * identical so a new conversation's title bar says, from the moment it is
 * asked, what the wall will call it once the Pond has saved the turn. Empty
 * when there are no words.
 */
export function derivedTitle(text: string): string {
  const words = unquote(text.trim()).split(/\s+/).filter(Boolean).slice(0, TITLE_WORDS).join(' ');
  const title = unquote(words.trim()).trim();
  const chars = Array.from(title);
  if (chars.length <= TITLE_CHARS) return title;
  return `${chars.slice(0, TITLE_CHARS).join('').trimEnd()}…`;
}
