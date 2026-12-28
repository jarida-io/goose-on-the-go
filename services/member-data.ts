/**
 * What this phone keeps for the member it was paired for, cleared in one place.
 *
 * Every way of leaving a Pond comes through here: Unpair, Remove from this phone, and the Pond
 * signing the phone out because its member was removed. A new store of anything personal adds its
 * clearing to `STEPS`, so no way out can miss it.
 *
 * Not here: the pairing itself (`forgetPairing` in ServerProvider), and the shade, which the
 * notifications provider empties whenever the phone changes hands.
 */

import { resetAnsweredAsks } from './answered-asks';
import { forgetAllCards } from './card-cache';
import { chatOutbox } from './chat-outbox';
import { forgetAllThreads } from './chat-threads';
import { watchPlaces } from './geofence';
import { forgetKeptAdminKey } from './kept-admin-key';
import { forgetLongTasks } from './long-task-cache';
import { forgetMemberFiles } from './member-files';
import { forgetPhoneVoice, phoneVoices } from './phone-wake-voices';
import { forgetPondImages } from './pond-images';
import { forgetPushRegistration } from './push-token';
import { Storage, storageFamily } from './storage';
import { stopListening } from '@/view-models/news-player';
import { forgetKokoroVoiceNotes } from '@/view-models/use-kokoro-voice-note';

/** The voices taught here are of people on the Pond this phone has left. */
async function forgetTaughtVoices(): Promise<void> {
  for (const { profileId } of (await phoneVoices())?.people ?? []) await forgetPhoneVoice(profileId);
}

const STEPS: readonly (readonly [name: string, forget: () => unknown])[] = [
  // Played from outside any screen, so leaving the screens does not stop it.
  ['news_playing', stopListening],
  ['voice_notes', forgetKokoroVoiceNotes],
  // After the two above, which could still be using or writing one.
  ['files', forgetMemberFiles],
  // Conversations and drafts, and the messages waiting to be sent, which nobody is left to send.
  ['waiting_messages', () => chatOutbox.forget()],
  ['threads', forgetAllThreads],
  ['answered_asks', resetAnsweredAsks],
  ['tool_cards', forgetAllCards],
  ['long_tasks', forgetLongTasks],
  ['pictures', forgetPondImages],
  // The OS goes on watching the member's saved places until it is told to stop.
  ['places', () => watchPlaces([])],
  ['voices', forgetTaughtVoices],
  ['setup_drafts', () => storageFamily('setupDrafts').clear()],
  ['setup_checklist', () => storageFamily('setupChecklist').clear()],
  ['interview_offer', () => storageFamily('interviewOffer').clear()],
  // Its marker would send the next member's Pond every picture taken since the last one's.
  ['capture_sync', () => storageFamily('captureSync').clear()],
  ['interest_order', () => Storage.remove('interestOrder')],
  ['following_folded', () => Storage.remove('followingFolded')],
  // A key to My Pond opens only the Pond this phone has just left.
  ['admin_key', () => forgetKeptAdminKey()],
  // The next Pond has never been given this phone's push token, even though it has not changed.
  ['push_registration', forgetPushRegistration],
];

/** Clear all of it. One store that cannot be cleared is logged and never keeps the rest. */
export async function forgetMemberData(): Promise<void> {
  let failed = 0;
  for (const [name, forget] of STEPS) {
    try {
      await forget();
    } catch (e) {
      failed++;
      console.warn('[member] kept data could not be cleared', { kind: 'member_data', name, error: String(e) });
    }
  }
  console.info('[member] kept data cleared', { kind: 'member_data', stores: STEPS.length, failed });
}
