/** What the Pond says it did with a removed member's phones and dashboards. */
export interface RemovedMember {
  /** The devices it signed out, by name. Null from a Pond too old to sign any out. */
  signedOut: string[] | null;
  /** Phones and dashboards linked to nobody, which it cannot tell were theirs and leaves signed in. */
  unlinked: number;
}

/** Read `DELETE /profiles/{id}`'s answer without trusting its shape. */
export function readRemovedMember(body: unknown): RemovedMember {
  const answer = body && typeof body === 'object' ? (body as { signed_out?: unknown; unlinked_devices?: unknown }) : {};
  const devices = (answer.signed_out as { devices?: unknown } | null | undefined)?.devices;
  const count = answer.unlinked_devices;
  return {
    signedOut: Array.isArray(devices)
      ? devices.map((d: { name?: unknown } | null) => d?.name).filter((n): n is string => typeof n === 'string')
      : null,
    unlinked: typeof count === 'number' && Number.isInteger(count) && count > 0 ? count : 0,
  };
}
