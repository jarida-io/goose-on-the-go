// Leaving a Pond clears everything kept for its member, and one store that fails keeps none of the rest.

import AsyncStorage from '@react-native-async-storage/async-storage';

import { askAnsweredIn, markAskAnswered } from '../answered-asks';
import { chatOutbox } from '../chat-outbox';
import { watchPlaces } from '../geofence';
import { forgetKeptAdminKey } from '../kept-admin-key';
import { forgetMemberData } from '../member-data';
import { forgetPhoneVoice } from '../phone-wake-voices';
import { forgetPushRegistration } from '../push-token';
import { Storage, storageFamily } from '../storage';

jest.mock('../geofence', () => ({ watchPlaces: jest.fn(async () => 'granted') }));
jest.mock('../kept-admin-key', () => ({ forgetKeptAdminKey: jest.fn(async () => undefined) }));
jest.mock('../push-token', () => ({ forgetPushRegistration: jest.fn() }));
jest.mock('../phone-wake-voices', () => ({
  phoneVoices: jest.fn(async () => ({ people: [{ profileId: 'ada', takes: 5 }, { profileId: 'grace', takes: 5 }] })),
  forgetPhoneVoice: jest.fn(async () => undefined),
}));

it('clears every store, though one of them cannot be, and keeps this phone’s own preferences', async () => {
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.mocked(watchPlaces).mockRejectedValueOnce(new Error('no module'));
  const families = ['toolCards', 'setupDrafts', 'setupChecklist', 'interviewOffer', 'captureSync'] as const;
  for (const family of families) await storageFamily(family).setJSON('ada', { kept: true });
  await Storage.setJSON('interestOrder', ['chess']);
  await Storage.setJSON('followingFolded', { chess: true });
  await Storage.set('themePreference', 'dark');
  markAskAnswered('s1', { batchId: null, text: 'typed' });

  const waiting = jest.spyOn(chatOutbox, 'forget');

  await forgetMemberData();

  expect(await AsyncStorage.getAllKeys()).toEqual(['@goose/theme-preference']);
  expect(askAnsweredIn('s1')).toBeNull();
  expect(waiting).toHaveBeenCalledTimes(1);
  expect(watchPlaces).toHaveBeenCalledWith([]);
  expect(jest.mocked(forgetPhoneVoice).mock.calls).toEqual([['ada'], ['grace']]);
  expect(forgetKeptAdminKey).toHaveBeenCalledTimes(1);
  expect(forgetPushRegistration).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ kind: 'member_data', name: 'places' }));
  jest.restoreAllMocks();
});
