// Send feedback: nothing is read or sent until the person asks, the diagnostics on screen are the ones
// in the link, and a report is kept until the person says it was sent.

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import React from 'react';
import { Linking } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { APP_VERSION } from '@/constants/app';
import '@/services/i18n';
import { api, ApiError } from '@/services/api-client';
import { copyText } from '@/services/clipboard';
import { currentSnackbar, resetSnackbar } from '@/services/snackbar';
import type { LogEntry, PondSettings } from '@/services/types';
import { useFeedback, type UseFeedback } from '@/view-models/use-feedback';

jest.mock('expo-device', () => ({ modelName: 'Pixel 9', deviceName: "Amina's phone", osName: 'Android', osVersion: '16' }));
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { fetch: jest.fn() } }));
jest.mock('@/services/clipboard', () => ({ copyText: jest.fn() }));
jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return { ...actual, api: { systemInfo: jest.fn(), getSettings: jest.fn(), listLogs: jest.fn() } };
});

const pond = jest.mocked(api);
const error: LogEntry = { id: 1, timestamp: '', level: 'ERROR', source: 'giap::trace', message: 'the engine failed for Amina', metadata: null };

let tree: ReactTestRenderer;
let latest: UseFeedback;

async function render() {
  const Probe = () => {
    latest = useFeedback();
    return null;
  };
  await act(async () => {
    tree = create(<Probe />);
  });
}

const write = (text: string) => act(async () => latest.actions.setField('what-happened', text));
/** The form the browser was asked to open, read back out of its link. */
const opened = () => new URL(jest.mocked(Linking.openURL).mock.calls.at(-1)![0]).searchParams;

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  resetSnackbar();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: true } as never);
  pond.systemInfo.mockResolvedValue({ hostname: 'kitchen-pond', version: '2.3.1' });
  pond.getSettings.mockResolvedValue({ chat_model: 'gemma-3-4b-it', user_name: 'Amina' } as PondSettings);
  pond.listLogs.mockResolvedValue([error]);
  await render();
});

afterEach(async () => {
  await act(async () => tree.unmount());
  jest.restoreAllMocks();
});

it('asks the Pond for nothing, and sends no diagnostics, unless they are turned on', async () => {
  await write('It stops');
  await act(() => latest.actions.open());
  expect(pond.systemInfo).not.toHaveBeenCalled();
  expect(pond.getSettings).not.toHaveBeenCalled();
  expect(pond.listLogs).not.toHaveBeenCalled();
  expect(opened().has('logs')).toBe(false);
});

it('sends the diagnostics exactly as shown, with nothing from the home in them', async () => {
  await write('It stops');
  await act(() => latest.actions.setDiagnostics(true));
  const shown = latest.data.fitted.report.fields.logs;
  expect(shown).toBe(`App version: ${APP_VERSION}\nPond version: 2.3.1\nPhone system: Android 16\nModel: gemma-3-4b-it\nRecent errors:\n- giap::trace: the engine failed for [hidden]`);
  await act(() => latest.actions.open());
  expect(opened().get('logs')).toBe(shown);
});

it('sends the diagnostics as the person changed them, and none once turned off', async () => {
  await write('It stops');
  await act(() => latest.actions.setDiagnostics(true));
  await act(async () => latest.actions.setField('logs', 'Pond version: 2.3.1'));
  expect(new URL(latest.data.fitted.url).searchParams.get('logs')).toBe('Pond version: 2.3.1');
  await act(() => latest.actions.setDiagnostics(false));
  expect(new URL(latest.data.fitted.url).searchParams.has('logs')).toBe(false);
});

it('leaves the errors out, and says so, when the Pond refuses them', async () => {
  pond.listLogs.mockRejectedValue(new ApiError('HTTP 403', 403, null));
  await act(() => latest.actions.setDiagnostics(true));
  expect(latest.data.errorsLeftOut).toBe(true);
  expect(latest.data.fitted.report.fields.logs).toContain('Recent errors: Not included');
  expect(latest.data.fitted.report.fields.logs).toContain('Pond version: 2.3.1');
});

it('still gives what the phone knows when the Pond cannot be reached', async () => {
  for (const call of [pond.systemInfo, pond.getSettings, pond.listLogs]) call.mockRejectedValue(new Error('unreachable'));
  await act(() => latest.actions.setDiagnostics(true));
  expect(latest.data.diagnostics).toBe('on');
  expect(latest.data.fitted.report.fields.logs).toBe(`App version: ${APP_VERSION}\nPond version: Not known\nPhone system: Android 16\nModel: Not known\nRecent errors: Not included`);
});

it('drops a read that finishes after diagnostics were turned off', async () => {
  let answer!: (rows: LogEntry[]) => void;
  pond.listLogs.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await write('It stops');
  let first!: Promise<void>;
  await act(async () => {
    first = latest.actions.setDiagnostics(true);
  });
  expect(latest.data.ready).toBe(false);
  await act(() => latest.actions.setDiagnostics(false));
  await act(async () => {
    answer([error]);
    await first;
  });
  expect(latest.data.diagnostics).toBe('off');
  expect(latest.data.fitted.report.fields.logs).toBeUndefined();
});

