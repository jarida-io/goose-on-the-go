/** The "Tell Goose where this phone is" switch says so when it is on but location is no longer allowed. */

import React, { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, create } from 'react-test-renderer';

import i18n from '@/services/i18n';
import { usePhonePlace, type UsePhonePlace } from '@/view-models/use-phone-place';

const mockEnabled = jest.fn();
const mockAllowed = jest.fn();
jest.mock('@/services/phone-place', () => ({
  phonePlaceEnabled: () => mockEnabled(),
  phonePlaceAllowed: () => mockAllowed(),
  savePhonePlacePreference: jest.fn(),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let shown: UsePhonePlace;
let comeForward: (state: AppStateStatus) => void;
function Probe() {
  const place = usePhonePlace();
  useEffect(() => {
    shown = place;
  });
  return null;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    comeForward = listener as typeof comeForward;
    return { remove: jest.fn() } as never;
  });
});

const open = () => act(async () => void create(<Probe />));

it('says how to allow location while on without it, until the person has allowed it', async () => {
  mockEnabled.mockReturnValue(true);
  mockAllowed.mockResolvedValue(false);
  await open();
  expect(shown.data).toMatchObject({ on: true, error: i18n.t('settings.phonePlace.allow') });
  mockAllowed.mockResolvedValue(true);
  await act(async () => comeForward('active'));
  expect(shown.data.error).toBeNull();
});

it('says nothing about permission while off', async () => {
  mockEnabled.mockReturnValue(false);
  await open();
  expect(shown.data.error).toBeNull();
  expect(mockAllowed).not.toHaveBeenCalled();
});
