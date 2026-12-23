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
import type { Caller } from '@/models/caller';
import { SAMPLE_SETTINGS } from '@/models/pond-settings';
import { ThemeProvider } from '@/providers/theme-provider';
import i18n from '@/services/i18n';
import type { ModelEntry } from '@/services/types';
import { setCaller } from '@/view-models/use-caller';

const mockSettings = SAMPLE_SETTINGS;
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
jest.mock('@/view-models/use-content-state', () => ({ useContentState: ({ hasContent }: { hasContent: boolean }) => (hasContent ? 'ready' : 'empty') }));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn(), useChoice: () => jest.fn() }));
jest.mock('@/providers/snackbar-provider', () => ({ useSnackbar: () => ({ show: jest.fn() }) }));
jest.mock('@/view-models/use-model-library', () => ({
  ...jest.requireActual('@/view-models/use-model-library'),
  useModelLibrary: () => mockLibrary,
}));
jest.mock('@/view-models/use-pond-settings', () => ({
  usePondSettings: () => ({ settings: mockSettings, fieldErrors: {}, saving: {}, voice: {}, ...mockRead }),
}));
jest.mock('@/view-models/use-settings-extras', () => ({
  ...jest.requireActual('@/view-models/use-settings-extras'),
  useSummaryExtras: () => ({}),
  useModelChoices: () => ({ items: [], error: null }),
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
