/**
 * The feedback this phone keeps until the person says it was sent (goose-in-a-pond#966), and the one
 * way a report leaves: its link, handed to the browser. The log lines here name what happened and
 * never what a report says.
 */

import NetInfo from '@react-native-community/netinfo';
import { Linking } from 'react-native';

import { readSavedReport, type Report, type SavedReport } from '@/models/feedback';
import { storageFamily } from './storage';

const reports = storageFamily('feedbackReports');

/** Newest first. A record this build cannot read is left where it is and logged. */
export async function listReports(): Promise<SavedReport[]> {
  const ids = await reports.ids();
  const kept = await reports.getManyJSON<unknown>(ids);
  const readable = [...kept].flatMap(([id, raw]) => readSavedReport(id, raw) ?? []);
  if (readable.length < ids.length) console.warn('[feedback] kind=unreadable_reports count=', ids.length - readable.length);
  return readable.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function keepReport(report: Report): Promise<SavedReport> {
  const savedAt = new Date().toISOString();
  const saved: SavedReport = { id: `${savedAt}-${Math.random().toString(36).slice(2, 8)}`, savedAt, opened: false, report };
  await reports.setJSON(saved.id, saved);
  console.info('[feedback] kind=saved');
  return saved;
}

export async function markOpened(saved: SavedReport): Promise<void> {
  await reports.setJSON(saved.id, { ...saved, opened: true });
}

export async function removeReport(id: string): Promise<void> {
  await reports.remove([id]);
  console.info('[feedback] kind=removed');
}

/** Hands the filled-in form to the browser. `opened` says the browser took it, not that it was sent. */
export async function openReportLink(url: string): Promise<'opened' | 'offline' | 'failed'> {
  const net = await NetInfo.fetch().catch(() => null);
  if (net?.isConnected === false) {
    console.info('[feedback] kind=offline');
    return 'offline';
  }
  try {
    await Linking.openURL(url);
    console.info('[feedback] kind=opened');
    return 'opened';
  } catch (e) {
    // The error can quote the link, which holds the report.
    console.warn('[feedback] kind=open_failed', e instanceof Error ? e.name : 'unknown');
    return 'failed';
  }
}
