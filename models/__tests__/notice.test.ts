// The notices the Pond keeps, as the phone reads, folds and dates them.

import { badgeCount, foldRepeats, noticeIcon, noticesByDay, readNotices, unreadCount, type Notice } from '@/models/notice';

function notice(id: string, over: Partial<Notice> = {}): Notice {
  return { id, category: 'info', title: id, body: '', at: null, data: null, read: false, ...over };
}

describe('readNotices', () => {
  it('keeps what a row needs and drops what is not a notice', () => {
    const read = readNotices({
      device_id: 'a57',
      notifications: [
        { id: 'n1', category: 'alert', title: 'My Pond unlocked', body: 'By a phone', timestamp: '2026-12-24T00:10:00Z', data: { open: 'my_pond' }, read: true },
        { id: 'n2', category: 'something-newer', title: 'New kind', timestamp: 'not a time' },
        { id: '', title: 'No id' },
        { id: 'n3' },
        'nonsense',
      ],
    });
    expect(read.map((n) => n.id)).toEqual(['n1', 'n2']);
    expect(read[0]).toMatchObject({ category: 'alert', read: true, at: '2026-12-24T00:10:00Z' });
    expect(read[1]).toMatchObject({ category: 'info', body: '', at: null, read: false });
    expect(unreadCount(read)).toBe(1);
  });

  it('takes the Markdown out, as the shade does', () => {
    const [read] = readNotices({ notifications: [{ id: 'n1', title: 'Schedule: **Brief**', body: '## Weather\n\nIt is *overcast*.' }] });
    expect([read.title, read.body]).toEqual(['Schedule: Brief', 'Weather\nIt is overcast.']);
  });

  it('reads an answer of the wrong shape as nothing', () => {
    expect(readNotices(null)).toEqual([]);
    expect(readNotices({ notifications: 'no' })).toEqual([]);
  });
});

describe('foldRepeats', () => {
  it('folds only neighbours that say the same', () => {
    const same = { title: 'My Pond unlocked', body: 'By a phone', category: 'alert' as const };
    const rows = foldRepeats([notice('1', same), notice('2', same), notice('3', { ...same, body: 'By a tablet' }), notice('4', same)]);
    expect(rows.map((r) => r.members.map((n) => n.id))).toEqual([['1', '2'], ['3'], ['4']]);
  });
});

describe('noticesByDay', () => {
  it("uses the phone's own days, and leaves out a day with none", () => {
    const now = new Date(2026, 11, 24, 8, 0);
    const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 8).toISOString();
    const groups = noticesByDay([notice('early', { at: at(24, 2) }), notice('older', { at: at(20, 9) }), notice('undated')], now);
    expect(groups.map((g) => [g.day, g.rows.map((r) => r.notice.id)])).toEqual([
      ['today', ['early']],
      ['earlier', ['older', 'undated']],
    ]);
    expect(noticesByDay([notice('evening', { at: at(23, 23) })], now)[0].day).toBe('yesterday');
  });
});

describe('noticeIcon', () => {
  it('shows what the notice is about, then where it opens, then its category', () => {
    expect(noticeIcon({ id: 'n', category: 'alert', data: { kind: 'disk_low', open: 'models' } })).toBe('disk');
    expect(noticeIcon({ id: 'n', category: 'alert', data: { open: 'my_pond' } })).toBe('unlock');
    expect(noticeIcon({ id: 'n', category: 'alert', data: null })).toBe('alert');
    expect(noticeIcon({ id: 'n', category: 'info', data: { open: 'somewhere-new' } })).toBe('bell');
  });

  it('shows a quiet-hours summary as one, whatever held notice it copied, unless one leads it', () => {
    expect(noticeIcon({ id: 'quiet-202612240700', category: 'info', data: { open: 'news', digest_id: 'd1', quiet_pass: true } })).toBe('moon');
    expect(noticeIcon({ id: 'quiet-202612240700', category: 'info', data: { kind: 'pond_lost_power', leads_morning: true } })).toBe('power');
  });
});

it('keeps the badge small', () => {
  expect(badgeCount(7)).toBe('7');
  expect(badgeCount(106)).toBe('99+');
});
