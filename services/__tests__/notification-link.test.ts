/**
 * The open-link check. A notification can only open Uber or a maps app: any
 * other scheme or host, or a Google URL outside its maps path, is refused.
 */

import {
  allowedUrl,
  linkFromData,
  noticeData,
  openRouteFromData,
  rideOfferFromData,
  screenPath,
} from '@/services/notification-link';

const UBER =
  'https://m.uber.com/ul/?action=setPickup&pickup=my_location' +
  '&dropoff[latitude]=-1.319167&dropoff[longitude]=36.927500';

describe('linkFromData', () => {
  it('reads a ride link', () => {
    expect(linkFromData({ action: 'open_url', kind: 'ride', url: UBER, label: 'Open Uber' })).toEqual({
      kind: 'ride',
      url: UBER,
      label: 'Open Uber',
    });
  });

  it('reads a directions link and fills in a missing label', () => {
    const url = 'https://maps.apple.com/?daddr=Kisumu&dirflg=d';
    expect(linkFromData({ action: 'open_url', kind: 'directions', url })).toEqual({
      kind: 'directions',
      url,
      label: 'Open directions',
    });
  });

  it('ignores data with no open_url action', () => {
    expect(linkFromData(undefined)).toBeNull();
    expect(linkFromData({ url: UBER })).toBeNull();
    expect(linkFromData({ action: 'open_app', url: UBER })).toBeNull();
  });

  it('refuses a link on a host it does not know', () => {
    expect(linkFromData({ action: 'open_url', kind: 'ride', url: 'https://evil.example/ul' })).toBeNull();
  });
});

describe('allowedUrl', () => {
  it('accepts the three hosts over https', () => {
    expect(allowedUrl(UBER)).toBe(UBER);
    expect(allowedUrl('https://maps.apple.com/?daddr=Kisumu')).not.toBeNull();
    expect(
      allowedUrl('https://www.google.com/maps/dir/?api=1&destination=Kisumu&travelmode=driving'),
    ).not.toBeNull();
  });

  it('refuses plain http, other schemes and look-alike hosts', () => {
    expect(allowedUrl('http://m.uber.com/ul/')).toBeNull();
    expect(allowedUrl('uber://?action=setPickup')).toBeNull();
    expect(allowedUrl('javascript:alert(1)')).toBeNull();
    expect(allowedUrl('https://m.uber.com.evil.example/ul/')).toBeNull();
    expect(allowedUrl('not a url')).toBeNull();
    expect(allowedUrl(42)).toBeNull();
  });

  it('refuses a google.com link outside maps', () => {
    expect(allowedUrl('https://www.google.com/search?q=x')).toBeNull();
  });

  // Checked as m.uber.com, but iOS opens the raw string on evil.example.
  it('returns the URL it checked, not the string it was given', () => {
    expect(allowedUrl('https://m.uber.com\\@evil.example/')).toBe('https://m.uber.com/@evil.example/');
  });
});

describe('rideOfferFromData', () => {
  const offer = {
    action: 'ride_offer',
    provider: 'uber',
    dropoff: { name: 'JKIA', latitude: -1.319167, longitude: 36.9275 },
    label: 'Get a fare',
  };

  it('reads a ride offer', () => {
    expect(rideOfferFromData(offer)).toEqual({
      provider: 'uber',
      dropoff: { name: 'JKIA', latitude: -1.319167, longitude: 36.9275 },
    });
  });

  it('ignores other actions and malformed drop-offs', () => {
    expect(rideOfferFromData({ ...offer, action: 'open_url' })).toBeNull();
    expect(rideOfferFromData({ ...offer, dropoff: { name: '', latitude: 1, longitude: 1 } })).toBeNull();
    expect(rideOfferFromData({ ...offer, dropoff: { name: 'X', latitude: 91, longitude: 0 } })).toBeNull();
    expect(rideOfferFromData({ ...offer, dropoff: { name: 'X', latitude: 0, longitude: 0 } })).toBeNull();
    expect(rideOfferFromData({ ...offer, dropoff: { name: 'X', latitude: '1', longitude: 2 } })).toBeNull();
    expect(rideOfferFromData(undefined)).toBeNull();
  });
});

