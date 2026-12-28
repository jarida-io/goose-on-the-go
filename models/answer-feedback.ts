// What the Pond keeps of one member's feedback: their votes on answers, and whether each tool Goose
// used for them worked. Counts only; no vote is read back here.

import { record } from './me-read';

export interface AnswerFeedback {
  votes: number;
  toolOutcomes: number;
}

const whole = (raw: unknown): number | null => (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? raw : null);

/** Null when either count is missing: an unknown count is never shown as none. */
export function readAnswerFeedback(raw: unknown): AnswerFeedback | null {
  const r = record(raw);
  const votes = whole(r?.votes);
  const toolOutcomes = whole(r?.tool_outcomes);
  return votes === null || toolOutcomes === null ? null : { votes, toolOutcomes };
}
