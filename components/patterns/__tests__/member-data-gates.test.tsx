// What each person is offered on the screens about people: a control the Pond would refuse is left
// out and the reason is said once, while the owner, and whoever may, keep every control.

import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import AddUsersScreen from '@/app/(stack)/add-users';
import AgentScreen from '@/app/(stack)/agent';
import AgentsScreen from '@/app/(stack)/agents';
import MemoriesScreen from '@/app/(stack)/memories';
import VoiceAgentScreen from '@/app/(stack)/voice-agent';
import VoiceMatchScreen from '@/app/(stack)/voice-match';
import TeachVoiceScreen from '@/app/teach-voice';
import { FaceSheet } from '@/components/patterns/face-sheet';
import { VoicePrintSheet } from '@/components/patterns/voice-print-sheet';
import { InkButton } from '@/components/ui/ink';
import { ReadOnlyControls } from '@/components/settings/setting-controls';
import { RoomVoiceRows } from '@/components/settings/room-voice-rows';
import type { Caller } from '@/models/caller';
import { ThemeProvider } from '@/providers/theme-provider';
import i18n from '@/services/i18n';
import { setCaller } from '@/view-models/use-caller';

// lucide ships ESM that this Jest does not transform; the glyphs are not what is under test.
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: 'SafeAreaView',
}));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useFocusEffect: jest.fn(),
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useNavigation: () => ({ addListener: () => () => undefined }),
  useLocalSearchParams: () => ({ name: 'lock-up' }),
}));
jest.mock('@/services/haptics', () => new Proxy({}, { get: () => jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, isScreenReal: () => true }) }));
const mockConfirm = jest.fn();
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => mockConfirm }));
jest.mock('@/view-models/use-pull-to-refresh', () => ({ usePullToRefresh: () => ({ refreshing: false, onRefresh: jest.fn() }) }));
jest.mock('@/view-models/use-content-state', () => ({
  useContentState: ({ hasContent }: { hasContent: boolean }) => (hasContent ? 'ready' : 'empty'),
}));

const mockNothing = () => undefined;
const mockQuiet = { loading: false, failed: false, missing: false, error: null, notice: null };

const mockRemove = jest.fn();
const mockPeople = [
  { id: 'jerry', display_name: 'Jerry', avatar_emoji: '' },
  { id: 'liz', display_name: 'Liz', avatar_emoji: '' },
];
jest.mock('@/view-models/use-profiles', () => ({
  useProfiles: () => ({ ...mockQuiet, data: { profiles: mockPeople }, actions: { remove: mockRemove, refresh: mockNothing } }),
}));
jest.mock('@/view-models/use-vision-status', () => ({
  useVisionStatus: () => ({ data: { cameras: [], offered: [], shown: null, sentence: null, frame: { uri: null } } }),
}));
jest.mock('@/view-models/use-faces', () => ({ useFaceEnrolment: () => ({ busy: null, notice: null, actions: {} }) }));

const mockMember = { profile_id: 'liz', name: 'Liz', takes: 5, needed: 5, enrolled: true, consistency: null, updated_at: null };
jest.mock('@/view-models/use-voice-prints', () => ({
  useVoicePrints: () => ({
    ...mockQuiet,
    data: { model: { state: 'failed', progress: null, credit: '' }, members: [mockMember], known: 1 },
    actions: { refresh: mockNothing },
  }),
}));

jest.mock('@/view-models/use-household', () => ({ useMember: () => null }));
jest.mock('@/view-models/use-teach-voice', () => ({
  useTeachVoice: () => ({
    phase: 'intro',
    phrase: 'hey goose',
    recorded: 0,
    retaking: null,
    voiceMatch: { on: true, available: true, model: { state: 'failed', progress: null, credit: '' } },
    supported: true,
    starting: false,
    error: null,
    actions: {},
  }),
}));

let mockMemories: unknown[] = [];
jest.mock('@/view-models/use-memories', () => ({
  useMemories: () => ({ ...mockQuiet, data: { memories: mockMemories }, actions: { refresh: mockNothing } }),
}));
jest.mock('@/view-models/use-consolidation', () => ({
  useConsolidation: () => ({ progress: { status: 'idle' }, available: true, actions: { start: mockNothing, stop: mockNothing } }),
}));

const mockRoom = {
  enabled: true,
  available: true,
  unavailable_reason: null,
  wake: { detector: 'whisper', reason: 'chosen', phrase: 'hey goose' },
  interrupts: 'wake_only',
};
jest.mock('@/view-models/use-voice-room', () => ({ useVoiceRoom: () => ({ ...mockQuiet, room: mockRoom, switching: false, actions: {} }) }));
jest.mock('@/components/patterns/room-voice', () => ({ RoomVoicePanel: () => null }));
jest.mock('@/view-models/use-pond-settings', () => ({ usePondSettings: () => ({ settings: null, actions: {} }) }));