describe('openRouteFromData', () => {
  const SCHEDULE = 'timer-6f1c2a9e-3b4d-4e5f-8a9b-0c1d2e3f4a5b';
  const RUN = '0c1d2e3f-4a5b-4e5f-8a9b-6f1c2a9e3b4d';

  it('reads a schedule route with its ids', () => {
    expect(openRouteFromData({ open: 'schedule', schedule_id: SCHEDULE, run_id: RUN })).toEqual({
      open: 'schedule',
      scheduleId: SCHEDULE,
      runId: RUN,
    });
  });

  it('reads the devices and reminders routes', () => {
    expect(openRouteFromData({ open: 'devices' })).toEqual({ open: 'devices' });
    expect(openRouteFromData({ open: 'reminders', reminder_id: 'r-1' })).toEqual({ open: 'reminders' });
  });

  it('reads the models, extensions and remote access routes the Pond names', () => {
    expect(openRouteFromData({ open: 'models', kind: 'disk_low' })).toEqual({ open: 'models' });
    expect(openRouteFromData({ open: 'extensions' })).toEqual({ open: 'extensions' });
    expect(openRouteFromData({ open: 'remote_access' })).toEqual({ open: 'remote_access' });
    expect(openRouteFromData({ open: 'my_pond' })).toEqual({ open: 'my_pond' });
    expect(openRouteFromData({ open: 'check_in', quiet_pass: true })).toEqual({ open: 'check_in' });
    expect(openRouteFromData({ open: 'ideas' })).toEqual({ open: 'ideas' });
    expect(openRouteFromData({ open: 'ideas', idea_id: 'idea-1' })).toEqual({ open: 'ideas', ideaId: 'idea-1' });
    expect(openRouteFromData({ open: 'goose_activity' })).toEqual({ open: 'goose_activity' });
  });

  it('keeps the schedule screen but drops an id that is not a Pond id', () => {
    expect(openRouteFromData({ open: 'schedule', schedule_id: '../settings', run_id: 7 })).toEqual({
      open: 'schedule',
    });
    expect(openRouteFromData({ open: 'schedule', schedule_id: 'x'.repeat(129) })).toEqual({ open: 'schedule' });
  });

  it('opens the conversation a chat hint names, under either spelling', () => {
    expect(openRouteFromData({ open: 'chat', session_id: RUN })).toEqual({ open: 'conversation', sessionId: RUN });
    expect(openRouteFromData({ open: 'conversation', session_id: RUN })).toEqual({ open: 'conversation', sessionId: RUN });
    expect(openRouteFromData({ open: 'chat', session_id: RUN, long_task_id: 't-1' })).toEqual({
      open: 'conversation',
      sessionId: RUN,
      otherwise: { open: 'task', taskId: 't-1' },
    });
  });

  it("opens a task's own report when the hint names no usable conversation", () => {
    const task = openRouteFromData({ open: 'chat', long_task_id: 't-1' });
    expect(task).toEqual({ open: 'task', taskId: 't-1' });
    expect(screenPath(task!)).toEqual({ pathname: '/(stack)/task-report', params: { id: 't-1' } });
    expect(openRouteFromData({ open: 'chat', session_id: '../settings', long_task_id: 't-1' })).toEqual(task);
  });

  it('opens a suggestion where it is answered, also when it names a conversation', () => {
    const suggestion = openRouteFromData({ open: 'chat', proposal_id: 'p-1', rationale: 'why' });
    expect(suggestion).toEqual({ open: 'suggestion', proposalId: 'p-1' });
    expect(screenPath(suggestion!)).toEqual({ pathname: '/(stack)/suggestions', params: { id: 'p-1' } });
    expect(openRouteFromData({ open: 'chat', session_id: RUN, proposal_id: 'p-1' })).toEqual(suggestion);
    // What the shade still holds from an app that opened the conversation.
    expect(openRouteFromData({ open: 'conversation', session_id: RUN, proposal_id: 'p-1' })).toEqual(suggestion);
    expect(openRouteFromData({ open: 'chat', session_id: RUN, proposal_id: '../x' })).toEqual({ open: 'conversation', sessionId: RUN });
  });

  it('opens nothing for a chat hint that names nothing: the list of chats says nothing about it', () => {
    expect(openRouteFromData({ open: 'chat' })).toBeNull();
    expect(openRouteFromData({ open: 'chat', session_id: '../settings' })).toBeNull();
    expect(openRouteFromData({ open: 'chat', session_id: 42, long_task_id: 'a/b', proposal_id: '' })).toBeNull();
    expect(openRouteFromData({ open: 'conversation' })).toBeNull();
  });

  it('opens the reliability report for a lost supply or line, also from a Pond that named no screen', () => {
    for (const data of [{ open: 'reliability' }, { kind: 'pond_lost_power', leads_morning: true }, { kind: 'pond_lost_internet' }]) {
      const route = openRouteFromData(data);
      expect(route).toEqual({ open: 'reliability' });
      // Over 30 days, as long as a notice is kept: a cut from last week is on the page it opens.
      expect(screenPath(route!)).toEqual({ pathname: '/(stack)/pond-reliability', params: { days: '30' } });
    }
  });

  it('opens Extensions, where the account is signed in to, for a refused sign-in', () => {
    expect(openRouteFromData({ kind: 'sign_in_expired' })).toEqual({ open: 'extensions' });
  });

  it('lets no other kind choose a screen, nor a kind overrule the hint', () => {
    expect(openRouteFromData({ kind: 'pond_restarting' })).toBeNull();
    expect(openRouteFromData({ kind: 'toString' })).toBeNull();
    expect(openRouteFromData({ kind: 'pond_lost_power', open: 'somewhere-new' })).toBeNull();
  });

  it('opens what the camera saw, on the camera the notice names', () => {
    const route = openRouteFromData({ open: 'vision_events', camera_id: 'front-door' });
    expect(route).toEqual({ open: 'vision_events', cameraId: 'front-door' });
    expect(screenPath(route!)).toEqual({ pathname: '/(stack)/vision-events', params: { camera: 'front-door' } });
    expect(screenPath(openRouteFromData({ open: 'vision_events' })!)).toBe('/(stack)/vision-events');
    expect(screenPath(openRouteFromData({ open: 'vision_events', camera_id: null })!)).toBe('/(stack)/vision-events');
  });

  it('takes a camera name as it was typed in settings, and opens nothing rather than another camera', () => {
    const route = openRouteFromData({ open: 'vision_events', camera_id: ' Back yard ' });
    expect(route).toEqual({ open: 'vision_events', cameraId: 'Back yard' });
    expect(screenPath(route!)).toEqual({ pathname: '/(stack)/vision-events', params: { camera: 'Back yard' } });
    for (const camera_id of ['', '  ', 'Back\nyard', 'x'.repeat(129), 7]) {
      expect(openRouteFromData({ open: 'vision_events', camera_id })).toBeNull();
    }
  });

  it('opens the reminder that came due, and the list where a check-in is answered', () => {
    expect(screenPath(openRouteFromData({ open: 'todos', todo_id: 't-1' })!)).toEqual({ pathname: '/(stack)/goose-todo', params: { id: 't-1' } });
    expect(screenPath(openRouteFromData({ open: 'todos', todo_id: 't-1', action: 'todo_checkin' })!)).toBe('/(stack)/goose-todos');
    expect(screenPath(openRouteFromData({ open: 'todos', action: 'todo_offer', reminder_id: 'r-1' })!)).toBe('/(stack)/goose-todos');
  });

  it('ignores a screen outside the allow-list, and data with no open', () => {
    expect(openRouteFromData({ open: 'settings-advanced' })).toBeNull();
    expect(openRouteFromData({ open: '/(stack)/developer' })).toBeNull();
    // The app's route name is not the Pond's hint; only `remote_access` is.
    expect(openRouteFromData({ open: 'remote-access' })).toBeNull();
    expect(openRouteFromData({ open: 'Models' })).toBeNull();
    expect(openRouteFromData({ open: ['chat'] })).toBeNull();
    expect(openRouteFromData({ action: 'open_url' })).toBeNull();
    expect(openRouteFromData(null)).toBeNull();
  });
});

