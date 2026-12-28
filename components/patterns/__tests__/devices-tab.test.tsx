/**
 * What a card on the Devices tab says about a device's state: a dashboard window is open or not,
 * and only a phone or a smart-home device that cannot be reached is offline. What a guest is refused
 * is left out or explained, and another phone's row opens without anything to edit. And that the
 * header's refresh reads the dashboards asking to be linked too.
 *
 * Lives here rather than beside the screen because a file under `app/` is a route.
 */

import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import DevicesTab from '@/app/(stack)/devices';
import { GRoundButton } from '@/components/ui/g-round-button';
import { Colors } from '@/constants/colors';
import { ThemeProvider } from '@/providers/theme-provider';
import i18n from '@/services/i18n';
import type { Device } from '@/services/types';
import { InkChoice, InkInput, InkSwitch } from '@/components/ui/ink';
import { setCaller } from '@/view-models/use-caller';
import type { UseDevices } from '@/view-models/use-devices';

// lucide ships ES modules Jest does not transform; the glyph is not under test.
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
// The header is drawn in place, since there is no navigator here to draw it.
jest.mock('expo-router', () => ({
  useFocusEffect: () => undefined,
  useRouter: () => ({ push: jest.fn() }),
  Stack: { Screen: ({ options }: { options: { headerRight: () => React.ReactNode } }) => options.headerRight() },
}));
jest.mock('@/services/install-id', () => ({ getInstallId: () => Promise.resolve('this-phone') }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});
jest.mock('@/providers/chrome-provider', () => ({ useChromeScroll: () => ({}), useBottomBarInset: () => 0 }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, connectionState: 'local' }) }));

// The pairing lock's row reads the Pond on focus, which this test's router has none of.
jest.mock('@/view-models/use-pairing-lock', () => ({ usePairingLockSummary: () => ({ data: null, actions: { refresh: jest.fn() } }) }));

const mockRefreshLinks = jest.fn();
jest.mock('@/view-models/use-device-links', () => ({
  useDeviceLinks: () => ({ requests: [], busy: null, error: null, refresh: mockRefreshLinks, approve: jest.fn(), decline: jest.fn() }),
}));

let mockDevices: Device[] = [];
let mockNoAccess: ReadonlySet<string> = new Set();
jest.mock('@/view-models/use-devices', () => {
  const actual = jest.requireActual('@/view-models/use-devices');
  return {
    ...actual,
    useDevices: (): UseDevices => ({
      data: {
        devices: mockDevices,
        rooms: actual.groupByRoom(mockDevices, []),
        roomTabs: [],
        roomsEditable: true,
        onlineCount: mockDevices.filter((d) => d.is_online).length,
        powerById: {},
        waitingById: {},
        noAccess: mockNoAccess,
        queued: [],
        matter: null,
        staleFor: null,
      },
      loading: false,
      failed: false,
      error: null,
      actions: { refresh: jest.fn() } as unknown as UseDevices['actions'],
    }),
  };
});

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  mockNoAccess = new Set();
  act(() => setCaller(undefined));
});

async function open(devices: Device[]) {
  mockDevices = devices;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <ThemeProvider>
        <DevicesTab />
      </ThemeProvider>,
    );
  });
  return tree;
}

const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map((t) => t.props.children);

/** The words under the card's name, and the colour they are drawn in. */
async function cardState(device: Device) {
  const tree = await open([device]);
  const said = [i18n.t('devices.app.open'), i18n.t('devices.app.notOpen'), i18n.t('common.offline')];
  const node = tree.root.findAllByType(Text).find((t) => said.includes(t.props.children));
  return { words: node?.props.children, color: StyleSheet.flatten(node?.props.style).color };
}

const light = Colors.light;

it('says a closed dashboard is not open, in the ordinary colour rather than the offline one', async () => {
  const closed = await cardState({ id: 'dash', name: 'Pond dashboard', device_type: 'desktop', is_online: false });
  expect(closed.words).toBe(i18n.t('devices.app.notOpen'));
  expect(closed.color).toBe(light.textSecondary);
});

it('says an open dashboard is open', async () => {
  const open = await cardState({ id: 'dash', name: 'Pond dashboard', device_type: 'desktop', is_online: true });
  expect(open.words).toBe(i18n.t('devices.app.open'));
});

it('still calls an unreachable phone or device offline, muted', async () => {
  for (const device_type of ['gotg', 'light']) {
    const gone = await cardState({ id: device_type, name: 'Away', device_type, is_online: false });
    expect(gone.words).toBe(i18n.t('common.offline'));
    expect(gone.color).toBe(light.textTertiary);
  }
});

