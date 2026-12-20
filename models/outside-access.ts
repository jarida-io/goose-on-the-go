/**
 * What the Pond said about its outside access, read at home so a phone that is away can still say
 * how to turn it on. Once outside access is off, a phone on mobile data can no longer ask.
 *
 * `enableFrom` lists where the household can turn it on, as codes the app puts into words:
 * `dashboard` (the Pond's own dashboard) and `ownerPhone` (the owner's phone, at home). The Pond
 * sends null while it is on.
 */

export interface OutsideAccess {
  /** Whether the Pond has outside access on, for any phone. */
  enabled: boolean;
  /** Where it can be turned on while it is off; empty when the Pond named nowhere this app knows. */
  enableFrom: ('dashboard' | 'ownerPhone')[];
}

/** Why mobile data has no way in, as far as the Pond's last answer at home tells. */
export type OutsideAccessHint =
  /** The Pond has it on; this phone was never set up for it. */
  | 'phone'
  /** The Pond has it off, and only its dashboard can turn it on. */
  | 'dashboard'
  /** The Pond has it off, and the owner's phone can turn it on too. */
  | 'owner_phone'
  /** Not known: the Pond has not said, or named nowhere this app knows. */
  | 'unknown';

const KNOWN = new Set(['dashboard', 'ownerPhone']);

/** Read the Pond's answer to `GET /api/v1/remote-access/configuration`; null when it is not one. */
export function parseOutsideAccess(config: unknown): OutsideAccess | null {
  if (!config || typeof config !== 'object') return null;
  const { enabled, enableFrom } = config as { enabled?: unknown; enableFrom?: unknown };
  if (typeof enabled !== 'boolean') return null;
  const codes = Array.isArray(enableFrom) ? enableFrom.filter((c): c is OutsideAccess['enableFrom'][number] => KNOWN.has(c)) : [];
  return { enabled, enableFrom: codes };
}

export function outsideAccessHint(access: OutsideAccess | null): OutsideAccessHint {
  if (!access) return 'unknown';
  if (access.enabled) return 'phone';
  if (access.enableFrom.includes('ownerPhone')) return 'owner_phone';
  return access.enableFrom.includes('dashboard') ? 'dashboard' : 'unknown';
}
