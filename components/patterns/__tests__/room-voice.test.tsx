/**
 * The room card says what was heard as a quotation, so only words someone said may go between its
 * marks. Speech the Pond answered without writing down is said to have been heard, and not quoted.
 */

import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { QUIET_ROOM, foldRoomEvent } from '@/models/voice-room';
import type { RoomVoiceEvent, VoiceRoom } from '@/services/types';
import type { UseVoiceRoom } from '@/view-models/use-voice-room';

import { RoomVoicePanel } from '../room-voice';

// lucide ships ES modules Jest does not transform, and no glyph is under test.
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/view-models/use-voice-room', () => ({ useVoiceRoom: jest.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOM: VoiceRoom = {
  enabled: true,
  available: true,
  unavailable_reason: null,
  state: 'thinking',
  wake: { phrase: 'hey goose', detector: 'whisper', reason: 'not_calibrated' },
  interrupts: 'wake_only',
  last_heard: null,
  session_id: 's1',
  paused_until: null,
};

/** Every string the card draws once the room has sent `events`. */
async function drawnAfter(events: RoomVoiceEvent[]): Promise<string[]> {
  const voice: UseVoiceRoom = {
    room: ROOM,
    live: events.reduce(foldRoomEvent, QUIET_ROOM),
    streaming: true,
    missing: false,
    loading: false,
    failed: false,
    error: null,
    switching: false,
    interrupting: false,
    actions: { refresh: jest.fn(), setEnabled: jest.fn(), interrupt: jest.fn() },
  };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<RoomVoicePanel voice={voice} />);
  });
  const drawn = tree.root
    .findAllByType(Text)
    .map((node) => [node.props.children].flat().filter((c) => typeof c === 'string').join(''))
    .filter((s) => s.length > 0);
  await act(async () => tree.unmount());
  return drawn;
}

const WAKE: RoomVoiceEvent = { event: 'wake', who: null };

describe('what the room card says it heard', () => {
  it.each(['[Voice note]', '[spoken]'])('says %s was heard, without quoting anybody', async (mark) => {
    const drawn = await drawnAfter([WAKE, { event: 'transcript', text: mark }]);
    expect(drawn).toContain('Goose heard you');
    expect(drawn.join('\n')).not.toMatch(/Heard: |\[/);
  });

  it('quotes the words once they come, in place of that', async () => {
    const drawn = await drawnAfter([
      WAKE,
      { event: 'transcript', text: '[Voice note]' },
      { event: 'heard', text: 'how far is Naivasha' },
    ]);
    expect(drawn).toContain('Heard: “how far is Naivasha”');
    expect(drawn).not.toContain('Goose heard you');
  });

  it('says nothing was heard before anything is', async () => {
    const drawn = (await drawnAfter([WAKE])).join('\n');
    expect(drawn).not.toMatch(/Heard: |Goose heard you/);
  });
});
