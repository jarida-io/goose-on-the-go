// A card names who made a schedule only where that means something: a home of several, a member the
// Pond still has. "Just me" needs this phone to be linked to one of them.

import React from 'react';
import { act, create } from 'react-test-renderer';

import '@/services/i18n';
import { api } from '@/services/api-client';
import type { Profile } from '@/services/types';
import { useScheduleMakers, type UseScheduleMakers } from '../use-schedule-makers';

jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, isScreenReal: () => true }) }));
// The poll is use-live.test.ts's business; here it is one read on mount.
jest.mock('../use-live', () => ({
  useLive: (read: () => Promise<unknown>, _delay: unknown, enabled = true) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      if (enabled) void read();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled]);
  },
}));
jest.mock('@/services/api-client', () => ({
  ApiError: class ApiError extends Error {},
  api: { listProfiles: jest.fn(), deviceSelf: jest.fn() },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const member = (id: string, display_name: string) => ({ id, display_name, avatar_emoji: '' }) as Profile;
const JERRY = member('jerry', 'Jerry');
const LIZ = member('liz', 'Liz');

async function read(members: Profile[], me: Profile | null): Promise<UseScheduleMakers> {
  jest.mocked(api.listProfiles).mockResolvedValue(members);
  jest.mocked(api.deviceSelf).mockResolvedValue({ device_id: 'phone', profile: me });
  let seen: UseScheduleMakers | undefined;
  function Reader() {
    const makers = useScheduleMakers();
    React.useEffect(() => {
      seen = makers;
    });
    return null;
  }
  await act(async () => {
    create(<Reader />);
  });
  return seen!;
}

it('names the maker, and says "you" for your own', async () => {
  const { madeBy, oneOfSeveral } = await read([JERRY, LIZ], LIZ);
  expect(madeBy('jerry')).toBe('Made by Jerry');
  expect(madeBy('liz')).toBe('Made by you');
  expect(oneOfSeveral).toBe(true);
});

it('names nobody for a household schedule or a member who has gone', async () => {
  const { madeBy } = await read([JERRY, LIZ], LIZ);
  expect(madeBy(null)).toBeNull();
  expect(madeBy(undefined)).toBeNull();
  expect(madeBy('gone')).toBeNull();
});

it('says nothing in a home of one, and offers no "just me" to a phone linked to nobody', async () => {
  const alone = await read([JERRY], JERRY);
  expect(alone.madeBy('jerry')).toBeNull();
  expect(alone.oneOfSeveral).toBe(false);
  expect((await read([JERRY, LIZ], null)).oneOfSeveral).toBe(false);
});
