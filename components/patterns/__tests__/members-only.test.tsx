/**
 * The pages about the home, on a phone that is a guest's or nobody's: each says why in its place and
 * asks the Pond for nothing it would refuse, and a page open when the role changes stops showing
 * what it had.
 */

import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import DevicesTab from '@/app/(stack)/devices';
import FacesScreen from '@/app/(stack)/faces';
import GooseConnectorScreen from '@/app/(stack)/goose-connector';
import GooseConnectorsScreen from '@/app/(stack)/goose-connectors';
import LogsScreen from '@/app/(stack)/logs';
import CamerasScreen from '@/app/(stack)/settings-cameras';
import VisionAutomationsScreen from '@/app/(stack)/vision-automations';
import VisionEventsScreen from '@/app/(stack)/vision-events';
import { InkChoice } from '@/components/ui/ink';
import type { Caller } from '@/models/caller';
import { readConnectors } from '@/models/connectors';
import { filterLabelKey } from '@/models/log';
import { SAMPLE_SETTINGS } from '@/models/pond-settings';
import { ThemeProvider } from '@/providers/theme-provider';
import { ApiError } from '@/services/api-client';
import i18n from '@/services/i18n';
import { setCaller } from '@/view-models/use-caller';

const mockAsked: string[] = [];
/** What the Pond answers by the name of the call; anything else never answers. */
let mockAnswers: Record<string, () => Promise<unknown>> = {};
jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  const api = new Proxy(
    {},
    {
      get: (_target, name: string) => {
        if (name === 'cameraSnapshotPath') return (id: string) => `/api/v1/camera/${id}/snapshot`;
        return (...args: unknown[]) => {
          mockAsked.push(name);
          return mockAnswers[name]?.() ?? new Promise(() => args);
        };
      },
    },
  );
  return { ...actual, api };
});
// lucide ships ES modules Jest does not transform; the glyphs are not under test.
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: 'SafeAreaView',
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({ push: jest.fn() }),
    useLocalSearchParams: () => ({ id: 'weather' }),
    useFocusEffect: (run: () => void) => useEffect(run, [run]),
    Stack: { Screen: () => null },
  };
});
jest.mock('@/providers/chrome-provider', () => ({ useChromeScroll: () => ({}), useBottomBarInset: () => 0 }));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn(), useChoice: () => jest.fn() }));
jest.mock('@/providers/snackbar-provider', () => ({ useSnackbar: () => ({ show: jest.fn() }) }));
jest.mock('@/services/install-id', () => ({ getInstallId: () => Promise.resolve('this-phone') }));
jest.mock('@/providers/server-provider', () => {
  const server = { hydrated: true, paired: true, connectionState: 'local', isScreenReal: () => true };
  return { useServer: () => server };
});
jest.mock('@/view-models/use-screen-active', () => ({ useScreenActive: () => true }));
// Each poll is one read on mount, and the test makes the next ones by hand.
const mockPolls = new Set<() => unknown>();
jest.mock('@/view-models/use-live', () => ({
  ...jest.requireActual('@/view-models/use-live'),
  useLive: (read: () => unknown, _delay: unknown, enabled = true) => {
    const { useEffect, useRef } = jest.requireActual<typeof import('react')>('react');
    const latest = useRef(read);
    useEffect(() => {
      latest.current = read;
    });
    useEffect(() => {
      if (!enabled) return;
      const run = () => latest.current();
      mockPolls.add(run);
      void run();
      return () => {
        mockPolls.delete(run);
      };
    }, [enabled]);
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GUEST: Caller = { memberId: 'sam', role: 'guest' };
const UNLINKED: Caller = { memberId: null, role: null };
const MEMBER: Caller = { memberId: 'liz', role: 'member' };
/** Linked to nobody in a home of one, which the Pond counts as that one person. */
const ALONE: Caller = { memberId: null, role: 'owner' };

const roleRefusal = () =>
  Promise.reject(new ApiError('x', 403, null, 'only for people who live here', { who_can_grant: 'owner', owners: ['Jerry'] }));
const NOT_LOADED = i18n.t('contentState.failedTitle');
const REFUSED = i18n.t('contentState.refusedTitle');
const ASK_JERRY = i18n.t('errors.ownerOnlyNamed', { owner: 'Jerry' });

let tree: ReactTestRenderer | undefined;

function words(node: ReactTestInstance): string {
  return node.children.map((n) => (typeof n === 'string' ? n : words(n))).join(' ');
}

async function show(caller: Caller | undefined, screen: React.ReactElement): Promise<string> {
  await act(async () => {
    setCaller(caller);
    tree = create(<ThemeProvider>{screen}</ThemeProvider>);
  });
  return words(tree!.root);
}

const pollAll = () => act(async () => mockPolls.forEach((run) => void run()));

beforeEach(() => {
  mockAsked.length = 0;
  mockAnswers = {};
  mockPolls.clear();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => {
    tree?.unmount();
    setCaller(undefined);
  });
  tree = undefined;
  jest.restoreAllMocks();
});

const PAGES: [string, React.ReactElement, string][] = [
  ['Cameras and vision', <CamerasScreen key="c" />, 'getSettings'],
  ['Vision events', <VisionEventsScreen key="e" />, 'listFaces'],
  ['Faces', <FacesScreen key="f" />, 'listFaces'],
  ['Vision automations', <VisionAutomationsScreen key="a" />, 'listFaces'],
  ['Activity', <LogsScreen key="l" />, 'listActivity'],
];

describe.each(PAGES)('%s', (_name, screen, read) => {
  it('tells a guest it is for the people who live here, and asks the Pond only who the phone is', async () => {
    expect(await show(GUEST, screen)).toContain(i18n.t('caller.guestTitle'));
    expect(new Set(mockAsked)).toEqual(new Set(['deviceSelf']));
  });

  it('offers a phone linked to nobody pairing again, and asks the Pond only who the phone is', async () => {
    const text = await show(UNLINKED, screen);
    expect(text).toContain(i18n.t('caller.unlinkedTitle'));
    expect(text).toContain(i18n.t('caller.linkPhone'));
    expect(new Set(mockAsked)).toEqual(new Set(['deviceSelf']));
  });

  it.each([['a member', MEMBER], ['the one person of a home of one', ALONE], ['a phone the Pond has not placed', undefined]])(
    'is read for %s',
    async (_who, caller) => {
      const text = await show(caller, screen);
      expect(text).not.toContain(i18n.t('caller.guestTitle'));
      expect(text).not.toContain(i18n.t('caller.unlinkedTitle'));
      expect(mockAsked).toContain(read);
    },
  );

  it('goes as soon as the phone becomes a guest’s', async () => {
    await show(MEMBER, screen);
    await act(async () => setCaller(GUEST));
    expect(words(tree!.root)).toContain(i18n.t('caller.guestTitle'));
    expect(mockPolls.size).toBe(0);
  });
});

it('explains the cameras on the Devices page rather than linking to them', async () => {
  const links = i18n.t('screens.visionEvents');
  const openCameras = () =>
    act(async () => tree!.root.findAllByType(InkChoice).find((n) => words(n).includes('Cameras'))!.props.onSelect());
  await show(GUEST, <DevicesTab />);
  await openCameras();
  expect(words(tree!.root)).toContain(i18n.t('caller.guestTitle'));
  expect(words(tree!.root)).not.toContain(links);
  await act(async () => setCaller(MEMBER));
  expect(words(tree!.root)).toContain(links);
});

/** The Pond refuses while this phone still believes it is a member's, and cannot be asked who it is. */
describe('a page refused after it was opened', () => {
  const event = {
    category: 'device',
    action: 'device.state_changed',
    timestamp: '2026-10-05T09:00:00Z',
    privacy_sensitivity: 'internal',
    attributes: { name: 'Front door' },
  };
  const faces = { available: true, default_threshold: 0.4, people: [{ profile_id: 'liz', name: 'Liz', enrollments: 2, threshold: null, last_enrolled_at: null }] };
  const sighting = { id: 1, camera_id: 'camera-1', event_type: 'person', confidence: 0.9, detected_at: '2026-10-05T09:00:00Z', acknowledged: false };
  const status = { cameras_enabled: true, vision_enabled: true, state: 'running', camera_id: 'camera-1', source: '/dev/video0', source_kind: 'discovered', fps: 1, last_frame_at: null, last_event_at: null, last_error: null, restarts: 0, classifier: { available: true }, faces: { available: true, enrolled_people: 0 }, event_listeners: 0 };
  const settings = { ...SAMPLE_SETTINGS, vision_camera_id: 'camera-1', vision_face_recognition_enabled: true };

  it.each<[string, React.ReactElement, Record<string, () => Promise<unknown>>, string]>([
    ['Activity', <LogsScreen key="l" />, { listActivity: async () => ({ events: [event] }) }, 'activity.empty'],
    ['Faces', <FacesScreen key="f" />, { listFaces: async () => faces, getSettings: async () => settings }, 'faces.unavailableTitle'],
    ['Vision events', <VisionEventsScreen key="e" />, { listCameraEvents: async () => [sighting], listFaces: async () => faces, getSettings: async () => settings }, 'visionEvents.emptyTitle'],
    ['Cameras and vision', <CamerasScreen key="c" />, { getSettings: async () => settings, visionStatus: async () => status, fetchImage: async () => 'data:image/jpeg;base64,AAAA' }, 'vision.openPrivacy'],
  ])('%s says it is refused, not that it failed, and keeps nothing it had', async (_name, screen, answers, empty) => {
    mockAnswers = answers;
    const before = await show(MEMBER, screen);
    expect(before).not.toContain(REFUSED);

    mockAnswers = { ...answers, deviceSelf: () => Promise.reject(new Error('offline')) };
    for (const name of ['listActivity', 'listFaces', 'listCameraEvents', 'visionStatus', 'fetchImage']) if (answers[name]) mockAnswers[name] = roleRefusal;
    mockAsked.length = 0;
    await pollAll();

    const after = words(tree!.root);
    expect(after).toContain(REFUSED);
    expect(after).toContain(ASK_JERRY);
    expect(after).not.toContain(NOT_LOADED);
    expect(after).not.toContain(i18n.t(empty as 'activity.empty'));
    expect(after).not.toContain('Liz');
    expect(tree!.root.findAll((n) => String((n.props.source as { uri?: string } | undefined)?.uri).startsWith('data:image'))).toHaveLength(0);
    expect(mockAsked).toContain('deviceSelf');
  });

  it('takes the owner’s log off the Problems tab, and offers no export of it', async () => {
    const row = { id: 1, timestamp: '2026-10-05 09:00:00', level: 'ERROR', source: 'pond_server', message: 'the hub went away', metadata: null };
    mockAnswers = { listActivity: async () => ({ events: [event] }), listLogs: async () => [row] };
    await show(ALONE, <LogsScreen />);
    const problems = i18n.t(filterLabelKey('error'));
    await act(async () => tree!.root.findAllByType(InkChoice).find((n) => words(n).includes(problems))!.props.onSelect());
    // The Pond's own line is under the row, which names the problem in plain words.
    const named = i18n.t('activity.problem.unknown.title');
    expect(words(tree!.root)).toContain(named);
    expect(words(tree!.root)).toContain(i18n.t('activity.export.button'));

    mockAnswers = { listLogs: roleRefusal, deviceSelf: () => Promise.reject(new Error('offline')) };
    await pollAll();
    const after = words(tree!.root);
    expect(after).toContain(REFUSED);
    expect(after).toContain(ASK_JERRY);
    for (const gone of [named, NOT_LOADED, i18n.t('activity.export.button'), i18n.t('activity.noProblems')]) expect(after).not.toContain(gone);
  });

  it('gives way to the guest’s page once the Pond says who the phone is', async () => {
    mockAnswers = { listActivity: roleRefusal, deviceSelf: async () => ({ device_id: 'p', profile: { id: 'sam', display_name: 'Sam' }, role: 'guest' }) };
    expect(await show(undefined, <LogsScreen />)).toContain(i18n.t('caller.guestTitle'));
  });
});

describe('Connectors', () => {
  const webhook = i18n.t('goose.webhook.make');
  const whoAreYou = () => Promise.reject(new ApiError('x', 409, null, 'who_are_you: this phone is not linked to a member yet'));

  it('tells a phone linked to nobody so, with no webhook to make and no failure', async () => {
    const text = await show(UNLINKED, <GooseConnectorsScreen />);
    expect(text).toContain(i18n.t('caller.unlinkedTitle'));
    expect(text).not.toContain(webhook);
    expect(text).not.toContain(NOT_LOADED);
    expect(new Set(mockAsked)).toEqual(new Set(['deviceSelf']));
  });

  it('says the same when the Pond answers first that it cannot tell whose the phone is', async () => {
    mockAnswers = { connectors: whoAreYou, listConnectors: whoAreYou, deviceSelf: () => Promise.reject(new Error('offline')) };
    const text = await show(undefined, <GooseConnectorsScreen />);
    expect(text).toContain(i18n.t('caller.unlinkedBody'));
    expect(text).not.toContain(webhook);
    expect(text).not.toContain(NOT_LOADED);
  });

  it('says so on a connector’s own page, which keeps nothing it had', async () => {
    const [weather] = readConnectors({ connectors: [{ id: 'weather', name: 'Weather', summary: 'The forecast.', status: 'available', kind: 'built_in' }] });
    mockAnswers = { connectors: async () => [weather] };
    expect(await show(MEMBER, <GooseConnectorScreen />)).toContain('The forecast.');

    mockAnswers = { connectors: whoAreYou, deviceSelf: () => Promise.reject(new Error('offline')) };
    await pollAll();
    const refused = words(tree!.root);
    expect(refused).toContain(REFUSED);
    expect(refused).toContain(i18n.t('caller.unlinkedBody'));
    expect(refused).not.toContain('The forecast.');
    expect(refused).not.toContain(NOT_LOADED);

    await act(async () => setCaller(UNLINKED));
    expect(words(tree!.root)).toContain(i18n.t('caller.linkPhone'));
    expect(mockPolls.size).toBe(0);
  });

  it('leaves a guest their own', async () => {
    mockAnswers = { connectors: async () => [], listConnectors: async () => [] };
    expect(await show(GUEST, <GooseConnectorsScreen />)).toContain(webhook);
  });
});
