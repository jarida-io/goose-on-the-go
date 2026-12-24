/**
 * The name a new chat greets: the member the phone belongs to, and never the settings' name on a
 * phone that could be anybody's.
 */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import type { Caller } from '@/models/caller';
import { api } from '@/services/api-client';
import { setCaller } from '../use-caller';
import { useGreetingName } from '../use-greeting';

jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: { deviceSelf: jest.fn(), userName: jest.fn() },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pond = jest.mocked(api);
let name: string | null = null;
let tree: ReactTestRenderer;
function Probe() {
  const greeted = useGreetingName();
  React.useEffect(() => {
    name = greeted;
  });
  return null;
}
async function greeted(caller: Caller | undefined): Promise<string | null> {
  await act(async () => {
    setCaller(caller);
    tree = create(<Probe />);
  });
  return name;
}

beforeEach(() => {
  pond.deviceSelf.mockReset().mockResolvedValue({ device_id: 'phone', profile: null });
  pond.userName.mockReset().mockResolvedValue('jerry');
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    setCaller(undefined);
  });
  jest.restoreAllMocks();
});

it('greets the member the phone belongs to, a guest included', async () => {
  pond.deviceSelf.mockResolvedValue({ device_id: 'phone', profile: { id: 'sam', display_name: 'Sam Kariuki' }, role: 'guest' });
  expect(await greeted({ memberId: 'sam', role: 'guest' })).toBe('Sam');
});

it('does not greet a phone linked to nobody in a home of several by the owner’s name', async () => {
  expect(await greeted({ memberId: null, role: null })).toBeNull();
  expect(pond.userName).not.toHaveBeenCalled();
});

it('greets the one person of a home of one by the name in the settings', async () => {
  expect(await greeted({ memberId: null, role: 'owner' })).toBe('jerry');
});

it('greets nobody by name until the Pond has said whose the phone is, then does', async () => {
  pond.deviceSelf.mockRejectedValue(new Error('offline'));
  expect(await greeted(undefined)).toBeNull();
  await act(async () => setCaller({ memberId: null, role: 'owner' }));
  expect(name).toBe('jerry');
});

it('stops greeting the member a phone was unlinked from', async () => {
  pond.deviceSelf.mockResolvedValue({ device_id: 'phone', profile: { id: 'liz', display_name: 'Liz' }, role: 'member' });
  expect(await greeted({ memberId: 'liz', role: 'member' })).toBe('Liz');
  pond.deviceSelf.mockResolvedValue({ device_id: 'phone', profile: null, role: null });
  await act(async () => setCaller({ memberId: null, role: null }));
  expect(name).toBeNull();
});
