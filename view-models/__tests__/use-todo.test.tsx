/** One to-do by id: found, gone from the Pond, or simply not read yet, which is not the same as gone. */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { useTodo } from '@/view-models/use-todos';

const mockTodos = jest.fn();
const mockSource = { todos: mockTodos };
jest.mock('../hub-source', () => ({ useHubSource: () => mockSource }));
jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ hydrated: true }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function read(id: string | null) {
  let latest!: ReturnType<typeof useTodo>;
  const Probe = () => {
    latest = useTodo(id);
    return null;
  };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<Probe />);
  });
  await act(async () => tree.unmount());
  return latest;
}

it('answers with the to-do the Pond has', async () => {
  mockTodos.mockResolvedValue([{ id: 't1' }, { id: 't2' }]);
  expect(await read('t2')).toEqual({ todo: { id: 't2' }, missing: false });
});

it('says a to-do is missing only once the Pond has answered without it', async () => {
  mockTodos.mockResolvedValue([{ id: 't1' }]);
  expect(await read('t9')).toEqual({ todo: null, missing: true });
  mockTodos.mockRejectedValue(new Error('offline'));
  expect(await read('t9')).toEqual({ todo: null, missing: false });
  expect(await read(null)).toEqual({ todo: null, missing: false });
});
