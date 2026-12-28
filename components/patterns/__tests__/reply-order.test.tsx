// A reply opens with what Goose is thinking, one line at its top, then what its tools did, then the
// words. A quip holds the line only until thinking comes, and the Pond's "Agent working" is never
// drawn. Done, the reply reads in order, with reading aloud and copying beside its chip.

import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { MessageRow } from '@/components/patterns/message-row';
import type { Message } from '@/models/chat';
import i18n from '@/services/i18n';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
// The goose runs on Reanimated's worklets, which jest's stand-ins cannot carry; its motion has tests of its own.
jest.mock('@/components/patterns/goose', () => ({ Goose: () => null, GooseStill: () => null }));
// The swipe runs on gesture-handler and worklets, which jest's stand-ins cannot carry; the sheet and viewer are modals.
jest.mock('@/components/patterns/swipe-to-reply', () => ({ SwipeToReply: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/patterns/picture-viewer', () => ({ PictureViewer: () => null }));
jest.mock('@/components/patterns/reply-part-sheet', () => ({ ReplyPartSheet: () => null }));
jest.mock('@/components/patterns/pond-picture', () => ({ PondPicture: (props: { path: string }) => `pond:${props.path}` }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/components/patterns/voice-note-mic', () => ({ clockWords: () => '' }));
jest.mock('@/components/patterns/message-note', () => {
  const { Text: T } = jest.requireActual('react-native');
  return {
    FromLine: () => null,
    OfferPanel: () => null,
    ReceiptChips: () => null,
    InterruptedLine: ({ mine }: { mine?: boolean }) => <T>{mine ? 'cut before an answer' : 'cut'}</T>,
    UnfinishedLine: jest.requireActual('@/components/patterns/message-note').UnfinishedLine,
  };
});
jest.mock('@/components/patterns/thinking-quips', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { ThinkingQuips: () => <T>thinking</T> };
});
jest.mock('@/components/patterns/tool-card', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { ToolTrail: () => <T>cards</T>, foldedTools: (tools: unknown[]) => tools };
});
jest.mock('@/components/patterns/answer-trail', () => {
  const { Text: T } = jest.requireActual('react-native');
  return {
    TrailChip: () => <T>chip</T>,
    TrailSheet: () => null,
    useTrail: () => ({ sources: [], chips: undefined, focus: null, mounted: false }),
  };
});
jest.mock('@/components/patterns/cited-sources', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { PagePictures: () => <T>pictures</T> };
});
jest.mock('@/components/patterns/copy-button', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { ACTION_HEIGHT: 24, CopyButton: ({ text }: { text: string }) => <T>{`copy:${text}`}</T> };
});
const mockToggle = jest.fn();
jest.mock('@/view-models/use-read-aloud', () => ({ useReadAloud: () => ({ reading: false, toggle: mockToggle }) }));
jest.mock('@/view-models/use-page-pictures', () => ({ usePagePictures: () => [] }));
jest.mock('@/services/voice-io', () => ({ playFile: jest.fn() }));
jest.mock('@/services/api-client', () => ({ api: {} }));
jest.mock('@/services/haptics', () => ({ selectionTick: jest.fn(async () => {}) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tools = [{ id: 'c1', name: 'giap-knowledge__search_web', args: '{}', status: 'ok' as const, result: 'pages' }];

async function draw(message: Message): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<MessageRow message={message} position="only" turnSeed={0} />);
  });
  return tree;
}

/** Each drawn line, in the order a reader meets them. */
function lines(tree: ReactTestRenderer): string[] {
  return tree.root
    .findAllByType(Text)
    .filter((node) => !node.parent || node.parent.type !== Text)
    .map((node) => [node.props.children].flat().join(''));
}

it('puts a quip at the top before anything else comes, over what the tools did', async () => {
  const tree = await draw({ id: 'a', role: 'assistant', content: '', pending: true, tools, timestamp: 0 });
  expect(lines(tree)).toEqual(['thinking', 'chip', 'cards']);
});

it('swaps the quip for the newest line of thinking once it starts, and draws no status', async () => {
  const thinking = ['The user wants the ', 'drive time.\nSonoma is about an hour ', 'from San Francisco'];
  const waiting = await draw({ id: 'a', role: 'assistant', content: '', pending: true, tools, thinking, timestamp: 0 });
  expect(lines(waiting)).toEqual(['Sonoma is about an hour from San Francisco', 'chip', 'cards']);

  const writing = await draw({ id: 'a', role: 'assistant', content: 'About an hour', pending: true, tools, thinking, timestamp: 0 });
  expect(lines(writing)).toEqual(['Sonoma is about an hour from San Francisco', 'chip', 'cards', 'About an hour']);
});