const mockPrefill = { agent: 'long-task-planner', kind: 'default', status: 'failed', compiled_at: null, last_used_at: null };
jest.mock('@/view-models/use-voice-agent', () => ({
  useVoiceAgent: () => ({
    ...mockQuiet,
    agent: { edited: true, tool_groups: [], max_turns: 4, shipped_max_turns: 0, prefill: mockPrefill },
    draft: { instructions: 'Answer out loud.', examples: [], off: [], maxTurns: 4, thinking: null },
    changed: false,
    fieldErrors: {},
    exampleErrors: {},
    otherErrors: [],
    actions: {},
  }),
}));
const mockSuggestion = { template: 'morning', title: 'Morning', description: '', why: '', activations_summary: '', needs: [] };
jest.mock('@/view-models/use-agents', () => ({
  useAgents: () => ({
    ...mockQuiet,
    data: { agents: [], builtIn: [mockPrefill], suggestions: [mockSuggestion], building: null, retentionDays: 14, prefillsReported: true },
    rebuilding: null,
    enabling: null,
    suggestionErrors: {},
    actions: {},
  }),
}));
let mockSaved = true;
let mockGone = false;
let mockUnreadable: { line: number | null } | null = null;
jest.mock('@/view-models/use-agent-editor', () => ({
  useAgentEditor: () => ({
    ...mockQuiet,
    load: mockGone ? 'gone' : 'ready',
    data: {
      agent: mockSaved ? { id: 'r1', name: 'lock-up' } : null,
      form: { title: 'Lock up', description: '', instructions: 'Lock the doors.', maxTurns: '', toolGroups: [], personalData: 'inherit' },
      reading: null,
      unreadable: mockUnreadable,
      name: 'lock-up',
      nameLocked: true,
      fieldErrors: {},
      otherErrors: [],
      dirty: false,
      prefill: mockPrefill,
      retentionDays: 14,
      prefillsReported: true,
    },
    actions: {},
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OWNER: Caller = { memberId: 'jerry', role: 'owner' };
const LIZ: Caller = { memberId: 'liz', role: 'member' };
const GUEST: Caller = { memberId: 'visitor', role: 'guest' };
const UNLINKED: Caller = { memberId: null, role: null };

const MEMBERS_ONLY = 'Only people who live here can change this, not guests.';
const THEIRS_ONLY = "Only this person or your Pond's owner can change this.";
const NOT_LINKED = "This phone isn't linked to anyone in this home, so it can't change this.";

let tree: ReactTestRenderer | undefined;

async function shown(caller: Caller | undefined, element: React.ReactElement): Promise<string> {
  await act(async () => tree?.unmount());
  await act(async () => {
    setCaller(caller);
    tree = create(<ThemeProvider>{element}</ThemeProvider>);
  });
  return words(tree!.root);
}

function words(node: ReactTestInstance): string {
  return node.children.map((n) => (typeof n === 'string' ? n : words(n))).join(' ');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMemories = [];
  mockUnreadable = null;
  mockSaved = true;
  mockGone = false;
});
afterEach(async () => {
  await act(async () => {
    tree?.unmount();
    setCaller(undefined);
  });
  tree = undefined;
});

describe('adding a person', () => {
  it.each([[GUEST, MEMBERS_ONLY], [UNLINKED, NOT_LINKED]])('is left out for %j, who is told why once', async (caller, why) => {
    const text = await shown(caller, <AddUsersScreen />);
    expect(text).toContain('Liz');
    expect(text).not.toContain('Add a person');
    expect(text.split(why)).toHaveLength(2);
    expect(text).not.toContain("Only your Pond's owner can remove someone.");
  });
});

describe('removing a person', () => {
  const removes = () => tree!.root.findAllByType(InkButton).filter((n) => n.props.icon === 'trash');
  const press = (n: ReactTestInstance) => act(async () => n.props.onPress());

  it('is offered to the owner for everyone but themselves, and asks first', async () => {
    await shown(OWNER, <AddUsersScreen />);
    expect(removes()).toHaveLength(1);

    mockConfirm.mockResolvedValueOnce(false);
    await press(removes()[0]);
    expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Remove Liz?', destructive: true }));
    expect(mockRemove).not.toHaveBeenCalled();

    mockConfirm.mockResolvedValueOnce(true);
    await press(removes()[0]);
    expect(mockRemove).toHaveBeenCalledWith('liz');
  });

  it('is left out for a member, who can still add somebody', async () => {
    const text = await shown(LIZ, <AddUsersScreen />);
    expect(removes()).toHaveLength(0);
    expect(text).toContain("Only your Pond's owner can remove someone.");
    expect(text).toContain('Add a person');

    // Until the Pond has said who this phone is, nothing is hidden.
    await shown(undefined, <AddUsersScreen />);
    expect(removes()).toHaveLength(2);
  });
});

it("shows another person's face as it stands, with nothing to change", async () => {
  const props = { onClose: mockNothing, onChanged: jest.fn(), onForget: jest.fn(), onForgetWithVoice: jest.fn(), onStrictness: jest.fn(), onOpenCameras: mockNothing };
  const jerry = { profile_id: 'jerry', name: 'Jerry', enrollments: 4, threshold: null, last_enrolled_at: null };
  const sheet = <FaceSheet {...props} person={jerry} defaultThreshold={0.5} faceOnly />;

  const theirs = await shown(LIZ, sheet);
  expect(theirs).toContain('4 samples');
  expect(theirs).toContain(THEIRS_ONLY);
  expect(theirs).not.toContain('Take a photo');
  expect(theirs).not.toContain('Forget this face');

  expect(await shown({ ...LIZ, memberId: 'jerry' }, sheet)).toContain('Forget this face');
});

it("teaches or forgets a voice only for its own person or the owner", async () => {
  const sheet = <VoicePrintSheet member={mockMember} onClose={mockNothing} onTeach={mockNothing} onForget={jest.fn()} />;
  const theirs = await shown(GUEST, sheet);
  expect(theirs).toContain(THEIRS_ONLY);
  expect(theirs).not.toContain('Record this voice again');
  expect(theirs).not.toContain('Forget this voice');

  for (const caller of [LIZ, OWNER]) {
    expect(await shown(caller, sheet)).toContain('Record this voice again');
  }
});

it.each([
  ['Voice match', <VoiceMatchScreen key="match" />],
  ['Teach Goose your voice', <TeachVoiceScreen key="teach" />],
])('%s keeps the speaker model’s state for a guest, without the download', async (_name, screen) => {
  const text = await shown(GUEST, screen);
  expect(text).toContain('The speaker model didn’t download');
  expect(text).toContain(MEMBERS_ONLY);
  expect(text).not.toContain('Download the speaker model');
  expect(await shown(LIZ, screen)).toContain('Download the speaker model');
});

describe('memories', () => {
  const memory = (id: string, profile_id: string | null) => ({ id, profile_id, content: id, created_at: '2026-10-01T09:00:00Z', tags: [] });
  const forgets = (text: string) => text.split('Forget').length - 1;

  it("leaves a shared one for the owner to forget, and a member's own for them", async () => {
    mockMemories = [memory('bins', null), memory('tea', 'liz')];
    const text = await shown(LIZ, <MemoriesScreen />);
    expect(forgets(text)).toBe(1);
    expect(text).toContain('Shared by the home');
    expect(text).toContain("Only your Pond's owner can forget a memory the whole home shares.");

    const owners = await shown(OWNER, <MemoriesScreen />);
    expect(forgets(owners)).toBe(2);
    expect(owners).not.toContain('Shared by the home');
  });

  it('are tidied up by the people who live here, while a guest may still add one', async () => {
    const text = await shown(GUEST, <MemoriesScreen />);
    expect(text).not.toContain('Tidy up');
    expect(text).toContain('Add memory');
    expect(await shown(LIZ, <MemoriesScreen />)).toContain('Tidy up now');
  });

  it('that the home shares are said not to be shown to a guest, and only to a guest', async () => {
    const said = 'Memories the whole home shares are not shown to guests.';
    expect(await shown(GUEST, <MemoriesScreen />)).toContain(said);
    for (const caller of [LIZ, OWNER, UNLINKED, undefined]) {
      expect(await shown(caller, <MemoriesScreen />)).not.toContain(said);
    }
  });

  it('are not called empty on a phone linked to nobody, unless it is a home of one', async () => {
    const text = await shown(UNLINKED, <MemoriesScreen />);
    expect(text).toContain("This phone isn't linked to anyone");
    expect(text).not.toContain('No memories yet');
    expect(text).not.toContain('Add memory');

    expect(await shown({ memberId: null, role: 'owner' }, <MemoriesScreen />)).toContain('Add memory');
  });
});

it('shows whether the room listens, without the switch, where the page is read only', async () => {
  const rows = (when: boolean) => (
    <ReadOnlyControls when={when}>
      <RoomVoiceRows settings={{ voice_wake_word: 'hey goose' } as never} vm={{ actions: {} } as never} />
    </ReadOnlyControls>
  );
  const switches = () => tree!.root.findAll((n) => n.props.accessibilityRole === 'switch').length;
  expect(await shown(GUEST, rows(true))).toContain('On');
  expect(switches()).toBe(0);
  await shown(LIZ, rows(false));
  expect(switches()).toBeGreaterThan(0);
});

describe('the Voice agent', () => {
  // The Pond gives them the shipped one, which would read as the household's.
  it.each([GUEST, UNLINKED])('is said not to be shown to %j, with nothing to change', async (caller) => {
    const text = await shown(caller, <VoiceAgentScreen />);
    expect(text.split(i18n.t('caller.notShown'))).toHaveLength(2);
    expect(text.split(NOT_LINKED)).toHaveLength(caller === UNLINKED ? 2 : 1);
    for (const kept of ['Answer out loud.', i18n.t('voiceAgent.speaks.edited'), 'Save', 'Add an example', 'Rebuild']) {
      expect(text).not.toContain(kept);
    }
  });

  it('is a member’s to read and change', async () => {
    for (const member of [LIZ, undefined]) {
      const text = await shown(member, <VoiceAgentScreen />);
      expect(text).toContain('Save');
      expect(text).toContain('Add an example');
      expect(text).not.toContain(i18n.t('caller.notShown'));
    }
  });

  it('is read only on an unlinked phone in a home of one, from which nothing is kept back', async () => {
    const text = await shown({ memberId: null, role: 'owner' }, <VoiceAgentScreen />);
    expect(text.split(NOT_LINKED)).toHaveLength(2);
    expect(text).toContain(i18n.t('voiceAgent.speaks.edited'));
    expect(text).not.toContain('Save');
    expect(text).not.toContain(i18n.t('caller.notShown'));
  });
});

describe('agents', () => {
  it.each([[GUEST, MEMBERS_ONLY], [UNLINKED, NOT_LINKED]])('are made and rebuilt by the people who live here, and %j is told why once', async (caller, why) => {
    const text = await shown(caller, <AgentsScreen />);
    expect(text.split(why)).toHaveLength(2);
    expect(text).not.toContain('New agent');
    expect(text).not.toContain('Rebuild all');
    for (const member of [LIZ, undefined]) {
      const theirs = await shown(member, <AgentsScreen />);
      expect(theirs).toContain('New agent');
      expect(theirs).toContain('Rebuild all');
    }
  });

  it('of other people are said not to be shown to a visitor, rather than that there are none', async () => {
    const none = i18n.t('agents.empty');
    for (const caller of [GUEST, UNLINKED]) {
      const text = await shown(caller, <AgentsScreen />);
      expect(text).toContain(i18n.t('agents.onlyYours'));
      expect(text).not.toContain(none);
    }
    const members = await shown(LIZ, <AgentsScreen />);
    expect(members).toContain(none);
    expect(members).not.toContain(i18n.t('agents.onlyYours'));
  });

  it('kept from a guest open to that, and are not called deleted', async () => {
    mockGone = true;
    expect(await shown(GUEST, <AgentScreen />)).toContain(i18n.t('agents.editor.notYours'));
    expect(await shown(LIZ, <AgentScreen />)).toContain(i18n.t('agents.editor.gone'));
  });

  it('do not tell a guest to mend a file they may not change', async () => {
    mockUnreadable = { line: 4 };
    expect(await shown(GUEST, <AgentScreen />)).toContain(i18n.t('agents.editor.unreadableReadOnly'));
    expect(await shown(LIZ, <AgentScreen />)).toContain(i18n.t('agents.editor.unreadableLine', { line: 4 }));
  });

  it('open to a guest without an empty form for a new one', async () => {
    mockSaved = false;
    const text = await shown(GUEST, <AgentScreen />);
    expect(text.trim()).toBe(MEMBERS_ONLY);
    expect(await shown(LIZ, <AgentScreen />)).toContain('Save');
  });

  it('open read only for a guest', async () => {
    const text = await shown(GUEST, <AgentScreen />);
    expect(text).toContain(MEMBERS_ONLY);
    expect(text).not.toContain('No unsaved changes.');
    expect(text).not.toContain('Delete agent');
    expect(tree!.root.findAll((n) => n.props.editable === true)).toHaveLength(0);

    const members = await shown(LIZ, <AgentScreen />);
    expect(members).toContain('No unsaved changes.');
    expect(members).toContain('Delete agent');
  });
});
