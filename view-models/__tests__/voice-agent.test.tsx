// The Voice agent's form: edits stay on the phone until saved, a save sends only what changed, and a
// refusal lands under the field it names, or says the phone is linked to nobody.

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import type { DeviceSelf, VoiceAgent } from '@/services/types';
import { resetMockAgents } from '@/view-models/agents-source';
import { setCaller } from '@/view-models/use-caller';
import { useVoiceAgent, type UseVoiceAgent } from '@/view-models/use-voice-agent';
import { resetMockVoice } from '@/view-models/voice-source';

jest.mock('@/services/pond-trust', () => ({ assertPondTrust: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect: run } = jest.requireActual('react');
    run(effect, [effect]);
  },
}));
const server = { hydrated: true, online: true, real: true, isScreenReal: () => server.real };
jest.mock('@/providers/server-provider', () => ({ useServer: () => server }));
jest.mock('@/services/api-client', () => {
  const actual = jest.requireActual('@/services/api-client');
  return {
    ...actual,
    api: {
      deviceSelf: jest.fn(),
      voiceAgent: jest.fn(),
      updateVoiceAgent: jest.fn(),
      resetVoiceAgent: jest.fn(),
      rebuildAgentPrefill: jest.fn(),
      agentPrefills: jest.fn(),
    },
  };
});

const pond = jest.mocked(api);
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AGENT: VoiceAgent = {
  name: 'voice',
  title: 'Voice',
  edited: false,
  instructions: 'Answer out loud.',
  shipped_instructions: 'Answer out loud.',
  examples: [{ brief: 'Weather?', answer: 'Sunny.' }],
  tool_groups: [
    { group: 'giap-weather', label: 'Weather', on: true },
    { group: 'giap-knowledge', label: 'Web search', on: true },
  ],
  max_turns: 4,
  shipped_max_turns: 0,
  thinking: 'auto',
  prefill: { agent: 'voice', kind: 'default', status: 'ready', compiled_at: null, last_used_at: null },
};

/** One that names no role. */
const OLDER_POND = { device_id: 'phone', profile: null };

const trees: ReactTestRenderer[] = [];

