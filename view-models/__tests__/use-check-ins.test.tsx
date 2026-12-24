/**
 * Check-ins: a refused save keeps what was there, an unlinked phone is told so instead of shown a
 * failure, and nothing is deleted before the member says yes.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { NO_CHECK_INS, NO_PLAN, type CheckIn, type CheckIns } from '@/models/check-ins';
import { ApiError, api } from '@/services/api-client';
import { currentSnackbar, resetSnackbar } from '@/services/snackbar';
import { useCheckIns, type UseCheckIns } from '@/view-models/use-check-ins';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/secure-random', () => ({ randomBytes: (n: number) => new Uint8Array(n).fill(7) }));
jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return { ...actual, api: { checkIns: jest.fn(), saveCheckInPlan: jest.fn(), answerCheckIn: jest.fn(), deleteCheckIn: jest.fn(), deleteAllCheckIns: jest.fn() } };
});
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, isScreenReal: () => true }) }));

// The poll is `use-live.test.ts`'s business; here it is one read on mount.
jest.mock('../use-live', () => ({
  useLive: (read: () => Promise<unknown>, _delay: unknown, enabled = true) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      if (enabled) void read();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled]);
  },
}));

const pond = jest.mocked(api);
const NOTE = 'knee hurts on the stairs';
const entry: CheckIn = { id: 'c1', askedOn: '2026-12-23', answers: { sleep: 4 }, note: NOTE };
const held: CheckIns = { ...NO_CHECK_INS, today: { date: '2026-12-23', entry }, month: '2026-12', entries: [entry] };
/** An answer the test gives when it chooses. */
function later<T>() {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((done) => (settle = done));
  return { promise, settle };
}

let tree: ReactTestRenderer;
async function mount(): Promise<{ readonly vm: UseCheckIns }> {
  let latest!: UseCheckIns;
  const Probe = () => {
    latest = useCheckIns();
    return null;
  };
  await act(async () => {
    tree = create(<Probe />);
  });
  return {
    get vm() {
      return latest;
    },
  };
}

let warned: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  resetSnackbar();
  warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
  pond.checkIns.mockResolvedValue(held);
});
afterEach(async () => {
  await act(async () => tree.unmount());
  warned.mockRestore();
});

it("reads the Pond's own month, and another when stepped to", async () => {
  const screen = await mount();
  expect(pond.checkIns).toHaveBeenLastCalledWith(undefined);
  expect([screen.vm.month, screen.vm.monthState]).toEqual(['2026-12', 'ready']);
  expect(screen.vm.data.entries).toEqual([entry]);
  pond.checkIns.mockResolvedValue({ ...held, month: '2026-11', entries: [] });
  await act(async () => screen.vm.actions.step(-1));
  expect(pond.checkIns).toHaveBeenLastCalledWith('2026-11');
  expect([screen.vm.month, screen.vm.monthState]).toEqual(['2026-11', 'ready']);
});

it('never takes a slow month for the one now chosen, nor a failed one for an empty one', async () => {
  const screen = await mount();
  const november = later<CheckIns>();
  pond.checkIns.mockImplementation((month) => (month === '2026-11' ? november.promise : Promise.resolve({ ...held, month: month!, entries: [] })));
  await act(async () => screen.vm.actions.step(-1));
  expect(screen.vm.monthState).toBe('loading');
  await act(async () => screen.vm.actions.step(-1));
  expect([screen.vm.data.month, screen.vm.monthState]).toEqual(['2026-10', 'ready']);
  await act(async () => november.settle({ ...held, month: '2026-11' }));
  expect([screen.vm.data.month, screen.vm.monthState]).toEqual(['2026-10', 'ready']);

  // A month already left that fails says nothing about the one now loading.
  let fail!: (e: Error) => void;
  const [slow, open] = [new Promise<CheckIns>((_, no) => (fail = no)), later<CheckIns>()];
  pond.checkIns.mockReturnValueOnce(slow).mockReturnValue(open.promise);
  await act(async () => screen.vm.actions.step(1));
  await act(async () => screen.vm.actions.step(-1));
  await act(async () => screen.vm.actions.step(-1));
  await act(async () => fail(new ApiError('no', 500, null)));
  expect([screen.vm.month, screen.vm.monthState]).toEqual(['2026-09', 'loading']);
  await act(async () => open.settle({ ...held, month: '2026-09' }));
  expect(screen.vm.monthState).toBe('ready');

  pond.checkIns.mockReset().mockRejectedValue(new ApiError('no', 500, null));
  await act(async () => screen.vm.actions.step(-1));
  expect([screen.vm.month, screen.vm.monthState]).toEqual(['2026-08', 'failed']);
  pond.checkIns.mockResolvedValue({ ...held, month: '2026-08' });
  await act(async () => screen.vm.actions.reload());
  expect(screen.vm.monthState).toBe('ready');
});

it('says the phone is not linked, and is not a failure', async () => {
  pond.checkIns.mockRejectedValue(new ApiError('refused', 409, null, 'who_are_you', { reason: 'not_linked' }));
  const screen = await mount();
  expect(screen.vm.linked).toBe(false);
  expect(screen.vm.failed).toBe(false);
  pond.checkIns.mockResolvedValue(held);
  await act(async () => screen.vm.actions.reload());
  expect(screen.vm.linked).toBe(true);
});

