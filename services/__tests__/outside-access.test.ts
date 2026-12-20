// What the Pond said about its outside access is kept with its pin, so it outlives a restart and
// is never read as another Pond's.

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  forgetOutsideAccess,
  onOutsideAccess,
  outsideAccessFor,
  rememberOutsideAccess,
  resetOutsideAccessCache,
} from '@/services/outside-access';

const PIN = 'sha256/aaaa';
const OTHER = 'sha256/bbbb';

beforeEach(async () => {
  resetOutsideAccessCache();
  await AsyncStorage.clear();
});

it('keeps the answer for the Pond that gave it, and no other', async () => {
  await rememberOutsideAccess(PIN, { enabled: false, enableFrom: ['dashboard'] });
  expect(await outsideAccessFor(PIN)).toEqual({ enabled: false, enableFrom: ['dashboard'] });
  expect(await outsideAccessFor(OTHER)).toBeNull();
});

it('reads it back after the app restarts', async () => {
  await rememberOutsideAccess(PIN, { enabled: true, enableFrom: null });
  resetOutsideAccessCache();
  expect(await outsideAccessFor(PIN)).toEqual({ enabled: true, enableFrom: [] });
});

it('ignores an answer that is not one, keeping the last', async () => {
  await rememberOutsideAccess(PIN, { enabled: false, enableFrom: ['dashboard'] });
  await rememberOutsideAccess(PIN, { error: 'nope' });
  expect(await outsideAccessFor(PIN)).toEqual({ enabled: false, enableFrom: ['dashboard'] });
});

it('tells a reader when a new answer is kept', async () => {
  const listener = jest.fn();
  const stop = onOutsideAccess(listener);
  await rememberOutsideAccess(PIN, { enabled: true });
  stop();
  await rememberOutsideAccess(PIN, { enabled: false });
  expect(listener).toHaveBeenCalledTimes(1);
});

it('forgets it with the pairing', async () => {
  await rememberOutsideAccess(PIN, { enabled: true });
  await forgetOutsideAccess();
  resetOutsideAccessCache();
  expect(await outsideAccessFor(PIN)).toBeNull();
});
