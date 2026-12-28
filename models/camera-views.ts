/**
 * Each camera of the home with its own state: which can be looked at now, what each is doing, and
 * when one that gives no picture last did.
 *
 * A Pond that keeps a state per camera sends it as `cameras` in `GET /vision/status`. An older one
 * describes the main camera only, and says of the others whether frames arrive (`live` in
 * `GET /vision/config`), so that is all that is said of them. One camera's trouble is never written
 * under another camera's name.
 */

import i18n from '@/services/i18n';
import type { VisionCameraStatus, VisionState, VisionStatus } from '@/services/types';
import { ago } from './elapsed';
import { describeVision, type VisionSentence } from './vision';

/** How long a dropped camera is still offered on a Pond that does not say, as newer Ponds do. */
const DROPPED_OFFERED_SECS = 30;

export interface CameraView {
  id: string;
  main: boolean;
  /** Whether it may be offered for viewing. */
  connected: boolean;
  state: VisionState;
  /** What this camera is doing, in words. */
  words: VisionSentence;
  /** While it gives no picture: when it last gave one, and why it does not. Empty otherwise. */
  notes: string[];
}

/** Whether this Pond keeps a state for each camera, rather than one for the main camera. */
export function reportsEachCamera(status: VisionStatus): boolean {
  return Array.isArray(status.cameras);
}

/** Vision is off for the whole home, so no camera is worth offering. */
function homeOff(status: VisionStatus): boolean {
  return status.state === 'off' || status.state === 'consent_off';
}

/** `last_frame_at` undefined is a Pond that does not say, which is not the same as never. */
function notesOf(
  camera: { id: string; state: VisionState; last_frame_at?: string | null; last_error?: string | null },
  now: number,
): string[] {
  if (camera.state !== 'disconnected' && camera.state !== 'reconnecting' && camera.state !== 'unavailable') return [];
  const notes: string[] = [];
  const at = camera.last_frame_at ? Date.parse(camera.last_frame_at) : Number.NaN;
  if (!Number.isNaN(at)) {
    notes.push(i18n.t('vision.detail.lastPicture', { camera: camera.id, ago: ago((now - at) / 1000) }));
  } else if (camera.last_frame_at === null) {
    notes.push(i18n.t('vision.detail.noPictureYet', { camera: camera.id }));
  }
  const error = camera.last_error?.trim();
  if (error) notes.push(error);
  return notes;
}

function mainOfOlderPond(status: VisionStatus, now: number): CameraView[] {
  if (!status.camera_id) return [];
  const dropped = status.last_frame_at ? (now - Date.parse(status.last_frame_at)) / 1000 : Number.NaN;
  const connected =
    status.state === 'running' ||
    status.state === 'starting' ||
    (status.state === 'reconnecting' && dropped <= DROPPED_OFFERED_SECS);
  return [
    {
      id: status.camera_id,
      main: true,
      connected,
      state: status.state,
      words: describeVision(status, now),
      notes: notesOf({ ...status, id: status.camera_id }, now),
    },
  ];
}

function extraOfOlderPond(camera: VisionCameraStatus): CameraView {
  return {
    id: camera.id,
    main: false,
    connected: camera.live,
    state: camera.live ? 'running' : 'disconnected',
    words: {
      sentence: camera.live
        ? i18n.t('vision.sentence.runningNoRate', { camera: camera.id })
        : i18n.t('vision.sentence.disconnected', { camera: camera.id }),
      label: camera.live ? i18n.t('settings.extraCameras.live') : i18n.t('settings.extraCameras.notLive'),
      tone: camera.live ? 'success' : 'warning',
      privacy: false,
      details: [],
    },
    notes: [],
  };
}

/**
 * Every camera the Pond has, the disconnected ones included.
 *
 * @param extras What `GET /vision/config` says of the extra cameras, read only from an older Pond.
 * @param now When the status was read, so an age is honest.
 */
export function cameraViews(status: VisionStatus, extras: readonly VisionCameraStatus[], now: number): CameraView[] {
  if (Array.isArray(status.cameras)) {
    return status.cameras.map((camera) => {
      const own: VisionStatus = {
        ...status,
        camera_id: camera.id,
        state: camera.state,
        source: camera.source,
        // How it was found is said of the main camera only; a camera's own kind is what it plugs into.
        source_kind: camera.main ? status.source_kind : null,
        fps: camera.fps,
        capture: camera.capture,
        last_frame_at: camera.last_frame_at,
        last_event_at: camera.last_event_at,
        last_error: camera.last_error,
        restarts: camera.restarts,
      };
      return {
        id: camera.id,
        main: camera.main,
        connected: camera.connected,
        state: camera.state,
        words: describeVision(own, now),
        notes: notesOf(camera, now),
      };
    });
  }
  const main = mainOfOlderPond(status, now);
  return [...main, ...extras.filter((camera) => camera.id !== status.camera_id).map(extraOfOlderPond)];
}

/** The cameras to offer for viewing: the connected ones, and none while vision is off. */
export function offeredCameras(status: VisionStatus, views: readonly CameraView[]): CameraView[] {
  return homeOff(status) ? [] : views.filter((view) => view.connected);
}

/**
 * The camera to show: the one shown so far while it is still offered, else the main one, else any.
 *
 * @param needPicture Prefer a camera that is giving pictures over one still starting or dropped.
 */
export function pickCamera(offered: readonly CameraView[], current: string | null, needPicture: boolean): CameraView | null {
  const running = needPicture ? offered.filter((view) => view.state === 'running') : [];
  const pool = running.length > 0 ? running : offered;
  return pool.find((view) => view.id === current) ?? pool.find((view) => view.main) ?? pool[0] ?? null;
}

/**
 * What to say when there is no camera to show: why, for a home where vision is off or no camera was
 * ever set up, else that none is connected and when each last gave a picture.
 */
export function wordsWithoutCamera(status: VisionStatus, views: readonly CameraView[], now: number): VisionSentence {
  if (homeOff(status)) return describeVision(status, now);
  if (status.state === 'no_camera' && views.every((view) => view.state === 'no_camera')) return describeVision(status, now);
  return {
    sentence: i18n.t('vision.sentence.noneConnected'),
    label: i18n.t('vision.state.noCamera'),
    tone: 'warning',
    privacy: false,
    details: views.flatMap((view) => view.notes),
  };
}
