/**
 * A home whose cameras are unplugged and come back: the card shows only connected ones, each with
 * its own words, settings keeps them all, and a face sample is taken from one that is working.
 */

import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { FaceSheet } from '@/components/patterns/face-sheet';
import { ExtraCameraRows } from '@/components/settings/extra-camera-rows';
import { VisionStatusCard } from '@/components/settings/vision-rows';
import { InkButton, InkChip } from '@/components/ui/ink';
import { SAMPLE_SETTINGS } from '@/models/pond-settings';
import { ThemeProvider } from '@/providers/theme-provider';
import { ApiError, api } from '@/services/api-client';
import type { FacePerson, VisionCameraState, VisionConfig, VisionStatus } from '@/services/types';
import type { UsePondSettings } from '@/view-models/use-pond-settings';

// lucide ships ES modules Jest does not transform; the glyphs are not under test.
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useFocusEffect: jest.fn() }));
jest.mock('@/services/haptics', () => new Proxy({}, { get: () => jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
const mockConfirm = jest.fn();
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => mockConfirm }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/view-models/use-content-state', () => ({
  useContentState: ({ hasContent }: { hasContent: boolean }) => (hasContent ? 'ready' : 'failed'),
}));
jest.mock('@/view-models/use-pull-to-refresh', () => ({ useReloadOnPull: jest.fn() }));
jest.mock('@/view-models/use-mirrored-cameras', () => ({
  useMirroredCameras: () => ({ isMirrored: () => false, setMirrored: jest.fn() }),
}));
jest.mock('@/view-models/use-screen-active', () => ({ useScreenActive: () => true }));
jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: {
    visionStatus: jest.fn(),
    visionConfig: jest.fn(),
    streamCameraFrames: jest.fn(),
    registerFaceFromCamera: jest.fn(),
  },
}));

// Each poll reads once when it is first wanted; the test makes the next round by hand.
const mockReads = new Set<{ current: () => Promise<unknown> }>();
jest.mock('@/view-models/use-live', () => ({
  MIN_POLL_MS: 5000,
  LIVE_VIEW_POLL_MS: 1000,
  useLive: (read: () => Promise<unknown>, _delay: unknown, enabled = true) => {
    const { useEffect, useRef } = jest.requireActual<typeof import('react')>('react');
    const latest = useRef(read);
    latest.current = read;
    useEffect(() => {
      if (!enabled) return;
      mockReads.add(latest);
      void latest.current();
      return () => void mockReads.delete(latest);
    }, [enabled]);
  },
}));

const pond = api as jest.Mocked<typeof api>;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-12-28T12:00:00Z');
const HOURS_AGO_16 = '2026-12-27T20:00:00Z';

const camera = (id: string, over: Partial<VisionCameraState> = {}): VisionCameraState => ({
  id,
  main: false,
  connected: true,
  state: 'running',
  source: `rtsp://10.0.0.9/${id}`,
  source_kind: 'network',
  fps: 5,
  measured_fps: 5,
  capture: null,
  last_frame_at: '2026-12-28T11:59:59Z',
  last_event_at: null,
  last_error: null,
  restarts: 0,
  ...over,
});
const GONE = { connected: false, state: 'disconnected', last_frame_at: HOURS_AGO_16, last_error: 'not plugged in' } as const;
const c920 = (over: Partial<VisionCameraState> = {}) =>
  camera('c920', { main: true, source: '/dev/video0', source_kind: 'usb', ...over });

/** What the Pond says of the main camera at the top level: the trouble that used to be drawn under the others. */
const status = (over: Partial<VisionStatus> = {}): VisionStatus => ({
  cameras_enabled: true,
  vision_enabled: true,
  state: 'reconnecting',
  camera_id: 'c920',
  source: '/dev/video0',
  source_kind: 'configured',
  fps: 5,
  last_frame_at: HOURS_AGO_16,
  last_event_at: null,
  last_error: 'not plugged in',
  restarts: 1934,
  classifier: { available: true },
  faces: { available: true, enrolled_people: 0 },
  event_listeners: 0,
  ...over,
});
const running = { state: 'running', last_error: null, restarts: 0 } as const;
const config = (extras: [string, boolean][]) =>
  ({
    vision_extra_cameras: extras.map(([id, live]) => ({
      id, url: `rtsp://10.0.0.9/${id}`, audio_url_set: false, listen_for_deliveries: false, live,
    })),
  }) as VisionConfig;

let tree: ReactTestRenderer | undefined;

function words(node: ReactTestInstance): string {
  return node.children.map((n) => (typeof n === 'string' ? n : words(n))).join(' ');
}
const text = () => words(tree!.root);
const chips = () => tree!.root.findAllByType(InkChip).map((n) => [n.props.children, n.props.selected]);
const streamed = () => pond.streamCameraFrames.mock.calls.map(([id]) => id);

