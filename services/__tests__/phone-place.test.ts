/**
 * "Tell Goose where this phone is": nothing while off; while on, a place name and a position rounded
 * to about 1 km. The phone's last known position comes first, a slow name never costs the position,
 * an old place is not sent, and a refused permission leaves it off.
 */

import { phonePlaceForTurn, phonePlaceEnabled, savePhonePlacePreference, wider } from '@/services/phone-place';

const mockLocation = {
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  reverseGeocodeAsync: jest.fn(),
};
jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: () => mockLocation.getForegroundPermissionsAsync(),
  requestForegroundPermissionsAsync: () => mockLocation.requestForegroundPermissionsAsync(),
  getLastKnownPositionAsync: (options: unknown) => mockLocation.getLastKnownPositionAsync(options),
  getCurrentPositionAsync: (options: unknown) => mockLocation.getCurrentPositionAsync(options),
  reverseGeocodeAsync: (coords: unknown) => mockLocation.reverseGeocodeAsync(coords),
  Accuracy: { Balanced: 3 },
}));
jest.mock('@/services/storage', () => ({ Storage: { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('@/services/api-client', () => ({ api: { setTurnPlace: jest.fn() } }));

const MINUTE = 60_000;
const at = { lat: -1.26, lon: 36.8 };
const westlands = { name: 'Westlands, Nairobi', at };
const position = () => ({ timestamp: Date.now(), coords: { latitude: -1.262345, longitude: 36.801234, accuracy: 30 } });
const never = () => new Promise(() => undefined);

beforeEach(async () => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { Storage } = jest.requireMock('@/services/storage');
  Storage.set.mockResolvedValue(undefined);
  mockLocation.getForegroundPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  mockLocation.getLastKnownPositionAsync.mockResolvedValue(null);
  mockLocation.getCurrentPositionAsync.mockImplementation(async () => position());
  mockLocation.reverseGeocodeAsync.mockResolvedValue([{ district: 'Westlands', subregion: 'Nairobi' }]);
  await savePhonePlacePreference(true);
});

afterEach(async () => {
  // A read a test left hanging gives up its turn, so the next test starts its own.
  await jest.advanceTimersByTimeAsync(31_000);
  jest.useRealTimers();
});

/** What a message would send, having waited no longer than the API client lets it. */
async function sent() {
  const place = phonePlaceForTurn();
  await jest.advanceTimersByTimeAsync(1_400);
  return Promise.race([place, Promise.resolve('too late')]);
}

it('names the place by locality and town, or the one there is', () => {
  expect(wider({ city: 'Westlands', subregion: 'Nairobi' } as never)).toBe('Westlands, Nairobi');
  expect(wider({ city: 'Nairobi', subregion: 'Nairobi' } as never)).toBe('Nairobi');
  expect(wider({ region: 'Kiambu' } as never)).toBe('Kiambu');
  expect(wider(undefined)).toBeNull();
});

it('reads and sends nothing while off', async () => {
  await savePhonePlacePreference(false);
  expect(await sent()).toBeUndefined();
  expect(mockLocation.getLastKnownPositionAsync).not.toHaveBeenCalled();
  expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
});

it('sends the name and a position of two decimals, and reads again only after five minutes', async () => {
  expect(await sent()).toEqual(westlands);
  await sent();
  expect(mockLocation.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(5 * MINUTE);
  await sent();
  expect(mockLocation.getCurrentPositionAsync).toHaveBeenCalledTimes(2);
});

it('takes a recent last known position rather than wait for a slow fix', async () => {
  mockLocation.getLastKnownPositionAsync.mockImplementation(async () => position());
  mockLocation.getCurrentPositionAsync.mockImplementation(never);
  expect(await sent()).toEqual(westlands);
  expect(mockLocation.getLastKnownPositionAsync).toHaveBeenCalledWith({ maxAge: 10 * MINUTE });
  expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
});

it('takes a fresh fix when the last known position cannot be read', async () => {
  mockLocation.getLastKnownPositionAsync.mockRejectedValue(new Error('off'));
  expect(await sent()).toEqual(westlands);
});

it('sends the position alone when the name is slow, and the name with the next message', async () => {
  let name!: (address: unknown) => void;
  mockLocation.reverseGeocodeAsync.mockReturnValue(new Promise((resolve) => (name = resolve)));
  expect(await sent()).toEqual({ at });
  name([{ district: 'Westlands', subregion: 'Nairobi' }]);
  expect(await sent()).toEqual(westlands);
  expect(mockLocation.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
});

it('shares one read between two messages', async () => {
  const both = Promise.all([phonePlaceForTurn(), phonePlaceForTurn()]);
  await jest.advanceTimersByTimeAsync(0);
  expect(await both).toEqual([westlands, westlands]);
  expect(mockLocation.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
});

it('starts another read once one that never answers has had its time', async () => {
  mockLocation.getCurrentPositionAsync.mockImplementationOnce(never);
  expect(await sent()).toBeUndefined();
  await jest.advanceTimersByTimeAsync(30_000);
  expect(await sent()).toEqual(westlands);
});

it('keeps a place through a failed read for fifteen minutes, then sends none', async () => {
  await sent();
  mockLocation.getCurrentPositionAsync.mockRejectedValue(new Error('no fix'));
  await jest.advanceTimersByTimeAsync(10 * MINUTE);
  expect(await sent()).toEqual(westlands);
  await jest.advanceTimersByTimeAsync(110 * MINUTE);
  expect(await sent()).toBeUndefined();
});

it('sends no old place once location is no longer allowed', async () => {
  await sent();
  mockLocation.getForegroundPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
  await jest.advanceTimersByTimeAsync(5 * MINUTE);
  expect(await sent()).toBeUndefined();
});

it('never logs the place or its position', async () => {
  await sent();
  const logged = JSON.stringify([...jest.mocked(console.info).mock.calls, ...jest.mocked(console.warn).mock.calls]);
  expect(logged).toContain('"from":"fresh"');
  expect(logged).not.toMatch(/Westlands|1\.26|36\.8/);
});

it('stays off when location is refused', async () => {
  await savePhonePlacePreference(false);
  mockLocation.getForegroundPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
  mockLocation.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
  await expect(savePhonePlacePreference(true)).resolves.toBe(false);
  expect(phonePlaceEnabled()).toBe(false);
});
