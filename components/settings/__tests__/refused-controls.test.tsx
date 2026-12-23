/**
 * What the settings screens offer each role. A member is not offered what is the owner's, a guest
 * is not offered what changes the household, each is told why once, and an owner, or anybody while
 * the Pond has not said who the phone is, sees it all.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import ExtensionsScreen from '@/app/(stack)/extensions';
import LogsScreen from '@/app/(stack)/logs';
import SecretsScreen from '@/app/(stack)/secrets';
import ModelScreen from '@/app/(stack)/settings-model';
import ModelRoleScreen from '@/app/(stack)/settings-model-role';
import NotesScreen from '@/app/(stack)/settings-prompt-notes';
import TemplatesScreen from '@/app/(stack)/settings-prompt-templates';
import WebSearchScreen from '@/app/(stack)/web-search';
import { SettingsPageScreen } from '@/components/settings/settings-page';
import { TimezonePickerScreen } from '@/components/settings/timezone-picker';
import { SETTINGS_PAGES } from '@/constants/settings-pages';
import type { Caller } from '@/models/caller';
import { SAMPLE_SETTINGS, type SettingsPageId } from '@/models/pond-settings';
import { ThemeProvider } from '@/providers/theme-provider';
import i18n from '@/services/i18n';
import type { ModelEntry, PondSettings } from '@/services/types';
import { setCaller } from '@/view-models/use-caller';

/** What the Pond has said its settings are: null while they load, or when reading them failed. */
const mockPond: { settings: PondSettings | null; failed: boolean } = { settings: SAMPLE_SETTINGS, failed: false };
const mockVoices = ['af_heart', 'bf_emma'].map((name) => ({ id: `tts:${name}`, name, category: 'tts', active: false, downloaded: true }));
const mockParams: Record<string, string> = {};
const mockRead = { loading: false, failed: false, error: null, actions: { refresh: jest.fn() } };
const mockLibrary = {
  models: [] as ModelEntry[],
  helpers: [],
  downloads: [] as unknown[],
  loaded: true,
  busy: null,
  memory: null,
  lastWorking: {},
  actions: { refresh: jest.fn() },
};
const mockNote = { key: 'language', instruction: 'Answer in Swahili.', active: true, sort_order: 0 };
const mockTemplate = { name: 'soul', content: 'You are Goose.', description: '', is_customized: true, updated_at: '' };

