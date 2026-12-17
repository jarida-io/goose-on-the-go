import { pondWifiJoinErrorKey, pondWifiRows, type PondWifiNetwork } from '@/models/pond-wifi';

const net = (ssid: string, signal: number, extra: Partial<PondWifiNetwork> = {}): PondWifiNetwork => ({
  ssid,
  signal,
  security: 'wpa2',
  known: false,
  ...extra,
});

describe('pondWifiRows', () => {
  it('reads the fields the Pond sends, not ones it never did', () => {
    const [row] = pondWifiRows([net('GojoSatoru', 47, { known: true })], 'GojoSatoru');
    expect(row).toEqual({
      ssid: 'GojoSatoru',
      security: 'wpa2',
      signal: 47,
      active: true,
      saved: true,
      needsPassword: false,
      joinable: true,
    });
  });

  it('keeps one row per network, at its strongest access point', () => {
    const rows = pondWifiRows([net('Mesh', 30, { known: true }), net('Mesh', 80), net('Mesh', 50)], null);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ signal: 80, saved: true });
  });

  it('puts the current network first, then saved ones, then by signal', () => {
    const rows = pondWifiRows(
      [net('Neighbour', 90), net('Office', 40, { known: true }), net('Home', 20), net('Cafe', 60, { security: 'open' })],
      'Home',
    );
    expect(rows.map((r) => r.ssid)).toEqual(['Home', 'Office', 'Neighbour', 'Cafe']);
  });

  it('asks for a password only for a secured network the Pond has not saved', () => {
    const rows = pondWifiRows([net('Open', 50, { security: 'open' }), net('Locked', 50), net('Saved', 50, { known: true })], null);
    const needs = Object.fromEntries(rows.map((r) => [r.ssid, r.needsPassword]));
    expect(needs).toEqual({ Open: false, Locked: true, Saved: false });
  });

  it('marks networks the Pond refuses to join', () => {
    const rows = pondWifiRows([net('Corp', 70, { security: 'enterprise' }), net('Old', 60, { security: 'wep' })], null);
    expect(rows.every((r) => !r.joinable)).toBe(true);
  });

  it('drops hidden networks, which have no name to show', () => {
    expect(pondWifiRows([net('', 99)], null)).toEqual([]);
  });
});

describe('pondWifiJoinErrorKey', () => {
  it('names the Pond refusal, and falls back for anything else', () => {
    expect(pondWifiJoinErrorKey('wrong_password')).toBe('pondWifi.errors.wrong_password');
    expect(pondWifiJoinErrorKey('timeout')).toBe('pondWifi.errors.timeout');
    expect(pondWifiJoinErrorKey('something_new')).toBe('pondWifi.errors.joinFailed');
    expect(pondWifiJoinErrorKey(null)).toBe('pondWifi.errors.joinFailed');
  });
});
