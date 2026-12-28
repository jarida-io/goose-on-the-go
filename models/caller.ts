/**
 * Who this phone acts as on the Pond, and what the Pond would refuse them. The same rules as the
 * Pond's checks, so a screen can leave out or explain a control before it is refused.
 *
 * The Pond still decides. Where it has not said who this phone is (an older Pond, a failed read),
 * the caller is undefined and nothing is refused here: a control must not vanish on a guess.
 */

import type { DeviceSelf } from '@/services/types';

export type Role = 'owner' | 'member' | 'guest' | 'developer';

export interface Caller {
  /** The member this phone is linked to; null when it is linked to nobody. */
  memberId: string | null;
  /**
   * The role the Pond's checks give it. Null for a phone linked to nobody in a home of several;
   * alone with one member, such a phone is the owner.
   */
  role: Role | null;
}

/** What a control needs of whoever uses it. */
export type Need =
  /** The Pond's owner alone: which model answers, the logs, removing a member. */
  | 'owner'
  /** Anyone who lives here, not a guest: adding schedules, rooms and devices. */
  | 'member'
  /** A phone linked to somebody, guest or not: what is kept for one person. */
  | 'linked'
  /** A phone the Pond takes for somebody's: linked, or in a home of one, where it is the owner's. */
  | 'known'
  /** That member or the owner: a face, a voice. */
  | { member: string }
  /** Whoever made it or the owner; anyone who lives here when nobody is recorded. */
  | { maker: string | null | undefined };

/** Why a need is not met, as the key of the sentence that says so. */
export type Refusal =
  | 'caller.ownerOnly'
  | 'caller.membersOnly'
  | 'caller.notLinked'
  | 'caller.memberOrOwnerOnly'
  | 'caller.makerOrOwnerOnly';

export function callerOf(self: DeviceSelf): Caller | undefined {
  return self.role === undefined ? undefined : { memberId: self.profile?.id ?? null, role: self.role };
}

/** Why `caller` would be refused, or null when they would not be. */
export function refusalFor(caller: Caller | undefined, need: Need): Refusal | null {
  if (!caller) return null;
  if (need === 'linked') return caller.memberId === null ? 'caller.notLinked' : null;
  if (need === 'known') return caller.role === null ? 'caller.notLinked' : null;
  if (caller.role === 'owner') return null;
  if (need === 'owner') return 'caller.ownerOnly';
  if (typeof need === 'object' && 'member' in need) {
    return caller.memberId === need.member ? null : 'caller.memberOrOwnerOnly';
  }
  if (caller.role === null) return 'caller.notLinked';
  if (caller.role === 'guest') return 'caller.membersOnly';
  if (need === 'member' || !need.maker || need.maker === caller.memberId) return null;
  return 'caller.makerOrOwnerOnly';
}

/**
 * Whether a paired phone that was `before`'s is now somebody else's. One the Pond called the owner
 * because they live alone, now linked to that owner, is still theirs; so is one never linked to
 * anybody, whatever its role.
 */
export function changedHands(before: Caller, after: Caller): boolean {
  if (before.memberId === after.memberId) return false;
  return before.memberId !== null || (before.role === 'owner' && after.role !== 'owner');
}