async function show(element: React.ReactElement) {
  await act(async () => {
    tree = create(<ThemeProvider>{element}</ThemeProvider>);
  });
}

/** The next poll of everything on screen. */
async function poll(next: VisionStatus) {
  pond.visionStatus.mockResolvedValue(next);
  await act(async () => {
    await Promise.all([...mockReads].map((read) => read.current()));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  pond.streamCameraFrames.mockReturnValue(new Promise(() => {}));
  pond.visionConfig.mockResolvedValue(config([]));
});

afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  jest.restoreAllMocks();
});

describe('the card', () => {
  it("shows a working camera in its own words when the main one is unplugged, and offers no dead one", async () => {
    pond.visionStatus.mockResolvedValue(status({ cameras: [c920(GONE), camera('camera-1')] }));
    await show(<VisionStatusCard />);

    expect(text()).toContain('Watching camera-1, 5 pictures a second.');
    expect(text()).not.toMatch(/\/dev\/video0|Reconnecting|Restarted|c920|not plugged in/);
    expect(chips()).toEqual([['camera-1', true]]);
    expect(streamed()).toEqual(['camera-1']);
    // This Pond says it all in one read.
    expect(pond.visionConfig).not.toHaveBeenCalled();
  });

  it('moves to another camera when the one on show goes, and offers it again when it is back', async () => {
    pond.visionStatus.mockResolvedValue(status({ ...running, cameras: [c920(), camera('camera-1')] }));
    await show(<VisionStatusCard />);
    expect(chips()).toEqual([['c920', true], ['camera-1', false]]);

    await poll(status({ cameras: [c920(GONE), camera('camera-1')] }));
    expect(chips()).toEqual([['camera-1', true]]);
    expect(streamed()).toEqual(['c920', 'camera-1']);

    await poll(status({ ...running, cameras: [c920(), camera('camera-1')] }));
    expect(chips()).toEqual([['c920', false], ['camera-1', true]]);

    await act(async () => tree!.root.findAllByType(InkChip)[0].props.onPress());
    expect(text()).toContain('Watching c920, 5 pictures a second.');
  });

  it('says none is connected and when each last gave a picture, with nothing to choose', async () => {
    pond.visionStatus.mockResolvedValue(
      status({ cameras: [c920(GONE), camera('camera-1', { ...GONE, last_frame_at: null, last_error: null })] }),
    );
    await show(<VisionStatusCard />);

    expect(text()).toContain('No camera is connected.');
    expect(text()).toContain('c920 last gave a picture 16 h ago.');
    expect(text()).toContain('camera-1 has not given a picture yet.');
    expect(chips()).toEqual([]);
    expect(streamed()).toEqual([]);
  });

  it('keeps a camera that has only just dropped, without opening its picture', async () => {
    pond.visionStatus.mockResolvedValue(status({ ...running, cameras: [c920(), camera('camera-1', { state: 'reconnecting' })] }));
    await show(<VisionStatusCard />);
    await act(async () => tree!.root.findAllByType(InkChip)[1].props.onPress());
    expect(text()).toContain('Reconnecting');
    expect(streamed()).toEqual(['c920']);
  });

  it('says Privacy holds the cameras back, not that they are gone', async () => {
    const off = { connected: false, state: 'consent_off' } as const;
    pond.visionStatus.mockResolvedValue(status({ state: 'consent_off', cameras: [c920(off), camera('camera-1', off)] }));
    await show(<VisionStatusCard />);
    expect(text()).toContain('The camera is off in Privacy');
    expect(text()).not.toContain('No camera is connected');
    expect(chips()).toEqual([]);
  });
});

describe('the card with a Pond that describes only its main camera', () => {
  it("never puts the main camera's trouble under a live one", async () => {
    pond.visionStatus.mockResolvedValue(status());
    pond.visionConfig.mockResolvedValue(config([['camera-1', true], ['gate', false]]));
    await show(<VisionStatusCard />);
    expect(text()).toContain('Watching camera-1.');
    expect(text()).not.toMatch(/\/dev\/video0|Reconnecting|Restarted/);
    expect(chips()).toEqual([['camera-1', true]]);
  });

  it('claims nothing of the others until they are read, nor when they cannot be', async () => {
    pond.visionStatus.mockResolvedValue(status());
    let fail!: (e: unknown) => void;
    pond.visionConfig.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    await show(<VisionStatusCard />);
    expect(text()).not.toMatch(/No camera is connected|Reconnecting/);

    await act(async () => fail(new ApiError('x', 500, null, null, null)));
    expect(text()).toContain('Reconnecting. The stream dropped 16 h ago: not plugged in');
    expect(text()).not.toContain('No camera is connected');
  });

  it('says none is connected once its only camera has been gone a while', async () => {
    pond.visionStatus.mockResolvedValue(status());
    await show(<VisionStatusCard />);
    expect(text()).toContain('No camera is connected.');
    expect(text()).toContain('c920 last gave a picture 16 h ago.');
  });
});

