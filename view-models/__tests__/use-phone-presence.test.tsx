/** The "Let the Pond know when I'm home" switch follows who the Pond says this phone is. */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ApiError, api } from '@/services/api-client';
import i18n from '@/services/i18n';
import { showSnackbar } from '@/services/snackbar';
import type { DeviceSelf } from '@/services/types';
import { setCaller } from '@/view-models/use-caller';
import { usePhonePresence, type UsePhonePresence } from '@/view-models/use-phone-presence';

jest.mock('expo-device', () => ({ deviceName: 'Pixel' }));
jest.mock('@/services/snackbar', () => ({ showSnackbar: jest.fn() }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({}) }));
jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: { phonePresence: jest.fn(), linkPhonePresence: jest.fn(), deviceSelf: jest.fn() },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pond = jest.mocked(api);
const refusal = (status: number, code: string) => new ApiError('refused', status, null, code);
const GUEST = { memberId: 'ada', role: 'guest' } as const;
const MEMBER = { memberId: 'ada', role: 'member' } as const;

let vm: UsePhonePresence;
let tree: ReactTestRenderer;
function Probe() {
  const read = usePhonePresence();
  React.useEffect(() => {
    vm = read;
  });
  return null;
}

async function open() {
  await act(async () => {
    tree = create(<Probe />);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  pond.phonePresence.mockResolvedValue({ linked: true, home: true });
  pond.deviceSelf.mockResolvedValue({ profile: { id: 'ada' }, role: 'guest' } as DeviceSelf);
});
afterEach(() => {
  act(() => {
    tree.unmount();
    setCaller(undefined);
  });
  jest.restoreAllMocks();
});

it('asks nothing for a visitor, and reads again when the role changes', async () => {
  setCaller(GUEST);
  await open();
  expect(pond.phonePresence).not.toHaveBeenCalled();

  await act(async () => setCaller(MEMBER));
  expect(pond.phonePresence).toHaveBeenCalledTimes(1);
  expect(vm.status?.linked).toBe(true);

  await act(async () => setCaller(GUEST));
  expect(vm.status).toBeNull();
  await act(async () => setCaller(MEMBER));
  expect(pond.phonePresence).toHaveBeenCalledTimes(2);
});

it.each([
  [403, 'presence_members_only'],
  [409, 'device_has_no_member'],
])('reads who this phone is when the Pond refuses it with %i %s', async (status, code) => {
  pond.phonePresence.mockRejectedValue(refusal(status, code));
  await open();
  expect(pond.deviceSelf).toHaveBeenCalledTimes(1);
  expect(pond.phonePresence).toHaveBeenCalledTimes(1);
});

it.each([
  [403, 'presence_members_only', 'phonePresence.errors.presence_members_only', 1],
  [409, 'phone_linked_to_another', 'phonePresence.errors.phone_linked_to_another', 0],
  [503, 'role_unavailable', 'phonePresence.errors.role_unavailable', 0],
] as const)('says what to do when turning it on is refused with %i %s', async (status, code, key, rereads) => {
  setCaller(MEMBER);
  await open();
  pond.linkPhonePresence.mockRejectedValue(refusal(status, code));
  await act(async () => vm.setEnabled(true));
  expect(showSnackbar).toHaveBeenCalledWith({ message: i18n.t(key, { name: 'Pixel' }), tone: 'danger' });
  expect(pond.deviceSelf).toHaveBeenCalledTimes(rereads);
});
