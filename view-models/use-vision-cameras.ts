/**
 * Which extra cameras are live and what each doorstep ear hears, read from `GET /vision/config`
 * every few seconds while the Cameras page is in front, and not at all while it is not.
 *
 * An ear's loudness is over the last second, so a slower read would show a number that no longer
 * means anything; five seconds is the floor every poll in this app keeps. Like the status card,
 * this reads a real Pond only once the server is known.
 */

import { useCallback, useRef, useState } from 'react';

import { useServer } from '@/providers/server-provider';
import { ApiError, api } from '@/services/api-client';
import type { VisionCameraStatus, VisionEar } from '@/services/types';
import { describeApiError } from './describe-error';
import { refusedForRole } from './use-caller';
import { MIN_POLL_MS, useLive } from './use-live';

/** How often the cameras' live state and loudness are read while the page is in front. */
export const VISION_CAMERAS_MS = MIN_POLL_MS;

export interface UseVisionCameras {
  /** The extra cameras as the Pond reports them, without passwords. */
  cameras: VisionCameraStatus[];
  ears: VisionEar[];
  /** When the Pond was last read, for the age of an ear's last speech; null before the first read. */
  readAt: number | null;
  /** The last read somebody asked for, or the first, failed. */
  error: string | null;
  /** The first read has not answered yet. */
  pending: boolean;
  actions: { refresh: () => Promise<void> };
}

/** @param wanted Whether to read at all, for a caller that needs this from an older Pond only. */
export function useVisionCameras(wanted = true): UseVisionCameras {
  const { hydrated } = useServer();
  const [cameras, setCameras] = useState<VisionCameraStatus[]>([]);
  const [ears, setEars] = useState<VisionEar[]>([]);
  const [readAt, setReadAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A Pond without the route answers 404 every time, so it is not asked again on this page.
  const [missing, setMissing] = useState(false);
  const loaded = useRef(false);

  const load = useCallback(async (loud: boolean) => {
    try {
      const config = await api.visionConfig();
      // A Pond older than doorstep listening answers without these: no cameras, no ears.
      setCameras(Array.isArray(config.vision_extra_cameras) ? config.vision_extra_cameras : []);
      setEars(Array.isArray(config.ears) ? config.ears : []);
      setReadAt(Date.now());
      loaded.current = true;
      setError(null);
    } catch (e) {
      const why = refusedForRole('vision', e);
      if (why !== null) {
        // The cameras and what they hear are the home's: nothing read before stays for a guest.
        setCameras([]);
        setEars([]);
        setReadAt(null);
        loaded.current = false;
        setError(why);
      } else if (e instanceof ApiError && e.status === 404) {
        // No live state or loudness to give; the list still edits through settings.
        console.warn('[vision] this Pond does not report its camera config; no live state or loudness shown');
        setMissing(true);
      } else if (loud || !loaded.current) {
        setError(describeApiError(e));
      } else {
        console.warn('[vision] camera config refresh failed; showing the last result', e instanceof ApiError ? e.status : 'network');
      }
    }
  }, []);

  const refresh = useCallback(() => load(true), [load]);

  useLive(() => load(false), VISION_CAMERAS_MS, wanted && hydrated && !missing);

  const pending = readAt === null && error === null && !missing;
  return { cameras, ears, readAt, error, pending, actions: { refresh } };
}
