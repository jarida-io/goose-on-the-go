import { AppState, Linking, PermissionsAndroid, Platform } from 'react-native';
import { DISCOVERABLE_DURATION, REQUEST_DISCOVERABLE, makePhoneDiscoverable, promptAnswered } from '../phone-discoverable';

type Listener = (state: string) => void;

describe('phone-discoverable', () => {
  let listeners: Listener[];

  beforeEach(() => {
    // React Native's own test setup mocks Linking.sendIntent; restoring a spy keeps its calls.
    jest.clearAllMocks();
    jest.useFakeTimers();
    listeners = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: Listener) => {
      listeners.push(l);
      return { remove: () => (listeners = listeners.filter((x) => x !== l)) };
    }) as never);
    Object.defineProperty(Platform, 'OS', { get: () => 'android', configurable: true });
    Object.defineProperty(Platform, 'Version', { get: () => 34, configurable: true });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('waits for the app to come back from Android\'s prompt', async () => {
    let done = false;
    const answered = promptAnswered().then(() => (done = true));
    listeners.forEach((l) => l('background'));
    await Promise.resolve();
    expect(done).toBe(false);
    listeners.forEach((l) => l('active'));
    await answered;
    expect(done).toBe(true);
    expect(listeners).toHaveLength(0);
  });

  it('goes on when the prompt never takes the screen', async () => {
    const answered = promptAnswered(3000, 30000);
    jest.advanceTimersByTime(3000);
    await expect(answered).resolves.toBeUndefined();
  });

  it('asks Android for a discoverable window once the permission is granted', async () => {
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
    const send = jest.spyOn(Linking, 'sendIntent').mockResolvedValue(undefined);
    const outcome = makePhoneDiscoverable(120);
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(3000);
    await expect(outcome).resolves.toBe('asked');
    expect(send).toHaveBeenCalledWith(REQUEST_DISCOVERABLE, [{ key: DISCOVERABLE_DURATION, value: 120 }]);
  });

  it('asks for nothing when the advertise permission is refused', async () => {
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    const send = jest.spyOn(Linking, 'sendIntent');
    await expect(makePhoneDiscoverable()).resolves.toBe('denied');
    expect(send).not.toHaveBeenCalled();
  });

  it('is not offered off Android', async () => {
    Object.defineProperty(Platform, 'OS', { get: () => 'ios', configurable: true });
    await expect(makePhoneDiscoverable()).resolves.toBe('unsupported');
  });
});
