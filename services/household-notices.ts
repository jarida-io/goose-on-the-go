/**
 * Notices this phone holds that whoever holds it now is not to see.
 *
 * The household's are the ones the Pond sends to everyone who lives there, such as an alarm or a
 * device that went offline. The Pond stops sending them to a guest's phone and to one linked to
 * nobody. What arrived before the role changed is this phone's to put away: the list the app keeps,
 * and the phone's own shade, where a notice outlives the app. When the phone becomes somebody else's,
 * everything the member before was sent goes, since a notice does not say which member it was for.
 */

import { notifications, type NotificationsModule } from './notifications-module';
import type { ServerNotification } from './notification-stream';

/** The target of a household notice streamed live, which has no copy of its own for this phone. */
const EVERYBODY = 'broadcast';

/**
 * Whether the Pond sent this to the whole household. The copy it keeps for each phone is addressed
 * to that phone, so only `data.audience` tells it from a notice for one member or one phone.
 *
 * An older Pond sends no such mark. Its copies are then taken as this phone's own and stay when the
 * phone becomes a guest's: the id has the same shape for both kinds, and hiding on a guess could
 * hide a notice that is the guest's.
 */
export function isHouseholdNotice(notification: Pick<ServerNotification, 'target' | 'data'>): boolean {
  if (notification.target === EVERYBODY) return true;
  return (notification.data as { audience?: unknown } | null | undefined)?.audience === 'household';
}

type Shade = Pick<NotificationsModule, 'getPresentedNotificationsAsync' | 'dismissNotificationAsync'>;

/**
 * Take the household's notices out of the shade, leaving this phone's own. `presentLocally` marks
 * them with `household`. Resolves how many went; never throws.
 */
export function dismissHouseholdNotices(Notifications: Shade | null = notifications): Promise<number> {
  return putAway('household_notices', (data) => data?.household === true, Notifications);
}

/**
 * Take every notice drawn for the member before out of the shade, finished replies among them, since
 * they open that member's conversations. `presentLocally` gives each a `category`; what the system
 * drew itself has none and stays. Resolves how many went; never throws.
 */
export function dismissMemberNotices(Notifications: Shade | null = notifications): Promise<number> {
  return putAway('member_notices', (data) => typeof data?.category === 'string', Notifications);
}

async function putAway(
  kind: 'household_notices' | 'member_notices',
  goes: (data: Record<string, unknown> | null | undefined) => boolean,
  Notifications: Shade | null,
): Promise<number> {
  if (!Notifications) return 0;
  let dismissed = 0;
  try {
    for (const { request } of await Notifications.getPresentedNotificationsAsync()) {
      if (!goes(request.content.data)) continue;
      await Notifications.dismissNotificationAsync(request.identifier);
      dismissed++;
    }
    if (dismissed > 0) console.info('[notifications] notices put away', { kind, dismissed });
  } catch (e) {
    console.warn('[notifications] could not put notices away', { kind, error: String(e) });
  }
  return dismissed;
}