it('keeps an opened report until the person says it was sent', async () => {
  await write('It stops');
  await act(() => latest.actions.open());
  expect(latest.data.dirty).toBe(false);
  expect(latest.data.saved).toMatchObject([{ opened: true, report: { fields: { 'what-happened': 'It stops' } } }]);
  await act(() => latest.actions.sent(latest.data.saved[0]));
  expect(latest.data.saved).toEqual([]);
});

it.each([
  ['the browser does not open', () => jest.mocked(Linking.openURL).mockRejectedValue(new Error('no browser')), "Your browser didn't open"],
  ['there is no connection', () => jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: false } as never), "You're offline"],
])('keeps the report and says so when %s, and sends the same one later', async (_when, breakIt, said) => {
  breakIt();
  await write('It stops');
  await act(() => latest.actions.open());
  expect(currentSnackbar()).toMatchObject({ tone: 'danger', message: expect.stringContaining(said) });
  expect(latest.data.saved).toMatchObject([{ opened: false }]);

  jest.mocked(Linking.openURL).mockResolvedValue(true);
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: true } as never);
  await act(() => latest.actions.openSaved(latest.data.saved[0]));
  expect(opened().get('what-happened')).toBe('It stops');
  expect(latest.data.saved).toMatchObject([{ opened: true }]);
});

it('saves without opening anything, holding only what was shown', async () => {
  await write('It stops');
  await act(() => latest.actions.setDiagnostics(true));
  const shown = latest.data.fitted.report;
  await act(() => latest.actions.save());
  expect(Linking.openURL).not.toHaveBeenCalled();
  expect(latest.data.saved.map((s) => s.report)).toEqual([shown]);
  const stored = (await AsyncStorage.multiGet(await AsyncStorage.getAllKeys())).flat().join(' ');
  expect(stored).not.toMatch(/Amina|kitchen-pond/);
  expect(latest.data.diagnostics).toBe('off');
});

it('keeps the words on the page when the phone cannot store them', async () => {
  await write('It stops');
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('full'));
  await act(() => latest.actions.save());
  expect(currentSnackbar()?.tone).toBe('danger');
  expect(latest.data.draft.fields['what-happened']).toBe('It stops');

  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('full'));
  await act(() => latest.actions.open());
  expect(Linking.openURL).toHaveBeenCalledTimes(1);
  expect(currentSnackbar()?.message).toContain("couldn't keep a copy");
  expect(latest.data.draft.fields['what-happened']).toBe('It stops');
});

it('copies every word of a report too long for a link', async () => {
  jest.mocked(copyText).mockResolvedValue('copied');
  await write('w'.repeat(9_000));
  expect(latest.data.fitted.fit).toBe('tooLong');
  await act(() => latest.actions.copy(latest.data.draft));
  expect(jest.mocked(copyText).mock.calls[0][0]).toContain('w'.repeat(9_000));
  expect(currentSnackbar()?.tone).toBe('success');
});

it('asks about words written under the other kind, and keeps them when this one is saved', async () => {
  await write('It stops');
  await act(() => latest.actions.setDiagnostics(true));
  await act(async () => latest.actions.setKind('idea'));
  expect(latest.data.dirty).toBe(true);

  await act(async () => latest.actions.setField('what', 'A timer'));
  await act(() => latest.actions.save());
  expect(latest.data.saved).toMatchObject([{ report: { kind: 'idea', fields: { what: 'A timer' } } }]);
  expect(latest.data.draft.fields.what).toBeUndefined();
  expect(latest.data.dirty).toBe(true);

  await act(async () => latest.actions.setKind('problem'));
  expect(latest.data.draft.fields['what-happened']).toBe('It stops');
  expect(latest.data.diagnostics).toBe('on');
  expect(latest.data.fitted.report.fields.logs).toContain('Pond version: 2.3.1');
});

it('says when a saved report opens with its title alone, and offers the whole text', async () => {
  jest.mocked(copyText).mockResolvedValue('copied');
  await write('w'.repeat(9_000));
  await act(() => latest.actions.save());
  await act(() => latest.actions.openSaved(latest.data.saved[0]));
  expect(opened().has('what-happened')).toBe(false);
  expect(currentSnackbar()?.message).toContain('only the title filled in');
  await act(async () => currentSnackbar()?.action?.onPress());
  expect(jest.mocked(copyText).mock.calls[0][0]).toContain('w'.repeat(9_000));
});

it('says the phone is offline when the report could not be saved either', async () => {
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: false } as never);
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('full'));
  await write('It stops');
  await act(() => latest.actions.open());
  expect(currentSnackbar()).toMatchObject({ tone: 'danger', message: expect.stringMatching(/offline.*couldn't save/) });
  expect(latest.data.draft.fields['what-happened']).toBe('It stops');
});
