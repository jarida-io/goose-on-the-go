import type { LogEntry } from '@/services/types';

import { groupProblems, problemKind } from '../problem';

let id = 0;
const line = (source: string, message: string, metadata: object | null = null, level = 'WARN'): LogEntry => ({
  id: ++id,
  timestamp: '2026-12-22 11:30:00',
  level,
  source,
  message,
  metadata: metadata && JSON.stringify(metadata),
});

const bluetoothctl = () => line('pond_api::connections', 'bluetoothctl command failed');
const camera = () => line('pond_adapters_vision::pipeline', 'frame read failed; stopping', { camera: 'camera-1' });

describe('problemKind', () => {
  it.each([
    [camera(), 'camera'],
    [line('pond_audio::cpal_device', 'input stream error'), 'microphone'],
    [line('pond_core::shared::services::chat', 'microphone unavailable: it stopped'), 'microphone'],
    [line('pond_core::x', '[batch-extraction] several people live here and nothing says whose these conversations are, so'), 'unnamedConversations'],
    [line('giap::trace', 'too little memory', { kind: 'encoder_load_refused' }), 'lowMemory'],
    [line('giap::trace', 'the Matter controller connection closed', { kind: 'matter_disconnected' }), 'smartHome'],
    [line('pond_server::embedded_network', 'helper stopped unexpectedly', null, 'ERROR'), 'remoteAccess'],
    [line('pond_connect::ble::linux', 'the BLE setup channel is unavailable'), 'bluetoothSetup'],
    [line('pond_infra::x', 'notification relay failed', { kind: 'push_relay_failed' }), 'notification'],
    [line('giap::trace', '', { kind: 'mcp_http_error' }), 'website'],
  ])('knows a problem the household can recognise: %#', (entry, kind) => {
    expect(problemKind(entry)).toBe(kind);
  });

  it('calls an empty answer a problem only when somebody was waiting for it', () => {
    const empty = (session_id: string) => line('pond_adapters_goose::goose_agent', 'goose reported an empty turn', { session_id });
    expect(problemKind(empty('prewarm-1-1'))).toBe('technical');
    expect(problemKind(empty('5f0c'))).toBe('emptyAnswer');
  });

  it('sets a warning it does not know aside, and never an error', () => {
    expect(problemKind(bluetoothctl())).toBe('technical');
    expect(problemKind(line('some::module', 'it broke', null, 'ERROR'))).toBe('unknown');
  });

  it('reads a line whose metadata is not JSON', () => {
    expect(problemKind({ ...bluetoothctl(), metadata: '{cut off' })).toBe('technical');
  });
});

describe('groupProblems', () => {
  it('makes one row of a problem that repeats, with its count and newest line', () => {
    const [older, newer] = [camera(), camera()];
    const other = line('pond_adapters_vision::supervisor', 'camera stream stopped');
    const [group, ...rest] = groupProblems([other, newer, older]);
    expect(rest).toEqual([]);
    expect(group).toMatchObject({ kind: 'camera', count: 3, severe: false, latest: other });
    expect(group.lines.map((l) => [l.latest.id, l.count])).toEqual([[other.id, 1], [newer.id, 2]]);
  });

  it('puts the newest problem first and the technical notes last', () => {
    const entries = [camera(), line('pond_audio::cpal_device', 'input stream error'), bluetoothctl()];
    expect(groupProblems(entries).map((g) => g.kind)).toEqual(['microphone', 'camera', 'technical']);
  });

  it('marks a row that holds an error', () => {
    const entries = [line('pond_server::embedded_network', 'stopped', null, 'ERROR'), line('pond_server::embedded_network::recovery', 'retrying')];
    expect(groupProblems(entries)[0].severe).toBe(true);
  });
});