// lucide ships ES modules Jest does not transform; the glyphs are not under test.
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: jest.fn(),
}));
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: true, paired: true, connectionState: { status: 'connected' }, isScreenReal: () => true }),
}));
jest.mock('@/view-models/use-content-state', () => ({
  useContentState: ({ hasContent, failed }: { hasContent: boolean; failed: boolean }) => (hasContent ? 'ready' : failed ? 'failed' : 'empty'),
}));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn(), useChoice: () => jest.fn() }));
jest.mock('@/providers/snackbar-provider', () => ({ useSnackbar: () => ({ show: jest.fn() }) }));
jest.mock('@/view-models/use-model-library', () => ({
  ...jest.requireActual('@/view-models/use-model-library'),
  useModelLibrary: () => mockLibrary,
}));
jest.mock('@/view-models/use-pond-settings', () => ({
  usePondSettings: () => ({ fieldErrors: {}, saving: {}, voice: {}, ...mockRead, ...mockPond }),
}));
jest.mock('@/view-models/use-settings-extras', () => ({
  ...jest.requireActual('@/view-models/use-settings-extras'),
  useSummaryExtras: () => ({}),
  useModelChoices: () => ({ items: mockVoices, error: null, loading: false, refresh: jest.fn() }),
  useProfileChoices: () => ({ items: [], error: null }),
  useTimeZones: () => ({ items: [{ zone: 'Asia/Qatar', place: 'Doha', offset: 'UTC+3' }], loading: false, error: null, refresh: jest.fn() }),
}));
jest.mock('@/view-models/use-voice-room', () => ({
  useVoiceRoom: () => ({
    room: { enabled: true, available: true, unavailable_reason: null, wake: { detector: 'whisper', reason: 'chosen', phrase: 'goose' }, interrupts: 'wake_only' },
    actions: {},
  }),
}));
jest.mock('@/view-models/use-vision-status', () => ({ useVisionStatus: () => ({ unsupported: true, data: {}, actions: { refresh: jest.fn() } }) }));
jest.mock('@/view-models/use-voice-preview', () => ({
  useVoicePreview: () => ({ state: 'idle', level: 0, statement: null, error: null, busy: false, play: jest.fn(), stop: jest.fn() }),
}));
jest.mock('@/components/patterns/voice-orb', () => ({ VoiceOrb: () => null }));
jest.mock('@/view-models/use-phone-assistant', () => ({ usePhoneAssistant: () => ({ data: { supported: false }, actions: {} }) }));
jest.mock('@/view-models/use-phone-wake', () => ({
  usePhoneWake: () => ({ data: { supported: true, phrase: 'goose', mode: 'pond', on: false, busy: false, error: null }, actions: { set: jest.fn() } }),
}));
jest.mock('@/view-models/use-phone-place', () => ({
  usePhonePlace: () => ({ data: { on: false, busy: false, error: null }, actions: { set: jest.fn() } }),
}));
jest.mock('@/components/settings/debug-row', () => ({ DebugScreenGroup: () => null }));
jest.mock('@/view-models/use-extensions', () => ({
  ...jest.requireActual('@/view-models/use-extensions'),
  useExtensions: () => {
    const music = { id: 'music', name: 'Music', description: '', category: 'media', required_secrets: [] };
    const maps = { id: 'maps', name: 'Maps', description: '', category: 'travel', required_secrets: [] };
    return {
      data: { installed: [{ name: 'music', description: '', kind: 'stdio', enabled: true }], available: [maps], marketplace: [music, maps] },
      ...mockRead,
    };
  },
}));
jest.mock('@/view-models/use-web-search', () => ({
  ...jest.requireActual('@/view-models/use-web-search'),
  useWebSearch: () => ({
    data: { status: 'ok', configured: true, draft: '', canSave: false, nearby: { enabled: false, town: 'Nairobi' }, canToggleNearby: true },
    ...mockRead,
  }),
}));
jest.mock('@/view-models/use-secrets', () => ({
  secretName: (row: { key: string }) => row.key,
  useSecrets: () => ({ data: { keys: [{ key: 'SLACK', labelKey: null }], form: null }, deleting: null, ...mockRead }),
}));
jest.mock('@/view-models/use-prompt-extras', () => ({ usePromptExtras: () => ({ data: { extras: [mockNote] }, ...mockRead }) }));
jest.mock('@/view-models/use-member-notes', () => ({
  useMemberNotes: () => ({ data: { available: false, notes: [], interview: null }, ...mockRead }),
}));
jest.mock('@/components/patterns/prompt-note-sheet', () => ({ PromptNoteSheet: () => null }));
jest.mock('@/view-models/use-prompt-templates', () => ({
  usePromptTemplates: () => ({
    data: { templates: [mockTemplate], activeName: 'soul', activeTemplate: mockTemplate, content: 'You are Goose.', isCustomized: true },
    ...mockRead,
  }),
}));
jest.mock('@/view-models/use-activity', () => ({
  ...jest.requireActual('@/view-models/use-activity'),
  useActivity: () => ({ data: { events: [] }, ...mockRead }),
}));
jest.mock('@/view-models/use-problems', () => ({ useProblems: () => ({ data: { problems: [] }, ...mockRead }) }));
jest.mock('@/view-models/use-activity-summary', () => ({ useActivitySummary: () => ({ data: { summary: null }, actions: { refresh: jest.fn() } }) }));
jest.mock('@/view-models/use-conversation-telemetry', () => ({
  useConversationTelemetry: () => ({ data: { latest: null } }),
  useConversationTurns: () => ({ actions: { load: jest.fn() } }),
}));
jest.mock('@/components/patterns/conversation-telemetry', () => ({ TelemetryCard: () => null, TurnsSheet: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OWNER: Caller = { memberId: 'jerry', role: 'owner' };
const MEMBER: Caller = { memberId: 'liz', role: 'member' };
const GUEST: Caller = { memberId: 'sam', role: 'guest' };
const UNLINKED: Caller = { memberId: null, role: null };
const OWNER_ONLY = i18n.t('caller.ownerOnly');
const MEMBERS_ONLY = i18n.t('caller.membersOnly');

const gguf = (name: string, over: Partial<ModelEntry> = {}): ModelEntry =>
  ({ id: `gguf:${name}`, name, category: 'gguf', active: false, downloaded: true, ...over }) as ModelEntry;

let tree: ReactTestRenderer | null = null;

/** The words on a screen, each once however many layers pass them down. */
async function shown(screen: React.ReactElement, caller: Caller | undefined): Promise<string[]> {
  await act(async () => {
    setCaller(caller);
    tree = create(<ThemeProvider>{screen}</ThemeProvider>);
  });
  return tree!.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.props.children as unknown)
    .filter((c): c is string => typeof c === 'string');
}

const pressable = (label: string) =>
  tree!.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function' && !n.props.disabled).length > 0;

const count = (words: string[], sentence: string) => words.filter((w) => w === sentence).length;

beforeEach(() => {
  for (const key of Object.keys(mockParams)) delete mockParams[key];
  Object.assign(mockPond, { settings: SAMPLE_SETTINGS, failed: false });
  mockLibrary.models = [];
  mockLibrary.downloads = [];
});
afterEach(async () => {
  await act(async () => {
    tree?.unmount();
    tree = null;
    setCaller(undefined);
  });
});

describe('Models', () => {
  const use = i18n.t('models.library.use', { job: i18n.t('models.library.role.chat') });
  const remove = i18n.t('models.library.delete');

  it('lets a member delete a model but not choose it, and says whose choice it is', async () => {
    mockLibrary.models = [gguf('spare')];
    mockParams.id = 'gguf:spare';
    expect(count(await shown(<ModelScreen />, MEMBER), OWNER_ONLY)).toBe(1);
    expect(pressable(use)).toBe(false);
    expect(pressable(remove)).toBe(true);
  });

  it.each([['an owner', OWNER], ['a phone the Pond has not placed', undefined]])('leaves %s every action', async (_who, caller) => {
    mockLibrary.models = [gguf('spare')];
    mockParams.id = 'gguf:spare';
    expect(await shown(<ModelScreen />, caller)).not.toContain(OWNER_ONLY);
    expect(pressable(use)).toBe(true);
    expect(pressable(remove)).toBe(true);
  });

  it('tells a guest once why a model is not theirs to download', async () => {
    mockLibrary.models = [gguf('new', { downloaded: false })];
    mockParams.id = 'gguf:new';
    const words = await shown(<ModelScreen />, GUEST);
    expect(words).not.toContain(i18n.t('models.library.download'));
    expect(count(words, MEMBERS_ONLY)).toBe(1);
  });

  it('shows a guest a download without its controls, which a member keeps', async () => {
    mockParams.role = 'chat';
    mockLibrary.downloads = [{ model_id: 'x', status: 'downloading', downloaded: 1, total: 2 }];
    expect(await shown(<ModelRoleScreen />, GUEST)).not.toContain(i18n.t('models.library.cancel'));
    await act(async () => tree!.unmount());
    expect(await shown(<ModelRoleScreen />, MEMBER)).toContain(i18n.t('models.library.cancel'));
  });

  it('shows a member which model answers without letting them change it', async () => {
    mockParams.role = 'chat';
    mockLibrary.models = [gguf('spare')];
    expect(count(await shown(<ModelRoleScreen />, MEMBER), OWNER_ONLY)).toBe(1);
    expect(tree!.root.findAll((n) => n.props.accessibilityRole === 'radio' && n.props.accessibilityState?.disabled).length).toBeGreaterThan(0);
  });
});

describe('Settings pages', () => {
  it('shows a member the chat provider as a value, with whose it is to change', async () => {
    expect(count(await shown(<SettingsPageScreen page="advanced" />, MEMBER), OWNER_ONLY)).toBe(1);
  });

  it('leaves Secrets off the Tools page for a guest alone', async () => {
    expect(await shown(<SettingsPageScreen page="tools" />, GUEST)).not.toContain(i18n.t('screens.secrets'));
    await act(async () => tree!.unmount());
    expect(await shown(<SettingsPageScreen page="tools" />, MEMBER)).toContain(i18n.t('screens.secrets'));
  });

  it('leaves naming every conversation again off for a guest alone', async () => {
    expect(await shown(<SettingsPageScreen page="announcements" />, GUEST)).not.toContain(i18n.t('settings.retitle.button'));
    await act(async () => tree!.unmount());
    expect(await shown(<SettingsPageScreen page="announcements" />, MEMBER)).toContain(i18n.t('settings.retitle.button'));
  });
});

/** Everything on the screen that would change something, by the name it is read with. */
const controls = () => [
  ...new Set(
    tree!.root
      .findAll(
        (n) =>
          !n.props.disabled &&
          ((['switch', 'radio', 'adjustable'].includes(n.props.accessibilityRole) && !n.props.accessibilityState?.disabled) ||
            n.props.accessory === 'menu' ||
            typeof n.props.onChangeText === 'function'),
      )
      .map((n) => String(n.props.accessibilityLabel ?? n.props.label).split(',')[0]),
  ),
];

describe('what the Pond keeps, on every settings page', () => {
  /** Settings of the phone in hand, which its holder changes whoever they are. */
  const onPhone: Partial<Record<SettingsPageId, string[]>> = {
    voice: [i18n.t('settings.phoneWake.label', { phrase: 'goose' })],
    home: [i18n.t('settings.phonePlace.label')],
    phoneNotifications: [i18n.t('settings.replyNotices.label')],
  };
  const pages = (Object.keys(SETTINGS_PAGES) as SettingsPageId[]).filter((id) => id !== 'appearance');
  /** Whether a page has anything of the Pond's to refuse: links and the phone's own rows are not. */
  const keepsOfPond = (id: SettingsPageId) =>
    SETTINGS_PAGES[id].sections.some((s) =>
      s.items.some((i) => i.kind !== 'link' && !(i.kind === 'special' && ['stayConnected', 'replyNotices'].includes(i.id))),
    );

  it.each(pages)('%s is read by a guest and an unlinked phone, told why once, and changed by a member', async (id) => {
    for (const [caller, why] of [[GUEST, MEMBERS_ONLY], [UNLINKED, i18n.t('caller.notLinked')]] as const) {
      const words = await shown(<SettingsPageScreen page={id} />, caller);
      expect(count(words, why)).toBe(keepsOfPond(id) ? 1 : 0);
      expect(words).not.toContain(OWNER_ONLY);
      expect(controls()).toEqual(onPhone[id] ?? []);
      await act(async () => tree!.unmount());
    }
    for (const caller of [MEMBER, undefined]) {
      expect(await shown(<SettingsPageScreen page={id} />, caller)).not.toContain(MEMBERS_ONLY);
      if (keepsOfPond(id)) expect(controls().length).toBeGreaterThan((onPhone[id] ?? []).length);
      else expect(controls()).toEqual(onPhone[id]);
      await act(async () => tree!.unmount());
    }
  });

  it.each([
    ['cameras', i18n.t('settings.section.camera')],
    ['privacy', i18n.t('settings.section.sensors')],
  ] as const)('says why on the %s page just above its first setting, not above what it only shows', async (id, first) => {
    const words = await shown(<SettingsPageScreen page={id} />, GUEST);
    expect(words[words.indexOf(MEMBERS_ONLY) + 1]).toBe(first);
  });

  it('leaves the look of the app to whoever holds the phone', async () => {
    expect(await shown(<SettingsPageScreen page="appearance" />, GUEST)).not.toContain(MEMBERS_ONLY);
    expect(controls()).toContain(i18n.t('settings.theme.dark'));
  });

  it('keeps the buttons that change a setting from a guest', async () => {
    const offered = async (caller: Caller) => {
      const words = await shown(<SettingsPageScreen page="home" />, caller);
      const zone = pressable(`${i18n.t('settings.timezone.label')}, Nairobi`);
      await act(async () => tree!.unmount());
      return [words.includes('Nairobi'), words.includes(i18n.t('settings.location.find')), zone];
    };
    expect(await offered(GUEST)).toEqual([true, false, false]);
    expect(await offered(MEMBER)).toEqual([true, true, true]);
  });

  it('shows a guest the time zone in use, and none to choose', async () => {
    const words = await shown(<TimezonePickerScreen />, GUEST);
    expect(count(words, MEMBERS_ONLY)).toBe(1);
    expect(words).not.toContain('Doha');
    await act(async () => tree!.unmount());
    expect(await shown(<TimezonePickerScreen />, MEMBER)).toContain('Doha');
  });

  it.each([
    ['are still loading', false],
    ['could not be read', true],
  ])('does not call the time zone unset for a guest while the settings %s', async (_when, failed) => {
    Object.assign(mockPond, { settings: null, failed });
    const words = await shown(<TimezonePickerScreen />, GUEST);
    expect(words).toContain(MEMBERS_ONLY);
    expect(words).not.toContain(i18n.t('settings.notSet'));
    expect(words.includes(i18n.t('contentState.failedTitle'))).toBe(failed);
  });
});

describe('Activity', () => {
  const problems = i18n.t('activity.error');
  const clear = i18n.t('activity.clear.button');

  it('keeps Problems for the owner and Clear for whoever lives here', async () => {
    const offered = async (caller: Caller | undefined) => {
      const words = await shown(<LogsScreen />, caller);
      await act(async () => tree!.unmount());
      return [words.includes(problems), words.includes(clear)];
    };
    expect(await offered(OWNER)).toEqual([true, true]);
    expect(await offered(undefined)).toEqual([true, true]);
    expect(await offered(MEMBER)).toEqual([false, true]);
    expect(await offered(GUEST)).toEqual([false, false]);
  });

  it('says where Problems went, to whoever cannot see them', async () => {
    expect(await shown(<LogsScreen />, MEMBER)).toContain(i18n.t('activity.problemsOwnerOnly'));
    await act(async () => tree!.unmount());
    expect(await shown(<LogsScreen />, OWNER)).not.toContain(i18n.t('activity.problemsOwnerOnly'));
  });
});

/** Each screen, something a guest still reads on it, and what only a member is offered. */
describe.each([
  ['Extensions', <ExtensionsScreen key="e" />, 'Maps', i18n.t('extensions.install')],
  ['Web search', <WebSearchScreen key="w" />, i18n.t('webSearch.nearby.label'), i18n.t('webSearch.save')],
  ['Household notes', <NotesScreen key="n" />, 'Answer in Swahili.', i18n.t('promptNotes.add')],
  ['Prompt templates', <TemplatesScreen key="t" />, 'You are Goose.', i18n.t('promptTemplates.save')],
])('%s', (_name, screen, readable, change) => {
  it('stays readable for a guest, who is told once why it cannot be changed', async () => {
    const words = await shown(screen, GUEST);
    expect(words).toContain(readable);
    expect(words).not.toContain(change);
    expect(count(words, MEMBERS_ONLY)).toBe(1);
  });

  it('is a member’s to change', async () => {
    const words = await shown(screen, MEMBER);
    expect(words).toContain(change);
    expect(words).not.toContain(MEMBERS_ONLY);
  });
});

it('shows a guest whether searches name the town, without the switch or a way to set one', async () => {
  const nearby = i18n.t('webSearch.nearby.label');
  expect(await shown(<WebSearchScreen />, GUEST)).toContain(i18n.t('common.off'));
  expect(controls()).not.toContain(nearby);
  await act(async () => tree!.unmount());
  await shown(<WebSearchScreen />, MEMBER);
  expect(controls()).toContain(nearby);
});

it('shows a guest who opens Secrets by a link the reason, and none of the names', async () => {
  const words = await shown(<SecretsScreen />, GUEST);
  expect(words).toEqual([i18n.t('secrets.membersOnly')]);
  await act(async () => tree!.unmount());
  const unlinked = await shown(<SecretsScreen />, { memberId: null, role: null });
  expect(unlinked).toContain(i18n.t('caller.unlinkedTitle'));
  expect(unlinked).not.toContain('SLACK');
  await act(async () => tree!.unmount());
  expect(await shown(<SecretsScreen />, MEMBER)).toContain('SLACK');
});
