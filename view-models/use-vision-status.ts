/**
 * What the pond's cameras are doing, read from `GET /vision/status`, and the latest frame of the
 * one on show.
 *
 * Two reads at two paces. The status is a sentence and changes rarely, so it follows the app's
 * usual poll. The frame is a picture, read from the camera's live stream, so it moves at the
 * camera's own rate (shown at most [`FRAME_SHOW_MS`] apart) over one request; a Pond without the
 * stream gets a snapshot about once a second instead. Both only while the picture is on screen,
 * the app is in front and the camera is running.
 *
 * Only connected cameras are offered. When the one on show goes, another connected one takes its
 * place and stays, and the first is offered again once it is back. A Pond that describes only its
 * main camera is also asked for its config, which says whether the others are live.
 *
 * Real Pond only, like Devices: there is no Developer toggle and no sample data behind it.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useServer } from '@/providers/server-provider';
import { ApiError, api, jpegDataUri } from '@/services/api-client';
import { StreamUnsupportedError } from '@/services/mjpeg';
import {
  cameraViews,
  offeredCameras,
  pickCamera,
  reportsEachCamera,
  wordsWithoutCamera,
  type CameraView,
} from '@/models/camera-views';
import { describeVision, type VisionSentence } from '@/models/vision';
import type { VisionState, VisionStatus } from '@/services/types';
import { describeApiError, describeRoleRefusal, refusalReason } from './describe-error';
import { refusedForRole } from './use-caller';
import { LIVE_VIEW_POLL_MS, MIN_POLL_MS, useLive } from './use-live';
import { useScreenActive } from './use-screen-active';
import { useVisionCameras } from './use-vision-cameras';

/** What the pipeline is doing changes by the minute at most; the floor is as fast as a poll goes. */
export const VISION_STATUS_MS = MIN_POLL_MS;

/** Frames that failed in a row before the picture says it is not arriving. */
export const FRAME_MISSES_BEFORE_STALE = 3;

/** The shortest gap between two pictures shown: about 30 a second, the most a camera here sends. */
export const FRAME_SHOW_MS = 33;

/** The wait before reopening a stream that ended, doubling to the ceiling while it keeps failing. */
export const STREAM_RETRY_MS = 1_000;
export const STREAM_RETRY_MAX_MS = 15_000;

/** A refusal that means this Pond has no stream to give, so snapshots stand in for it. */
function noStream(e: unknown): boolean {
  return (
    (e instanceof ApiError && (e.status === 404 || e.status === 405)) ||
    e instanceof StreamUnsupportedError
  );
}

export interface CameraFrame {
  /** The latest picture as a data URI, or null before the first one and while the camera is not running. */
  uri: string | null;
  /** Several in a row did not arrive: what is drawn, if anything, is old. */
  stale: boolean;
  /** Cameras are off in Privacy, which refuses every picture. */
  blocked: boolean;
}

/**
 * A camera's live picture while `enabled`: from its stream, or a snapshot about once a second
 * from a Pond that has no stream.
 *
 * @param cameraId The camera to read, or null until the status names it.
 */
