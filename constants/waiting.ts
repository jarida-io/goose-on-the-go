/**
 * How long something the person asked for may wait for the Pond and still be sent without asking
 * them again: a tapped device command, a chat message. After it, what they wanted may have changed.
 */
export const MAX_WAIT_MS = 10 * 60_000;
