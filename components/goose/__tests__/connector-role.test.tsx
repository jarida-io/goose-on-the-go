/**
 * What a connector's page offers each role. A connector of the home is the household's to connect
 * and disconnect; an account or a webhook is the member's own, guest or not. A refusal from the
 * Pond is said whether or not the connector has a form.
 */

import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import GooseConnectorScreen from '@/app/(stack)/goose-connector';
import type { Caller } from '@/models/caller';
import type { Connector, ConnectorField } from '@/models/connectors';
import { ThemeProvider } from '@/providers/theme-provider';
import i18n from '@/services/i18n';
import { setCaller } from '@/view-models/use-caller';

const mockConnectors = { data: [] as Connector[], formError: null as string | null, connect: jest.fn() };

// lucide ships ES modules Jest does not transform; the glyphs are not under test.
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: 'it' }), useRouter: () => ({ push: jest.fn() }), useFocusEffect: jest.fn() }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn() }));
jest.mock('@/view-models/use-content-state', () => ({ useContentState: () => 'ready' }));
jest.mock('@/view-models/use-connectors', () => ({
  useConnectors: () => ({
    data: mockConnectors.data,
    formError: mockConnectors.formError,
    loading: false,
    failed: false,
    error: null,
    busy: null,
    reload: jest.fn(),
    actions: { connect: mockConnectors.connect, disconnect: jest.fn(), clearFormError: jest.fn() },
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GUEST: Caller = { memberId: 'sam', role: 'guest' };
const UNLINKED: Caller = { memberId: null, role: null };
const MEMBER: Caller = { memberId: 'liz', role: 'member' };
const CONNECT = i18n.t('goose.connector.connectButton', { name: 'Weather' });
const DISCONNECT = i18n.t('goose.connector.disconnect');
const KEY: ConnectorField = { key: 'key', label: 'Key', kind: 'text', options: [], required: true, help: null };

const connector = (over: Partial<Connector>): Connector => ({
  id: 'it',
  name: 'Weather',
  summary: 'The forecast where you live.',
  icon: '',
  category: 'weather',
  status: 'available',
  statusDetail: null,
  kind: 'built_in',
  provides: { tools: 0, events: [], feeds: [] },
  setup: { fields: [], oauth: null },
  webhookUrl: null,
  ...over,
});

let tree: ReactTestRenderer | undefined;

function words(node: ReactTestInstance): string {
  return node.children.map((n) => (typeof n === 'string' ? n : words(n))).join(' ');
}

async function shown(caller: Caller | undefined, over: Partial<Connector>): Promise<string> {
  mockConnectors.data = [connector(over)];
  await act(async () => {
    setCaller(caller);
    tree = create(
      <ThemeProvider>
        <GooseConnectorScreen />
      </ThemeProvider>,
    );
  });
  return words(tree!.root);
}

const pressConnect = () =>
  act(async () => tree!.root.findAll((n) => typeof n.props.onPress === 'function' && words(n).includes(CONNECT)).at(-1)!.props.onPress());

afterEach(async () => {
  await act(async () => {
    tree?.unmount();
    setCaller(undefined);
  });
  tree = undefined;
  mockConnectors.formError = null;
  mockConnectors.connect.mockClear();
});

describe.each(['built_in', 'mcp'] as const)('a connector of the home (%s)', (kind) => {
  it('is read by a guest, told why it is not theirs to connect or disconnect', async () => {
    const why = i18n.t('caller.membersOnly');
    for (const status of ['available', 'connected'] as const) {
      const text = await shown(GUEST, { kind, status, setup: { fields: [KEY], oauth: null } });
      expect(text).toContain('The forecast where you live.');
      expect(text.split(why)).toHaveLength(2);
      for (const control of [CONNECT, DISCONNECT, KEY.label]) expect(text).not.toContain(control);
      await act(async () => tree!.unmount());
    }
  });

  it.each([['a member', MEMBER], ['a phone the Pond has not placed', undefined]])('is for %s to connect and disconnect', async (_who, caller) => {
    expect(await shown(caller, { kind })).toContain(CONNECT);
    await act(async () => tree!.unmount());
    expect(await shown(caller, { kind, status: 'connected' })).toContain(DISCONNECT);
  });
});

it('is not shown to a phone linked to nobody, which is told to pair again', async () => {
  const text = await shown(UNLINKED, {});
  expect(text).toContain(i18n.t('caller.linkPhone'));
  expect(text).not.toContain('The forecast where you live.');
});

it.each(['account', 'webhook'] as const)('leaves a guest their own %s', async (kind) => {
  expect(await shown(GUEST, { kind })).toContain(CONNECT);
  await act(async () => tree!.unmount());
  expect(await shown(GUEST, { kind, status: 'connected' })).toContain(DISCONNECT);
});

it.each([['no fields', []], ['fields', [KEY]]])('says what the Pond answered on a connector with %s', async (_what, fields) => {
  mockConnectors.formError = 'The Pond said no.';
  expect((await shown(MEMBER, { setup: { fields, oauth: null } })).split('The Pond said no.')).toHaveLength(2);
});

it('connects one with no fields at a press, and waits for a required field', async () => {
  await shown(MEMBER, {});
  await pressConnect();
  expect(mockConnectors.connect).toHaveBeenCalledWith('it', {});
  await act(async () => tree!.unmount());
  mockConnectors.connect.mockClear();
  await shown(MEMBER, { setup: { fields: [KEY], oauth: null } });
  await pressConnect();
  expect(mockConnectors.connect).not.toHaveBeenCalled();
  expect(words(tree!.root)).toContain(i18n.t('goose.connector.required'));
});
