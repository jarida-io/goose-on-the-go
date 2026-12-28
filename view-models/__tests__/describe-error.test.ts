/**
 * Who gets to say that the Pond has stopped accepting this phone.
 *
 * The answer is: the connection banner, once. A screen that repeats it prints
 * the same fact twice, one line apart, which is what the devices screen did.
 */

import { ApiError } from '@/services/api-client';
import i18n from '@/services/i18n';
import { describeApiError, describeRoleRefusal } from '@/view-models/describe-error';

it('says nothing about a refusal the banner is already showing', () => {
  // A 401 or 403 that reaches a screen has already survived the client's one
  // refresh attempt, which puts the banner into its revoked state. There is
  // nothing left for the screen to add.
  expect(describeApiError(new ApiError('x', 401, null))).toBeNull();
  expect(describeApiError(new ApiError('x', 403, null))).toBeNull();
});

it('still speaks for everything the banner does not cover', () => {
  // The banner reads "Connected" through both of these: the pond answered, it
  // just did not do what was asked.
  expect(describeApiError(new ApiError('x', 500, null))).toBeTruthy();
  expect(describeApiError(new ApiError('x', 429, 30))).toMatch(/busy/i);
});

// A request that got no answer at all is a statement about the connection, and
// the banner is already making it -- "Cannot reach your Pond", with Try again
// beside it. A screen saying "Could not reach your Pond" under that is the same
// fact twice.
it('says nothing when the pond could not be reached', () => {
  for (const cause of [new Error('Network request failed'), new TypeError('fetch failed'), 'nope', null]) {
    expect(describeApiError(cause)).toBeNull();
  }
});

it('never puts a status code in front of a reader', () => {
  for (const status of [400, 404, 418, 429, 500, 503]) {
    const said = describeApiError(new ApiError(`GET /api/v1/devices → ${status}`, status, null));
    expect(said).not.toMatch(/\d{3}/);
    expect(said).not.toMatch(/\/api\//);
  }
});

describe('a refusal for the member\'s role', () => {
  const refusal = (body: unknown, status = 403) => new ApiError('x', status, null, 'only the owner may read this Pond\'s logs', body);

  // The pairing is fine, so the banner stays quiet and nothing else would explain it.
  it('names who can do it', () => {
    const said = i18n.t('errors.ownerOnlyNamed', { owner: 'Jerry' });
    expect(said).toContain('Jerry');
    expect(describeApiError(refusal({ who_can_grant: 'owner', owners: ['Jerry'] }))).toBe(said);
  });

  // A phone linked to nobody is refused in the same words, and has no account to speak of.
  // The Pond names the owner for every refusal, a guest's too, so this never says nobody else may.
  it('says whom to ask, and claims nothing about who else may', () => {
    expect(describeRoleRefusal(refusal({ who_can_grant: 'owner', owners: ['Jerry'] }))).toBe("This phone can't do that. Ask Jerry.");
    expect(describeRoleRefusal(refusal({ who_can_grant: 'owner' }))).toBe("This phone can't do that. Your Pond's owner can.");
  });

  it('still says so when the Pond names nobody', () => {
    for (const owners of [[], undefined, 'Jerry', [' ', 7]]) {
      expect(describeRoleRefusal(refusal({ who_can_grant: 'owner', owners }))).toBe(i18n.t('errors.ownerOnly'));
    }
  });

  it('is only for a 403 that says who can grant it', () => {
    for (const e of [refusal({ owners: ['Jerry'] }), refusal(null), refusal({ who_can_grant: 'owner' }, 404), new Error('x')]) {
      expect(describeRoleRefusal(e)).toBeNull();
    }
  });
});