async function mount(): Promise<{ readonly vm: UseVoiceAgent }> {
  let latest!: UseVoiceAgent;
  const Probe = () => {
    latest = useVoiceAgent();
    return null;
  };
  await act(async () => {
    trees.push(create(<Probe />));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return {
    get vm() {
      return latest;
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  server.real = true;
  resetMockVoice();
  resetMockAgents();
  pond.deviceSelf.mockResolvedValue(OLDER_POND);
  pond.voiceAgent.mockResolvedValue(AGENT);
});

afterEach(async () => {
  await act(async () => {
    trees.splice(0).forEach((t) => t.unmount());
    setCaller(undefined);
  });
});

it('saves only what changed, then shows what the Pond holds', async () => {
  pond.updateVoiceAgent.mockResolvedValueOnce({ ...AGENT, edited: true, tool_groups: [AGENT.tool_groups[0], { ...AGENT.tool_groups[1], on: false }] });
  const m = await mount();
  expect(m.vm.changed).toBe(false);
  act(() => m.vm.actions.setGroup('giap-knowledge', false));
  expect(m.vm.changed).toBe(true);
  let saved = false;
  await act(async () => {
    saved = await m.vm.actions.save();
  });
  expect(saved).toBe(true);
  expect(pond.updateVoiceAgent).toHaveBeenCalledWith({ tool_groups_off: ['giap-knowledge'] });
  expect(m.vm.agent?.edited).toBe(true);
  expect(m.vm.changed).toBe(false);
  expect(m.vm.notice).toEqual(expect.any(String));
});

it('keeps an edit in progress when the agent is read again', async () => {
  const m = await mount();
  act(() => m.vm.actions.setInstructions('Be brief.'));
  await act(async () => {
    await m.vm.actions.refresh();
  });
  expect(m.vm.draft?.instructions).toBe('Be brief.');
  act(() => m.vm.actions.revert());
  expect(m.vm.draft?.instructions).toBe('Answer out loud.');
});

describe('when the phone stops being a visitor’s', () => {
  const HOUSEHOLDS: VoiceAgent = { ...AGENT, edited: true, instructions: 'Call Gran every Sunday.', max_turns: 7 };
  const becomeMember = () => act(async () => setCaller({ memberId: 'sam', role: 'member' }));

  it.each([['a guest', 'sam', 'guest'], ['linked to nobody', null, null]] as const)('drops what was typed while it was %s', async (_who, memberId, role) => {
    setCaller({ memberId, role });
    const m = await mount();
    act(() => m.vm.actions.setInstructions('Answer out loud, please.'));
    expect(m.vm.changed).toBe(true);

    pond.voiceAgent.mockResolvedValue(HOUSEHOLDS);
    await becomeMember();
    expect(m.vm.draft?.instructions).toBe('Call Gran every Sunday.');
    expect(m.vm.changed).toBe(false);

    // Nor does the old edit hold on to the draft when somebody else changes the agent.
    pond.voiceAgent.mockResolvedValue({ ...HOUSEHOLDS, max_turns: 5 });
    await act(async () => m.vm.actions.refresh());
    expect(m.vm.changed).toBe(false);
    act(() => m.vm.actions.setInstructions('Call Gran every Monday.'));
    pond.updateVoiceAgent.mockResolvedValueOnce(HOUSEHOLDS);
    await act(async () => void (await m.vm.actions.save()));
    expect(pond.updateVoiceAgent).toHaveBeenCalledWith({ instructions: 'Call Gran every Monday.' });
  });

  it('does not take the answer to a read the visitor began', async () => {
    setCaller({ memberId: 'sam', role: 'guest' });
    const m = await mount();
    let answer!: (agent: VoiceAgent) => void;
    pond.voiceAgent.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    let reading!: Promise<void>;
    act(() => void (reading = m.vm.actions.refresh()));

    pond.voiceAgent.mockResolvedValue(HOUSEHOLDS);
    await becomeMember();
    await act(async () => {
      answer(AGENT);
      await reading;
    });
    expect(m.vm.agent?.instructions).toBe('Call Gran every Sunday.');
    expect(m.vm.loading).toBe(false);
  });
});

it('keeps a member’s edit when the Pond first says who they are', async () => {
  const m = await mount();
  act(() => m.vm.actions.setInstructions('Be brief.'));
  await act(async () => setCaller({ memberId: 'liz', role: 'member' }));
  expect(m.vm.draft?.instructions).toBe('Be brief.');
});

describe('before the Pond has said who the phone is', () => {
  it('reads nothing and takes no edit, so a member never saves the shipped words back', async () => {
    let answer!: (self: DeviceSelf) => void;
    pond.deviceSelf.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const m = await mount();
    act(() => m.vm.actions.setInstructions('Answer out loud, please.'));
    expect(m.vm.draft).toBeNull();
    expect(m.vm.loading).toBe(true);
    expect(pond.voiceAgent).not.toHaveBeenCalled();

    pond.voiceAgent.mockResolvedValue({ ...AGENT, edited: true, instructions: 'Call Gran every Sunday.' });
    await act(async () => answer({ ...OLDER_POND, profile: { id: 'liz', display_name: 'Liz' }, role: 'member' }));
    expect(m.vm.draft?.instructions).toBe('Call Gran every Sunday.');
    expect(m.vm.changed).toBe(false);
  });

  it('says that it could not read it when the Pond could not be asked, and reads it on the next try', async () => {
    jest.spyOn(console, 'warn').mockImplementationOnce(() => {});
    pond.deviceSelf.mockRejectedValueOnce(new ApiError('x → 503', 503, null));
    const m = await mount();
    expect(m.vm.failed).toBe(true);
    expect(pond.voiceAgent).not.toHaveBeenCalled();
    await act(async () => m.vm.actions.refresh());
    expect(m.vm.failed).toBe(false);
    expect(m.vm.draft?.instructions).toBe('Answer out loud.');
  });

  it.each([
    ['names no role', () => Promise.resolve(OLDER_POND)],
    ['has no such route', () => Promise.reject(new ApiError('x → 404', 404, null))],
  ])('opens the form on an older Pond that %s', async (_what, says) => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    pond.deviceSelf.mockImplementation(says);
    const m = await mount();
    act(() => m.vm.actions.setInstructions('Be brief.'));
    expect(m.vm.changed).toBe(true);
  });

  it('does not ask on the sample Pond', async () => {
    server.real = false;
    const m = await mount();
    expect(m.vm.draft).not.toBeNull();
    expect(pond.deviceSelf).not.toHaveBeenCalled();
  });
});

it('puts each refusal under the field its path names', async () => {
  pond.updateVoiceAgent.mockRejectedValueOnce(
    new ApiError('x → 422', 422, null, null, {
      errors: [
        { path: 'examples[0].answer', message: 'is empty' },
        { path: 'colour', message: 'is not a field of the Voice agent' },
      ],
    }),
  );
  const m = await mount();
  act(() => m.vm.actions.setExample(0, { brief: 'Weather?', answer: '' }));
  await act(async () => {
    await m.vm.actions.save();
  });
  expect(m.vm.exampleErrors).toEqual({ '0.answer': 'Answer 1 is empty.' });
  expect(m.vm.fieldErrors.examples).toBeUndefined();
  expect(m.vm.otherErrors).toEqual([{ path: 'colour', message: '`colour` is not a field of the Voice agent.' }]);
  expect(m.vm.draft?.examples[0]).toEqual({ brief: 'Weather?', answer: '' });
});

it('tells a phone linked to nobody why it cannot change the agent', async () => {
  pond.updateVoiceAgent.mockRejectedValueOnce(new ApiError('x → 403', 403, null));
  const m = await mount();
  act(() => m.vm.actions.setMaxTurns(2));
  await act(async () => {
    await m.vm.actions.save();
  });
  expect(m.vm.error).toMatch(/isn't linked to anyone/);
});

it('goes back to the shipped agent', async () => {
  pond.voiceAgent.mockResolvedValue({ ...AGENT, edited: true, instructions: 'Mine.' });
  pond.resetVoiceAgent.mockResolvedValueOnce(AGENT);
  const m = await mount();
  expect(m.vm.draft?.instructions).toBe('Mine.');
  await act(async () => {
    await m.vm.actions.reset();
  });
  expect(m.vm.agent?.edited).toBe(false);
  expect(m.vm.draft?.instructions).toBe('Answer out loud.');
});

it('says when the Pond has no Voice agent, rather than that it failed', async () => {
  pond.voiceAgent.mockRejectedValue(new ApiError('x → 404', 404, null));
  const m = await mount();
  expect(m.vm.missing).toBe(true);
  expect(m.vm.failed).toBe(false);
});

it('asks the agents routes to rebuild its copy', async () => {
  pond.rebuildAgentPrefill.mockResolvedValueOnce(undefined);
  const m = await mount();
  await act(async () => {
    await m.vm.actions.rebuild();
  });
  expect(pond.rebuildAgentPrefill).toHaveBeenCalledWith('voice');
});

it('edits the mock Pond on mock, and its copy shows on the agents mock', async () => {
  server.real = false;
  const m = await mount();
  expect(m.vm.agent?.prefill.agent).toBe('voice');
  act(() => m.vm.actions.setInstructions('Talk like a radio host.'));
  await act(async () => {
    await m.vm.actions.save();
  });
  expect(m.vm.agent?.edited).toBe(true);
  expect(m.vm.agent?.prefill.status).toBe('queued');
  expect(pond.updateVoiceAgent).not.toHaveBeenCalled();
});

it('sends a change of whether it thinks first on its own', async () => {
  pond.updateVoiceAgent.mockResolvedValueOnce({ ...AGENT, edited: true, thinking: 'on' });
  const m = await mount();
  expect(m.vm.draft?.thinking).toBe('auto');
  act(() => m.vm.actions.setThinking('on'));
  expect(m.vm.changed).toBe(true);
  await act(async () => {
    await m.vm.actions.save();
  });
  expect(pond.updateVoiceAgent).toHaveBeenCalledWith({ thinking: 'on' });
  expect(m.vm.draft?.thinking).toBe('on');
  expect(m.vm.changed).toBe(false);
});
