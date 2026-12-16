/**
 * The cameras beside the main one: what the phone refuses before the Pond would quietly drop it,
 * how the whole list changes on a save, and what a doorstep ear says it hears.
 */

import {
  cameraIdsOf,
  cameraProblem,
  describeEar,
  earFor,
  emptyCamera,
  isDevicePath,
  liveLabel,
  problemText,
  statusFor,
  withCamera,
  withoutCamera,
} from '@/models/extra-cameras';
import type { VisionCameraStatus, VisionEar, VisionExtraCamera } from '@/services/types';

const gate: VisionExtraCamera = { id: 'gate', url: 'rtsp://user:secret@10.0.0.9/live', audio_url: '', listen_for_deliveries: true };
const yard: VisionExtraCamera = { id: 'yard', url: '/dev/video2', audio_url: 'alsa:hw:CARD=C920,DEV=0', listen_for_deliveries: false };
const list = [gate, yard];
const draft = (over: Partial<VisionExtraCamera>): VisionExtraCamera => ({ ...emptyCamera(), ...over });

describe('what a camera needs before it is saved', () => {
  it('starts a new camera empty and not listening', () => {
    expect(emptyCamera()).toEqual({ id: '', url: '', audio_url: '', listen_for_deliveries: false });
  });

  it('accepts a named camera with an address', () => {
    expect(cameraProblem(draft({ id: 'door', url: 'rtsp://10.0.0.4/live' }), list, null, 'camera-1')).toBeNull();
  });

  // Each of these the Pond drops without a word, so the phone says so instead.
  it('refuses a camera with no name or no address', () => {
    expect(cameraProblem(draft({ id: '  ', url: 'rtsp://x' }), list, null, 'camera-1')).toBe('noId');
    expect(cameraProblem(draft({ id: 'door', url: ' ' }), list, null, 'camera-1')).toBe('noAddress');
  });

  it('refuses the main camera’s name, and a name another camera has, in any case', () => {
    expect(cameraProblem(draft({ id: 'Camera-1', url: 'rtsp://x' }), list, null, 'camera-1')).toBe('mainId');
    expect(cameraProblem(draft({ id: 'GATE', url: 'rtsp://x' }), list, null, 'camera-1')).toBe('repeated');
  });

  it('lets a camera keep its own name while it is edited', () => {
    expect(cameraProblem({ ...gate, url: 'rtsp://10.0.0.10/live' }, list, 0, 'camera-1')).toBeNull();
    expect(cameraProblem({ ...gate }, list, 1, 'camera-1')).toBe('repeated');
  });

  // A USB camera carries pictures and no sound, so an ear on it with no microphone hears nothing.
  it('refuses listening on a USB camera until its microphone is named', () => {
    expect(isDevicePath('/dev/video2')).toBe(true);
    expect(isDevicePath('rtsp://10.0.0.4/live')).toBe(false);
    const usb = draft({ id: 'porch', url: '/dev/video4', listen_for_deliveries: true });
    expect(cameraProblem(usb, list, null, 'camera-1')).toBe('deviceNeedsAudio');
    expect(cameraProblem({ ...usb, audio_url: 'alsa:hw:CARD=C920,DEV=0' }, list, null, 'camera-1')).toBeNull();
    expect(cameraProblem({ ...usb, listen_for_deliveries: false }, list, null, 'camera-1')).toBeNull();
  });

  it('says each problem in words', () => {
    expect(problemText('noId')).toBe('Give the camera a name.');
    expect(problemText('mainId')).toBe("That is the main camera's name. Choose another.");
    expect(problemText('repeated')).toBe('Another camera already has that name.');
    expect(problemText('deviceNeedsAudio')).toContain('microphone');
  });
});

describe('the list a save sends', () => {
  it('adds a new camera at the end, trimmed', () => {
    const next = withCamera(list, null, draft({ id: ' door ', url: ' rtsp://10.0.0.4/live ', listen_for_deliveries: true }));
    expect(next).toEqual([gate, yard, { id: 'door', url: 'rtsp://10.0.0.4/live', audio_url: '', listen_for_deliveries: true }]);
  });

  it('replaces the camera being edited and keeps the rest, passwords included', () => {
    const next = withCamera(list, 1, { ...yard, listen_for_deliveries: true });
    expect(next).toEqual([gate, { ...yard, listen_for_deliveries: true }]);
    expect(next[0].url).toBe('rtsp://user:secret@10.0.0.9/live');
  });

  it('removes one camera', () => {
    expect(withoutCamera(list, 0)).toEqual([yard]);
  });

  it('does not change the list it was given', () => {
    withCamera(list, 0, draft({ id: 'x', url: 'y' }));
    withoutCamera(list, 1);
    expect(list).toEqual([gate, yard]);
  });
});

describe('what the Pond says about each camera', () => {
  const cameras: VisionCameraStatus[] = [
    { id: 'gate', url: 'rtsp://***@10.0.0.9/live', audio_url_set: false, listen_for_deliveries: true, live: true },
    { id: 'yard', url: '/dev/video2', audio_url_set: true, listen_for_deliveries: false, live: false },
  ];

  it('finds a camera’s status by name, and says whether its picture arrives', () => {
    expect(liveLabel(statusFor(cameras, 'gate'))).toBe('Live');
    expect(liveLabel(statusFor(cameras, 'yard'))).toBe('No picture');
    expect(liveLabel(statusFor(cameras, 'porch'))).toBeNull();
  });
});

describe('a doorstep ear', () => {
  const NOW = Date.parse('2026-12-16T10:00:00Z');
  const ear = (over: Partial<VisionEar> = {}): VisionEar => ({
    camera_id: 'camera-1',
    level_dbfs: -41.6,
    listening: true,
    last_speech_at: '2026-12-16T09:58:00Z',
    ...over,
  });

  it('is found by camera', () => {
    expect(earFor([ear(), ear({ camera_id: 'gate' })], 'gate')?.camera_id).toBe('gate');
    expect(earFor([ear()], 'yard')).toBeNull();
  });

  it('says whether it is listening, how loud the last second was, and when it last heard speech', () => {
    expect(describeEar(ear(), NOW)).toBe('Listening · -42 dBFS · heard speech 2 min ago');
  });

  it('says it is waiting for a person, and no sound, without inventing a time it never heard speech', () => {
    expect(describeEar(ear({ listening: false, level_dbfs: null, last_speech_at: null }), NOW)).toBe(
      'Waiting to see someone · No sound arriving',
    );
  });
});

describe('cameraIdsOf', () => {
  const cam = (id: string, url = 'rtsp://x') => ({ id, url, audio_url: '', listen_for_deliveries: false });

  it('lists the main camera first, then each extra the Pond would run', () => {
    expect(
      cameraIdsOf('camera-1', [cam(' c920 ', '/dev/video0'), cam('C920'), cam('camera-1'), cam(''), cam('porch', ' '), cam('gate')]),
    ).toEqual(['camera-1', 'c920', 'gate']);
  });

  it('is just the main camera when there are no others', () => {
    expect(cameraIdsOf('camera-1', [])).toEqual(['camera-1']);
  });
});
