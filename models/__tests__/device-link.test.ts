import { readDeviceLinks } from '../device-link';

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
