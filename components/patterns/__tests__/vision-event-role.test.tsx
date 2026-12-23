/** A camera event offers an automation only to somebody the Pond would let make one. */

import '@/services/i18n';
import React from 'react';
import { registerIcons } from '@jarida/ink';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { VisionEventSheet } from '@/components/patterns/vision-event-sheet';
import type { Caller } from '@/models/caller';
import { ThemeProvider } from '@/providers/theme-provider';
import type { CameraEvent } from '@/services/types';
import { setCaller } from '@/view-models/use-caller';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/patterns/automation-form-sheet', () => ({ AutomationForm: () => null }));
jest.mock('@/components/patterns/pond-picture', () => ({ PondPicture: () => null }));
jest.mock('@/services/haptics', () => new Proxy({}, { get: () => jest.fn().mockResolvedValue(undefined) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const Glyph = () => null;
registerIcons({ bolt: Glyph, check: Glyph, x: Glyph });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EVENT = {
  id: 'one',
  camera_id: 'door',
  event_type: 'person_detected',
  created_at: '2026-12-23T07:00:00Z',
  acknowledged: false,
  snapshot_url: null,
} as unknown as CameraEvent;

function words(node: ReactTestInstance | string): string {
  return typeof node === 'string' ? node : node.children.map(words).join(' ');
}

let tree: ReactTestRenderer;
afterEach(() =>
  act(() => {
    tree.unmount();
    setCaller(undefined);
  }),
);

async function shown(caller: Caller | undefined): Promise<string> {
  await act(async () => {
    setCaller(caller);
    tree = create(
      <ThemeProvider>
        <VisionEventSheet
          event={EVENT}
          nameOf={() => null}
          acknowledging={false}
          onClose={() => {}}
          onAcknowledge={() => {}}
          onCreateRule={async () => null}
        />
      </ThemeProvider>,
    );
  });
  return words(tree.root);
}

it.each<[string, Caller, string]>([
  ['a guest', { memberId: 'sam', role: 'guest' }, 'Only people who live here can turn this into an automation.'],
  // Its holder may well live here, so it is told about the phone.
  ['a phone linked to nobody', { memberId: null, role: null }, "This phone isn't linked to anyone in this home"],
])('tells %s why there is no automation to make', async (_who, caller, why) => {
  const text = await shown(caller);
  expect(text).toContain(why);
  expect(text).not.toContain('Make an automation');
});

it.each<Caller | undefined>([{ memberId: 'liz', role: 'member' }, undefined])('offers it to a member, and before the Pond has said', async (caller) => {
  const text = await shown(caller);
  expect(text).toContain('Make an automation');
  expect(text).not.toContain('Only people who live here');
});
