// What a schedule or automation offers depends on who holds the phone: its maker and the owner may
// change it, any member may run it, and a guest may only look. Until the Pond says who that is,
// everything stays.

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import i18n from '@/services/i18n';
import SchedulesTab from '@/app/(tabs)/schedules';
import ScheduleDetailScreen from '@/app/(stack)/schedule-detail';
import VisionAutomationsScreen from '@/app/(stack)/vision-automations';
import { AutomationCard } from '@/components/patterns/automation-card';
import { AutomationFormSheet } from '@/components/patterns/automation-form-sheet';
import { ScheduleCard } from '@/components/patterns/schedule-card';
import { InkText } from '@/components/ui/ink';
import type { Caller } from '@/models/caller';
import { ThemeProvider } from '@/providers/theme-provider';
import type { Rule, Schedule, TaskKind } from '@/services/types';
import { setCaller } from '@/view-models/use-caller';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'briefing' }),
  useFocusEffect: () => {},
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual<typeof import('react-native')>('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
// Icons load the whole set, which is not compiled for tests.
jest.mock('@/components/ui/g-icon', () => ({ GIcon: () => null }));
jest.mock('@/services/haptics', () => ({ toggle: jest.fn(), selectionTick: jest.fn(), confirm: jest.fn(), reject: jest.fn() }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: false, isScreenReal: () => true }) }));
jest.mock('@/providers/confirm-provider', () => ({ useConfirm: () => jest.fn() }));
jest.mock('@/providers/chrome-provider', () => ({ useBottomBarInset: () => 0, useChromeScroll: () => ({}) }));
jest.mock('@/components/patterns/chrome-puck', () => ({
  PUCK_SIZE: 56,
  ChromePuck: ({ label }: { label: string }) => jest.requireActual<typeof import('react')>('react').createElement('Puck', null, label),
}));
jest.mock('@/components/patterns/schedule-form-sheet', () => ({ ScheduleFormSheet: () => null }));
jest.mock('@/components/patterns/visual-automation-sheet', () => ({ VisualAutomationSheet: () => null }));
jest.mock('@/components/patterns/schedule-run-row', () => ({ RunRow: () => null }));
jest.mock('@/view-models/use-devices', () => ({
  supports: () => true,
  useDevices: () => ({ data: { devices: [{ id: 'lamp', name: 'Porch lamp' }] } }),
}));

const mockBriefing: Schedule = {
  id: 'briefing',
  label: 'Morning briefing',
  cron: '0 0 7 * * *',
  fire_at: null,
  timezone: 'Africa/Nairobi',
  kind: { type: 'agent_prompt', prompt: 'Brief me' },
  paused: false,
  currently_running: false,
  last_run: null,
  next_run: null,
  created_at: '2026-10-01T00:00:00Z',
  made_by: 'grace',
};

const mockPorch: Rule = {
  id: 'porch',
  name: 'Porch light at dusk',
  paused: false,
  currently_running: false,
  created_at: '2026-10-01T00:00:00Z',
  last_fired: null,
  cooldown_secs: 60,
  source: { kind: 'sensor', signal: 'lux' },
  condition: { op: 'lt', value: 10, after: '18:00' },
  actions: [{ type: 'device_power', device_id: 'lamp', on: true }],
  made_by: 'grace',
};

let mockShown: Schedule = mockBriefing;
let mockWithheld = false;
jest.mock('@/view-models/use-schedule-detail', () => ({
  useScheduleDetail: () => ({
    schedule: mockShown,
    withheld: mockWithheld,
    loading: false,
    missing: false,
    error: null,
    failed: false,
    notice: null,
    runs: { data: { runs: [] }, loading: false, error: null, failed: false, actions: { refresh: jest.fn() } },
    actions: { refresh: jest.fn(), refreshRuns: jest.fn() },
  }),
}));
jest.mock('@/view-models/use-vision-automations', () => ({
  useVisionAutomations: () => ({
    data: { rules: [], starters: [{ id: 'package', title: 'A package arrives', detail: '' }], peopleBlock: null, nameOf: () => null },
    loading: false,
    error: null,
    failed: false,
    adding: new Set(),
    actions: { refresh: jest.fn() },
  }),
}));

const OWNER: Caller = { memberId: 'jerry', role: 'owner' };
const MEMBER: Caller = { memberId: 'liz', role: 'member' };
const MAKER: Caller = { memberId: 'grace', role: 'member' };
const GUEST: Caller = { memberId: 'sam', role: 'guest' };
const UNLINKED: Caller = { memberId: null, role: null };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer | undefined;
afterEach(() => {
  act(() => {
    tree?.unmount();
    setCaller(undefined);
  });
  tree = undefined;
  mockShown = mockBriefing;
  mockWithheld = false;
});

