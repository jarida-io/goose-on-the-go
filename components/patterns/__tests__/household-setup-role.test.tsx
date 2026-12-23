/**
 * The screens outside Settings that change the household's setup. A guest, or a phone linked to
 * nobody, reads how things stand and is told once why it is not theirs to change; a member, or
 * anybody until the Pond has said who the phone is, keeps every control.
 */

import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import FacesScreen from '@/app/(stack)/faces';
import WakeWordScreen from '@/app/(stack)/wake-word';
import WeatherScreen from '@/app/(stack)/weather';
import type { Caller } from '@/models/caller';
import { SAMPLE_SETTINGS } from '@/models/pond-settings';
import { ThemeProvider } from '@/providers/theme-provider';
import i18n from '@/services/i18n';
import { setCaller } from '@/view-models/use-caller';

// lucide ships ES modules Jest does not transform; the glyphs are not under test.
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: 'SafeAreaView',
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useFocusEffect: jest.fn() }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, isScreenReal: () => true }) }));
jest.mock('@/view-models/use-content-state', () => ({
  useContentState: ({ hasContent }: { hasContent: boolean }) => (hasContent ? 'ready' : 'empty'),
}));
jest.mock('@/view-models/use-voice-room', () => ({ useVoiceRoom: () => ({ room: null }) }));
const mockSettings = { ...SAMPLE_SETTINGS, voice_wake_word: 'goose', vision_face_recognition_enabled: false };
jest.mock('@/view-models/use-pond-settings', () => ({
  usePondSettings: () => ({ settings: mockSettings, loading: false, failed: false, saving: {}, fieldErrors: {}, actions: {} }),
}));
jest.mock('@/components/patterns/face-sheet', () => ({ FaceSheet: () => null }));
jest.mock('@/view-models/use-faces', () => ({
  useFaces: () => ({
    data: { available: true, people: [{ profile_id: 'liz', name: 'Liz', enrollments: 2, threshold: null }] },
    loading: false,
    failed: false,
    error: null,
    actions: {},
  }),
}));
const mockWeather = jest.fn();
jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: { weather: () => mockWeather() },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REFUSED: [string, Caller, string][] = [
  ['a guest', { memberId: 'sam', role: 'guest' }, i18n.t('caller.membersOnly')],
  ['a phone linked to nobody', { memberId: null, role: null }, i18n.t('caller.notLinked')],
];
const ALLOWED: (Caller | undefined)[] = [{ memberId: 'liz', role: 'member' }, undefined];

let tree: ReactTestRenderer | undefined;

function words(node: ReactTestInstance): string {
  return node.children.map((n) => (typeof n === 'string' ? n : words(n))).join(' ');
}

async function shown(caller: Caller | undefined, screen: React.ReactElement): Promise<string> {
  await act(async () => tree?.unmount());
  await act(async () => {
    setCaller(caller);
    tree = create(<ThemeProvider>{screen}</ThemeProvider>);
  });
  return words(tree!.root);
}

afterEach(async () => {
  await act(async () => {
    tree?.unmount();
    setCaller(undefined);
  });
  tree = undefined;
});

const OFF = { enabled: false };
const ON = { enabled: true, temp: 24, cond: 'Sunny', is_day: true, location_name: 'Nairobi' };

/** Each screen, what everybody reads on it, and what changes the household's setup. */
describe.each([
  ['Wake word', <WakeWordScreen key="wake" />, i18n.t('setup.wake.current', { phrase: 'goose' }), i18n.t('setup.wake.save'), OFF],
  ['Faces', <FacesScreen key="faces" />, i18n.t('faces.recognitionOff'), i18n.t('faces.switchOn'), OFF],
  ['Weather', <WeatherScreen key="weather" />, 'Local weather is off', 'Open My Home', OFF],
])('%s', (_name, screen, readable, change, weather) => {
  beforeEach(() => mockWeather.mockResolvedValue(weather));

  it.each(REFUSED)('is read by %s, told once why it cannot be changed', async (_who, caller, why) => {
    const text = await shown(caller, screen);
    expect(text).toContain(readable);
    expect(text).not.toContain(change);
    expect(text.split(why)).toHaveLength(2);
  });

  it.each(ALLOWED)('is %j’s to change', async (caller) => {
    const text = await shown(caller, screen);
    expect(text).toContain(readable);
    expect(text).toContain(change);
    for (const [, , why] of REFUSED) expect(text).not.toContain(why);
  });
});

it('leaves moving the weather’s place out of a guest’s forecast', async () => {
  mockWeather.mockResolvedValue(ON);
  const guest = await shown(REFUSED[0][1], <WeatherScreen />);
  expect(guest).toContain('Nairobi');
  expect(guest).not.toContain('Weather location');
  expect(await shown(ALLOWED[0], <WeatherScreen />)).toContain('Weather location');
});
