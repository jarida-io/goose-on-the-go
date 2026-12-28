/**
 * The shade when the phone stops being a member's: the household's notices leave it on a phone whose
 * member becomes a guest, and the phone's own stay. On one that becomes somebody else's, or nobody's,
 * all of them go. The list and its unread count are `use-notices.test.tsx`'s business.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { NotificationsProvider } from '@/providers/notifications-provider';
import { dismissHouseholdNotices, dismissMemberNotices } from '@/services/household-notices';
import type { Caller } from '@/models/caller';
import { setCaller } from '@/view-models/use-caller';

jest.mock('@/services/notification-delivery', () => ({ drainPending: jest.fn() }));
jest.mock('@/services/household-notices', () => ({
  dismissHouseholdNotices: jest.fn(async () => 0),
  dismissMemberNotices: jest.fn(async () => 0),
}));
let mockPairing = { paired: true, profileId: 'pairing-1' };
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ serverUrl: null, token: null, online: false, connectionState: 'local', ...mockPairing }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LIZ: Caller = { memberId: 'liz', role: 'member' };
let tree: ReactTestRenderer;

const become = (caller: Caller | undefined) => act(async () => setCaller(caller));

/** The phone's pairing changes, and with it goes what the Pond said of the last one, as `useCallerReader` does. */
const pair = (profileId: string, paired = true) =>
  act(async () => {
    mockPairing = { paired, profileId };
    setCaller(undefined);
    tree.update(<NotificationsProvider />);
  });

beforeEach(async () => {
  jest.mocked(dismissHouseholdNotices).mockClear();
  jest.mocked(dismissMemberNotices).mockClear();
  mockPairing = { paired: true, profileId: 'pairing-1' };
  await act(async () => {
    setCaller(LIZ);
    tree = create(<NotificationsProvider />);
  });
});

afterEach(async () => {
  await act(async () => {
    tree.unmount();
    setCaller(undefined);
  });
});

it('puts nothing away on a member’s phone', () => {
  expect(dismissHouseholdNotices).not.toHaveBeenCalled();
  expect(dismissMemberNotices).not.toHaveBeenCalled();
});

it('puts the household’s away when the member becomes a guest, and keeps their own', async () => {
  await become({ memberId: 'liz', role: 'guest' });
  expect(dismissHouseholdNotices).toHaveBeenCalledTimes(1);
  expect(dismissMemberNotices).not.toHaveBeenCalled();
});

it.each<[string, Caller]>([
  ['a guest’s', { memberId: 'sam', role: 'guest' }],
  ['another member’s', { memberId: 'sam', role: 'member' }],
  ['nobody’s', { memberId: null, role: null }],
])('keeps nothing Liz was sent once the owner makes the phone %s', async (_whose, caller) => {
  await become(caller);
  expect(dismissMemberNotices).toHaveBeenCalledTimes(1);
});

it('keeps nothing Liz was sent once the phone is unpaired, and all the next person is sent', async () => {
  await pair('', false);
  expect(dismissMemberNotices).toHaveBeenCalledTimes(1);
  await pair('pairing-2');
  await become({ memberId: 'sam', role: 'guest' });
  expect(dismissMemberNotices).toHaveBeenCalledTimes(1);
});

it('keeps nothing from a phone never linked to anybody once it is paired again for somebody', async () => {
  await become({ memberId: null, role: 'owner' });
  jest.mocked(dismissMemberNotices).mockClear();
  await pair('', false);
  await pair('pairing-2');
  await become({ memberId: 'sam', role: 'guest' });
  expect(dismissMemberNotices).toHaveBeenCalledTimes(1);
});

it('keeps everything while the same pairing is set up again, as when remote access is switched', async () => {
  await pair('');
  await pair('pairing-1');
  await become(LIZ);
  expect(dismissMemberNotices).not.toHaveBeenCalled();
});

it('empties the shade once when the phone is paired straight to somebody else', async () => {
  await pair('pairing-2');
  await become({ memberId: 'sam', role: 'guest' });
  expect(dismissMemberNotices).toHaveBeenCalledTimes(1);
});
