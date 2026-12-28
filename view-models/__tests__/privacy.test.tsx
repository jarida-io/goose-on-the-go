/**
 * The privacy screen names the town web search sends, and only while the Pond says one is sent. It
 * counts the member's own feedback, and deletes it when they say so.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import i18n from '@/services/i18n';
import { ApiError, api } from '@/services/api-client';
import { changed, forgetAllThreads, keepThread, newThread } from '@/services/chat-threads';
import { currentSnackbar, resetSnackbar } from '@/services/snackbar';
import type { WebSearchState } from '@/services/types';
import { setCaller } from '@/view-models/use-caller';
import { usePrivacy, type UsePrivacy } from '@/view-models/use-privacy';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return { ...actual, api: { webSearchState: jest.fn(), answerFeedback: jest.fn(), deleteAnswerFeedback: jest.fn() } };
});

const server = { hydrated: true, real: true };
jest.mock('@/providers/server-provider', () => ({
  useServer: () => ({ hydrated: server.hydrated, isScreenReal: () => server.real }),
}));

const pond = jest.mocked(api);
const answer = (enabled: boolean, town: string | null): WebSearchState => ({
  provider: 'brave',
  configured: true,
  status: 'ok',
  local_results: { enabled, town },
});

async function townShown(): Promise<string | null> {
  let latest!: UsePrivacy;
  const Probe = () => {
    latest = usePrivacy();
    return null;
  };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<Probe />);
  });
  const town = latest.data.nearbyTown;
  await act(async () => tree.unmount());
  return town;
}

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => jest.restoreAllMocks());

beforeEach(() => {
  jest.resetAllMocks();
  pond.answerFeedback.mockRejectedValue(new ApiError('no route', 404, null));
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  server.hydrated = true;
  server.real = true;
});

describe('the town on the privacy screen', () => {
  it('names the town while nearby places is on', async () => {
    pond.webSearchState.mockResolvedValue(answer(true, 'Nairobi'));
    expect(await townShown()).toBe('Nairobi');
    expect(i18n.t('webSearch.townSentence', { town: 'Nairobi' })).toBe(
      'Each web search sends Nairobi to Brave, so the results can include places near you.',
    );
  });

  it('names none while it is off, with no town, or from a Pond that predates it', async () => {
    pond.webSearchState.mockResolvedValue(answer(false, 'Nairobi'));
    expect(await townShown()).toBeNull();
    pond.webSearchState.mockResolvedValue(answer(true, null));
    expect(await townShown()).toBeNull();
    pond.webSearchState.mockResolvedValue({ provider: 'brave', configured: true, status: 'ok' });
    expect(await townShown()).toBeNull();
  });

  it('leaves the fixed copy alone when the Pond cannot be read', async () => {
    pond.webSearchState.mockRejectedValue(new TypeError('Network request failed'));
    expect(await townShown()).toBeNull();
  });

  it('does not read before the pairing has loaded, or on mock', async () => {
    server.hydrated = false;
    expect(await townShown()).toBeNull();
    server.hydrated = true;
    server.real = false;
    expect(await townShown()).toBeNull();
    expect(pond.webSearchState).not.toHaveBeenCalled();
  });

  /** The fixed copy is true whatever the switch says, so it never depends on the read. */
  it('says in the fixed copy that nearby places sends the town and never the exact location', () => {
    expect(i18n.t('privacy.networkBody')).toContain(
      'If you turn on nearby places, each search also sends your town, never your exact location.',
    );
  });
});