describe('the camera rows in settings', () => {
  const settings = {
    ...SAMPLE_SETTINGS,
    vision_camera_id: 'c920',
    vision_extra_cameras: [{ id: 'gate', url: 'rtsp://10.0.0.9/gate', audio_url: '', listen_for_deliveries: false }],
  };
  const vm = { saving: {}, fieldErrors: {}, actions: {} } as unknown as UsePondSettings;
  const row = (label: string) => tree!.root.findAll((n) => n.props.label === label)[0].props;

  it('keep an unplugged camera, marked with when it last gave a picture, and open it for changes', async () => {
    pond.visionStatus.mockResolvedValue(status({ cameras: [c920(GONE), camera('gate', { ...GONE, last_error: null })] }));
    pond.visionConfig.mockResolvedValue(config([['gate', false]]));
    await show(<ExtraCameraRows settings={settings} vm={vm} />);

    expect(row('c920, the main camera')).toMatchObject({
      value: 'Disconnected',
      description: 'c920 last gave a picture 16 h ago.\nnot plugged in',
    });
    expect(row('gate')).toMatchObject({
      value: 'Disconnected',
      description: 'rtsp://10.0.0.9/gate\ngate last gave a picture 16 h ago.',
      disabled: false,
      onPress: expect.any(Function),
    });
  });

  it('name the camera they remove, so a Pond that has only just added it does not add it back', async () => {
    pond.visionStatus.mockResolvedValue(status({ cameras: [c920(), camera('gate')] }));
    const update = jest.fn().mockResolvedValue(true);
    const removing = { ...vm, actions: { update, clearFieldError: jest.fn() } } as unknown as UsePondSettings;
    await show(<ExtraCameraRows settings={settings} vm={removing} />);
    await act(async () => row('gate').onPress());
    mockConfirm.mockResolvedValue(true);
    await act(async () => row('Remove camera').onPress());
    expect(update).toHaveBeenCalledWith('vision_extra_cameras', [], { vision_removed_cameras: ['rtsp://10.0.0.9/gate'] });
  });

  it('say only whether a picture arrives when an older Pond says no more', async () => {
    pond.visionStatus.mockResolvedValue(status({ ...running, last_frame_at: '2026-12-28T11:59:59Z' }));
    pond.visionConfig.mockResolvedValue(config([['gate', false]]));
    await show(<ExtraCameraRows settings={settings} vm={vm} />);
    expect(row('c920, the main camera').value).toBe('Live');
    expect(row('gate')).toMatchObject({ value: 'No picture', description: 'rtsp://10.0.0.9/gate' });
  });
});

describe('taking a face sample', () => {
  const amina: FacePerson = { profile_id: 'amina', name: 'Amina', enrollments: 0, threshold: null, last_enrolled_at: null };
  const sheet = (
    <FaceSheet
      person={amina}
      defaultThreshold={0.5}
      faceOnly
      onClose={jest.fn()}
      onChanged={async () => {}}
      onForget={async () => null}
      onForgetWithVoice={async () => null}
      onStrictness={async () => null}
      onOpenCameras={jest.fn()}
    />
  );

  it.each([
    ['unplugged', GONE],
    ['still dropped', { state: 'reconnecting' as const }],
  ])('uses the camera that is working while the main one is %s, and says which', async (_what, main) => {
    pond.visionStatus.mockResolvedValue(status({ cameras: [c920(main), camera('camera-1')] }));
    let send!: (jpeg: Uint8Array) => void;
    pond.streamCameraFrames.mockImplementation((_id, onFrame) => {
      send = onFrame;
      return new Promise(() => {});
    });
    pond.registerFaceFromCamera.mockResolvedValue({} as never);
    jest.useFakeTimers({ now: NOW });
    await show(sheet);
    await act(async () => {
      send(new Uint8Array([1, 2, 3]));
      jest.advanceTimersByTime(100);
    });
    jest.useRealTimers();

    expect(text()).toContain('This is camera-1, so have them look at that one.');
    const take = tree!.root.findAllByType(InkButton).find((n) => n.props.variant === 'primary')!;
    expect(take.props.disabled).toBe(false);
    await act(async () => take.props.onPress());
    expect(pond.registerFaceFromCamera).toHaveBeenCalledWith('amina', 'camera-1');
  });

  it('says none is connected when none is', async () => {
    pond.visionStatus.mockResolvedValue(status({ cameras: [c920(GONE)] }));
    await show(sheet);
    expect(text()).toContain('No camera is connected.');
    expect(streamed()).toEqual([]);
  });
});
