/**
 * What a schedule or rule failure says on screen.
 *
 * A 400 from the scheduler names the field it refused, and that is the one
 * case where the Pond's own words are worth showing; the rest fall through to
 * the shared reading, which keeps status codes out of the UI.
 */

import { ApiError } from '@/services/api-client';
import i18n from '@/services/i18n';
import { describeApiError } from '@/view-models/describe-error';
import { describeScheduleError, retryAction } from '@/view-models/use-schedules';

describe('describeScheduleError', () => {
  it("says a refused private reminder is its member's, and a refused schedule who may change it", () => {
    const priv = new ApiError('x', 403, null, 'x', { code: 'private_reminder' });
    expect(describeScheduleError(priv)).toBe(i18n.t('schedule.errors.privateNotYours'));
    const role = new ApiError('x', 403, null, 'x', { who_can_grant: 'owner', owners: ['Jerry'] });
    expect(describeScheduleError(role)).toBe(i18n.t('errors.ownerOnlyNamed', { owner: 'Jerry' }));
  });

  it('shows the sentence a 400 came with', () => {
    const e = new ApiError('POST /api/v1/schedules → 400', 400, null, 'invalid cron expression');
    expect(describeScheduleError(e)).toBe('invalid cron expression');
  });

  it('falls back to the shared reading for a 400 that said nothing', () => {
    const e = new ApiError('POST /api/v1/schedules → 400', 400, null);
    expect(describeScheduleError(e)).toBe(describeApiError(e));
  });

  it('says the schedule is gone on a 404', () => {
    expect(describeScheduleError(new ApiError('x', 404, null))).toBe(i18n.t('schedule.errors.gone'));
  });

  /** "scheduler not configured" is permanent, which "busy, try again" would not say. */
  it('says the Pond has no scheduler on a 503', () => {
    expect(describeScheduleError(new ApiError('x', 503, null))).toBe(i18n.t('schedule.errors.noScheduler'));
  });

  /** The connection banner already says it; see describeApiError. */
  it('leaves an unauthorised or unreachable Pond to the banner', () => {
    expect(describeScheduleError(new ApiError('x', 401, null))).toBeNull();
    expect(describeScheduleError(new TypeError('Network request failed'))).toBeNull();
  });
});

describe('retryAction', () => {
  it('offers Try again only where the answer could change', () => {
    const again = jest.fn();
    retryAction(new ApiError('x', 503, null), again)?.onPress();
    expect(again).toHaveBeenCalledTimes(1);
    expect(retryAction(new ApiError('x', 403, null, 'x', { code: 'private_reminder' }), again)).toBeUndefined();
    expect(retryAction(new ApiError('x', 403, null, 'x', { who_can_grant: 'owner' }), again)).toBeUndefined();
  });
});
