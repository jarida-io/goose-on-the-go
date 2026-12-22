import { askedKey, bondedOrder, isThisPhonesPond, listening, mayCallAgain, nextToAsk, nextToGreet, searchStart } from '@/models/pond-bluetooth';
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

describe('nextToAsk', () => {
  const heard = [pond('b2b2', -50)];

  it('asks nothing until the paired devices have been read', () => {
    expect(nextToAsk(null, heard, new Set())).toBeNull();
  });

  it('asks every paired device before anything heard over BLE', () => {
    const asked = new Set<string>();
    const order: (string | null)[] = [];
    for (let next = nextToAsk(['classic:A', 'classic:B'], heard, asked); next; next = nextToAsk(['classic:A', 'classic:B'], heard, asked)) {
      order.push(next.peripheral);
      asked.add(askedKey(next));
    }
    expect(order).toEqual(['classic:A', 'classic:B', 'p-b2b2']);
  });

  it('goes straight to BLE on a phone with nothing paired', () => {
    expect(nextToAsk([], heard, new Set())?.id).toBe('b2b2');
  });

  it('starts with the device that answered last time, while it is still paired', () => {
    expect(bondedOrder(['classic:A', 'classic:B'], 'classic:B')).toEqual(['classic:B', 'classic:A']);
    expect(bondedOrder(['classic:A'], 'classic:gone')).toEqual(['classic:A']);
    expect(bondedOrder(['classic:A'], null)).toEqual(['classic:A']);
  });
});

describe('mayCallAgain', () => {
  it('calls a Pond three times before the search fails', () => {
    expect([1, 2, 3].map(mayCallAgain)).toEqual([true, true, false]);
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
