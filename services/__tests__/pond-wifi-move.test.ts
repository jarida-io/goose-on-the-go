import { ApiError } from '../api-client';
import { movePondWifi, type PondWifiMoveDeps } from '../pond-wifi-move';

type Reading = { ssid: string | null; state: string } | Error;

const on = (ssid: string, state = 'connected') => ({ ssid, state });
const silent = new Error('timed out');
const hangs = () => new Promise<never>(() => {});

function pond(join: PondWifiMoveDeps['join'], readings: Reading[]) {
  let clock = 0;
  const find = jest.fn(async () => null);
  const run = movePondWifi('hotspot', {
    join,
    find,
    status: async () => {
      const next = readings.length > 1 ? readings.shift()! : readings[0];
      if (next instanceof Error) throw next;
      return next;
    },
    wait: async (ms) => { clock += ms; },
    now: () => clock,
  });
  return { run, find, elapsed: () => clock };
}

beforeEach(() => { jest.spyOn(console, 'info').mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

describe('movePondWifi', () => {
  it('is joined as soon as the Pond says so, when the reply to the join never comes', async () => {
    const { run, find, elapsed } = pond(hangs, [on('home'), silent, on('hotspot')]);
    await expect(run).resolves.toEqual({ kind: 'joined' });
    expect(find).toHaveBeenCalledTimes(1);
    expect(elapsed()).toBeLessThan(10_000);
  });

  it('does not call a lost reply a failure', async () => {
    const { run } = pond(() => Promise.reject(new TypeError('Network request failed')), [silent, on('hotspot')]);
    await expect(run).resolves.toEqual({ kind: 'joined' });
  });

  it("gives the Pond's own reason when it refuses", async () => {
    const { run } = pond(() => Promise.reject(new ApiError('join', 422, null, 'wrong_password')), [on('home')]);
    await expect(run).resolves.toEqual({ kind: 'refused', code: 'wrong_password' });
  });

  it('waits while the Pond has not left yet, and while it is still connecting', async () => {
    const { run } = pond(hangs, [on('home'), on('home'), silent, on('hotspot', 'connecting'), on('hotspot')]);
    await expect(run).resolves.toEqual({ kind: 'joined' });
  });

  it('is refused when the Pond comes back on the network it left', async () => {
    const { run } = pond(hangs, [silent, on('home')]);
    await expect(run).resolves.toEqual({ kind: 'refused', code: null });
  });

  it('says it lost sight of the Pond, not that the join failed, when it is not found again', async () => {
    const { run } = pond(hangs, [silent]);
    await expect(run).resolves.toEqual({ kind: 'unseen' });
  });
});
