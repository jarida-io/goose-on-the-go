// A request says whose conversations the dashboard would show: the reader's own, or, for the main
// member, the member it names.

import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { DeviceLinkRequests } from '@/components/pond/device-link-requests';
import type { WordedLinkRequest } from '@/models/device-link';
import { ThemeProvider } from '@/providers/theme-provider';
// Loads the catalogue, so the words themselves are what is read.
import '@/services/i18n';

// lucide ships ESM that this Jest does not transform; the glyphs are not what is under test.
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const request = (over: Partial<WordedLinkRequest>): WordedLinkRequest => ({
  id: 'r1',
  deviceId: 'dash',
  deviceName: 'Kitchen dashboard',
  profileId: 'baraka',
  createdAt: null,
  expiresAt: null,
  mine: false,
  memberName: 'Baraka',
  ...over,
});

async function said(over: Partial<WordedLinkRequest>): Promise<string[]> {
  const idle = async () => undefined;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <ThemeProvider>
        <DeviceLinkRequests links={{ requests: [request(over)], busy: null, error: null, refresh: idle, approve: idle, decline: idle }} />
      </ThemeProvider>,
    );
  });
  const lines = tree.root.findAllByType(Text).map((node) => String(node.props.children));
  await act(async () => tree.unmount());
  return lines;
}

const JUST_NOW = () => new Date().toISOString();

it("words the reader's own as theirs", async () => {
  const own = { mine: true, memberName: null };
  expect(await said(own)).toEqual(
    expect.arrayContaining(['Asking to be yours', 'Approve only if this is your dashboard: it will show your conversations.']),
  );
  expect((await said({ ...own, createdAt: JUST_NOW() })).join('\n')).toMatch(/Asked .+\. Approve only if this is your dashboard\./);
});

it('names the member when it is somebody else', async () => {
  const hint = "Approve only if this is Baraka's dashboard: it will show their conversations.";
  expect(await said({})).toEqual(expect.arrayContaining(["Asking to be Baraka's", hint]));
  const asked = (await said({ createdAt: JUST_NOW() })).join('\n');
  expect(asked).toMatch(/Asked /);
  expect(asked).toContain(hint);
  expect(asked).not.toMatch(/\byours?\b/);
});

it("does not call it the reader's when the name is not known", async () => {
  expect(await said({ memberName: null })).toContain("Asking to be a household member's");
});
