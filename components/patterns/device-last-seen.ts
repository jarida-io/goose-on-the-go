/**
 * When the Pond last heard from a device, in words: "Last seen 3h ago", "Last open 2d ago" for a
 * dashboard window, "Never seen since 1 Dec" for one it has never heard from. Shared by the
 * Devices screen, the device sheet and the chat's devices card.
 */

import { useTranslation } from 'react-i18next';

import { useAgo } from '@/components/goose/hub-parts';
import { agoParts } from '@/models/news';
import type { Device } from '@/services/types';
import { isAppWindow } from '@/view-models/use-devices';

/** The part of a device these words are read from; a chat card's row carries the same fields. */
export type SeenDevice = Pick<Device, 'device_type' | 'last_seen' | 'registered_at'>;

export interface LastSeen {
  /** One short line for a card. */
  line: string;
  /** The sheet's field: its label, and the full date and time. */
  label: string;
  full: string;
}

/** The time `iso` names, or null when it is missing or not a time. */
function readTime(iso: string | null | undefined): Date | null {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

/** Reads a device's last-seen words. Null when the Pond sent no time that can be read. */
export function useLastSeen(): (device: SeenDevice) => LastSeen | null {
  const { t, i18n } = useTranslation();
  const ago = useAgo();
  return (device) => {
    const appWindow = isAppWindow(device);
    const label = t(appWindow ? 'devices.lastSeen.openLabel' : 'devices.lastSeen.seenLabel');
    const seen = readTime(device.last_seen);
    if (seen) {
      return {
        line:
          agoParts(seen.toISOString(), new Date()).unit === 'now'
            ? t(appWindow ? 'devices.lastSeen.openNow' : 'devices.lastSeen.seenNow')
            : t(appWindow ? 'devices.lastSeen.open' : 'devices.lastSeen.seen', { ago: ago(seen.toISOString()) }),
        label,
        full: seen.toLocaleString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
      };
    }
    const added = device.last_seen ? null : readTime(device.registered_at);
    if (!added) return null;
    return {
      line: t('devices.lastSeen.never', { date: added.toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' }) }),
      label,
      full: t('devices.lastSeen.neverSince', { date: added.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) }),
    };
  };
}
