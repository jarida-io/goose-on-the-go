/**
 * The extra cameras' live state and the doorstep ears' loudness: read at the app's poll pace while
 * the page is in front, kept through a failed refresh, and not asked for again from a Pond that
 * has no such route.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import type { VisionConfig } from '@/services/types';
import { useVisionCameras, type UseVisionCameras } from '@/view-models/use-vision-cameras';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return { ...actual, api: { visionConfig: jest.fn(), deviceSelf: jest.fn() } };
});

const server = { hydrated: true };
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: server.hydrated }),
}));

// Each poll is a read on mount while enabled, and the test makes the next one by hand.
const polls: { read: () => Promise<void>; delay: unknown; enabled: boolean }[] = [];
jest.mock('../use-live', () => ({
  MIN_POLL_MS: 5000,
  useLive: (read: () => Promise<unknown>, delay: unknown, enabled = true) => {
    const { useEffect, useRef } = jest.requireActual<typeof import('react')>('react');
    const latest = useRef(read);
    latest.current = read;
    polls.push({
      read: async () => {
        await latest.current();
      },
      delay,
      enabled,
    });
    useEffect(() => {
      if (enabled) void latest.current();
    }, [enabled]);
  },
}));

const pond = jest.mocked(api);

const config = (over: Partial<VisionConfig> = {}): VisionConfig => ({
  vision_enabled: true,
  vision_camera_id: 'camera-1',
  vision_fps: 2,
  vision_motion_threshold: 0.05,
  min_event_interval_secs: 10,
  classifier_confidence_threshold: 0.5,
  face_detection_enabled: true,
  face_on_motion: true,
  enabled_event_types: [],
  supported_signals: [],
  active_cameras: ['camera-1', 'gate'],
  event_listener_count: 0,
  vision_listen_for_deliveries: true,
  vision_audio_url_set: false,
  vision_extra_cameras: [{ id: 'gate', url: 'rtsp://***@10.0.0.9/live', audio_url_set: false, listen_for_deliveries: true, live: true }],
  ears: [{ camera_id: 'camera-1', level_dbfs: -40, listening: false, last_speech_at: null }],
  ...over,
});

const refusal = (statusCode: number) => new ApiError(`x → ${statusCode}`, statusCode, null, null, null);

const mounted: ReactTestRenderer[] = [];

async function mount(): Promise<{ readonly vm: UseVisionCameras }> {
  let latest!: UseVisionCameras;
  const Probe = () => {
    latest = useVisionCameras();
    return null;
  };
  await act(async () => {
    mounted.push(create(<Probe />));
  });
  return {
    get vm() {
      return latest;
    },
  };
}

const lastPoll = () => polls.at(-1)!;

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  jest.resetAllMocks();
  polls.length = 0;
  server.hydrated = true;
  pond.visionConfig.mockResolvedValue(config());
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  for (const tree of mounted.splice(0)) await act(async () => tree.unmount());
  jest.restoreAllMocks();
});

it('asks for nothing before the connection has hydrated', async () => {
  server.hydrated = false;
  await mount();
  expect(pond.visionConfig).not.toHaveBeenCalled();
});

it('reads the cameras and the ears, at the app’s poll pace', async () => {
  const m = await mount();
  expect(m.vm.cameras.map((c) => [c.id, c.live])).toEqual([['gate', true]]);
  expect(m.vm.ears).toEqual([{ camera_id: 'camera-1', level_dbfs: -40, listening: false, last_speech_at: null }]);
  expect(m.vm.readAt).not.toBeNull();
  expect(lastPoll().delay).toBe(5000);
});

it('reads a Pond older than doorstep listening as no cameras and no ears', async () => {
  pond.visionConfig.mockResolvedValue(config({ vision_extra_cameras: undefined, ears: undefined }));
  const m = await mount();
  expect(m.vm.cameras).toEqual([]);
  expect(m.vm.ears).toEqual([]);
  expect(m.vm.error).toBeNull();
});

it('says why a first read failed, and keeps the last answer through a quiet refresh that fails', async () => {
  pond.visionConfig.mockRejectedValueOnce(refusal(500));
  const m = await mount();
  expect(m.vm.error).toBe('Your Pond is busy right now.');

  await act(async () => lastPoll().read());
  expect(m.vm.error).toBeNull();
  expect(m.vm.cameras).toHaveLength(1);

  pond.visionConfig.mockRejectedValueOnce(refusal(500));
  await act(async () => lastPoll().read());
  expect(m.vm.error).toBeNull();
  expect(m.vm.cameras).toHaveLength(1);
  expect(console.warn).toHaveBeenCalled();
});

it('says why a refresh somebody asked for failed', async () => {
  const m = await mount();
  pond.visionConfig.mockRejectedValueOnce(refusal(500));
  await act(async () => m.vm.actions.refresh());
  expect(m.vm.error).toBe('Your Pond is busy right now.');
});

it('keeps nothing of the home’s once the Pond refuses this phone, and says why', async () => {
  const m = await mount();
  expect(m.vm.cameras).toHaveLength(1);
  pond.visionConfig.mockRejectedValue(new ApiError('x', 403, null, null, { who_can_grant: 'owner', owners: ['Jerry'] }));
  await act(async () => lastPoll().read());
  expect([m.vm.cameras, m.vm.ears, m.vm.readAt]).toEqual([[], [], null]);
  expect(m.vm.error).toContain('Jerry');
});

// A 404 comes back on every read, so asking again every five seconds would only spend the rate limit.
it('stops asking a Pond that has no camera config route', async () => {
  pond.visionConfig.mockRejectedValue(refusal(404));
  const m = await mount();
  expect(m.vm.error).toBeNull();
  expect(lastPoll().enabled).toBe(false);
});
