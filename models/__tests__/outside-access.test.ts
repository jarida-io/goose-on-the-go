// Reading what the Pond says about its outside access, and what that tells a phone with no way in.

import { outsideAccessHint, parseOutsideAccess } from '@/models/outside-access';

describe('the Pond\'s answer', () => {
  it('keeps the places this app can put into words', () => {
    expect(parseOutsideAccess({ enabled: false, enableFrom: ['dashboard', 'ownerPhone'] })).toEqual({
      enabled: false, enableFrom: ['dashboard', 'ownerPhone'],
    });
  });

  it('drops a place it does not know, and reads null as nowhere', () => {
    expect(parseOutsideAccess({ enabled: false, enableFrom: ['dashboard', 'smoke signal', 7] })?.enableFrom).toEqual(['dashboard']);
    expect(parseOutsideAccess({ enabled: true, enableFrom: null })).toEqual({ enabled: true, enableFrom: [] });
  });

  it('is not an answer without the switch', () => {
    expect(parseOutsideAccess(null)).toBeNull();
    expect(parseOutsideAccess({ enableFrom: ['dashboard'] })).toBeNull();
  });
});

describe('what it tells a phone with no way in', () => {
  it('says the phone was never set up when the Pond has it on', () => {
    expect(outsideAccessHint({ enabled: true, enableFrom: [] })).toBe('phone');
  });

  it('names the owner\'s phone when the Pond offers it, and the dashboard otherwise', () => {
    expect(outsideAccessHint({ enabled: false, enableFrom: ['dashboard', 'ownerPhone'] })).toBe('owner_phone');
    expect(outsideAccessHint({ enabled: false, enableFrom: ['dashboard'] })).toBe('dashboard');
  });

  it('claims nothing when the Pond has not said, or named nowhere it knows', () => {
    expect(outsideAccessHint(null)).toBe('unknown');
    expect(outsideAccessHint({ enabled: false, enableFrom: [] })).toBe('unknown');
  });
});
