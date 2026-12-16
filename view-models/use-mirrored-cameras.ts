/**
 * Which cameras this phone shows mirrored. A home camera's picture is the scene as it is, which
 * is what a household checking a room or reading a parcel's label needs; a camera that faces the
 * person holding the phone can be mirrored here, like a selfie view, without changing what the
 * Pond sees or records. Kept on the phone, off for every camera until turned on.
 */

import { useCallback, useEffect, useState } from 'react';

import { Storage } from '@/services/storage';

/** `list` with `id` added when it is missing and removed when it is there. */
export function toggledMirror(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((c) => c !== id) : [...list, id];
}

export interface UseMirroredCameras {
  isMirrored: (cameraId: string) => boolean;
  toggle: (cameraId: string) => void;
}

export function useMirroredCameras(): UseMirroredCameras {
  const [mirrored, setMirrored] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void Storage.getJSON<unknown>('mirroredCameras').then((stored) => {
      if (live && Array.isArray(stored)) setMirrored(stored.filter((c): c is string => typeof c === 'string'));
    });
    return () => {
      live = false;
    };
  }, []);

  const toggle = useCallback((cameraId: string) => {
    setMirrored((current) => {
      const next = toggledMirror(current, cameraId);
      void Storage.setJSON('mirroredCameras', next).catch((e: unknown) =>
        console.warn('[mirrored-cameras] could not keep the choice', e),
      );
      return next;
    });
  }, []);

  const isMirrored = useCallback((cameraId: string) => mirrored.includes(cameraId), [mirrored]);

  return { isMirrored, toggle };
}