async function shown(caller: Caller | undefined, element: React.ReactElement): Promise<string> {
  await act(async () => {
    setCaller(caller);
    tree = create(<ThemeProvider>{element}</ThemeProvider>);
  });
  return tree!.root
    .findAll((n) => typeof n.props.children === 'string')
    .map((n) => n.props.children as string)
    .join(' ');
}

const switches = () => tree!.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'switch').length;

const scheduleCard = (
  <ScheduleCard schedule={mockBriefing} canRun phoneZone="Africa/Nairobi" onOpen={jest.fn()} onSetPaused={jest.fn()} onRunNow={jest.fn()} />
);
const automationCard = <AutomationCard rule={mockPorch} onOpen={jest.fn()} onSetPaused={jest.fn()} />;
const automationSheet = (
  <AutomationFormSheet open onClose={jest.fn()} rule={mockPorch} madeBy="Made by Grace" onSubmit={jest.fn()} onDelete={jest.fn()} />
);

describe("a schedule's card", () => {
  it.each([['the owner', OWNER], ['its maker', MAKER], ['somebody not known yet', undefined]])('gives %s the switch', async (_, caller) => {
    expect(await shown(caller, scheduleCard)).toContain('Run now');
    expect(switches()).toBe(1);
  });

  it('shows another member that it is on, and lets them run it', async () => {
    const text = await shown(MEMBER, scheduleCard);
    expect(switches()).toBe(0);
    expect(text).toContain('On');
    expect(text).toContain('Run now');
  });

  it.each([['a guest', GUEST], ['a phone linked to nobody', UNLINKED]])('only shows %s that it is on', async (_, caller) => {
    const text = await shown(caller, scheduleCard);
    expect(switches()).toBe(0);
    expect(text).toContain('On');
    expect(text).not.toContain('Run now');
  });
});

describe("a schedule's screen", () => {
  it('leaves another member Run now, and says who may change it', async () => {
    const text = await shown(MEMBER, <ScheduleDetailScreen />);
    expect(switches()).toBe(0);
    expect(text).toContain('Run now');
    expect(text).toContain('Only the person who made this');
    expect(text).not.toContain('Edit');
    expect(text).not.toContain('Delete');
  });

  it('gives the owner everything', async () => {
    const text = await shown(OWNER, <ScheduleDetailScreen />);
    expect(switches()).toBe(1);
    expect(text).toContain('Edit');
    expect(text).toContain('Delete');
  });
});

describe('a schedule set by a voice the Pond did not recognise', () => {
  const setBy = i18n.t('schedule.card.byUnknown');
  const note = i18n.t('schedule.detail.byUnknownNote');
  const cardOf = (schedule: Schedule) => (
    <ScheduleCard schedule={schedule} canRun phoneZone="Africa/Nairobi" onOpen={jest.fn()} onSetPaused={jest.fn()} onRunNow={jest.fn()} />
  );

  it('says so on its card, and leaves a member the switch', async () => {
    expect(await shown(MEMBER, cardOf({ ...mockBriefing, made_by: null, by_unknown: true }))).toContain('Set by someone Goose did not recognise');
    expect(switches()).toBe(1);
  });

  it('says on its screen what it can use, and lets a member edit it to take it over', async () => {
    mockShown = { ...mockBriefing, made_by: null, by_unknown: true };
    const text = await shown(MEMBER, <ScheduleDetailScreen />);
    expect(text).toContain('Set by someone Goose did not recognise');
    expect(text).toContain("It can only use what guests can. Edit and save it, changed or not, to make it the home's own.");
    expect(text).toContain('Edit');
  });

  it.each([['a Pond that does not mark it', undefined], ['one the home set', false]])('draws nothing for %s', async (_, by_unknown) => {
    const schedule: Schedule = { ...mockBriefing, made_by: null, by_unknown };
    expect(await shown(MEMBER, cardOf(schedule))).not.toContain(setBy);
    await act(async () => tree!.unmount());
    mockShown = schedule;
    const text = await shown(MEMBER, <ScheduleDetailScreen />);
    expect(text).not.toContain(setBy);
    expect(text).not.toContain(note);
  });
});

describe('an automation', () => {
  it('has a switch for its maker and none for another member', async () => {
    await shown(MAKER, automationCard);
    expect(switches()).toBe(1);
    act(() => setCaller(MEMBER));
    expect(switches()).toBe(0);
  });

  it('opens for another member to read: what it does, who made it, and no Save or Delete', async () => {
    const text = await shown(MEMBER, automationSheet);
    expect(text).toContain('Made by Grace');
    expect(text).toContain('When lux < 10');
    expect(text).toContain('after 18:00');
    expect(text).toContain('Porch lamp on');
    expect(text).toContain('Only the person who made this');
    expect(text).not.toContain('Save');
    expect(text).not.toContain('Delete');
  });

  it('opens as a form for its maker', async () => {
    const text = await shown(MAKER, automationSheet);
    expect(text).toContain('Save');
    expect(text).toContain('Delete');
  });
});

