// The Pond fires a camera rule only when its signal is the event's own type, letter for letter, so
// a preset that sent its label saved an automation that never ran.

import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import '@/services/i18n';
import { VisualAutomationSheet } from '@/components/patterns/visual-automation-sheet';
import { InkButton, InkChoice } from '@/components/ui/ink';
import { signalOptions as mockSignalOptions } from '@/models/vision';
import { ThemeProvider } from '@/providers/theme-provider';
import type { RuleRequest } from '@/services/types';

let mockWatched: string[] = [];
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/services/haptics', () => ({ selectionTick: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/view-models/use-devices', () => ({
  supports: () => false,
  useDevices: () => ({ data: { devices: [] } }),
}));
jest.mock('@/view-models/use-vision-signals', () => ({
  useVisionSignals: () => ({ options: mockSignalOptions([], mockWatched, true), cameras: [], nameOf: () => null }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function textOf(node: ReactTestInstance): string {
  return node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
}

function choice(tree: ReactTestRenderer, label: string): ReactTestInstance {
  return tree.root.findAllByType(InkChoice).find((n) => textOf(n) === label)!;
}

async function openCamera(onCreateRule = jest.fn().mockResolvedValue(null)): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined;
  await act(async () => {
    tree = create(
      <ThemeProvider>
        <VisualAutomationSheet
          open={false}
          initialHook="camera"
          initialDescription="Tell me"
          onClose={jest.fn()}
          onCreateSchedule={jest.fn()}
          onCreateRule={onCreateRule}
        />
      </ThemeProvider>,
    );
  });
  await act(async () => {
    tree!.update(
      <ThemeProvider>
        <VisualAutomationSheet
          open
          initialHook="camera"
          initialDescription="Tell me"
          onClose={jest.fn()}
          onCreateSchedule={jest.fn()}
          onCreateRule={onCreateRule}
        />
      </ThemeProvider>,
    );
  });
  return tree!;
}

beforeEach(() => {
  mockWatched = [];
});

const SENT: [string, Pick<RuleRequest, 'source' | 'condition'>][] = [
  ['Person detected', { source: { kind: 'camera', signal: 'person' } }],
  ['Package arrived', { source: { kind: 'camera', signal: 'package' } }],
  ['Motion at night', { source: { kind: 'camera' }, condition: { after: '22:00', before: '06:00' } }],
  ['Unfamiliar face', { source: { kind: 'camera', signal: 'face_unknown' } }],
];

it.each(SENT)('sends a trigger the Pond can match for "%s"', async (label, expected) => {
  const onCreateRule = jest.fn().mockResolvedValue(null);
  const tree = await openCamera(onCreateRule);
  await act(async () => choice(tree, label).props.onSelect());
  await act(async () => tree.root.findAllByType(InkButton).at(-1)!.props.onPress());

  expect(onCreateRule).toHaveBeenCalledTimes(1);
  const { source, condition } = onCreateRule.mock.calls[0][0] as RuleRequest;
  expect({ source, ...(condition ? { condition } : {}) }).toEqual(expected);
});

it('says so when the Pond is not watching for the chosen kind', async () => {
  mockWatched = ['person'];
  const tree = await openCamera();
  const hint = 'Not being watched for right now.';
  expect(textOf(tree.root)).not.toContain(hint);

  await act(async () => choice(tree, 'Package arrived').props.onSelect());
  expect(textOf(tree.root)).toContain(hint);

  await act(async () => choice(tree, 'Person detected').props.onSelect());
  expect(textOf(tree.root)).not.toContain(hint);
  await act(async () => choice(tree, 'Motion at night').props.onSelect());
  expect(textOf(tree.root)).not.toContain(hint);
});

it('warns about movement at night only when neither movement nor people are watched for', async () => {
  mockWatched = ['pet'];
  const tree = await openCamera();
  await act(async () => choice(tree, 'Motion at night').props.onSelect());
  expect(textOf(tree.root)).toContain('Not being watched for right now.');
});
