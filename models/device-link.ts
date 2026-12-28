/**
 * A dashboard asking to become a member's (`GET /api/v1/device-links`). The pond lists only
 * the requests the caller may answer: those naming this phone's member, or, for the main member,
 * any member. Approving makes the dashboard read that member's conversations.
 */
import { list, record, text, textOrNull, time } from './me-read';

export interface DeviceLinkRequest {
  id: string;
  deviceId: string;
  deviceName: string;
  /** The member it asks to become. */
  profileId: string | null;
  createdAt: string | null;
  expiresAt: string | null;
}

/** A request with whose it is worked out, so the main member is never told another's is their own. */
export interface WordedLinkRequest extends DeviceLinkRequest {
  /** It asks to become this phone's own member. */
  mine: boolean;
  /** The member's name when it is not this phone's; null when the pond's profiles do not say. */
  memberName: string | null;
}

/**
 * Work out whose each request is. With this phone's own member unknown (`me` null) none is called
 * its own: naming the member stays true whoever is reading.
 */
export function wordLinkRequests(
  requests: DeviceLinkRequest[],
  me: string | null,
  names: Readonly<Record<string, string>>,
): WordedLinkRequest[] {
  return requests.map((request) => {
    const mine = me !== null && request.profileId === me;
    const memberName = mine || !request.profileId ? null : names[request.profileId] || null;
    return { ...request, mine, memberName };
  });
}

export function readDeviceLinks(raw: unknown): DeviceLinkRequest[] {
  return list(record(raw)?.requests).flatMap((item) => {
    const r = record(item);
    const id = text(r?.id);
    if (!r || !id) return [];
    return [
      {
        id,
        deviceId: text(r.device_id),
        deviceName: text(r.device_name),
        profileId: textOrNull(r.profile_id),
        createdAt: time(r.created_at),
        expiresAt: time(r.expires_at),
      },
    ];
  });
}
