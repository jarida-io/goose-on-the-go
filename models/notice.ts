// The notices the Pond keeps (`GET /api/v1/notifications/history`): everything it told this phone,
// quiet-hours ones included, each with whether this phone has read it. The contract is "The
// household's history" in the Pond's docs/architecture/notifications.md.

import type { IconName } from '@/constants/icons';
import { markdownToPlain } from '@/services/markdown';
import { noticeData } from '@/services/notification-link';
import { list, oneOf, record, text, time } from './me-read';

const CATEGORIES = ['info', 'alert', 'action_required'] as const;
export type NoticeCategory = (typeof CATEGORIES)[number];

export interface Notice {
  id: string;
  category: NoticeCategory;
  title: string;
  body: string;
  at: string | null;
  /** The Pond's payload; what a tap opens is read from it, against the same allow-list as the shade's. */
  data: unknown;
  read: boolean;
}

/** One row: the newest of a run of notices that say the same, with every notice it stands for. */
export interface NoticeRow {
  notice: Notice;
  members: Notice[];
}

export type NoticeDay = 'today' | 'yesterday' | 'earlier';

function readNotice(raw: unknown): Notice | null {
  const r = record(raw);
  const id = text(r?.id);
  // A schedule's answer is kept as the model wrote it, Markdown and all; the shade strips it too.
  const title = markdownToPlain(text(r?.title));
  if (!r || !id || !title) return null;
  return {
    id,
    category: oneOf(r.category, CATEGORIES, 'info'),
    title,
    body: markdownToPlain(text(r.body)),
    at: time(r.timestamp),
    data: r.data,
    read: r.read === true,
  };
}

/** Newest first, as the Pond answers. */
export function readNotices(raw: unknown): Notice[] {
  return list(record(raw)?.notifications).flatMap((item) => readNotice(item) ?? []);
}

export function unreadCount(notices: readonly Notice[]): number {
  return notices.filter((n) => !n.read).length;
}

/** "106" is more than a small badge holds. */
export function badgeCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

/** Folds notices that say the same one after another, so a repeated alert is one row with a count. */
export function foldRepeats(notices: readonly Notice[]): NoticeRow[] {
  const rows: NoticeRow[] = [];
  for (const notice of notices) {
    const last = rows[rows.length - 1];
    const same =
      last && last.notice.title === notice.title && last.notice.body === notice.body && last.notice.category === notice.category;
    if (same) last.members.push(notice);
    else rows.push({ notice, members: [notice] });
  }
  return rows;
}

function dayOf(at: string | null, now: Date): NoticeDay {
  if (!at) return 'earlier';
  const day = new Date(at).toDateString();
  if (day === now.toDateString()) return 'today';
  const before = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return day === before.toDateString() ? 'yesterday' : 'earlier';
}

/** The notices under the phone's own days, repeats folded within a day; a day with none is left out. */
export function noticesByDay(notices: readonly Notice[], now: Date): { day: NoticeDay; rows: NoticeRow[] }[] {
  return (['today', 'yesterday', 'earlier'] as const)
    .map((day) => ({ day, rows: foldRepeats(notices.filter((n) => dayOf(n.at, now) === day)) }))
    .filter((group) => group.rows.length > 0);
}

/** By what the notice is about, then by the screen it opens: the dashboard's choices in this app's icons. */
const ICON_FOR_KIND: Partial<Record<string, IconName>> = {
  model_downloaded: 'download',
  model_download_failed: 'download',
  startup_problems: 'plug',
  disk_low: 'disk',
  disk_recovered: 'disk',
  remote_access_down: 'cloud-off',
  remote_access_sign_in: 'key',
  remote_access_restored: 'cloud',
  pond_lost_power: 'power',
  pond_lost_internet: 'cloud-off',
  device_removed: 'device',
  sign_in_expired: 'key',
};

const ICON_FOR_OPEN: Partial<Record<string, IconName>> = {
  my_pond: 'unlock',
  schedule: 'schedule',
  devices: 'device',
  chat: 'chat',
  watch: 'eye',
  models: 'models',
  extensions: 'plug',
  remote_access: 'globe',
  reliability: 'activity',
  vision_events: 'camera',
  todos: 'checklist',
  news: 'news',
  cart: 'cart',
  notifications: 'moon',
};

const ICON_FOR_CATEGORY: Record<NoticeCategory, IconName> = {
  info: 'bell',
  alert: 'alert',
  action_required: 'bell-ring',
};

export function noticeIcon(notice: Pick<Notice, 'id' | 'category' | 'data'>): IconName {
  const data = record(noticeData(notice));
  return ICON_FOR_KIND[text(data?.kind)] ?? ICON_FOR_OPEN[text(data?.open)] ?? ICON_FOR_CATEGORY[notice.category];
}
