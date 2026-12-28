/**
 * The conversation screen when the phone becomes somebody else's: the composer, a message being
 * changed and voice mode all hold what the last one wrote or said.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import ConversationScreen from '@/app/conversation';
import { forgetAllThreads, setDraft } from '@/services/chat-threads';

const mockDock = jest.fn((_props: Record<string, unknown>) => null);
const mockVoice = jest.fn((_props: Record<string, unknown>) => null);
const mockRow = jest.fn((_props: Record<string, unknown>) => null);
const mockChat = {
  data: { messages: [] as object[], queued: [], streaming: false, turnSeed: 1, sessionId: null, conversation: null, unfinishedId: null, askAgainId: null, title: null },
  loading: false,
  error: null,
  actions: { open: jest.fn(), send: jest.fn(), hasRoom: () => true, watch: () => () => undefined, beginChange: jest.fn(), newConversation: jest.fn(), vote: jest.fn() },
};

jest.mock('expo-router', () => ({
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => ({ session: 's1', card_kind: 'idea', card_id: 'c1', card_title: 'Naivasha trip' }),
  useRouter: () => ({ setParams: jest.fn(), push: jest.fn() }),
}));
jest.mock('@jarida/ink/headless', () => ({
  NAVBAR_DEFAULTS: {},
  NavbarBehaviour: class {
    set() {}
    scrolled() {
      return 'expanded';
    }
  },
}));
jest.mock('@/components/ui/ink', () => ({
  InkNavbar: () => null, InkNotice: () => null, InkSpinner: () => null, inkText: () => ({ style: {} }),
  useInkTheme: () => ({ color: {}, weight: {} }), useReduceMotion: () => true,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/patterns/chat-dock', () => ({ ChatDock: (props: Record<string, unknown>) => mockDock(props) }));
jest.mock('@/components/patterns/voice-dock', () => ({ VoiceDock: (props: Record<string, unknown>) => mockVoice(props) }));
jest.mock('@/components/patterns/greeting-card', () => ({ GreetingCard: () => null }));
jest.mock('@/components/patterns/jump-to-latest', () => ({ JumpToLatest: () => null }));
jest.mock('@/components/patterns/interview-panels', () => ({ InterviewDraft: () => null, InterviewProgress: () => null, InterviewSaved: () => null }));
jest.mock('@/components/patterns/message-row', () => ({ MessageRow: (props: Record<string, unknown>) => mockRow(props) }));
jest.mock('@/components/patterns/send-note', () => ({ EditMessageSheet: () => null }));
jest.mock('@/components/patterns/rename-sheet', () => ({ RenameSheet: () => null }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/components/ui/g-keyboard-view', () => ({ GKeyboardView: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/hooks/use-themed-styles', () => ({ useThemedStyles: () => ({}) }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/services/voice-io', () => ({ cacheFile: jest.fn() }));
jest.mock('@/view-models/use-chat', () => ({ useChat: () => mockChat, positionsFor: () => [] }));
jest.mock('@/view-models/use-chat-senses', () => ({ useChatSenses: () => ({}) }));
jest.mock('@/view-models/use-deep-research', () => ({ useResearchOffer: () => 'hidden' }));
jest.mock('@/view-models/use-greeting', () => ({ useGreetingName: () => null }));
jest.mock('@/view-models/use-interview', () => ({ useInterview: () => ({ data: {}, actions: {} }) }));
jest.mock('@/view-models/use-suggestions', () => ({ useSuggestions: () => ({ actions: {} }) }));
jest.mock('@/view-models/use-idea-cards', () => ({ useIdeaCards: () => ({ cards: [] }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
const words = () => JSON.stringify(tree.toJSON());
const composer = () => mockDock.mock.calls[mockDock.mock.calls.length - 1][0] as { initialDraft: string; onVoice: () => void; onDraftChange: (text: string) => void };

beforeEach(async () => {
  forgetAllThreads();
  mockDock.mockClear();
  mockVoice.mockClear();
  setDraft('s1', 'Feed the c');
  await act(async () => {
    tree = create(<ConversationScreen />);
  });
});
afterEach(() => act(() => tree.unmount()));

it('empties the composer, and lets go of the card that was to ride with the message', async () => {
  expect(composer().initialDraft).toBe('Feed the c');
  expect(words()).toContain('Naivasha trip');
  const typedInto = mockDock.mock.calls.length;
  await act(async () => void forgetAllThreads());
  expect(mockDock.mock.calls.length).toBeGreaterThan(typedInto);
  expect(composer().initialDraft).toBe('');
  expect(words()).not.toContain('Naivasha trip');
});

it('leaves voice mode, where something said may still be on its way', async () => {
  await act(async () => composer().onVoice());
  expect(mockVoice).toHaveBeenCalled();
  mockDock.mockClear();
  await act(async () => void forgetAllThreads());
  expect(mockDock).toHaveBeenCalled();
});

it('gives each message the way to be marked good or bad', async () => {
  act(() => tree.unmount());
  mockChat.data.messages = [{ id: 'm2', role: 'assistant', content: 'About 20 km.', timestamp: 0 }];
  await act(async () => {
    tree = create(<ConversationScreen />);
  });
  mockChat.data.messages = [];
  expect(mockRow.mock.calls[0][0]).toMatchObject({ message: { id: 'm2' }, onVote: mockChat.actions.vote });
});
