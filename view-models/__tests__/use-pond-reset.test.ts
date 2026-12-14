// Erasing the Pond for a new owner (issue #161): the reset itself polls `GET
// /admin/factory-reset/status` while it runs, and every refusal the backend can send must land on
// its own sentence rather than a generic one. Pins both, plus exporting routines first and the
// phone-lock confirmation, against mocked collaborators so nothing here touches a real keychain,
// share sheet or network.

import '@/services/i18n';
import React from 'react';
import { act, create } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import { SharingUnavailableError } from '@/services/report-share';
import type { FactoryResetStatus } from '@/services/types';
import type { AdminGate } from '../use-admin-gate';
import { usePondReset, type UsePondReset } from '../use-pond-reset';

const mockUnpair = jest.fn<Promise<void>, []>();
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ unpair: mockUnpair }),
}));

const mockUseAdminKeyPin = jest.fn<string | null, []>();
jest.mock('../pond-admin-source', () => ({
  ...jest.requireActual('../pond-admin-source'),
  useAdminKeyPin: () => mockUseAdminKeyPin(),
}));

const mockFactoryReset = jest.fn<Promise<void>, [string]>();
const mockFactoryResetStatus = jest.fn<Promise<FactoryResetStatus>, []>();
const mockReadStatus = jest.fn<Promise<boolean>, []>();
const mockNoteFailure = jest.fn<boolean, [unknown]>();
const mockNoteLocked = jest.fn<void, []>();
const mockUseAdminGate = jest.fn();
jest.mock('../use-admin-gate', () => ({
  useAdminGate: () => mockUseAdminGate(),
}));

const mockReadKeptAdminKey = jest.fn<Promise<string | null>, [string, string]>();
const mockForgetKeptAdminKey = jest.fn<Promise<void>, [string?]>();
jest.mock('@/services/kept-admin-key', () => ({
  ...jest.requireActual('@/services/kept-admin-key'),
  readKeptAdminKey: (pin: string, prompt: string) => mockReadKeptAdminKey(pin, prompt),
  forgetKeptAdminKey: (pin?: string) => mockForgetKeptAdminKey(pin),
}));

const mockShareReportFile = jest.fn<Promise<void>, [string, string, { mimeType: string; uti: string }]>();
jest.mock('@/services/report-share', () => ({
  ...jest.requireActual('@/services/report-share'),
  shareReportFile: (name: string, body: string, type: { mimeType: string; uti: string }) => mockShareReportFile(name, body, type),
}));

const GATE: AdminGate = { phase: 'unlocked', status: null, coolingUntil: null, unlocks: 1, restarting: false, kept: true };

function pondAdminGate(overrides: Partial<ReturnType<typeof defaultAdminGateValue>> = {}) {
  mockUseAdminGate.mockReturnValue({ ...defaultAdminGateValue(), ...overrides });
}

function defaultAdminGateValue() {
  return {
    gate: GATE,
    source: { factoryReset: mockFactoryReset, factoryResetStatus: mockFactoryResetStatus },
    readStatus: mockReadStatus,
    noteFailure: mockNoteFailure,
    noteLocked: mockNoteLocked,
  };
}

