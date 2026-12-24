/** A picture that did not load is asked for again only where the screen stays up. */
import React from 'react';
import { act, create } from 'react-test-renderer';

import { loadPondImage } from '@/services/pond-images';

import { usePondImage, type PondImage } from '../use-pond-image';

jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));
jest.mock('@/services/pond-images', () => ({ loadPondImage: jest.fn(), peekPondImage: () => null }));

const load = jest.mocked(loadPondImage);

const drawn = jest.fn<void, [PondImage]>();
function Probe({ again }: { again: boolean }) {
  drawn(usePondImage('/picture', '', again));
  return null;
}

async function mount(again: boolean) {
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<Probe again={again} />);
  });
  return tree;
}

const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  jest.useFakeTimers();
  load.mockReset();
  drawn.mockReset();
});
afterEach(() => jest.useRealTimers());

it('asks again, waiting twice as long each time, until it loads', async () => {
  load.mockRejectedValueOnce(new Error('busy')).mockRejectedValueOnce(new Error('busy')).mockResolvedValue('data:x');
  await mount(true);
  expect(drawn).toHaveBeenLastCalledWith({ uri: null, failed: true });
  await pass(30_000);
  expect(load).toHaveBeenCalledTimes(2);
  await pass(59_000);
  expect(load).toHaveBeenCalledTimes(2);
  await pass(1_000);
  expect(drawn).toHaveBeenLastCalledWith({ uri: 'data:x', failed: false });
});

it('stops asking once the screen is gone', async () => {
  load.mockRejectedValue(new Error('busy'));
  const tree = await mount(true);
  act(() => tree.unmount());
  await pass(60 * 60_000);
  expect(load).toHaveBeenCalledTimes(1);
});

it('asks once in a list, which asks again when the row comes back', async () => {
  load.mockRejectedValue(new Error('busy'));
  await mount(false);
  await pass(60 * 60_000);
  expect(load).toHaveBeenCalledTimes(1);
});
