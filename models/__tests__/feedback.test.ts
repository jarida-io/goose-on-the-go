// A report's link carries exactly what the screen shows, on fields the project's forms have.

import {
  diagnosticsText,
  fitReport,
  MAX_LINK,
  readSavedReport,
  reportText,
  type DiagnosticsInput,
  type DiagnosticsWords,
  type Report,
  type ReportField,
} from '@/models/feedback';

const problem = (fields: Report['fields'], title = 'It stops'): Report => ({ kind: 'problem', title, fields });
const query = (url: string) => new URL(url).searchParams;

const NAMES: Record<ReportField, string> = {
  'what-happened': 'What happened', steps: 'Steps', logs: 'Diagnostics', what: 'What', 'who-and-why': 'Who', privacy: 'Privacy',
};

const WORDS: DiagnosticsWords = {
  app: 'App version', pond: 'Pond version', platform: 'Phone system', model: 'Model', errors: 'Recent errors',
  unknown: 'Not known', none: 'None', notIncluded: 'Not included',
};

const INPUT: DiagnosticsInput = { appVersion: '1.0.0', pondVersion: '2.3.1', platform: 'Android 16', model: 'gemma-3-4b-it', errors: [] };

describe('the link', () => {
  it('opens the bug form with every part on its own field, as typed', () => {
    const fields = { 'what-happened': 'Taa haizimi & "beeps"\n100% = 1+1 #now', steps: '1. ንገረኝ\n2. \u{1F600}', logs: 'App version: 1.0.0' };
    const { url, fit } = fitReport(problem(fields));
    expect(fit).toBe('whole');
    expect(url.startsWith('https://github.com/jarida-io/goose-in-a-pond/issues/new?')).toBe(true);
    expect(Object.fromEntries(query(url))).toEqual({ template: 'bug.yml', title: 'It stops', area: 'Phone app (Goose on the Go)', ...fields });
  });

  it('opens the feature form, which has no place for diagnostics', () => {
    const { url, report } = fitReport({ kind: 'idea', title: '', fields: { what: 'A timer', 'who-and-why': 'Me', logs: 'x', steps: 'y', privacy: ' ' } });
    expect(Object.fromEntries(query(url))).toEqual({ template: 'feature.yml', area: 'Phone app (Goose on the Go)', what: 'A timer', 'who-and-why': 'Me' });
    expect(report.fields).toEqual({ what: 'A timer', 'who-and-why': 'Me' });
  });

  it.each(['e', 'ñ', '写', '\u{1F600}', '"'])('shortens the diagnostics to fit, never the words, with %j', (char) => {
    const words = { 'what-happened': 'w'.repeat(3_000), steps: 'again' };
    const { url, report, fit } = fitReport(problem({ ...words, logs: char.repeat(6_000) }));
    expect(fit).toBe('shortened');
    expect(url.length).toBeLessThanOrEqual(MAX_LINK);
    // As full as it can be: one more character would not fit.
    expect(url.length).toBeGreaterThan(MAX_LINK - encodeURIComponent(char).length);
    expect(query(url).get('what-happened')).toBe(words['what-happened']);
    expect(query(url).get('steps')).toBe('again');
    // What the screen shows is what the link carries.
    expect(query(url).get('logs')).toBe(report.fields.logs);
    expect(report.fields.logs).toMatch(new RegExp(`^(?:${char})+$`, 'u'));
  });

  it('opens the form with the title alone when the words do not fit, and keeps every word', () => {
    const fields = { 'what-happened': '写'.repeat(2_000), logs: 'App version: 1.0.0' };
    const { url, report, fit } = fitReport(problem(fields));
    expect(fit).toBe('tooLong');
    expect(Object.fromEntries(query(url))).toEqual({ template: 'bug.yml', title: 'It stops', area: 'Phone app (Goose on the Go)' });
    expect(report.fields).toEqual(fields);
    expect(reportText(report, NAMES)).toBe(`It stops\n\nWhat happened\n${fields['what-happened']}\n\nDiagnostics\nApp version: 1.0.0`);
  });

  it('writes half an emoji as a replacement mark rather than failing', () => {
    expect(query(fitReport(problem({ 'what-happened': 'a\uD83D' })).url).get('what-happened')).toBe('a\uFFFD');
  });
});

describe('diagnostics', () => {
  it('says the versions, the system, the model and the errors', () => {
    expect(diagnosticsText(INPUT, WORDS)).toBe('App version: 1.0.0\nPond version: 2.3.1\nPhone system: Android 16\nModel: gemma-3-4b-it\nRecent errors: None');
    const failed = { id: 1, timestamp: '', level: 'ERROR', source: 'giap::trace', message: 'the engine failed for Amina', metadata: null };
    expect(diagnosticsText({ ...INPUT, errors: [failed] }, WORDS)).toMatch(/Recent errors:\n- giap::trace: the engine failed for \[hidden\]$/);
  });

  it('says what it could not learn', () => {
    const text = diagnosticsText({ ...INPUT, pondVersion: null, model: null, errors: null }, WORDS);
    expect(text).toContain('Pond version: Not known');
    expect(text).toContain('Model: Not known');
    expect(text).toContain('Recent errors: Not included');
  });

  it.each([
    ['gemma-3-4b-it-Q4_K_M.gguf', 'gemma-3-4b-it-Q4_K_M.gguf'],
    ['unsloth/gemma-3-4b-it-GGUF', 'unsloth/gemma-3-4b-it-GGUF'],
    ['hf.co/unsloth/gemma-3:Q4_K_M', 'hf.co/unsloth/gemma-3:Q4_K_M'],
    ['llama3.2:3b', 'llama3.2:3b'],
    ['/Users/amina/models/gemma-3.gguf', 'gemma-3.gguf'],
    [String.raw`C:\Users\amina\gemma-3.gguf`, 'gemma-3.gguf'],
    ['/home/amina', 'Not known'],
    ['http://192.168.1.5:11434/llama3', 'Not known'],
    ['pond.local/llama3', 'Not known'],
    ['192.168.1.5', 'Not known'],
    ['192.168.1.5:11434', 'Not known'],
    ['localhost:11434', 'Not known'],
    ['kitchen-pond:4000', 'Not known'],
    ['kitchen-pond.local', 'Not known'],
    ['kitchen-pond.local:11434', 'Not known'],
    ["Amina's own model", 'Not known'],
  ])('names the model %s as %s', (model, shown) => {
    expect(diagnosticsText({ ...INPUT, model }, WORDS)).toContain(`Model: ${shown}\n`);
  });

  it('takes only a version for a version', () => {
    expect(diagnosticsText({ ...INPUT, pondVersion: 'kitchen-pond.local' }, WORDS)).toContain('Pond version: Not known');
    expect(diagnosticsText({ ...INPUT, pondVersion: '0.4.0-rc.1' }, WORDS)).toContain('Pond version: 0.4.0-rc.1');
  });
});

describe('reading a saved report back', () => {
  const report = problem({ 'what-happened': 'x' });

  it('returns what was saved', () => {
    const saved = { id: 'a', savedAt: '2026-12-23T08:00:00.000Z', opened: true, report };
    expect(readSavedReport('a', saved)).toEqual(saved);
  });

  it.each([null, 'x', {}, { report: { kind: 'other' } }, { savedAt: 1, report }, { savedAt: 'x', report: { ...report, fields: null } }])('refuses %j', (raw) => {
    expect(readSavedReport('a', raw)).toBeNull();
  });
});
