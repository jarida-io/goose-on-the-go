/**
 * Which cameras this phone shows mirrored. A home camera's picture is the scene as it is, which
 * is what a household checking a room or reading a parcel's label needs; a camera that faces the
 * person holding the phone can be mirrored here, like a selfie view, without changing what the
 * Pond sees or records. Set in each camera's options, kept on the phone, off until turned on.
 *
 * One store for the whole app, so a switch flipped in settings turns the live picture at once.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { Storage } from '@/services/storage';

/** `list` with `id` mirrored or not, and `previous` dropped when a camera was renamed. */
export function withMirror(list: readonly string[], id: string, on: boolean, previous?: string): string[] {
  const rest = list.filter((c) => c !== id && c !== previous);
  return on ? [...rest, id] : rest;
}

let mirrored: string[] = [];
let loaded = false;
const listeners = new Set<() => void>();

function publish(next: string[]) {
  mirrored = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function load() {
  if (loaded) return;
  loaded = true;
  void Storage.getJSON<unknown>('mirroredCameras').then((stored) => {
    if (Array.isArray(stored)) publish(stored.filter((c): c is string => typeof c === 'string'));
  });
}

export interface UseMirroredCameras {
  isMirrored: (cameraId: string) => boolean;
  /** Mirrors `cameraId` or not; `previous` is the name it had, when it was just renamed. */
  setMirrored: (cameraId: string, on: boolean, previous?: string) => void;
}

export function useMirroredCameras(): UseMirroredCameras {
  useEffect(load, []);
  const list = useSyncExternalStore(subscribe, () => mirrored);

  const setMirrored = useCallback((cameraId: string, on: boolean, previous?: string) => {
    const next = withMirror(mirrored, cameraId, on, previous);
    publish(next);
    void Storage.setJSON('mirroredCameras', next).catch((e: unknown) =>
      console.warn('[mirrored-cameras] could not keep the choice', e),
    );
  }, []);

  const isMirrored = useCallback((cameraId: string) => list.includes(cameraId), [list]);

  return { isMirrored, setMirrored };
}