it('reads in order once done, with reading aloud and copying beside the chip', async () => {
  const content = 'Run `npm test`:\n\n```bash\nnpm test\n```';
  const tree = await draw({ id: 'a', role: 'assistant', content, tools, thinking: ['Find the command.'], timestamp: 0 });
  const drawn = lines(tree);
  expect(drawn[0]).toBe('Thoughts');
  expect(drawn.indexOf('chip')).toBeGreaterThan(drawn.findIndex((l) => l.startsWith('Run')));
  expect(drawn).toContain(`copy:${content}`);
  expect(drawn.indexOf('pictures')).toBeGreaterThan(drawn.indexOf('chip'));
  expect(drawn.indexOf('cards')).toBeGreaterThan(drawn.indexOf('pictures'));

  const read = tree.root.find((n: ReactTestInstance) => n.props.accessibilityLabel === 'Read aloud' && Boolean(n.props.onPress));
  act(() => read.props.onPress());
  expect(mockToggle).toHaveBeenCalledWith(content);
});

it("draws a reply's quote above the bubble, and a photo from the Pond through its connection", async () => {
  const tree = await draw({
    id: 'u',
    role: 'user',
    content: '> Goose said:\n> Jarida builds privacy-first software.\n\nWho funds it?',
    images: [{ id: 'p', uri: '/api/v1/attachments/p', local: false }],
    timestamp: 0,
  });
  const drawn = lines(tree);
  expect(drawn).toContain('Goose said:');
  expect(drawn).toContain('Jarida builds privacy-first software.');
  expect(drawn).toContain('Who funds it?');
  expect(drawn.some((l) => l.startsWith('>'))).toBe(false);
  expect(JSON.stringify(tree.toJSON())).toContain('pond:/api/v1/attachments/p');
});

it('says under a reply that it was cut short, or under the request when Goose had not answered', async () => {
  const note = { interrupted: true as const };
  const reply = lines(await draw({ id: 'a', role: 'assistant', content: 'Monday is dry', note, timestamp: 0 }));
  expect(reply.indexOf('cut')).toBeGreaterThan(reply.indexOf('Monday is dry'));
  const request = lines(await draw({ id: 'u', role: 'user', content: 'Plan my week', note, timestamp: 0 }));
  expect(request).toEqual(['Plan my week', 'cut before an answer']);
  expect(lines(await draw({ id: 'u', role: 'user', content: 'Plan my week', timestamp: 0 }))).toEqual(['Plan my week']);
});

it('says Goose did not finish a message nothing answered, once, and only where told', async () => {
  const drawUser = async (more: Partial<Message>, unfinished: boolean) => {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<MessageRow message={{ id: 'u', role: 'user', content: 'What is this?', timestamp: 0, ...more }} position="only" turnSeed={0} unfinished={unfinished} />);
    });
    return lines(tree);
  };
  expect(await drawUser({}, true)).toEqual(['What is this?', i18n.t('chat.outbox.unfinished')]);
  expect(await drawUser({}, false)).toEqual(['What is this?']);
  expect(await drawUser({ note: { interrupted: true } as never }, true)).not.toContain(i18n.t('chat.outbox.unfinished'));
});

it('says on each unsent message where that one has got to, and offers to ask again only where told', async () => {
  const waiting: Message = { id: 'w', role: 'user', content: 'Feed the cat', timestamp: 0, send: { state: 'waiting' } };
  const refused: Message = { id: 'r', role: 'user', content: 'And the dog', timestamp: 0, send: { state: 'refused', why: 'Too long' } };
  expect(lines(await draw(waiting)).slice(0, 2)).toEqual(['Feed the cat', i18n.t('chat.outbox.waiting')]);
  expect(lines(await draw(refused)).slice(0, 3)).toEqual(['And the dog', i18n.t('chat.outbox.refused'), 'Too long']);

  const onAskAgain = jest.fn();
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<MessageRow message={{ id: 'u', role: 'user', content: 'Feed the cat', timestamp: 0 }} position="only" turnSeed={0} onAskAgain={onAskAgain} />);
  });
  const again = tree.root.find((n: ReactTestInstance) => n.props.accessibilityLabel === i18n.t('chat.outbox.askAgainLabel') && Boolean(n.props.onPress));
  act(() => again.props.onPress());
  expect(onAskAgain).toHaveBeenCalledWith('u');
});

it('offers to mark a finished answer the Pond can take a vote on, and shows the mark it has', async () => {
  const onVote = jest.fn();
  const marks = async (more: Partial<Message>) => {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        <MessageRow message={{ id: 'a', role: 'assistant', content: 'About 20 km.', timestamp: 0, ...more }} position="only" turnSeed={0} onVote={onVote} />,
      );
    });
    return ['Good answer', 'Bad answer'].flatMap((label) =>
      tree.root.findAll((n: ReactTestInstance) => n.props.accessibilityLabel === label && Boolean(n.props.onPress), { deep: false }),
    );
  };
  expect(await marks({})).toHaveLength(0);
  expect(await marks({ vote: { id: 'm2', liked: null }, pending: true })).toHaveLength(0);

  const [good, bad] = await marks({ vote: { id: 'm2', liked: false } });
  expect([good, bad].map((n) => n.props.accessibilityState)).toEqual([{ selected: false }, { selected: true }]);
  act(() => good.props.onPress());
  act(() => bad.props.onPress());
  expect(onVote.mock.calls).toEqual([['a', true], ['a', false]]);
});
