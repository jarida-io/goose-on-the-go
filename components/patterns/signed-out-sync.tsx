import { useEffect, useRef } from 'react';
import { useRouter } from 'expo-router';

import { useServer } from '@/providers/server-provider';

/**
 * Leaves whatever screen is open when the Pond signs this phone out. The way to pairing is the tab
 * layout's redirect, which acts only while the tabs are in front, so a stack screen or a
 * conversation would otherwise stay up over it. A phone that starts signed out is already on the
 * tabs. Draws nothing.
 */
export function SignedOutSync() {
  const { hydrated, signedOut } = useServer();
  const router = useRouter();
  const before = useRef({ hydrated, signedOut });
  useEffect(() => {
    const was = before.current;
    before.current = { hydrated, signedOut };
    if (was.hydrated && !was.signedOut && signedOut) router.dismissTo('/(tabs)');
  }, [hydrated, signedOut, router]);
  return null;
}