function useCameraFrame(cameraId: string | null, enabled: boolean): CameraFrame {
  const { hydrated } = useServer();
  const active = useScreenActive();
  const [uri, setUri] = useState<string | null>(null);
  const [misses, setMisses] = useState(0);
  const [blocked, setBlocked] = useState(false);
  // Snapshots stand in once this Pond has said it has no stream.
  const [snapshots, setSnapshots] = useState(false);

  const camera = useRef(cameraId);
  // A frame that was slow must not replace a newer one that already landed.
  const reads = useRef(0);

  // Another camera's picture is not this one's, and nothing old is shown for a camera that is not
  // running: start over rather than hold a minutes-old frame behind a "live" label.
  const [shownFor, setShownFor] = useState({ cameraId, enabled });
  if (shownFor.cameraId !== cameraId || shownFor.enabled !== enabled) {
    setShownFor({ cameraId, enabled });
    if (shownFor.cameraId !== cameraId || !enabled) {
      setUri(null);
      setMisses(0);
      setBlocked(false);
    }
  }

  // A read still out when the camera changes, or the picture goes off, belongs to the old one.
  useEffect(() => {
    camera.current = cameraId;
    reads.current += 1;
  }, [cameraId, enabled]);

  const read = useCallback(async () => {
    const id = cameraId;
    if (id === null) return;
    const mine = ++reads.current;
    try {
      const frame = await api.fetchImage(api.cameraSnapshotPath(id));
      if (mine !== reads.current || camera.current !== id) return;
      setUri(frame);
      setMisses(0);
      setBlocked(false);
    } catch (e) {
      if (mine !== reads.current || camera.current !== id) return;
      if (e instanceof ApiError && e.status === 403 && refusalReason(e) === 'cameras_disabled') {
        setBlocked(true);
        return;
      }
      // The status read finds this out too, and says it; the last picture does not wait for that.
      if (describeRoleRefusal(e)) setUri(null);
      setMisses((n) => n + 1);
    }
  }, [cameraId]);

  useLive(read, LIVE_VIEW_POLL_MS, snapshots && hydrated && enabled && cameraId !== null, LIVE_VIEW_POLL_MS);

  // The stream, while the picture is on screen. Frames land as bytes; the newest is turned into a
  // picture at most every FRAME_SHOW_MS, so a phone that falls behind skips frames, not seconds.
  useEffect(() => {
    if (snapshots || !hydrated || !enabled || cameraId === null || !active) return;
    const id = cameraId;
    const controller = new AbortController();
    let latest: Uint8Array | null = null;
    let wait = STREAM_RETRY_MS;
    let reopen: ReturnType<typeof setTimeout> | null = null;
    const show = setInterval(() => {
      if (!latest) return;
      const jpeg = latest;
      latest = null;
      setUri(jpegDataUri(jpeg));
      setMisses(0);
      setBlocked(false);
    }, FRAME_SHOW_MS);

    const open = () => {
      void api
        .streamCameraFrames(id, (jpeg) => (latest = jpeg), controller.signal, () => (wait = STREAM_RETRY_MS))
        .then(
          () => undefined,
          (e: unknown) => e,
        )
        .then((e) => {
          if (controller.signal.aborted) return;
          if (noStream(e)) {
            console.warn('[camera-frame] this Pond has no camera stream; reading snapshots instead');
            setSnapshots(true);
            return;
          }
          if (e instanceof ApiError && e.status === 403 && refusalReason(e) === 'cameras_disabled') {
            setBlocked(true);
          } else {
            // As for a snapshot: the last picture goes with the refusal.
            if (describeRoleRefusal(e)) {
              latest = null;
              setUri(null);
            }
            if (e) console.warn('[camera-frame] the camera stream failed; reopening it', e instanceof ApiError ? e.status : 'network');
            setMisses((n) => n + 1);
          }
          reopen = setTimeout(open, wait);
          wait = Math.min(wait * 2, STREAM_RETRY_MAX_MS);
        });
    };
    open();

    return () => {
      controller.abort();
      clearInterval(show);
      if (reopen) clearTimeout(reopen);
    };
  }, [snapshots, hydrated, enabled, cameraId, active]);

  return { uri: enabled ? uri : null, stale: misses >= FRAME_MISSES_BEFORE_STALE, blocked };
}

