/**
 * The Pond's settings, held once so a change on a page shows on the menu behind it. A change is
 * sent alone the moment a control moves, and the Pond's answer replaces the record.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { useServer } from '@/providers/server-provider';
import { ApiError, api } from '@/services/api-client';
import { reject } from '@/services/haptics';
import i18n from '@/services/i18n';
import type { PondSettingKey, PondSettings, PondSettingsPatch } from '@/services/types';
import { refusalFor } from '@/models/caller';
import { SAMPLE_SETTINGS, readSettings } from '@/models/pond-settings';
import { describeApiError, logFailure } from './describe-error';
import { isRefused, useCaller } from './use-caller';
import { useLive } from './use-live';

/** Settings change from other screens too, but rarely; a minute keeps the menu honest. */
export const SETTINGS_MS = 60_000;

type Source = 'real' | 'mock';
type KeyFlags = Partial<Record<PondSettingKey, true>>;
type KeyMessages = Partial<Record<PondSettingKey, string>>;

interface Store {
  source: Source | null;
  /**
   * Read by a visitor's phone, for which the Pond blanks what the household keeps to itself. Such a
   * record never stands in for the real one, which a form would save back, nor the real one for it.
   */
  asVisitor: boolean;
  settings: PondSettings | null;
  loading: boolean;
  /** The last read somebody asked for, or the first, failed. */
  readFailed: boolean;
  /** Words for that failure, when there are any beyond the shared ones. */
  error: string | null;
  saving: KeyFlags;
  fieldErrors: KeyMessages;
  voice: { applying: boolean; error: string | null };
}

const EMPTY: Store = {
  source: null,
  asVisitor: false,
  settings: null,
  loading: false,
  readFailed: false,
  error: null,
  saving: {},
  fieldErrors: {},
  voice: { applying: false, error: null },
};

let store: Store = EMPTY;
const listeners = new Set<() => void>();
// A reply to an older write of a key must never overwrite a newer one.
const writes = new Map<PondSettingKey, number>();
let reads = 0;
let voiceApplies = 0;