describe('adding one', () => {
  it('has no plus button for a guest, and says why once', async () => {
    const text = await shown(GUEST, <SchedulesTab />);
    expect(tree!.root.findAll((n) => (n.type as unknown) === 'Puck')).toHaveLength(0);
    expect(text).toContain('Only people who live here can change this');
  });

  it('has one for a member', async () => {
    const text = await shown(MEMBER, <SchedulesTab />);
    expect(tree!.root.findAll((n) => (n.type as unknown) === 'Puck')).toHaveLength(1);
    expect(text).not.toContain('Only people who live here');
  });

  it('offers a phone linked to nobody no camera automation or starter', async () => {
    const text = await shown(UNLINKED, <VisionAutomationsScreen />);
    expect(text).toContain("This phone isn't linked to anyone");
    expect(text).not.toContain('New vision automation');
    expect(text).not.toContain('A package arrives');
  });

  it('offers a member both', async () => {
    const text = await shown(MEMBER, <VisionAutomationsScreen />);
    expect(text).toContain('New vision automation');
    expect(text).toContain('A package arrives');
  });
});

describe('what the Pond keeps back from a visitor', () => {
  const kept = i18n.t('caller.notShown');
  const never = [i18n.t('schedule.card.neverRun'), i18n.t('schedule.card.neverFired'), i18n.t('schedule.detail.never')];

  it.each([['a guest', GUEST], ['a phone linked to nobody', UNLINKED]])('never tells %s that a schedule or automation has not run', async (_, caller) => {
    const card = await shown(caller, scheduleCard);
    await act(async () => tree!.unmount());
    const rule = await shown(caller, automationCard);
    for (const words of never) expect(`${card} ${rule}`).not.toContain(words);
  });

  it('still tells a member so', async () => {
    expect(await shown(MEMBER, scheduleCard)).toContain(i18n.t('schedule.card.neverRun'));
    await act(async () => tree!.unmount());
    expect(await shown(MEMBER, automationCard)).toContain(i18n.t('schedule.card.neverFired'));
  });

  it.each([
    ['a prompt', { type: 'agent_prompt', prompt: '' }],
    ['a routine that only speaks', { type: 'routine', actions: [{ type: 'notify', title: '', body: '' }] }],
  ] as [string, TaskKind][])('says on its screen that the words, the last run and the runs of %s are not shown', async (_, kind) => {
    mockShown = { ...mockBriefing, kind, made_by: null };
    mockWithheld = true;
    const text = await shown(GUEST, <ScheduleDetailScreen />);
    const lines = tree!.root.findAll((n) => n.type === InkText && n.props.children === kept);
    expect(lines).toHaveLength(3);
    expect(text).toContain('Morning briefing');
    expect(text).not.toContain(i18n.t('schedule.detail.never'));
    expect(text).not.toContain(i18n.t('schedule.runs.none'));
  });

  it('says so of what an automation asks Goose or says, and still names the device it switches', async () => {
    const rule: Rule = { ...mockPorch, made_by: null, actions: [...mockPorch.actions, { type: 'notify', title: '', body: '' }] };
    const text = await shown(GUEST, <AutomationFormSheet open onClose={jest.fn()} rule={rule} onSubmit={jest.fn()} />);
    expect(text).toContain('Porch lamp on');
    expect(text).toContain(kept);
  });

  it('does not save an automation back with those words blank', async () => {
    const onSubmit = jest.fn().mockResolvedValue(null);
    const rule: Rule = { ...mockPorch, actions: [...mockPorch.actions, { type: 'agent_prompt', prompt: '' }] };
    await shown(MAKER, <AutomationFormSheet open onClose={jest.fn()} rule={rule} onSubmit={onSubmit} />);
    const save = tree!.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.children === i18n.t('schedule.form.save'))[0];
    await act(async () => save.props.onPress());
    expect(onSubmit).not.toHaveBeenCalled();
    const said = tree!.root.findAll((n) => n.props.children === i18n.t('schedule.errors.withheld'));
    expect(said.length).toBeGreaterThan(0);
  });

  it('saves an automation whose only notice has words and no title', async () => {
    const onSubmit = jest.fn().mockResolvedValue(null);
    const rule: Rule = { ...mockPorch, actions: [{ type: 'notify', title: '', body: 'Lock the gate' }] };
    await shown(MAKER, <AutomationFormSheet open onClose={jest.fn()} rule={rule} onSubmit={onSubmit} />);
    const save = tree!.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.children === i18n.t('schedule.form.save'))[0];
    await act(async () => save.props.onPress());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ actions: rule.actions }));
  });
});
