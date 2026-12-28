import type { DeviceSelf } from '@/services/types';

import { callerOf, changedHands, refusalFor, type Caller, type Need } from '../caller';

const OWNER: Caller = { memberId: 'jerry', role: 'owner' };
const LIZ: Caller = { memberId: 'liz', role: 'member' };
const ADA: Caller = { memberId: 'ada', role: 'guest' };
const UNLINKED: Caller = { memberId: null, role: null };
const ALONE: Caller = { memberId: null, role: 'owner' };

const refusals = (need: Need) => [OWNER, LIZ, ADA, UNLINKED, ALONE].map((c) => refusalFor(c, need));

it('keeps what is the owner’s to the owner, and to a phone alone with its one member', () => {
  expect(refusals('owner')).toEqual([null, 'caller.ownerOnly', 'caller.ownerOnly', 'caller.ownerOnly', null]);
});

it('keeps the household’s own things from guests and from a phone linked to nobody', () => {
  expect(refusals('member')).toEqual([null, null, 'caller.membersOnly', 'caller.notLinked', null]);
});

it('asks only for a link where the Pond keeps something for one person', () => {
  expect(refusals('linked')).toEqual([null, null, null, 'caller.notLinked', 'caller.notLinked']);
});

it('tells a phone linked to nobody from one alone with its one member', () => {
  expect(refusals('known')).toEqual([null, null, null, 'caller.notLinked', null]);
});

it('leaves a face or voice to that member and the owner', () => {
  expect(refusals({ member: 'ada' })).toEqual([null, 'caller.memberOrOwnerOnly', null, 'caller.memberOrOwnerOnly', null]);
});

it('leaves a schedule to its maker and the owner, and one nobody made to whoever lives here', () => {
  expect(refusals({ maker: 'liz' })).toEqual([null, null, 'caller.membersOnly', 'caller.notLinked', null]);
  expect(refusals({ maker: 'jerry' })[1]).toBe('caller.makerOrOwnerOnly');
  expect(refusals({ maker: null })).toEqual([null, null, 'caller.membersOnly', 'caller.notLinked', null]);
});

it('refuses nothing until the Pond has said who this phone is', () => {
  const older: DeviceSelf = { device_id: 'phone', profile: { id: 'liz', display_name: 'Liz' } };
  expect(callerOf(older)).toBeUndefined();
  expect(refusalFor(undefined, 'owner')).toBeNull();
  expect(callerOf({ ...older, role: 'member' })).toEqual(LIZ);
  expect(callerOf({ device_id: 'phone', profile: null, role: null })).toEqual(UNLINKED);
});

it.each<[string, Caller, Caller, boolean]>([
  ['linked to another member', LIZ, { memberId: 'sam', role: 'member' }, true],
  ['linked to nobody', LIZ, UNLINKED, true],
  ['given a new role', LIZ, { ...LIZ, role: 'guest' }, false],
  ['the only member’s, now linked to them', { memberId: null, role: 'owner' }, { memberId: 'ada', role: 'owner' }, false],
  ['the only member’s, now a guest’s', { memberId: null, role: 'owner' }, { memberId: 'sam', role: 'guest' }, true],
  ['nobody’s, now linked for the first time', UNLINKED, LIZ, false],
])('tells whether a phone %s changed hands', (_what, before, after, changed) => {
  expect(changedHands(before, after)).toBe(changed);
});
