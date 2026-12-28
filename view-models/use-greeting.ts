/**
 * Who a new conversation greets.
 *
 * The same person Home greets, from the same place: the household member
 * this device belongs to (`readMember`), by the display name the household
 * wrote ("Jerry"). pond-desktop reads `user_name` from `GET /settings`
 * instead, and that is the fallback here, but it is a setup field, often typed
 * in lower case, and the phone's two greetings disagreeing about the name is
 * worse than either spelling.
 *
 * That setting names the person who set the Pond up, so it is used only where they are the one
 * person the phone could be: the Pond counts a phone linked to nobody as the owner when it has one
 * member, and as nobody (`role` null) when it has several. A new chat on a visitor's phone used to
 * greet it by the owner's name. Where the Pond has not said, there is no name.
 *
 * No name at all is a greeting without one. A greeting that invented a name,
 * or used "there", would be the app claiming to know someone it does not.
 */

import { useEffect, useState } from 'react';

import { useServer } from '@/providers/server-provider';
import { api } from '@/services/api-client';
import { useCaller } from './use-caller';
import { readMember } from './use-household';

/** The name someone is called, not their full record. */
function firstName(name: string | null | undefined): string | null {
  return name?.trim().split(/\s+/)[0] || null;
}

export function useGreetingName(): string | null {
  const { hydrated } = useServer();
  const caller = useCaller();
  const onlyPerson = caller?.role === 'owner' && caller.memberId === null;
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    if (!hydrated) return;
    let live = true;
    void (async () => {
      // Never rejects: a failed or unsupported read is no member.
      let found = firstName((await readMember())?.displayName);
      if (!found && onlyPerson) {
        try {
          found = firstName(await api.userName());
        } catch {
          // No name is a greeting without one, not an error.
        }
      }
      if (live) setName(found);
    })();
    return () => {
      live = false;
    };
    // The member too: a phone that is linked, or stops being, is greeted afresh.
  }, [hydrated, onlyPerson, caller?.memberId]);

  return name;
}