describe('screenPath', () => {
  it('maps each route to its screen', () => {
    expect(screenPath({ open: 'devices' })).toBe('/(stack)/devices');
    expect(screenPath({ open: 'chat' })).toBe('/(tabs)/chat');
    expect(screenPath({ open: 'models' })).toBe('/(stack)/models');
    expect(screenPath({ open: 'reminders' })).toBe('/(stack)/reminders');
    expect(screenPath({ open: 'extensions' })).toBe('/(stack)/extensions');
    expect(screenPath({ open: 'remote_access' })).toBe('/(stack)/remote-access');
    expect(screenPath({ open: 'my_pond' })).toBe('/(stack)/pond');
    expect(screenPath({ open: 'check_in' })).toBe('/(stack)/goose-check-ins');
    expect(screenPath({ open: 'conversation', sessionId: 's-1' })).toEqual({
      pathname: '/conversation',
      params: { session: 's-1' },
    });
    expect(screenPath({ open: 'ideas' })).toBe('/(stack)/goose-ideas');
    expect(screenPath({ open: 'ideas', ideaId: 'idea-1' })).toEqual({ pathname: '/(stack)/goose-idea', params: { id: 'idea-1' } });
    expect(screenPath({ open: 'goose_activity' })).toBe('/(stack)/goose-activity');
  });

  it('opens the schedules list on the schedule and the run the notification names', () => {
    expect(screenPath({ open: 'schedule', scheduleId: 'sched-1', runId: 'run-9' })).toEqual({
      pathname: '/(stack)/schedule',
      params: { schedule_id: 'sched-1', run_id: 'run-9' },
    });
  });

  /** A malformed id was dropped by openRouteFromData; the list is still the place to land. */
  it('opens the list alone when there is no schedule id', () => {
    expect(screenPath({ open: 'schedule' })).toBe('/(stack)/schedule');
  });
});