describe('when a device was last heard from', () => {
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const lock: Device = { id: 'door', name: 'Door', device_type: 'lock', is_online: false, registered_at: '2026-12-01T09:00:00Z' };

  it('is a line of its own under an unreachable device and a closed dashboard', async () => {
    expect(texts(await open([{ ...lock, last_seen: hoursAgo(3) }]))).toContain('Last seen 3h ago');
    expect(texts(await open([{ ...lock, device_type: 'desktop', last_seen: hoursAgo(49) }]))).toContain('Last open 2d ago');
    expect(texts(await open([{ ...lock, last_seen: hoursAgo(0) }]))).toContain('Last seen just now');
  });

  it('says since when for one never heard from', async () => {
    expect(texts(await open([{ ...lock, last_seen: null }]))).toContain('Never seen since Dec 1');
  });

  it('is left out for an online device, and when the Pond sent nothing that can be read', async () => {
    const quiet: Device[] = [
      { ...lock, is_online: true, last_seen: hoursAgo(0) },
      { ...lock, registered_at: undefined },
      { ...lock, last_seen: 'soon' },
    ];
    for (const device of quiet) {
      expect(texts(await open([device])).filter((words) => /^(Last|Never) /.test(String(words)))).toEqual([]);
    }
  });

  it.each([
    ['the sheet that edits it', 'owner'],
    ['the sheet that only shows it', 'guest'],
  ] as const)('is written out in full on %s', async (_sheet, role) => {
    act(() => setCaller({ memberId: 'amina', role }));
    const last_seen = '2026-12-20T09:14:00Z';
    const tree = await open([{ ...lock, last_seen }]);
    const card = tree.root.findAll((n) => n.props.onEdit && n.props.device?.id === lock.id)[0];
    await act(async () => card.props.onEdit(card.props.device));
    const full = new Date(last_seen).toLocaleString('en', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    expect(texts(tree).flat()).toEqual(expect.arrayContaining(['Last seen', full]));
  });
});

it('says a device this phone may not use is that, with its switch greyed out', async () => {
  mockNoAccess = new Set(['lamp']);
  const tree = await open([{ id: 'lamp', name: 'Lamp', is_online: true, capabilities: ['power'] }]);
  expect(texts(tree)).toContain(i18n.t('devices.noAccess'));
  expect(tree.root.findByType(InkSwitch).props.disabled).toBe(true);
});

it('offers adding a device to a member, and tells a guest who can', async () => {
  const add = i18n.t('devices.addDevice');
  act(() => setCaller({ memberId: 'liz', role: 'member' }));
  expect(texts(await open([]))).toContain(add);

  act(() => setCaller({ memberId: 'visitor', role: 'guest' }));
  const words = texts(await open([]));
  expect(words).not.toContain(add);
  expect(words).toContain(i18n.t('caller.membersOnly'));
});

it('leaves pairing a smart device out of the pairing menu for a guest', async () => {
  const menu = async () => {
    const tree = await open([]);
    await act(async () => tree.root.findAllByType(InkChoice)[1].props.onSelect());
    return texts(tree);
  };
  expect(await menu()).toContain('Pair smart device');
  act(() => setCaller({ memberId: 'visitor', role: 'guest' }));
  expect(await menu()).not.toContain('Pair smart device');
});

describe('opening a device’s row', () => {
  async function fieldsOf(id: string, device_type = 'gotg') {
    const tree = await open([{ id, name: 'A device', device_type, is_online: true }]);
    const card = tree.root.findAll((n) => n.props.onEdit && n.props.device?.id === id)[0];
    await act(async () => card.props.onEdit(card.props.device));
    return { inputs: tree.root.findAllByType(InkInput).length, words: texts(tree) };
  }

  it('shows another phone’s without anything to edit, even to the owner', async () => {
    act(() => setCaller({ memberId: 'amina', role: 'owner' }));
    const other = await fieldsOf('their-phone');
    expect(other.inputs).toBe(0);
    expect(other.words).toContain(i18n.t('deviceEdit.otherClient'));
    expect(other.words).not.toContain(i18n.t('deviceEdit.save'));
  });

  it('still edits this phone’s own', async () => {
    expect((await fieldsOf('this-phone')).inputs).toBe(2);
  });

  it.each([
    ['a guest', { memberId: 'visitor', role: 'guest' }, 'caller.membersOnly'],
    ['a phone linked to nobody', { memberId: null, role: null }, 'caller.notLinked'],
  ] as const)('shows %s what a light is and why they may not change it', async (_who, caller, why) => {
    act(() => setCaller(caller));
    const light = await fieldsOf('lamp', 'light');
    expect(light.inputs).toBe(0);
    expect(light.words).toContain(i18n.t(why));
    expect(light.words).not.toContain(i18n.t('deviceEdit.save'));
  });

  it('lets a member, or anybody until the Pond has said who they are, change a light', async () => {
    expect((await fieldsOf('lamp', 'light')).inputs).toBe(2);
    act(() => setCaller({ memberId: 'liz', role: 'member' }));
    expect((await fieldsOf('lamp', 'light')).inputs).toBe(2);
  });

  it('gives a guest rooms to pick but none to make', async () => {
    act(() => setCaller({ memberId: 'visitor', role: 'guest' }));
    const own = await fieldsOf('this-phone');
    expect(own.inputs).toBe(1);
    expect(own.words).toContain(i18n.t('deviceEdit.roomPickHint'));

    act(() => setCaller({ memberId: null, role: null }));
    expect((await fieldsOf('this-phone')).words).toContain(i18n.t('deviceEdit.roomPickHintUnlinked'));
  });
});

it('reads the dashboards asking to be linked when the header refresh is pressed', async () => {
  const tree = await open([]);
  const refresh = tree.root.findAllByType(GRoundButton).find((b) => b.props.label === i18n.t('devices.refreshList'));
  await act(async () => refresh?.props.onPress());
  expect(mockRefreshLinks).toHaveBeenCalledTimes(1);
});
