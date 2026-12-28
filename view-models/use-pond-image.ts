/**
 * One picture from the Pond for a row or a sheet: its data URI once it has loaded, and whether it
 * could not. Loaded through `services/pond-images.ts`, which keeps what it has read.
 */

import { useEffect, useState } from 'react';

import { useServer } from '@/providers/server-provider';
import { loadPondImage, peekPondImage } from '@/services/pond-images';

/** How long after a failed read the next one waits: doubling from the first to the last. */
const RETRY_FIRST_MS = 30_000;
const RETRY_LAST_MS = 10 * 60_000;

export interface PondImage {
  uri: string | null;
  failed: boolean;
}

/**
 * @param path The picture's Pond path, or null for an event that kept none.
 * @param again Ask again after a failed read, for a screen that stays up, as Home does.
 */
export function usePondImage(path: string | null, version = '', again = false): PondImage {
  const { hydrated } = useServer();
  const key = path === null ? null : `${path}#${version}`;
  const [loaded, setLoaded] = useState<{ key: string | null; uri: string | null; failed: boolean }>(() => ({
    key,
    uri: path === null ? null : peekPondImage(path, version),
    failed: false,
  }));

  // Another picture is not this one: start over, as the lists do for their own source.
  if (loaded.key !== key) {
    setLoaded({ key, uri: path === null ? null : peekPondImage(path, version), failed: false });
  }

  useEffect(() => {
    if (!hydrated || path === null || peekPondImage(path, version) !== null) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = (wait: number) =>
      loadPondImage(path, version).then(
        (uri) => live && setLoaded({ key: `${path}#${version}`, uri, failed: false }),
        () => {
          if (!live) return;
          setLoaded({ key: `${path}#${version}`, uri: null, failed: true });
          if (again) timer = setTimeout(() => void ask(Math.min(wait * 2, RETRY_LAST_MS)), wait);
        },
      );
    void ask(RETRY_FIRST_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [hydrated, path, version, again]);

  return { uri: loaded.key === key ? loaded.uri : null, failed: loaded.key === key && loaded.failed };
}