describe('a watch notice', () => {
  it('opens the watch it names, or the list for a digest', () => {
    const { openRouteFromData, screenPath } = jest.requireActual('@/services/notification-link');
    expect(openRouteFromData({ open: 'watch', watch_id: 'w-1' })).toEqual({ open: 'watch', watchId: 'w-1' });
    expect(screenPath({ open: 'watch', watchId: 'w-1' })).toEqual({ pathname: '/(stack)/web-watch', params: { id: 'w-1' } });
    expect(openRouteFromData({ open: 'watch' })).toEqual({ open: 'watch' });
    expect(screenPath({ open: 'watch' })).toBe('/(stack)/web-watches');
    expect(openRouteFromData({ open: 'watch', watch_id: '../etc' })).toEqual({ open: 'watch' });
  });
});

describe('the quiet-hours summary', () => {
  it('opens the list of notices', () => {
    const route = openRouteFromData({ open: 'notifications' });
    expect(route).toEqual({ open: 'notifications' });
    expect(screenPath(route!)).toBe('/(stack)/notifications');
  });

  it('is not about the held notice whose data an older Pond copied into it', () => {
    const copied = { open: 'news', digest_id: 'd1', quiet_pass: true };
    expect(noticeData({ id: 'quiet-202612240700', data: copied })).toEqual({ open: 'notifications' });
    expect(noticeData({ id: 'quiet-202612240700:phone-1', data: copied })).toEqual({ open: 'notifications' });
    expect(noticeData({ id: 'quiet-202612240700', data: null })).toEqual({ open: 'notifications' });
  });

  it('is about the notice that leads it, and leaves every other notice as it is', () => {
    const led = { kind: 'pond_lost_power', leads_morning: true };
    expect(noticeData({ id: 'quiet-202612240700', data: led })).toBe(led);
    // A single notice that passed quiet hours carries the mark too.
    const passed = { open: 'devices', action: 'device_link', quiet_pass: true };
    expect(noticeData({ id: 'device-link-1', data: passed })).toBe(passed);
    expect(noticeData({ data: passed })).toBe(passed);
  });
});

describe('a news notice', () => {
  it('opens the digest the Pond names, a story by its id, and the news without either', () => {
    const digest = openRouteFromData({ open: 'news', digest_id: 'd1' });
    expect(digest).toEqual({ open: 'news', digestId: 'd1' });
    expect(screenPath(digest!)).toEqual({ pathname: '/(stack)/goose-digest', params: { id: 'd1' } });
    expect(screenPath({ open: 'news' })).toBe('/(stack)/goose-news');
    const story = openRouteFromData({ open: 'news', story_id: 's1', digest_id: 'd1' });
    expect(screenPath(story!)).toEqual({ pathname: '/(stack)/goose-story', params: { id: 's1' } });
    expect(openRouteFromData({ open: 'news', digest_id: '../x' })).toEqual({ open: 'news' });
  });
});

describe('a phone asking to pair', () => {
  it('opens the page that answers it, not the devices list', () => {
    const route = openRouteFromData({ action: 'pairing_request', request_id: 'req-1', open: 'devices' });
    expect(route).toEqual({ open: 'pairing', requestId: 'req-1' });
    expect(screenPath(route!)).toBe('/(stack)/pairing-lock');
  });

  it('keeps the page and drops a request id that is not a Pond id', () => {
    expect(openRouteFromData({ action: 'pairing_request', request_id: 'a/b', open: 'devices' })).toEqual({ open: 'pairing' });
    expect(openRouteFromData({ open: 'devices' })).toEqual({ open: 'devices' });
  });
});

describe('an idea card notice', () => {
  it('opens the cards under either spelling, at the card it names', () => {
    const named = openRouteFromData({ open: 'idea_cards', card_id: 'c-1' });
    expect(screenPath(named!)).toEqual({ pathname: '/(stack)/goose-cards', params: { card: 'c-1' } });
    expect(openRouteFromData({ open: 'idea_cards' })).toEqual({ open: 'idea_cards' });
    expect(openRouteFromData({ open: 'cards', card_id: '../x' })).toEqual({ open: 'idea_cards' });
    expect(screenPath({ open: 'idea_cards' })).toBe('/(stack)/goose-cards');
  });
});