export interface UseVisionStatus {
  data: {
    /** Every camera the Pond has, the disconnected ones included. */
    cameras: CameraView[];
    /** The ids of those that can be looked at now. */
    offered: string[];
    /** The camera on show, or null when none can be. */
    shown: CameraView | null;
    /** What the camera on show is doing, or the home's vision when none is; undefined before a read. */
    state: VisionState | undefined;
    /** The same in words, or null before it has been read. */
    sentence: VisionSentence | null;
    frame: CameraFrame;
  };
  loading: boolean;
  error: string | null;
  /** The first read failed: what the camera is doing is unknown, not "nothing". */
  failed: boolean;
  /** `failed`, because the Pond does not show its camera to whoever holds this phone; `error` says so. */
  refused: boolean;
  /** This Pond does not report what its camera is doing. */
  unsupported: boolean;
  actions: {
    refresh: () => Promise<void>;
    /** Look at another of the offered cameras. */
    show: (cameraId: string) => void;
  };
}

/**
 * The cameras' status, and while the one on show is running its frame.
 *
 * @param wantFrame Whether the screen draws the frame, so a screen that only needs the sentence
 *   reads no pictures.
 * @param needPicture Whether to show a camera that is giving pictures before the main one, for a
 *   screen that takes one from it.
 */
export function useVisionStatus(wantFrame = true, needPicture = false): UseVisionStatus {
  const { hydrated } = useServer();
  const [status, setStatus] = useState<{ value: VisionStatus; readAt: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [refused, setRefused] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const loaded = useRef(false);

  const load = useCallback(async (loud: boolean) => {
    if (loud) {
      setLoading(true);
      setError(null);
    }
    try {
      const value = await api.visionStatus();
      setStatus({ value, readAt: Date.now() });
      loaded.current = true;
      setError(null);
      setFailed(false);
      setRefused(false);
      setUnsupported(false);
    } catch (e) {
      const why = refusedForRole('vision', e);
      if (why !== null) {
        // With no status there is no camera to read a frame from, so the picture goes too.
        setStatus(null);
        loaded.current = false;
        setError(why);
        setFailed(true);
        setRefused(true);
      } else if (e instanceof ApiError && e.status === 404) {
        setUnsupported(true);
      } else if (loud || !loaded.current) {
        setError(describeApiError(e));
        if (!loaded.current) setFailed(true);
      } else {
        console.warn('[vision] status refresh failed; showing the last result', e instanceof ApiError ? e.status : 'network');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useLive(() => load(false), VISION_STATUS_MS, hydrated);

  const older = status !== null && !reportsEachCamera(status.value);
  const {
    cameras: extras,
    pending: extrasPending,
    readAt: extrasReadAt,
    error: extrasError,
    actions: { refresh: refreshExtras },
  } = useVisionCameras(older);

  const refresh = useCallback(async () => {
    await Promise.all([load(true), older ? refreshExtras() : null]);
  }, [load, older, refreshExtras]);

  const views = useMemo(() => (status ? cameraViews(status.value, extras, status.readAt) : []), [status, extras]);
  const offered = useMemo(() => (status ? offeredCameras(status.value, views) : []), [status, views]);
  const [current, setCurrent] = useState<string | null>(null);
  const shown = pickCamera(offered, current, needPicture);
  // Keeping what is on show means a camera that comes back is offered, not jumped to.
  if (shown && shown.id !== current) setCurrent(shown.id);

  let sentence = shown?.words ?? null;
  // Until an older Pond has said whether its other cameras are live, nothing is claimed of them.
  if (status && !shown && !(older && extrasPending)) {
    const extrasUnread = older && extrasError !== null && extrasReadAt === null;
    sentence = extrasUnread
      ? describeVision(status.value, status.readAt)
      : wordsWithoutCamera(status.value, views, status.readAt);
  }

  const running = shown?.state === 'running';
  const frame = useCameraFrame(wantFrame && running ? shown.id : null, wantFrame && running);

  return {
    data: {
      cameras: views,
      offered: offered.map((view) => view.id),
      shown,
      state: shown?.state ?? status?.value.state,
      sentence,
      frame,
    },
    loading,
    error,
    failed,
    refused,
    unsupported,
    actions: { refresh, show: setCurrent },
  };
}
