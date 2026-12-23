/** Export's snackbar: Try again where it could work, and not where the Pond would refuse the same person again. */

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import '@/services/i18n';
import { ApiError, api } from '@/services/api-client';
import { currentSnackbar, resetSnackbar } from '@/services/snackbar';
import { useLogExport, type UseLogExport } from '../use-log-export';

jest.mock('@/providers/server-provider', () => ({ useServer: () => ({ isScreenReal: () => true }) }));
jest.mock('@/services/log-export', () => ({ SharingUnavailableError: class extends Error {}, shareLogsCsv: jest.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = jest.spyOn(api, 'exportLogsCsv');
let vm: UseLogExport;
let tree: ReactTestRenderer;
function Probe() {
  const latest = useLogExport();
  React.useEffect(() => {
    vm = latest;
  });
  return null;
}

beforeEach(() => {
  resetSnackbar();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => act(() => tree.unmount()));

async function refusedWith(error: ApiError) {
  read.mockRejectedValue(error);
  await act(async () => {
    tree = create(<Probe />);
  });
  await act(async () => vm.actions.exportLogs());
  return currentSnackbar();
}

it('offers Try again when the Pond failed', async () => {
  expect((await refusedWith(new ApiError('x', 500, null)))?.action).toBeDefined();
});

it('offers none when the log is the owner’s to read', async () => {
  const said = await refusedWith(new ApiError('x', 403, null, 'x', { who_can_grant: 'owner', owners: ['Jerry'] }));
  expect(said?.message).toContain('Jerry');
  expect(said?.action).toBeUndefined();
});
