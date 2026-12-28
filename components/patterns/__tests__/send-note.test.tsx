// Each bubble says where its own message has got to, in its own words, with only what can be done
// about it, and every control says to a screen reader which message it acts on.

import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { SendNoteLine, type SendNoteLineProps } from '@/components/patterns/send-note';
import type { SendNote } from '@/models/chat';
import i18n from '@/services/i18n';

jest.mock('@/services/haptics', () => ({ selectionTick: jest.fn(async () => {}) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function draw(send: SendNote, on: Partial<SendNoteLineProps> = {}): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<SendNoteLine send={send} onSend={() => {}} onEdit={() => {}} onDelete={() => {}} {...on} />);
  });
  return tree;
}
const words = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map((t) => t.props.children as string);
const buttons = (tree: ReactTestRenderer) => [
  ...new Set(tree.root.findAll((n) => n.props.accessibilityRole === 'button').map((n) => n.props.accessibilityLabel as string)),
];

it('says a different thing for each state', async () => {
  const states: SendNote['state'][] = ['queued', 'sending', 'waiting', 'ask', 'refused', 'stopping', 'unconfirmed'];
  const said: string[] = [];
  for (const state of states) said.push(words(await draw({ state }))[0]);
  expect(new Set(said).size).toBe(states.length);
  expect(said).toEqual(states.map((state) => i18n.t(`chat.outbox.${state}`)));
});

it('offers nothing while the message is on its way or being stopped', async () => {
  expect(buttons(await draw({ state: 'sending', canSend: true, edit: 'x' }))).toEqual([]);
  expect(buttons(await draw({ state: 'stopping' }))).toEqual([]);
});

it('offers to send, change or delete one that asks', async () => {
  expect(buttons(await draw({ state: 'ask', canSend: true, edit: 'x' }))).toEqual([
    i18n.t('chat.outbox.sendLabel'), i18n.t('chat.outbox.editLabel'), i18n.t('chat.outbox.deleteLabel'),
  ]);
});

it('offers to send again or dismiss one the Pond never confirmed, and says why', async () => {
  const onSend = jest.fn();
  const tree = await draw({ state: 'unconfirmed', canSend: true }, { onSend });
  expect(buttons(tree)).toEqual([i18n.t('chat.outbox.sendAgainLabel'), i18n.t('chat.outbox.dismissLabel')]);
  expect(words(tree)).toContain(i18n.t('chat.outbox.unconfirmedWhy'));
  const [again] = tree.root.findAll((n) => n.props.accessibilityLabel === i18n.t('chat.outbox.sendAgainLabel') && typeof n.props.onPress === 'function');
  await act(async () => again.props.onPress());
  expect(onSend).toHaveBeenCalledTimes(1);
});

it('says to keep the app open for what is never written to the phone', async () => {
  expect(words(await draw({ state: 'waiting', keepOpen: true }))).toContain(i18n.t('chat.outbox.keepOpen'));
  expect(words(await draw({ state: 'waiting' }))).not.toContain(i18n.t('chat.outbox.keepOpen'));
});
