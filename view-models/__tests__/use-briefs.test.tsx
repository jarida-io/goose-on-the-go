/** The morning news on a visitor's phone: only what is their own is read, so nothing is refused. */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { api } from '@/services/api-client';
import type { Schedule, ScheduleRun } from '@/services/types';
import { useBriefs, type UseBriefs } from '@/view-models/use-briefs';
import { setCaller } from '@/view-models/use-caller';

jest.mock('@/services/api-client', () => ({
  ...jest.requireActual('@/services/api-client'),
  api: { listSchedules: jest.fn(), listScheduleRuns: jest.fn() },
}));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, isScreenReal: () => true }) }));
jest.mock('../use-live', () => ({
  useLive: (read: () => Promise<unknown>) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => void read(), []);
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pond = jest.mocked(api);
const asked = (id: string, prompt: string, made_by: string | null): Schedule => ({
  id,
  label: id,
  cron: '0 0 7 * * *',
  fire_at: null,
  timezone: 'UTC',
  kind: { type: 'agent_prompt', prompt },
  paused: false,
  currently_running: false,
  last_run: null,
  next_run: null,
  created_at: '2026-10-01T00:00:00Z',
  made_by,
});
const RUN: ScheduleRun = {
  id: 'run',
  schedule_id: 'news',
  status: 'completed',
  result: 'Rain by noon.',
  error: null,
  started_at: '2026-10-19T04:00:00Z',
  finished_at: '2026-10-19T04:00:09Z',
  duration_ms: 9000,
};

let vm: UseBriefs;
let tree: ReactTestRenderer;
function Probe() {
  const read = useBriefs();
  React.useEffect(() => {
    vm = read;
  });
  return null;
}

beforeEach(() => {
  jest.clearAllMocks();
  pond.listScheduleRuns.mockResolvedValue([RUN]);
});
afterEach(() =>
  act(() => {
    tree.unmount();
    setCaller(undefined);
  }),
);

it('reads a guest’s own and none the Pond keeps back, then all of them once they live here', async () => {
  setCaller({ memberId: 'sam', role: 'guest' });
  pond.listSchedules.mockResolvedValue([asked('news', '', null), asked('mine', 'Read me the tides', 'sam')]);
  await act(async () => {
    tree = create(<Probe />);
  });
  expect(pond.listScheduleRuns.mock.calls.map(([id]) => id)).toEqual(['mine']);
  expect(vm.data.asking).toBe(1);

  pond.listScheduleRuns.mockClear();
  pond.listSchedules.mockResolvedValue([asked('news', 'Read me the news', 'liz'), asked('mine', 'Read me the tides', 'sam')]);
  await act(async () => setCaller({ memberId: 'sam', role: 'member' }));
  expect(pond.listScheduleRuns.mock.calls.map(([id]) => id)).toEqual(['news', 'mine']);
});