it('puts the plan back when the Pond refuses it', async () => {
  const screen = await mount();
  pond.saveCheckInPlan.mockRejectedValue(new ApiError('no', 500, null));
  await act(async () => void (await screen.vm.actions.savePlan({ ...NO_PLAN, on: true })));
  expect(screen.vm.data.plan).toEqual(NO_PLAN);
  expect(currentSnackbar()?.tone).toBe('danger');

  const on = { ...NO_PLAN, on: true, nextAt: '2026-12-23T17:00:00Z' };
  pond.saveCheckInPlan.mockResolvedValue(on);
  await act(async () => void (await screen.vm.actions.savePlan({ ...NO_PLAN, on: true })));
  expect(screen.vm.data.plan).toEqual(on);
});

it('sends overlapping plan changes one at a time, and ends on the last one', async () => {
  const screen = await mount();
  const first = { ...NO_PLAN, on: true };
  const last = { ...first, at: '21:00' };
  const slow = later<typeof first>();
  pond.saveCheckInPlan.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ ...last, nextAt: '2026-12-23T18:00:00Z' });
  const stale = later<CheckIns>();
  pond.checkIns.mockReturnValueOnce(stale.promise);
  await act(async () => {
    void screen.vm.actions.reload();
    void screen.vm.actions.savePlan(first);
    void screen.vm.actions.savePlan({ ...first, at: '20:30' });
    void screen.vm.actions.savePlan(last);
  });
  expect(pond.saveCheckInPlan).toHaveBeenCalledTimes(1);
  expect(screen.vm.data.plan).toEqual(last);
  pond.checkIns.mockResolvedValue({ ...held, plan: last });
  await act(async () => slow.settle(first));
  expect(pond.saveCheckInPlan).toHaveBeenCalledTimes(2);
  expect(pond.saveCheckInPlan).toHaveBeenLastCalledWith(expect.objectContaining({ at: '21:00' }));
  // Read before the saves and answered after them: it still holds the old plan.
  await act(async () => stale.settle(held));
  expect(screen.vm.data.plan).toEqual(last);
});

it('says whether an answer was kept, and never logs it', async () => {
  const screen = await mount();
  pond.answerCheckIn.mockRejectedValueOnce(new ApiError(NOTE, 500, null)).mockResolvedValueOnce(entry);
  let kept: boolean[] = [];
  await act(async () => {
    kept = [await screen.vm.actions.answer('2026-12-23', { sleep: 4 }, NOTE), await screen.vm.actions.answer('2026-12-23', { sleep: 4 }, '  ')];
  });
  expect(kept).toEqual([false, true]);
  expect(pond.answerCheckIn).toHaveBeenLastCalledWith({ asked_on: '2026-12-23', answers: { sleep: 4 }, note: null });
  expect(warned).toHaveBeenCalled();
  expect(JSON.stringify(warned.mock.calls)).not.toContain(NOTE);
});

it('deletes nothing before a yes', async () => {
  const screen = await mount();
  await act(async () => {
    await screen.vm.actions.remove(entry, async () => false);
    await screen.vm.actions.removeAll(async () => false);
  });
  expect(pond.deleteCheckIn).not.toHaveBeenCalled();
  expect(pond.deleteAllCheckIns).not.toHaveBeenCalled();
  pond.deleteCheckIn.mockResolvedValue(undefined);
  pond.checkIns.mockResolvedValue({ ...held, entries: [] });
  await act(async () => void (await screen.vm.actions.remove(entry, async () => true)));
  expect(pond.deleteCheckIn).toHaveBeenCalledWith('c1');
  expect(screen.vm.data.entries).toEqual([]);
});

it('counts an entry already deleted elsewhere as deleted', async () => {
  const screen = await mount();
  pond.deleteCheckIn.mockRejectedValue(new ApiError('gone', 404, null));
  pond.checkIns.mockResolvedValue({ ...held, entries: [] });
  await act(async () => void (await screen.vm.actions.remove(entry, async () => true)));
  expect(screen.vm.data.entries).toEqual([]);
  expect(currentSnackbar()).toBeNull();
});

it('takes deleted answers off the screen even when the read after it fails', async () => {
  const screen = await mount();
  pond.deleteAllCheckIns.mockResolvedValue(undefined);
  pond.checkIns.mockRejectedValue(new ApiError('no', 500, null));
  await act(async () => void (await screen.vm.actions.removeAll(async () => true)));
  expect([screen.vm.data.entries, screen.vm.data.today.entry]).toEqual([[], null]);
});

it('shows the plan the Pond kept when only its answer was lost', async () => {
  const screen = await mount();
  const on = { ...NO_PLAN, on: true };
  pond.saveCheckInPlan.mockRejectedValue(new ApiError('timed out', 0, null));
  pond.checkIns.mockResolvedValue({ ...held, plan: on });
  await act(async () => void (await screen.vm.actions.savePlan(on)));
  expect(screen.vm.data.plan).toEqual(on);
});
