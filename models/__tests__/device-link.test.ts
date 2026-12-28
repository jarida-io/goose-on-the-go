import { readDeviceLinks, wordLinkRequests } from '../device-link';

describe('readDeviceLinks', () => {
  it('reads the requests the pond lists', () => {
    const read = readDeviceLinks({
      requests: [
        {
          id: 'r1',
          device_id: 'pond-desktop-c6fb8577',
          device_name: 'Pond dashboard',
          profile_id: 'emmanuel',
          created_at: '2026-12-17T01:00:00Z',
          expires_at: '2026-12-17T01:10:00Z',
        },
      ],
    });
    expect(read).toHaveLength(1);
    expect(read[0]).toMatchObject({ id: 'r1', deviceName: 'Pond dashboard', profileId: 'emmanuel' });
  });

  it('drops a row with no id and reads a malformed answer as none', () => {
    expect(readDeviceLinks({ requests: [{ device_name: 'x' }] })).toEqual([]);
    expect(readDeviceLinks(null)).toEqual([]);
    expect(readDeviceLinks({ requests: 'nope' })).toEqual([]);
  });
});

describe('wordLinkRequests', () => {
  const open = readDeviceLinks({ requests: [{ id: 'r1', profile_id: 'akinyi' }, { id: 'r2', profile_id: 'baraka' }, { id: 'r3' }] });
  const names = { akinyi: 'Akinyi', baraka: 'Baraka' };

  it("tells this phone's own member from another", () => {
    expect(wordLinkRequests(open, 'akinyi', names)).toMatchObject([
      { id: 'r1', mine: true, memberName: null },
      { id: 'r2', mine: false, memberName: 'Baraka' },
      { id: 'r3', mine: false, memberName: null },
    ]);
  });

  it("calls none this phone's own while its member is unknown, not even one that names nobody", () => {
    expect(wordLinkRequests(open, null, names).map((r) => [r.mine, r.memberName])).toEqual([
      [false, 'Akinyi'],
      [false, 'Baraka'],
      [false, null],
    ]);
  });
});
