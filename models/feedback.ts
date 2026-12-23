/**
 * Send feedback (goose-in-a-pond#966): a report written on the phone and opened as a filled-in issue
 * on the project's public GitHub forms. Nothing is sent from here; the person submits it there.
 *
 * What the screen shows, what the link carries and what is saved all come from one `Report`, so
 * nothing can be in the link that was not on the screen.
 */

import { errorLines } from '@/models/log-mask';
import type { LogEntry } from '@/services/types';

const NEW_ISSUE_URL = 'https://github.com/jarida-io/goose-in-a-pond/issues/new';
/** GitHub refuses a longer address. */
export const MAX_LINK = 8_000;
/** Leaves the title and the form's address always short enough to open. */
export const MAX_TITLE = 200;

export type ReportKind = 'problem' | 'idea';
/** The ids of the text fields on the project's issue forms, `.github/ISSUE_TEMPLATE/*.yml` there. */
export type ReportField = 'what-happened' | 'steps' | 'logs' | 'who-and-why' | 'what' | 'privacy';

export interface Report {
  kind: ReportKind;
  title: string;
  fields: Partial<Record<ReportField, string>>;
}

interface IssueForm {
  template: string;
  /** What the person writes, in the order the app asks: the one it needs first. `logs` is the diagnostics, asked for separately. */
  asks: ReportField[];
  /** Without this there is nothing to report. */
  needs: ReportField;
  /** Only the problem form has a place for diagnostics. */
  diagnostics: boolean;
}

export const ISSUE_FORMS: Record<ReportKind, IssueForm> = {
  problem: { template: 'bug.yml', asks: ['what-happened', 'steps'], needs: 'what-happened', diagnostics: true },
  idea: { template: 'feature.yml', asks: ['what', 'who-and-why', 'privacy'], needs: 'what', diagnostics: false },
};

/** The forms' own option, word for word: GitHub ignores any other. */
const AREA = 'Phone app (Goose on the Go)';

export function emptyReport(kind: ReportKind): Report {
  return { kind, title: '', fields: {} };
}

/** The report as its form takes it: only that form's fields, and only the ones with something in them. */
function forItsForm(report: Report): Report {
  const form = ISSUE_FORMS[report.kind];
  const ids: ReportField[] = form.diagnostics ? [...form.asks, 'logs'] : form.asks;
  const fields: Report['fields'] = {};
  for (const id of ids) {
    const text = report.fields[id];
    if (text?.trim()) fields[id] = text;
  }
  return { kind: report.kind, title: report.title.trim(), fields };
}

/** Half an emoji on its own cannot be written in an address: encoding it throws. */
function wellFormed(text: string): string {
  return text.replace(/[\uD800-\uDFFF]/gu, '\uFFFD');
}

function issueUrl({ kind, title, fields }: Report): string {
  const query = new URLSearchParams();
  query.append('template', ISSUE_FORMS[kind].template);
  if (title) query.append('title', wellFormed(title));
  query.append('area', AREA);
  for (const [id, text] of Object.entries(fields)) query.append(id, wellFormed(text));
  return `${NEW_ISSUE_URL}?${query.toString()}`;
}

export interface FittedReport {
  /** What the screen shows and what is saved. */
  report: Report;
  url: string;
  /**
   * `shortened`: the diagnostics lost their end so the link fits. `tooLong`: the person's own words do
   * not fit, so the link opens the form with its title alone and the words are copied across.
   */
  fit: 'whole' | 'shortened' | 'tooLong';
}

/** A report and the link that carries exactly it, shortening only the diagnostics to fit. */
export function fitReport(draft: Report): FittedReport {
  const report = forItsForm(draft);
  const whole = issueUrl(report);
  if (whole.length <= MAX_LINK) return { report, url: whole, fit: 'whole' };

  const { logs, ...words } = report.fields;
  const withLogs = (text: string): Report => ({ ...report, fields: text ? { ...words, logs: text } : words });
  if (issueUrl(withLogs('')).length > MAX_LINK) {
    return { report, url: issueUrl({ ...report, fields: {} }), fit: 'tooLong' };
  }

  // The longest start of the diagnostics that fits, by whole characters so none is cut in half.
  const chars = Array.from(logs ?? '');
  let fits = 0;
  let over = chars.length;
  while (over - fits > 1) {
    const middle = Math.floor((fits + over) / 2);
    if (issueUrl(withLogs(chars.slice(0, middle).join(''))).length <= MAX_LINK) fits = middle;
    else over = middle;
  }
  const shortened = withLogs(chars.slice(0, fits).join(''));
  return { report: shortened, url: issueUrl(shortened), fit: 'shortened' };
}

