// The privacy screen's card of the member's own feedback: the counts and a way to delete them, a
// sentence and a retry when the Pond did not say, and nothing where there is no row.

import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import PrivacyScreen from '@/app/(stack)/privacy';
import i18n from '@/services/i18n';
import type { UsePrivacy } from '@/view-models/use-privacy';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/components/ui/accent-icon', () => ({ AccentIcon: () => null }));
jest.mock('@/components/ui/ink', () => {
  const { Text: T } = jest.requireActual('react-native');
  return {
    InkTitle: ({ children }: { children: React.ReactNode }) => <T>{children}</T>,
    InkButton: ({ children, onPress }: { children: React.ReactNode; onPress: () => void }) => <T onPress={onPress}>{children}</T>,
    useInkTheme: () => ({ color: {} }),
    useReduceMotion: () => true,
  };
});
jest.mock('@/components/pond/danger-quiet-button', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { DangerQuietButton: ({ children, onPress }: { children: React.ReactNode; onPress: () => void }) => <T onPress={onPress}>{children}</T> };
});
jest.mock('@/hooks/use-themed-styles', () => ({ useThemedStyles: () => ({}) }));
const mockConfirm = jest.fn();
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => mockConfirm }));
const mockPrivacy: UsePrivacy = {
  data: { nearbyTown: null, feedback: null },
  actions: { readFeedback: jest.fn(), deleteFeedback: jest.fn() },
};
jest.mock('@/view-models/use-privacy', () => ({ usePrivacy: () => mockPrivacy }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function shown(feedback: UsePrivacy['data']['feedback']) {
  mockPrivacy.data.feedback = feedback;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<PrivacyScreen />);
  });
  const texts = tree.root.findAllByType(Text);
  const words = texts.map((n) => [n.props.children].flat().join(''));
  return { words, press: (label: string) => act(() => texts[words.indexOf(label)].props.onPress()) };
}
const DELETE = i18n.t('privacy.feedbackDelete');

it('counts both and deletes them, asking first', async () => {
  const { words, press } = await shown({ votes: 1, toolOutcomes: 12 });
  expect(words).toContain('1 answer you rated\n12 results of tools Goose used for you');
  press(DELETE);
  expect(mockPrivacy.actions.deleteFeedback).toHaveBeenCalledWith(mockConfirm);
});

it('offers nothing to delete when none is kept, and says the Pond did not answer rather than none', async () => {
  const none = await shown({ votes: 0, toolOutcomes: 0 });
  expect(none.words).toContain(i18n.t('privacy.feedbackNone'));
  expect(none.words).not.toContain(DELETE);

  const unread = await shown('unread');
  expect(unread.words).toContain(i18n.t('privacy.feedbackUnread'));
  expect(unread.words).not.toContain(DELETE);
  unread.press(i18n.t('common.retry'));
  expect(mockPrivacy.actions.readFeedback).toHaveBeenCalled();
});

it('has no card where there is no row', async () => {
  expect((await shown(null)).words).not.toContain(i18n.t('privacy.feedbackHeading'));
});
