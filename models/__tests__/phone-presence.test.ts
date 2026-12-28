import { phonePresenceErrorKey, phonePresenceSummaryKey } from '@/models/phone-presence';

describe('phonePresenceErrorKey', () => {
  it('names each refusal the Pond sends, and falls back for anything else', () => {
    expect(phonePresenceErrorKey('phone_not_paired')).toBe('phonePresence.errors.phone_not_paired');
    expect(phonePresenceErrorKey('phone_name_ambiguous')).toBe('phonePresence.errors.phone_name_ambiguous');
    expect(phonePresenceErrorKey('device_has_no_member')).toBe('phonePresence.errors.device_has_no_member');
    expect(phonePresenceErrorKey('phone_linked_to_another')).toBe('phonePresence.errors.phone_linked_to_another');
    expect(phonePresenceErrorKey('presence_members_only')).toBe('phonePresence.errors.presence_members_only');
    expect(phonePresenceErrorKey('role_unavailable')).toBe('phonePresence.errors.role_unavailable');
    expect(phonePresenceErrorKey('something_new')).toBe('phonePresence.errors.failed');
    expect(phonePresenceErrorKey(null)).toBe('phonePresence.errors.failed');
  });
});

describe('phonePresenceSummaryKey', () => {
  it('explains the switch until it is on, then says home or not seen', () => {
    expect(phonePresenceSummaryKey(null)).toBe('phonePresence.hint');
    expect(phonePresenceSummaryKey({ linked: false })).toBe('phonePresence.hint');
    expect(phonePresenceSummaryKey({ linked: true, home: true })).toBe('phonePresence.home');
    expect(phonePresenceSummaryKey({ linked: true, home: false })).toBe('phonePresence.notSeen');
  });
});
