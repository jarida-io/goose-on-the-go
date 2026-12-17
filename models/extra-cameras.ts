/**
 * The cameras beside the main one, and the doorstep ears that listen to a camera's audio for a
 * delivery announced at the door.
 *
 * The list is the `vision_extra_cameras` setting, which the Pond replaces whole on every save, so
 * every change here is a new list. The Pond quietly drops an entry with an empty id or address, a
 * repeated id, or the main camera's id; the phone refuses those itself, so nothing typed vanishes
 * without a word.
 */

import i18n from '@/services/i18n';
import type { VisionCameraStatus, VisionEar, VisionExtraCamera } from '@/services/types';
import { ago } from './elapsed';

/** Why a camera cannot be saved as typed. */
export type CameraProblem = 'noId' | 'noAddress' | 'mainId' | 'repeated' | 'deviceNeedsAudio';

export function emptyCamera(): VisionExtraCamera {
  return { id: '', url: '', audio_url: '', listen_for_deliveries: false };
}

function trimmed(camera: VisionExtraCamera): VisionExtraCamera {
  return {
    id: camera.id.trim(),
    url: camera.url.trim(),
    audio_url: camera.audio_url.trim(),
    listen_for_deliveries: camera.listen_for_deliveries,
  };
}

/** A device path such as `/dev/video2`, which carries pictures and no sound. */
export function isDevicePath(url: string): boolean {
  return url.trim().startsWith('/dev/');
}

/**
 * Why `draft` cannot be saved in place of entry `editing` (null for a new one), or null when it
 * can. Ids compare as the Pond compares them, ignoring case.
 */
export function cameraProblem(
  draft: VisionExtraCamera,
  list: readonly VisionExtraCamera[],
  editing: number | null,
  mainId: string,
): CameraProblem | null {
  const camera = trimmed(draft);
  if (!camera.id) return 'noId';
  if (!camera.url) return 'noAddress';
  const id = camera.id.toLowerCase();
  if (id === mainId.trim().toLowerCase()) return 'mainId';
  if (list.some((other, i) => i !== editing && other.id.trim().toLowerCase() === id)) return 'repeated';
  // A USB camera has no sound of its own, so an ear on it would listen to nothing.
  if (camera.listen_for_deliveries && isDevicePath(camera.url) && !camera.audio_url) return 'deviceNeedsAudio';
  return null;
}

export function problemText(problem: CameraProblem): string {
  switch (problem) {
    case 'noId':
      return i18n.t('settings.extraCameras.problem.noId');
    case 'noAddress':
      return i18n.t('settings.extraCameras.problem.noAddress');
    case 'mainId':
      return i18n.t('settings.extraCameras.problem.mainId');
    case 'repeated':
      return i18n.t('settings.extraCameras.problem.repeated');
    case 'deviceNeedsAudio':
      return i18n.t('settings.extraCameras.problem.deviceNeedsAudio');
  }
}

/** The list with `draft` saved in place of entry `editing`, or added at the end when that is null. */
export function withCamera(
  list: readonly VisionExtraCamera[],
  editing: number | null,
  draft: VisionExtraCamera,
): VisionExtraCamera[] {
  const camera = trimmed(draft);
  if (editing === null || editing < 0 || editing >= list.length) return [...list, camera];
  return list.map((existing, i) => (i === editing ? camera : existing));
}

export function withoutCamera(list: readonly VisionExtraCamera[], index: number): VisionExtraCamera[] {
  return list.filter((_, i) => i !== index);
}

/** What `GET /vision/config` says about a camera by id, if it says anything. */
export function statusFor(cameras: readonly VisionCameraStatus[], id: string): VisionCameraStatus | null {
  return cameras.find((c) => c.id === id) ?? null;
}

/** The running ear on a camera, or null when none is. */
export function earFor(ears: readonly VisionEar[], cameraId: string): VisionEar | null {
  return ears.find((ear) => ear.camera_id === cameraId) ?? null;
}

/** "Live", "No picture", or null when the Pond has not said. */
export function liveLabel(status: VisionCameraStatus | null): string | null {
  if (!status) return null;
  return status.live ? i18n.t('settings.extraCameras.live') : i18n.t('settings.extraCameras.notLive');
}

/**
 * A running ear in one line: whether it is listening, how loud the last second was, and when it
 * last heard speech. `now` is when the Pond was read, so the age is honest.
 */
export function describeEar(ear: VisionEar, now: number): string {
  const parts = [ear.listening ? i18n.t('settings.extraCameras.ear.listening') : i18n.t('settings.extraCameras.ear.waiting')];
  parts.push(
    typeof ear.level_dbfs === 'number' && Number.isFinite(ear.level_dbfs)
      ? i18n.t('settings.extraCameras.ear.level', { level: Math.round(ear.level_dbfs) })
      : i18n.t('settings.extraCameras.ear.silent'),
  );
  const heard = ear.last_speech_at ? Date.parse(ear.last_speech_at) : Number.NaN;
  if (!Number.isNaN(heard)) parts.push(i18n.t('settings.extraCameras.ear.lastSpeech', { ago: ago((now - heard) / 1000) }));
  return parts.join(' · ');
}

/**
 * Every camera whose events the Pond can list: the main one first, then each extra camera the
 * Pond would run (a name and an address, not the main camera's name, not a name already listed).
 */
export function cameraIdsOf(mainId: string, extras: readonly VisionExtraCamera[]): string[] {
  const ids = [mainId];
  for (const camera of extras) {
    const id = camera.id.trim();
    if (!id || !camera.url.trim() || ids.some((known) => known.toLowerCase() === id.toLowerCase())) continue;
    ids.push(id);
  }
  return ids;
}
