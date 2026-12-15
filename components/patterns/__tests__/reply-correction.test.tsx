/**
 * Correcting a reply: the sheet teaches Goose the line typed and stays open saying so when it was
 * not kept; the line under the reply shows the lesson and takes it back.
 */

import React from 'react';
import { Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import i18n from '@/services/i18n';

import { CorrectionSheet, LearntLine } from '../reply-correction';

jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/services/haptics', () => ({ confirm: jest.fn(), reject: jest.fn() }));

function texts(tree: ReactTestRenderer): string[] {
  return tree.root.findAllByType(Text).map((t) => [t.props.children].flat().join(''));
}

async function press(tree: ReactTestRenderer, label: string) {
  const target = tree.root.findAll(
    (node) => typeof node.props.onPress === 'function' && texts({ root: node } as never).includes(label),
  )[0];
  await act(async () => {
    target.props.onPress();
  });
}

describe('the correction sheet', () => {
  const teach = i18n.t('chat.reply.teach');

  function render(onTeach: (text: string) => Promise<void>) {
    const onClose = jest.fn();
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<CorrectionSheet onClose={onClose} onTeach={onTeach} />);
    });
    act(() => tree.root.findByType(TextInput).props.onChangeText('  not that TV, the bedroom one '));
    return { tree, onClose };
  }

  it('teaches Goose the line typed and closes', async () => {
    const onTeach = jest.fn(async () => {});
    const { tree, onClose } = render(onTeach);
    await press(tree, teach);
    expect(onTeach).toHaveBeenCalledWith('not that TV, the bedroom one');
    expect(onClose).toHaveBeenCalled();
  });

  it('stays open and says so when the correction was not kept', async () => {
    const { tree, onClose } = render(async () => {
      throw new Error('offline');
    });
    await press(tree, teach);
    expect(onClose).not.toHaveBeenCalled();
    expect(texts(tree)).toContain(i18n.t('chat.reply.teachFailed'));
  });
});

describe('the line under a corrected reply', () => {
  it('shows the lesson Goose kept and takes it back', async () => {
    const onUndo = jest.fn(async () => {});
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <LearntLine correction={{ text: 'the bedroom one', lesson: { id: 'l1', text: 'the bedroom TV' } }} onUndo={onUndo} />,
      );
    });
    expect(texts(tree)).toContain(i18n.t('chat.reply.learnt', { lesson: 'the bedroom TV' }));
    await press(tree, i18n.t('chat.reply.undo'));
    expect(onUndo).toHaveBeenCalled();
  });

  it('says when Goose no longer keeps the lesson', () => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<LearntLine correction={{ text: 'the bedroom one' }} onUndo={jest.fn()} />);
    });
    expect(texts(tree)).toContain(i18n.t('chat.reply.lessonGone', { text: 'the bedroom one' }));
  });
});
