import { isThisPhonesPond, listening, nextToGreet, searchStart } from '@/models/pond-bluetooth';
import type { NearbyPond } from '@/models/nearby-pond';

const pond = (id: string, rssi: number | null, peripheral: string | null = `p-${id}`): NearbyPond => ({
  id,
  peripheral,
  rssi,
  url: null,
  pin: null,
  hostname: null,
  seenAt: 0,
});

describe('nextToGreet', () => {
  it('asks the strongest advertiser not asked yet', () => {
    const heard = [pond('a1a1', -80), pond('b2b2', -50), pond('c3c3', -60)];
    expect(nextToGreet(heard, new Set())?.id).toBe('b2b2');
    expect(nextToGreet(heard, new Set(['b2b2']))?.id).toBe('c3c3');
  });

  it('skips a Pond only seen on the network, and returns nothing once all were asked', () => {
    const heard = [pond('a1a1', -40, null), pond('b2b2', -70)];
    expect(nextToGreet(heard, new Set())?.id).toBe('b2b2');
    expect(nextToGreet(heard, new Set(['b2b2']))).toBeNull();
  });

  it('puts an advertiser with no signal reading last', () => {
    expect(nextToGreet([pond('a1a1', null), pond('b2b2', -90)], new Set())?.id).toBe('b2b2');
  });
});

describe('isThisPhonesPond', () => {
  it('is this phone\'s Pond only when it is claimed and answers with the saved pin', () => {
    expect(isThisPhonesPond({ claimed: true, pin: 'sha256/abc=' }, 'sha256/abc=')).toBe(true);
    expect(isThisPhonesPond({ claimed: true, pin: 'sha256/other=' }, 'sha256/abc=')).toBe(false);
    expect(isThisPhonesPond({ claimed: false, pin: 'sha256/abc=' }, 'sha256/abc=')).toBe(false);
    expect(isThisPhonesPond({ claimed: true, pin: 'sha256/abc=' }, null)).toBe(false);
    expect(isThisPhonesPond(null, 'sha256/abc=')).toBe(false);
  });

  it('still answers a Pond heard after the search said nothing did', () => {
    expect(listening({ kind: 'looking' })).toBe(true);
    expect(listening({ kind: 'notFound' })).toBe(true);
    expect(listening({ kind: 'resuming', pondId: 'fbc2' })).toBe(false);
    expect(listening({ kind: 'failed', reason: 'connection' })).toBe(false);
  });

  it('says "not paired" only once the saved pairing has been read', () => {
    expect(searchStart(false, false)).toEqual({ kind: 'looking' });
    expect(searchStart(true, true)).toEqual({ kind: 'looking' });
    expect(searchStart(true, false)).toEqual({ kind: 'failed', reason: 'notPaired' });
  });
});
