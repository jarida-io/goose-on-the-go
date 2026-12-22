/**
 * The Pond's warnings and errors, as a household reads them.
 *
 * The operational log is written for engineers: module paths, and the same line every minute
 * while a camera is unplugged. Here each line is placed under the problem it is a sign of, and
 * lines of one problem become one row. A line nobody in the house can act on goes under
 * `technical`, and an error this app does not know goes under `unknown` rather than being hidden
 * with those. The original lines stay with the row, for a report or for somebody curious.
 */

import type { TranslationKey } from '@/services/i18n';
import type { LogEntry } from '@/services/types';

export type ProblemKind =
  | 'camera'
  | 'microphone'
  | 'unnamedConversations'
  | 'emptyAnswer'
  | 'lowMemory'
  | 'smartHome'
  | 'remoteAccess'
  | 'bluetoothSetup'
  | 'notification'
  | 'website'
  | 'unknown'
  | 'technical';

/** What each problem is called, and what somebody can do about it. */
export const PROBLEM_WORDS: Record<ProblemKind, { title: TranslationKey; hint: TranslationKey }> = {
  camera: { title: 'activity.problem.camera.title', hint: 'activity.problem.camera.hint' },
  microphone: { title: 'activity.problem.microphone.title', hint: 'activity.problem.microphone.hint' },
  unnamedConversations: { title: 'activity.problem.unnamedConversations.title', hint: 'activity.problem.unnamedConversations.hint' },
  emptyAnswer: { title: 'activity.problem.emptyAnswer.title', hint: 'activity.problem.emptyAnswer.hint' },
  lowMemory: { title: 'activity.problem.lowMemory.title', hint: 'activity.problem.lowMemory.hint' },
  smartHome: { title: 'activity.problem.smartHome.title', hint: 'activity.problem.smartHome.hint' },
  remoteAccess: { title: 'activity.problem.remoteAccess.title', hint: 'activity.problem.remoteAccess.hint' },
  bluetoothSetup: { title: 'activity.problem.bluetoothSetup.title', hint: 'activity.problem.bluetoothSetup.hint' },
  notification: { title: 'activity.problem.notification.title', hint: 'activity.problem.notification.hint' },
  website: { title: 'activity.problem.website.title', hint: 'activity.problem.website.hint' },
  unknown: { title: 'activity.problem.unknown.title', hint: 'activity.problem.unknown.hint' },
  technical: { title: 'activity.problem.technical.title', hint: 'activity.problem.technical.hint' },
};

/** One line as the Pond wrote it, however many times it did. `latest` is its newest writing. */
export interface ProblemLine {
  latest: LogEntry;
  count: number;
}

export interface ProblemGroup {
  kind: ProblemKind;
  /** Whether any line in it is an error rather than a warning. */
  severe: boolean;
  count: number;
  latest: LogEntry;
  /** Newest first, repeats folded together. */
  lines: ProblemLine[];
}

function metadataOf(entry: LogEntry): Record<string, unknown> {
  if (!entry.metadata) return {};
  try {
    const parsed: unknown = JSON.parse(entry.metadata);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const isError = (entry: LogEntry) => entry.level.toUpperCase() === 'ERROR';

/** Which problem a line is a sign of. */
export function problemKind(entry: LogEntry): ProblemKind {
  const { source, message } = entry;
  const meta = metadataOf(entry);
  const traced = typeof meta.kind === 'string' ? meta.kind : '';

  if (source.startsWith('pond_adapters_vision::')) return 'camera';
  if (source.startsWith('pond_audio::') || message.startsWith('microphone unavailable')) return 'microphone';
  if (message.includes('nothing says whose these conversations are')) return 'unnamedConversations';
  if (message === 'goose reported an empty turn') {
    // A warm-up the Pond runs for itself is not an answer anybody was waiting for.
    const warmUp = typeof meta.session_id === 'string' && meta.session_id.startsWith('prewarm-');
    return warmUp ? 'technical' : 'emptyAnswer';
  }
  if (traced === 'encoder_load_refused') return 'lowMemory';
  if (traced === 'matter_disconnected' || message.startsWith('matter: ')) return 'smartHome';
  if (source.startsWith('pond_server::embedded_network') || traced === 'pond_status_undelivered') return 'remoteAccess';
  if (source.startsWith('pond_connect::ble')) return 'bluetoothSetup';
  if (traced === 'push_relay_failed') return 'notification';
  if (traced === 'mcp_http_error') return 'website';
  return isError(entry) ? 'unknown' : 'technical';
}

/** The log's problems, newest first, one per kind; the technical ones last whatever their time. */
export function groupProblems(entries: LogEntry[]): ProblemGroup[] {
  const groups = new Map<ProblemKind, ProblemGroup & { byText: Map<string, ProblemLine> }>();
  for (const entry of [...entries].sort((a, b) => b.id - a.id)) {
    const kind = problemKind(entry);
    let group = groups.get(kind);
    if (!group) {
      group = { kind, severe: false, count: 0, latest: entry, lines: [], byText: new Map() };
      groups.set(kind, group);
    }
    group.count += 1;
    group.severe ||= isError(entry);
    const text = `${entry.source} ${entry.message}`;
    const line = group.byText.get(text);
    if (line) line.count += 1;
    else {
      const first = { latest: entry, count: 1 };
      group.byText.set(text, first);
      group.lines.push(first);
    }
  }
  return [...groups.values()]
    .map(({ byText: _byText, ...group }) => group)
    .sort((a, b) => Number(a.kind === 'technical') - Number(b.kind === 'technical') || b.latest.id - a.latest.id);
}