/** The whole report as text to paste, each part under the name the screen gives it. */
export function reportText(draft: Report, names: Record<ReportField, string>): string {
  const { title, fields } = forItsForm(draft);
  const parts = Object.entries(fields).map(([id, text]) => `${names[id as ReportField]}\n${text}`);
  return [title, ...parts].filter(Boolean).join('\n\n');
}

export interface DiagnosticsInput {
  appVersion: string;
  pondVersion: string | null;
  platform: string;
  model: string | null;
  /** Null when the Pond would not give them or could not be reached. */
  errors: LogEntry[] | null;
}

/** The diagnostics' labels, already in the reader's language. */
export interface DiagnosticsWords {
  app: string;
  pond: string;
  platform: string;
  model: string;
  errors: string;
  unknown: string;
  none: string;
  notIncluded: string;
}

/** A released version and nothing else: whatever does not read as one is left out. */
function versionOnly(version: string | null): string | null {
  return version && /^v?\d{1,4}(?:\.\d{1,4}){1,3}(?:[-+][A-Za-z0-9.]{1,20})?$/.test(version) ? version : null;
}

/** An IPv4 address, a host with a domain, or either with a port; a model's tag is not a number alone. */
const SERVER_ADDRESS = /^(?:\d{1,3}(?:\.\d{1,3}){3}|localhost)(?::|$)|\.[A-Za-z]{2,}(?::[^/]*)?$|:\d{2,5}$/i;

/** A model's public name. One loaded from a file is stored as its path, which can name a person's folder. */
function modelName(model: string | null): string | null {
  const name = model?.trim() ?? '';
  // No dot before the slash, which would be a server's address rather than a publisher.
  const publicName = /^(?:(?:hf\.co\/)?[A-Za-z0-9][\w-]*\/)?[A-Za-z0-9][\w.+-]*(?::[\w.+-]+)?$/;
  if (name.length <= 100 && publicName.test(name) && !SERVER_ADDRESS.test(name)) return name;
  const file = name.split(/[\\/]/).pop() ?? '';
  return /^[A-Za-z0-9][\w.+-]{0,90}\.(?:gguf|litertlm|task|onnx)$/i.test(file) ? file : null;
}

/** The text the person is shown, can change, and sends: only what is named here, errors masked. */
export function diagnosticsText(input: DiagnosticsInput, words: DiagnosticsWords): string {
  const lines = input.errors ? errorLines(input.errors) : null;
  const errors = !lines ? ` ${words.notIncluded}` : lines.length === 0 ? ` ${words.none}` : `\n${lines.map((l) => `- ${l}`).join('\n')}`;
  return [
    `${words.app}: ${input.appVersion}`,
    `${words.pond}: ${versionOnly(input.pondVersion) ?? words.unknown}`,
    `${words.platform}: ${input.platform}`,
    `${words.model}: ${modelName(input.model) ?? words.unknown}`,
    `${words.errors}:${errors}`,
  ].join('\n');
}

/** A report kept on the phone until the person says it was sent or deletes it. */
export interface SavedReport {
  id: string;
  /** ISO 8601. */
  savedAt: string;
  /** Its form was opened in the browser, which does not say whether it was submitted. */
  opened: boolean;
  report: Report;
}

/** A saved report read back from storage, or null for a record this build cannot read. */
export function readSavedReport(id: string, raw: unknown): SavedReport | null {
  const saved = raw as Partial<SavedReport> | null;
  const report = saved?.report as Partial<Report> | undefined;
  if (!report || (report.kind !== 'problem' && report.kind !== 'idea')) return null;
  if (typeof saved?.savedAt !== 'string' || typeof report.title !== 'string' || typeof report.fields !== 'object' || !report.fields) return null;
  const fields = Object.fromEntries(Object.entries(report.fields).filter(([, text]) => typeof text === 'string'));
  return { id, savedAt: saved.savedAt, opened: saved.opened === true, report: forItsForm({ kind: report.kind, title: report.title, fields }) };
}