describe('the member\'s own feedback', () => {
  let vm!: UsePrivacy;
  let tree!: ReactTestRenderer;
  const Probe = () => {
    const latest = usePrivacy();
    React.useEffect(() => {
      vm = latest;
    });
    return null;
  };
  const open = () =>
    act(async () => {
      tree = create(<Probe />);
    });
  const ask = jest.fn();

  beforeEach(() => {
    pond.webSearchState.mockResolvedValue(answer(false, null));
    pond.answerFeedback.mockResolvedValue({ votes: 3, toolOutcomes: 12 });
    setCaller({ memberId: 'ada', role: 'member' });
    resetSnackbar();
  });
  afterEach(async () => {
    await act(async () => tree.unmount());
    setCaller(undefined);
    forgetAllThreads();
  });

  it('is counted when the screen opens', async () => {
    await open();
    expect(vm.data.feedback).toEqual({ votes: 3, toolOutcomes: 12 });
    expect(pond.answerFeedback).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an older Pond', new ApiError('no route', 404, null)],
    ['a phone linked to nobody', new ApiError('no', 409, null, null, { reason: 'not_linked' })],
  ])('has no row on %s', async (_which, error) => {
    pond.answerFeedback.mockRejectedValue(error);
    await open();
    expect(vm.data.feedback).toBeNull();
  });

  it('is unknown, not none, when the read failed, and can be read again', async () => {
    pond.answerFeedback.mockRejectedValueOnce(new TypeError('Network request failed'));
    await open();
    expect(vm.data.feedback).toBe('unread');
    await act(async () => vm.actions.readFeedback());
    expect(vm.data.feedback).toEqual({ votes: 3, toolOutcomes: 12 });
  });

  it('is deleted only after a yes, and then none is shown, in open conversations either', async () => {
    const thread = newThread('s1');
    thread.messages = [{ id: 'm2', role: 'assistant', content: 'About 20 km.', timestamp: 0, vote: { id: 'm2', liked: true } }];
    keepThread(thread);
    changed(thread);
    await open();
    ask.mockResolvedValue(false);
    await act(async () => vm.actions.deleteFeedback(ask));
    expect(pond.deleteAnswerFeedback).not.toHaveBeenCalled();
    expect(vm.data.feedback).toEqual({ votes: 3, toolOutcomes: 12 });

    ask.mockResolvedValue(true);
    pond.deleteAnswerFeedback.mockResolvedValue({ votes: 3, toolOutcomes: 12 });
    await act(async () => vm.actions.deleteFeedback(ask));
    expect(pond.deleteAnswerFeedback).toHaveBeenCalledTimes(1);
    expect(vm.data.feedback).toEqual({ votes: 0, toolOutcomes: 0 });
    expect(thread.messages[0].vote).toEqual({ id: 'm2', liked: null });
    expect(currentSnackbar()?.message).toBe(i18n.t('privacy.feedbackDeleted'));
  });

  it('shows what the Pond still has, and says so, when it could not be deleted', async () => {
    await open();
    ask.mockResolvedValue(true);
    pond.deleteAnswerFeedback.mockRejectedValue(new TypeError('Network request failed'));
    pond.answerFeedback.mockResolvedValue({ votes: 3, toolOutcomes: 13 });
    await act(async () => vm.actions.deleteFeedback(ask));
    expect(vm.data.feedback).toEqual({ votes: 3, toolOutcomes: 13 });
    expect(currentSnackbar()?.tone).toBe('danger');
  });

  it('never shows one member\'s counts to the next, nor deletes theirs on the last one\'s yes', async () => {
    await open();
    let yes!: (answer: boolean) => void;
    ask.mockImplementation(() => new Promise((resolve) => { yes = resolve; }));
    let deleting!: Promise<void>;
    await act(async () => {
      deleting = vm.actions.deleteFeedback(ask);
    });
    let read!: (kept: { votes: number; toolOutcomes: number }) => void;
    pond.answerFeedback.mockImplementation(() => new Promise((resolve) => { read = resolve; }));
    await act(async () => {
      forgetAllThreads();
      setCaller({ memberId: 'brian', role: 'member' });
    });
    expect(vm.data.feedback).toBeNull();
    await act(async () => {
      yes(true);
      await deleting;
    });
    expect(pond.deleteAnswerFeedback).not.toHaveBeenCalled();
    await act(async () => read({ votes: 1, toolOutcomes: 0 }));
    expect(vm.data.feedback).toEqual({ votes: 1, toolOutcomes: 0 });
  });
});
