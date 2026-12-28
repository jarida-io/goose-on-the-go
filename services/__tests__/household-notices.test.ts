/** The household's notices in the phone's shade, once the phone is no longer a member's. */

import { dismissHouseholdNotices, dismissMemberNotices, isHouseholdNotice } from '@/services/household-notices';

jest.mock('@/services/notifications-module', () => ({ notifications: null }));

const presented = (identifier: string, data: Record<string, unknown> | null) => ({ request: { identifier, content: { data }, trigger: null } });

function shade(list: unknown[]) {
  const dismissed: string[] = [];
  const module = {
    getPresentedNotificationsAsync: jest.fn(async () => list),
    dismissNotificationAsync: jest.fn(async (id: string) => void dismissed.push(id)),
  } as unknown as NonNullable<Parameters<typeof dismissHouseholdNotices>[0]>;
  return { dismissed, module };
}

it('knows this phone’s copy of a household notice by its mark, and a live one by its target', () => {
  expect(isHouseholdNotice({ target: 'phone-1', data: { audience: 'household', open: 'remote_access' } })).toBe(true);
  expect(isHouseholdNotice({ target: 'broadcast' })).toBe(true);
});

it('takes what carries no mark as this phone’s own, an older Pond’s copies among it', () => {
  for (const data of [undefined, null, 'household', {}, { audience: 'member' }]) expect(isHouseholdNotice({ target: 'phone-1', data })).toBe(false);
  expect(isHouseholdNotice({ target: 'local', data: { open: 'conversation' } })).toBe(false);
});

it('puts away the household’s and leaves the phone’s own', async () => {
  const { module, dismissed } = shade([
    presented('brief', { id: 'brief', category: 'info', household: true }),
    presented('mine', { id: 'mine', category: 'info' }),
    presented('reply-1', { id: 'reply-1', category: 'reply' }),
    presented('apns', null),
  ]);
  await expect(dismissHouseholdNotices(module)).resolves.toBe(1);
  expect(dismissed).toEqual(['brief']);
});

it('puts away all that was drawn for the member before, and leaves what the system drew', async () => {
  const { module, dismissed } = shade([
    presented('alarm:phone-1', { id: 'alarm:phone-1', category: 'alert', household: true }),
    presented('brief:phone-1', { id: 'brief:phone-1', category: 'info' }),
    presented('reply-1', { id: 'reply-1', category: 'reply' }),
    presented('apns', null),
    presented('service', {}),
  ]);
  await expect(dismissMemberNotices(module)).resolves.toBe(3);
  expect(dismissed).toEqual(['alarm:phone-1', 'brief:phone-1', 'reply-1']);
});

it('says when the shade cannot be read, and does not throw', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const { module } = shade([]);
  jest.mocked(module.getPresentedNotificationsAsync).mockRejectedValue(new Error('no'));
  await expect(dismissHouseholdNotices(module)).resolves.toBe(0);
  expect(warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ kind: 'household_notices' }));
  warn.mockRestore();
});
