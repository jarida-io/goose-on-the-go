/** What `/health` has to say for a route to be chosen. */
import { probePond } from '../pond-session';
import { PondTrustError, pondTrustFailed } from '../pond-trust';

jest.mock('../pond-trust', () => ({
  assertPondTrust: jest.fn(async () => undefined),
  configurePondTrust: jest.fn(async () => undefined),
  pondTrustFailed: jest.fn(async () => false),
  PondTrustError: class extends Error {},
}));

const url = 'https://192.168.1.2:4443';
const fetchMock = jest.fn();
beforeEach(() => {
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  fetchMock.mockReset();
  Object.defineProperty(globalThis, 'fetch', { value: fetchMock, configurable: true, writable: true });
});
afterEach(() => { jest.restoreAllMocks(); });

it.each([[200, true], [429, true], [403, false], [500, false], [503, false]])('takes a %s from the Pond as reachable: %s', async (status, reachable) => {
  fetchMock.mockResolvedValue(new Response('{}', { status }));
  expect(await probePond(url)).toBe(reachable);
});

it('takes no answer as unreachable, and a wrong key as a trust failure', async () => {
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  expect(await probePond(url)).toBe(false);
  jest.mocked(pondTrustFailed).mockResolvedValueOnce(true);
  await expect(probePond(url)).rejects.toBeInstanceOf(PondTrustError);
});

// Another request to the same address can start or be refused meanwhile, so the probe asks only about its own time.
it('asks for a refusal since the probe itself began', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
  fetchMock.mockImplementation(async () => { now.mockReturnValue(4_000); throw new TypeError('Network request failed'); });
  jest.mocked(pondTrustFailed).mockClear();
  await probePond(url);
  expect(pondTrustFailed).toHaveBeenCalledWith(url, 1_000);
});
