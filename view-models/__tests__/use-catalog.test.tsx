/** What Goose can do, without what opens a page the person holding this phone is not shown. */

import React from 'react';
import { act, create } from 'react-test-renderer';

import { readCatalog } from '@/models/catalog';
import { setCaller } from '../use-caller';
import { useCatalog } from '../use-catalog';

const mockCatalog = readCatalog({
  items: [
    { id: 'watch', title: 'Watch the door', state: 'on', opens: 'cameras', try: 'Who came today?' },
    { id: 'news', title: 'Read the news', state: 'on', opens: 'news' },
    { id: 'plan', title: 'Plan a day', state: 'on', try: 'Plan my Saturday' },
  ],
});
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true, paired: true }) }));
jest.mock('../hub-read', () => ({ useHubRead: () => ({ data: mockCatalog }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('offers a guest nothing about the cameras, and a member all of it', async () => {
  let ids: string[] = [];
  const Probe = () => {
    ids = useCatalog().data.map((item) => item.id);
    return null;
  };
  await act(async () => {
    create(<Probe />);
  });
  expect(ids).toEqual(['watch', 'news', 'plan']);
  await act(async () => setCaller({ memberId: 'sam', role: 'guest' }));
  expect(ids).toEqual(['news', 'plan']);
  await act(async () => setCaller({ memberId: 'liz', role: 'member' }));
  expect(ids).toEqual(['watch', 'news', 'plan']);
});
