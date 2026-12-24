/**
 * The notices the app keeps. On a phone whose member becomes a guest, the household's leave the list,
 * the unread count and the shade, and the phone's own stay. On one that becomes somebody else's, or
 * nobody's, all of them go.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { NotificationsProvider, useNotifications } from '@/providers/notifications-provider';
import { dismissHouseholdNotices, dismissMemberNotices } from '@/services/household-notices';
import type { ServerNotification } from '@/services/notification-stream';
import type { Caller } from '@/models/caller';
import { setCaller } from '@/view-models/use-caller';

let mockDeliver: (n: ServerNotification) => void = () => {};
jest.mock('@/services/notification-delivery', () => ({
  drainPending: jest.fn(),
  onDelivered: (listener: (n: ServerNotification) => void) => {
    mockDeliver = listener;
    return () => {};
  },
}));
jest.mock('@/services/household-notices', () => ({
  ...jest.requireActual('@/services/household-notices'),
  dismissHouseholdNotices: jest.fn(async () => 0),
  dismissMemberNotices: jest.fn(async () => 0),
}));
let mockPairing = { paired: true, profileId: 'pairing-1' };
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ serverUrl: null, token: null, online: false, connectionState: 'local', ...mockPairing }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let seen: ReturnType<typeof useNotifications>;
function Probe() {
  const value = useNotifications();
  React.useEffect(() => {
    seen = value;
  });
  return null;
}

/** As the Pond queues them: every copy is addressed to this phone, and the household's says so in `data`. */
const own = (id: string): ServerNotification => ({ id: `${id}:phone-1`, target: 'phone-1', category: 'info', title: 't', body: 'b', timestamp: '' });
const household = (id: string): ServerNotification => ({ ...own(id), data: { audience: 'household' } });
const ids = () => seen.notifications.map((n) => n.id.split(':')[0]);

const LIZ: Caller = { memberId: 'liz', role: 'member' };
let tree: ReactTestRenderer;

const become = (caller: Caller | undefined) => act(async () => setCaller(caller));

const app = () => (
  <NotificationsProvider>
    <Probe />
  </NotificationsProvider>
);

/** The phone's pairing changes, and with it goes what the Pond said of the last one, as `useCallerReader` does. */
const pair = (profileId: string, paired = true) =>
  act(async () => {
    mockPairing = { paired, profileId };
    setCaller(undefined);
    tree.update(app());
  });

/** Two notices already read, then two that are not, on a phone that is Liz's. */
beforeEach(async () => {
  jest.mocked(dismissHouseholdNotices).mockClear();
  jest.mocked(dismissMemberNotices).mockClear();
  mockPairing = { paired: true, profileId: 'pairing-1' };
  await act(async () => {
    setCaller(LIZ);
    tree = create(app());
  });
  await act(async () => {
    mockDeliver(own('read'));
    mockDeliver(household('read-alarm'));
  });
  await act(async () => seen.markAllRead());
  await act(async () => {
    mockDeliver(household('alarm'));
    mockDeliver(own('brief'));
  });
});

afterEach(async () => {
  await act(async () => {
    tree.unmount();
    setCaller(undefined);
  });
});

it('shows a member both kinds, and puts nothing away', () => {
  expect(ids()).toEqual(['brief', 'alarm', 'read-alarm', 'read']);
  expect(seen.unreadCount).toBe(2);
  expect(dismissHouseholdNotices).not.toHaveBeenCalled();
  expect(dismissMemberNotices).not.toHaveBeenCalled();
});

it('puts the household’s away when the member becomes a guest, and keeps their own', async () => {
  await become({ memberId: 'liz', role: 'guest' });
  expect(ids()).toEqual(['brief', 'read']);
  expect(seen.unreadCount).toBe(1);
  expect(dismissHouseholdNotices).toHaveBeenCalledTimes(1);
  expect(dismissMemberNotices).not.toHaveBeenCalled();
});

/** Everything gone, from the list, the count and the shade. */
const nothingKept = () => {
  expect(ids()).toEqual([]);
  expect(seen.unreadCount).toBe(0);
  expect(dismissMemberNotices).toHaveBeenCalledTimes(1);
};

/** Everything where it was. */
const allKept = () => {
  expect(ids()).toEqual(['brief', 'alarm', 'read-alarm', 'read']);
  expect(seen.unreadCount).toBe(2);
  expect(dismissMemberNotices).not.toHaveBeenCalled();
};

it.each<[string, Caller]>([
  ['a guest’s', { memberId: 'sam', role: 'guest' }],
  ['another member’s', { memberId: 'sam', role: 'member' }],
  ['nobody’s', { memberId: null, role: null }],
])('keeps nothing Liz was sent once the owner makes the phone %s', async (_whose, caller) => {
  await become(caller);
  nothingKept();
});

it('keeps nothing Liz was sent once the phone is unpaired', async () => {
  await pair('', false);
  nothingKept();
});

it('keeps nothing from a phone never linked to anybody once it is paired again for somebody', async () => {
  await become({ memberId: null, role: 'owner' });
  jest.mocked(dismissMemberNotices).mockClear();
  await act(async () => mockDeliver(own('reply')));
  await pair('', false);
  await pair('pairing-2');
  await become({ memberId: 'sam', role: 'guest' });
  nothingKept();
});

it('keeps everything while the same pairing is set up again, as when remote access is switched', async () => {
  await pair('');
  await pair('pairing-1');
  await become(LIZ);
  allKept();
});

it('keeps what the next person is sent before the Pond has said who they are', async () => {
  await pair('pairing-2');
  await act(async () => mockDeliver(own('welcome')));
  await become({ memberId: 'sam', role: 'guest' });
  expect(ids()).toEqual(['welcome']);
  expect(dismissMemberNotices).toHaveBeenCalledTimes(1);
});