function setStore(patch: Partial<Store>) {
  store = { ...store, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function without<T extends object>(map: T, key: PondSettingKey): T {
  const next = { ...map };
  delete (next as Record<string, unknown>)[key];
  return next;
}

/** The Pond's record, with any value still being saved kept as the household set it. */
function adopt(answer: PondSettings, except?: PondSettingKey): PondSettings {
  const merged = { ...answer } as Record<string, unknown>;
  const current = store.settings as Record<string, unknown> | null;
  for (const key of Object.keys(store.saving) as PondSettingKey[]) {
    if (key !== except && current) merged[key] = current[key];
  }
  return merged as unknown as PondSettings;
}

/** Start over for another reader. A save still on its way answers to the reader before, so it is not taken. */
function startOver(asVisitor: boolean): void {
  for (const [key, seq] of writes) writes.set(key, seq + 1);
  setStore({ ...EMPTY, source: 'real', asVisitor, loading: true });
}

async function load(source: Source, loud: boolean): Promise<void> {
  if (source === 'mock') {
    if (store.source !== 'mock') setStore({ ...EMPTY, source: 'mock', settings: { ...SAMPLE_SETTINGS } });
    return;
  }
  const asVisitor = isRefused('member');
  if (store.source !== 'real' || store.asVisitor !== asVisitor) startOver(asVisitor);
  else if (loud) setStore({ loading: true, readFailed: false, error: null });
  const mine = ++reads;
  try {
    const answer = readSettings(await api.getSettings());
    if (mine !== reads || store.source !== 'real') return;
    setStore({ settings: adopt(answer), loading: false, readFailed: false, error: null });
  } catch (e) {
    if (mine !== reads || store.source !== 'real') return;
    // A quiet poll that fails keeps the last record; a read somebody asked for says why.
    const said = loud || !store.settings;
    logFailure('settings', said ? 'read failed' : 'refresh failed; showing the last record', e);
    if (said) setStore({ loading: false, readFailed: true, error: describeApiError(e) });
    else setStore({ loading: false });
  }
}

function saveMessage(e: unknown): string {
  if (e instanceof ApiError && e.status === 422 && e.detail) return e.detail;
  return describeApiError(e) ?? i18n.t('settings.saveFailed');
}

const VOICE_KEYS: readonly PondSettingKey[] = ['voice_tts_voice', 'voice_tts_speed', 'voice_tts_quality'];

/** Storing a voice setting waits for the engine to reload; asking it to apply switches it now. */
async function applyVoice(key: PondSettingKey, s: PondSettings): Promise<boolean> {
  const mine = ++voiceApplies;
  setStore({ voice: { applying: true, error: null } });
  const change =
    key === 'voice_tts_voice' ? { voice: s.voice_tts_voice }
      : key === 'voice_tts_speed' ? { speed: s.voice_tts_speed }
        : { quality: s.voice_tts_quality };
  try {
    await api.applyTts(change);
    if (mine === voiceApplies) setStore({ voice: { applying: false, error: null } });
    return true;
  } catch (e) {
    console.warn('[settings] the voice was saved but not applied', e instanceof ApiError ? e.status : 'network');
    if (mine === voiceApplies) setStore({ voice: { applying: false, error: i18n.t('settings.voice.applyFailed') } });
    return false;
  }
}

/**
 * Change one setting. Resolves to whether the Pond kept it; a refusal puts the old value back. A
 * voice setting resolves once the engine has it too, so a preview after it hears the new voice.
 * `also` goes in the same request.
 */
async function update<K extends PondSettingKey>(
  key: K,
  value: PondSettings[K],
  also?: Pick<PondSettingsPatch, 'vision_removed_cameras'>,
): Promise<boolean> {
  const current = store.settings;
  if (!current) return false;
  const before = current[key];
  const seq = (writes.get(key) ?? 0) + 1;
  writes.set(key, seq);
  setStore({
    settings: { ...current, [key]: value },
    saving: { ...store.saving, [key]: true },
    fieldErrors: without(store.fieldErrors, key),
  });
  if (store.source === 'mock') {
    setStore({ saving: without(store.saving, key) });
    return true;
  }
  try {
    const answer = readSettings(await api.updateSettings({ ...also, [key]: value } as PondSettingsPatch));
    if (writes.get(key) !== seq) return true;
    setStore({ settings: adopt(answer, key), saving: without(store.saving, key) });
    if (VOICE_KEYS.includes(key)) await applyVoice(key, answer);
    return true;
  } catch (e) {
    if (writes.get(key) !== seq || !store.settings) return false;
    setStore({
      settings: { ...store.settings, [key]: before },
      saving: without(store.saving, key),
      fieldErrors: { ...store.fieldErrors, [key]: saveMessage(e) },
    });
    void reject();
    return false;
  }
}

function clearFieldError(key: PondSettingKey): void {
  if (store.fieldErrors[key]) setStore({ fieldErrors: without(store.fieldErrors, key) });
}

export interface UsePondSettings {
  settings: PondSettings | null;
  loading: boolean;
  error: string | null;
  /** Nothing has loaded and the last read failed: the settings are unknown, not empty. */
  failed: boolean;
  saving: KeyFlags;
  fieldErrors: KeyMessages;
  voice: { applying: boolean; error: string | null };
  actions: {
    update: typeof update;
    refresh: () => Promise<void>;
    clearFieldError: (key: PondSettingKey) => void;
  };
}

export function usePondSettings(): UsePondSettings {
  const { hydrated, isScreenReal } = useServer();
  const source: Source = isScreenReal('settings') ? 'real' : 'mock';
  const snap = useSyncExternalStore(subscribe, () => store);
  const asVisitor = refusalFor(useCaller(), 'member') !== null;
  // Until this source's first read lands, the record held is another source's, or another reader's.
  const ours = snap.source === source && (source === 'mock' || snap.asVisitor === asVisitor);
  const current = ours ? snap : { ...EMPTY, loading: source === 'real' };

  useLive(() => load(source, false), SETTINGS_MS, hydrated || source === 'mock');
  // Who holds the phone changed while a page was open: whichever page hears first reads again for all.
  useEffect(() => {
    if (store.source === 'real' && source === 'real' && store.asVisitor !== asVisitor) void load('real', false);
  }, [asVisitor, source]);
  const refresh = useCallback(() => load(source, true), [source]);

  return {
    settings: current.settings,
    loading: current.loading,
    error: current.error,
    failed: !current.settings && current.readFailed,
    saving: current.saving,
    fieldErrors: current.fieldErrors,
    voice: current.voice,
    actions: { update, refresh, clearFieldError },
  };
}

/** For tests: forget everything held. */
export function resetPondSettingsStore(): void {
  store = EMPTY;
  writes.clear();
  reads = 0;
  voiceApplies = 0;
  listeners.forEach((listener) => listener());
}
