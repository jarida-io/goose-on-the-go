/**
 * What the paired Pond last said about its outside access, as a hint for the words shown when
 * mobile data has no way in. Kept up to date as the phone asks again at home.
 */

import { useEffect, useState } from 'react';

import { outsideAccessHint, type OutsideAccessHint } from '@/models/outside-access';
import { useServer } from '@/providers/server-provider';
import { onOutsideAccess, outsideAccessFor } from '@/services/outside-access';

export function useOutsideAccessHint(): OutsideAccessHint {
  const { pairedPin } = useServer();
  // Kept with the pin it was read for, so a new pairing never shows the last Pond's answer.
  const [read, setRead] = useState<{ pin: string; hint: OutsideAccessHint } | null>(null);

  useEffect(() => {
    if (!pairedPin) return;
    let live = true;
    const load = () => {
      void outsideAccessFor(pairedPin).then((access) => { if (live) setRead({ pin: pairedPin, hint: outsideAccessHint(access) }); });
    };
    load();
    const stop = onOutsideAccess(load);
    return () => { live = false; stop(); };
  }, [pairedPin]);

  return read && read.pin === pairedPin ? read.hint : 'unknown';
}
