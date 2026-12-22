import { firstReach } from '../remote-access';

let clock = 0;
const wait = async (ms: number) => { clock += ms; };
const slow = (answers: boolean[]) => jest.fn(async () => { clock += 3_000; return answers.length > 1 ? answers.shift()! : answers[0]; });
const go = (probe: () => Promise<boolean>, check = () => {}) => firstReach(probe, check, wait, () => clock);

beforeEach(() => {
  clock = 0;
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('firstReach', () => {
  it('keeps trying a route that does not answer at once', async () => {
    const probe = slow([false, false, true]);
    await expect(go(probe)).resolves.toBe(true);
    expect(probe).toHaveBeenCalledTimes(3);
  });

  it('gives up on a route that never answers', async () => {
    await expect(go(slow([false]))).resolves.toBe(false);
    expect(clock).toBeGreaterThanOrEqual(30_000);
    expect(clock).toBeLessThan(40_000);
  });

  it('never retries an answer it cannot trust', async () => {
    const probe = jest.fn(async () => { throw new Error('untrusted'); });
    await expect(go(probe)).rejects.toThrow('untrusted');
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('stops when the setup is cancelled', async () => {
    let checks = 0;
    const probe = slow([false]);
    await expect(go(probe, () => { if (++checks > 1) throw new Error('cancelled'); })).rejects.toThrow('cancelled');
    expect(probe).toHaveBeenCalledTimes(1);
  });
});
