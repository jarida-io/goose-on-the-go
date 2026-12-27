/**
 * What the Pond saves as the text of speech it has no words for. It stands in for the recording, so
 * it is never shown, copied or sent as something a person said.
 */

/** `[spoken]` is what the room saved before it used a voice note's mark. */
export const VOICE_MARKS: readonly string[] = ['[Voice note]', '[spoken]'];

/**
 * A conversation's title without the mark. The Pond names a conversation by the first words of its
 * first message, so typed words sent with a voice note end in the mark, or in as much of it as fitted.
 */
export function titleWithoutVoiceMark(title: string): string {
  const at = title.lastIndexOf('[');
  if (at < 0) return title;
  const tail = title.slice(at).replace(/\s*…$/, '');
  return VOICE_MARKS.some((mark) => mark.startsWith(tail)) ? title.slice(0, at).trimEnd() : title;
}
