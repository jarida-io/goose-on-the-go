/**
 * Whether the Pond knows this phone's member is home, from `GET /api/v1/presence/phone`
 * (pond-api `phone_presence`): the Pond asks the linked phone for its name over Bluetooth each
 * minute, and counts its member home while it answers.
 */

export interface PhonePresence {
  linked: boolean;
  bluetooth_name?: string;
  home?: boolean;
  /** When the phone last answered, ISO 8601. */
  last_seen?: string | null;
}

/** The Pond's refusals a person can act on. */
const REFUSALS = [
  'phone_not_paired',
  'phone_name_ambiguous',
  'phone_linked_to_another',
  'device_has_no_member',
  'presence_members_only',
  'role_unavailable',
  'bluetooth_unavailable',
] as const;
type Refusal = (typeof REFUSALS)[number];

/** The `phonePresence.errors.*` key for a refused link, from the Pond's code. */
export function phonePresenceErrorKey(code: string | null | undefined): `phonePresence.errors.${Refusal}` | 'phonePresence.errors.failed' {
  const known = REFUSALS.find((refusal) => refusal === code);
  return known ? `phonePresence.errors.${known}` : 'phonePresence.errors.failed';
}

/** Whether the Pond refused for whose phone this is: a guest's, or nobody's. */
export function refusedAsVisitor(code: string | null | undefined): boolean {
  return code === 'presence_members_only' || code === 'device_has_no_member';
}

/** The `phonePresence.*` key that says where things stand. */
export function phonePresenceSummaryKey(status: PhonePresence | null): 'phonePresence.hint' | 'phonePresence.home' | 'phonePresence.notSeen' {
  if (!status?.linked) return 'phonePresence.hint';
  return status.home ? 'phonePresence.home' : 'phonePresence.notSeen';
}
