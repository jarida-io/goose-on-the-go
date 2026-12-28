/**
 * A dashboard asking to become this member's (`GET /api/v1/device-links`). The pond lists only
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