/** Mounts the hook behind a throwaway component, since nothing here needs to render anything. */
function renderPondReset() {
  let latest!: UsePondReset;
  function Harness() {
    latest = usePondReset();
    return null;
  }
  act(() => {
    create(React.createElement(Harness));
  });
  return {
    get current() {
      return latest;
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUseAdminKeyPin.mockReturnValue('a-pin');
  mockFactoryResetStatus.mockResolvedValue({ active: true, current_step: 'exporting', steps_completed: 0, total_steps: 8 });
  mockNoteFailure.mockReturnValue(false);
  mockForgetKeptAdminKey.mockResolvedValue(undefined);
  mockUnpair.mockResolvedValue(undefined);
  pondAdminGate();
});

describe('exportRoutines', () => {
  it('shares the schedules as a dated JSON file and resolves true', async () => {
    jest.spyOn(api, 'listSchedules').mockResolvedValue([{ id: 's-1' }] as never);
    mockShareReportFile.mockResolvedValue(undefined);
    const result = renderPondReset();

    let ok = false;
    await act(async () => {
      ok = await result.current.actions.exportRoutines();
    });

    expect(ok).toBe(true);
    expect(result.current.exportError).toBeNull();
    expect(result.current.exporting).toBe(false);
    expect(mockShareReportFile).toHaveBeenCalledTimes(1);
    const [name, body, type] = mockShareReportFile.mock.calls[0];
    expect(name).toMatch(/^pond-routines-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(body)).toEqual([{ id: 's-1' }]);
    expect(type).toEqual({ mimeType: 'application/json', uti: 'public.json' });
  });

  it('is true while the export is in flight', async () => {
    let release!: () => void;
    jest.spyOn(api, 'listSchedules').mockReturnValue(new Promise((resolve) => (release = () => resolve([] as never))));
    const result = renderPondReset();

    let pending!: Promise<boolean>;
    act(() => {
      pending = result.current.actions.exportRoutines();
    });
    expect(result.current.exporting).toBe(true);

    await act(async () => {
      release();
      await pending;
    });
    expect(result.current.exporting).toBe(false);
  });

  it('says the share sheet was unavailable in words, not the raw error', async () => {
    jest.spyOn(api, 'listSchedules').mockResolvedValue([] as never);
    mockShareReportFile.mockRejectedValue(new SharingUnavailableError());
    const result = renderPondReset();

    let ok = true;
    await act(async () => {
      ok = await result.current.actions.exportRoutines();
    });

    expect(ok).toBe(false);
    expect(result.current.exportError).toBe("Couldn't save the routines.");
  });

  it('falls back to the same sentence for a failure describeApiError has nothing to add for', async () => {
    jest.spyOn(api, 'listSchedules').mockRejectedValue(new Error('offline'));
    const result = renderPondReset();

    await act(async () => {
      await result.current.actions.exportRoutines();
    });

    expect(result.current.exportError).toBe("Couldn't save the routines.");
  });

  it('prefers describeApiError\'s own sentence when it has one', async () => {
    jest.spyOn(api, 'listSchedules').mockRejectedValue(new ApiError('busy', 503, null));
    const result = renderPondReset();

    await act(async () => {
      await result.current.actions.exportRoutines();
    });

    expect(result.current.exportError).toBe('Your Pond is busy right now.');
  });
});

describe('confirmWithKeptKey', () => {
  it('asks for nothing without a pin', async () => {
    mockUseAdminKeyPin.mockReturnValue(null);
    const result = renderPondReset();

    let ok = true;
    await act(async () => {
      ok = await result.current.actions.confirmWithKeptKey();
    });

    expect(ok).toBe(false);
    expect(mockReadKeptAdminKey).not.toHaveBeenCalled();
  });

  it('asks for nothing when this phone keeps no key', async () => {
    pondAdminGate({ gate: { ...GATE, kept: false } });
    const result = renderPondReset();

    let ok = true;
    await act(async () => {
      ok = await result.current.actions.confirmWithKeptKey();
    });

    expect(ok).toBe(false);
    expect(mockReadKeptAdminKey).not.toHaveBeenCalled();
  });

  it('reads the kept key behind this phone\'s biometrics and says so', async () => {
    mockReadKeptAdminKey.mockResolvedValue('the-key');
    const result = renderPondReset();

    let ok = false;
    await act(async () => {
      ok = await result.current.actions.confirmWithKeptKey();
    });

    expect(ok).toBe(true);
    expect(mockReadKeptAdminKey).toHaveBeenCalledWith('a-pin', 'Confirm resetting your Pond');
  });

  it('is false, not thrown, for a cancelled or lost key', async () => {
    mockReadKeptAdminKey.mockRejectedValue(new Error('user cancelled'));
    const result = renderPondReset();

    let ok = true;
    await act(async () => {
      ok = await result.current.actions.confirmWithKeptKey();
    });

    expect(ok).toBe(false);
  });
});

describe('reset', () => {
  it('polls progress while it runs and stops once the Pond answers', async () => {
    let settle!: () => void;
    mockFactoryReset.mockReturnValue(new Promise((resolve) => (settle = () => resolve(undefined))));
    mockFactoryResetStatus
      .mockResolvedValueOnce({ active: true, current_step: 'exporting', steps_completed: 1, total_steps: 8 })
      .mockResolvedValueOnce({ active: true, current_step: 'revoking_devices', steps_completed: 4, total_steps: 8 });
    const result = renderPondReset();

    let pending!: Promise<boolean>;
    act(() => {
      pending = result.current.actions.reset('My Pond');
    });
    expect(result.current.resetting).toBe(true);

    // The first poll is fired without waiting on the interval.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.resetStep).toBe('exporting');
    expect(result.current.resetStepsCompleted).toBe(1);
    expect(result.current.resetTotalSteps).toBe(8);

    await act(async () => {
      jest.advanceTimersByTime(1000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.resetStep).toBe('revoking_devices');
    expect(result.current.resetStepsCompleted).toBe(4);
    expect(mockFactoryResetStatus).toHaveBeenCalledTimes(2);

    await act(async () => {
      settle();
      await pending;
    });
    expect(result.current.resetting).toBe(false);

    const pollsAtCompletion = mockFactoryResetStatus.mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(mockFactoryResetStatus).toHaveBeenCalledTimes(pollsAtCompletion);
  });

  it('forgets the kept key, locks this phone and unpairs it on success', async () => {
    mockFactoryReset.mockResolvedValue(undefined);
    mockUnpair.mockResolvedValue(undefined);
    const result = renderPondReset();

    let ok = false;
    await act(async () => {
      ok = await result.current.actions.reset('My Pond');
    });

    expect(ok).toBe(true);
    expect(mockFactoryReset).toHaveBeenCalledWith('My Pond');
    expect(mockForgetKeptAdminKey).toHaveBeenCalledWith('a-pin');
    expect(mockNoteLocked).toHaveBeenCalledTimes(1);
    expect(mockUnpair).toHaveBeenCalledTimes(1);
    expect(result.current.resetError).toBeNull();
  });

  it('still reports success when unpairing afterwards fails', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockFactoryReset.mockResolvedValue(undefined);
    mockUnpair.mockRejectedValue(new Error('already gone'));
    const result = renderPondReset();

    let ok = false;
    await act(async () => {
      ok = await result.current.actions.reset('My Pond');
    });

    expect(ok).toBe(true);
  });

  it('defers to the admin gate when the failure moved it, and sets no sentence of its own', async () => {
    mockNoteFailure.mockReturnValue(true);
    mockFactoryReset.mockRejectedValue(new ApiError('locked', 409, null, 'admin_locked'));
    const result = renderPondReset();

    let ok = true;
    await act(async () => {
      ok = await result.current.actions.reset('My Pond');
    });

    expect(ok).toBe(false);
    expect(result.current.resetError).toBeNull();
    expect(mockUnpair).not.toHaveBeenCalled();
  });

  it.each([
    ['pond_name_mismatch', "That doesn't match this Pond's name."],
    ['pond_has_no_name', "This Pond has no name yet, so there's nothing to type to confirm. Set one in Settings first."],
    ['payments_held', 'This Pond still holds a mesh-credit balance. Settle it before resetting.'],
    ['factory_reset_main_member_only', "Only the Pond's main member can reset it. Ask them, or use the admin card."],
  ])('says its own sentence for %s', async (detail, sentence) => {
    mockFactoryReset.mockRejectedValue(new ApiError('refused', 409, null, detail));
    const result = renderPondReset();

    await act(async () => {
      await result.current.actions.reset('My Pond');
    });

    expect(result.current.resetError).toBe(sentence);
  });

  it('falls back to describeApiError, then to its own generic sentence', async () => {
    mockFactoryReset.mockRejectedValue(new ApiError('offline', 503, null));
    const result = renderPondReset();

    await act(async () => {
      await result.current.actions.reset('My Pond');
    });

    expect(result.current.resetError).toBe('Your Pond is busy right now.');
  });

  it('stops polling once the reset itself fails', async () => {
    mockFactoryReset.mockRejectedValue(new Error('no answer'));
    const result = renderPondReset();

    await act(async () => {
      await result.current.actions.reset('My Pond');
    });
    expect(result.current.resetting).toBe(false);
    expect(result.current.resetError).toBe("Couldn't reset the Pond.");

    const pollsAtFailure = mockFactoryResetStatus.mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(mockFactoryResetStatus).toHaveBeenCalledTimes(pollsAtFailure);
  });
});

beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
});

afterAll(() => {
  jest.useRealTimers();
});
