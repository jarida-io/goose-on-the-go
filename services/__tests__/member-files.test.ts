// What the member heard and shared: the news stops with the pairing, and every file made for them goes,
// including one left by an earlier run and one whose sound was still on its way.

import { listenTo, useListening } from '@/view-models/news-player';
import { generateKokoroVoiceNote } from '@/view-models/use-kokoro-voice-note';

import { api } from '../api-client';
import { forgetMemberData } from '../member-data';
import { shareReportFile, shareReportPdf } from '../report-share';
import { showSnackbar } from '../snackbar';
import { cacheFile } from '../voice-io';

/** Every file on the phone, by its path. */
const mockDisk = new Set<string>();
jest.mock('expo-file-system', () => {
  const join = (parts: string[]) => parts.join('/');
  class Entry {
    uri: string;
    constructor(...parts: string[]) { this.uri = join(parts); }
  }
  return {
    Paths: { cache: 'file:///cache' },
    File: class extends Entry {
      get exists() { return mockDisk.has(this.uri); }
      create() { mockDisk.add(this.uri); }
      write() {}
      delete() { mockDisk.delete(this.uri); }
      async move(to: { uri: string }) { mockDisk.delete(this.uri); mockDisk.add(to.uri); }
    },
    Directory: class extends Entry {
      private inside() { return [...mockDisk].filter((path) => path.startsWith(`${this.uri}/`)); }
      get exists() { return this.inside().length > 0; }
      delete() { this.inside().forEach((path) => mockDisk.delete(path)); }
    },
  };
});
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => undefined) }));
jest.mock('expo-print', () => ({
  printToFileAsync: jest.fn(async () => {
    mockDisk.add('file:///cache/Print/1.pdf');
    return { uri: 'file:///cache/Print/1.pdf' };
  }),
}));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en', regionCode: 'KE' }] }));
const mockPlayer = { pause: jest.fn(), play: jest.fn(), release: jest.fn() };
jest.mock('../voice-io', () => ({ ...jest.requireActual('../voice-io'), newsAudio: () => mockPlayer }));
jest.mock('../snackbar', () => ({ showSnackbar: jest.fn() }));
jest.mock('../geofence', () => ({ watchPlaces: jest.fn(async () => 'granted') }));
jest.mock('../kept-admin-key', () => ({ forgetKeptAdminKey: jest.fn(async () => undefined) }));
jest.mock('../push-token', () => ({ forgetPushRegistration: jest.fn() }));
jest.mock('../phone-wake-voices', () => ({ phoneVoices: jest.fn(async () => null), forgetPhoneVoice: jest.fn() }));
// Reads the store itself, so no renderer is needed.
jest.mock('react', () => ({ ...jest.requireActual('react'), useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get() }));

const useNow = () => useListening()?.title ?? null;
const markdown = { mimeType: 'text/markdown', uti: 'net.daringfireball.markdown' };

beforeEach(() => {
  mockDisk.clear();
  mockDisk.add('file:///cache/speaker-model.onnx');
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('stops the news read aloud, whichever screen is showing', async () => {
  await listenTo('/digests/1/audio', 'Morning news for Grace', async () => new ArrayBuffer(4));
  expect(useNow()).toBe('Morning news for Grace');
  await forgetMemberData();
  expect(useNow()).toBeNull();
  expect(mockPlayer.release).toHaveBeenCalledTimes(1);
});

it('deletes the voice notes, the shared reports and what an earlier run left, and nothing else', async () => {
  jest.spyOn(api, 'speak').mockImplementation(async () => new ArrayBuffer(48));
  await generateKokoroVoiceNote('reply-1', 'The boat on Lake Naivasha leaves at nine.');
  await shareReportFile('naivasha-weekend.md', '# Naivasha', markdown);
  await shareReportPdf('naivasha-weekend.pdf', '<p>Naivasha</p>');
  // Held by no list in memory, as after a restart.
  cacheFile('voice-note', new Uint8Array(4));
  expect(mockDisk.size).toBe(5);

  await forgetMemberData();
  expect([...mockDisk]).toEqual(['file:///cache/speaker-model.onnx']);
});

it('keeps no voice note whose sound arrives after the sign-out', async () => {
  let arrive!: (wav: ArrayBuffer) => void;
  jest.spyOn(api, 'speak').mockImplementation(() => new Promise((resolve) => { arrive = resolve; }));
  const making = generateKokoroVoiceNote('reply-2', 'Ada, the boat leaves at nine.');
  await forgetMemberData();
  arrive(new ArrayBuffer(48));
  await making;
  expect([...mockDisk]).toEqual(['file:///cache/speaker-model.onnx']);
  expect(showSnackbar).not.toHaveBeenCalled();
});
