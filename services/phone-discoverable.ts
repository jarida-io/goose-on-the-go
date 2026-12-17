/**
 * Making this phone discoverable to the Pond's Bluetooth scan. An Android phone answers a classic
 * Bluetooth inquiry, with its name, only while its Bluetooth settings screen is open or while it
 * was made discoverable on request; scanning from this app, that screen is never open. So the app
 * asks Android for a short discoverable window first; Android shows its own prompt, and the Pond's
 * scan runs once that prompt is answered. Measured on the Jetson on 2026-12-17: the phone was
 * invisible to the scan until discoverable, then found as "Emmanuel's A57".
 */
import { AppState, Linking, PermissionsAndroid, Platform, type AppStateStatus } from 'react-native';

export const REQUEST_DISCOVERABLE = 'android.bluetooth.adapter.action.REQUEST_DISCOVERABLE';
export const DISCOVERABLE_DURATION = 'android.bluetooth.adapter.extra.DISCOVERABLE_DURATION';

/** Long enough for the Pond's scan, which runs 12 s, with room for a slow answer. */
export const DISCOVERABLE_SECONDS = 120;

/** `asked`: Android showed its prompt and the person answered or let it be. */
export type DiscoverableOutcome = 'asked' | 'denied' | 'unsupported';

/**
 * Resolves once the app is in front again after Android's prompt, or at once if the prompt never
 * took the screen within `leaveWithinMs`, and at the latest after `answerWithinMs`.
 */
export function promptAnswered(leaveWithinMs = 3000, answerWithinMs = 30000): Promise<void> {
  return new Promise((resolve) => {
    let left = false;
    const done = () => {
      sub.remove();
      clearTimeout(neverLeft);
      clearTimeout(giveUp);
      resolve();
    };
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state !== 'active') left = true;
      else if (left) done();
    });
    const neverLeft = setTimeout(() => {
      if (!left) done();
    }, leaveWithinMs);
    const giveUp = setTimeout(done, answerWithinMs);
  });
}

export async function makePhoneDiscoverable(seconds = DISCOVERABLE_SECONDS): Promise<DiscoverableOutcome> {
  if (Platform.OS !== 'android') return 'unsupported';
  if (Number(Platform.Version) >= 31) {
    const answer = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE);
    if (answer !== PermissionsAndroid.RESULTS.GRANTED) return 'denied';
  }
  const answered = promptAnswered();
  await Linking.sendIntent(REQUEST_DISCOVERABLE, [{ key: DISCOVERABLE_DURATION, value: seconds }]);
  await answered;
  return 'asked';
}
