// Reports are kept until they are removed, and a link that will not open is an answer, not an error.

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { Linking } from 'react-native';

import type { Report } from '@/models/feedback';
import { keepReport, listReports, markOpened, openReportLink, removeReport } from '@/services/feedback-reports';

jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { fetch: jest.fn() } }));

const report: Report = { kind: 'problem', title: 'It stops', fields: { 'what-happened': 'It stops talking' } };
const online = (isConnected: boolean) => jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected } as never);

let logged: string[];

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  logged = [];
  for (const level of ['info', 'warn'] as const) jest.spyOn(console, level).mockImplementation((...args) => void logged.push(args.join(' ')));
  online(true);
});

it('keeps a report through opening until it is removed', async () => {
  const saved = await keepReport(report);
  expect(await listReports()).toEqual([{ ...saved, opened: false, report }]);

  await markOpened(saved);
  expect(await listReports()).toEqual([{ ...saved, opened: true, report }]);

  await removeReport(saved.id);
  expect(await listReports()).toEqual([]);
  expect(logged.join('\n')).not.toContain('It stops');
});

it('lists the newest first, and logs one it cannot read rather than hiding it silently', async () => {
  jest.useFakeTimers({ now: new Date('2026-12-20T10:00:00Z') });
  const older = await keepReport(report);
  jest.setSystemTime(new Date('2026-12-21T10:00:00Z'));
  const newer = await keepReport(report);
  jest.useRealTimers();
  await AsyncStorage.setItem('@goose/feedback-reports/odd', '{"report":');
  expect((await listReports()).map((r) => r.id)).toEqual([newer.id, older.id]);
  expect(logged.join('\n')).toContain('kind=unreadable_reports');
});

describe('opening the link', () => {
  const url = 'https://github.com/jarida-io/goose-in-a-pond/issues/new?title=Amina';

  it('hands it to the browser', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await expect(openReportLink(url)).resolves.toBe('opened');
    expect(open).toHaveBeenCalledWith(url);
  });

  it('opens nothing without a connection', async () => {
    online(false);
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await expect(openReportLink(url)).resolves.toBe('offline');
    expect(open).not.toHaveBeenCalled();
  });

  it('says so when nothing opens it, and keeps the report out of the log', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error(`Could not open ${url}`));
    await expect(openReportLink(url)).resolves.toBe('failed');
    expect(logged.join('\n')).toContain('kind=open_failed');
    expect(logged.join('\n')).not.toContain('Amina');
  });
});
