/**
 * The Pond's Wi-Fi networks as `GET /api/v1/connections/wifi/networks` sends them
 * (`pond-core` `WifiNetwork`), and the rows the Pond Wi-Fi screen shows.
 */

/** `pond-core` `WifiSecurity`, snake_case on the wire. */
export type PondWifiSecurity = 'open' | 'wep' | 'wpa' | 'wpa2' | 'wpa3' | 'enterprise';

/** One access point the Pond can see. The Pond lists every access point, so one SSID can repeat. */
export interface PondWifiNetwork {
  ssid: string;
  security: PondWifiSecurity;
  /** 0 to 100. */
  signal: number;
  /** The Pond already holds credentials for it. */
  known: boolean;
}

/** One network on the screen. */
export interface PondWifiRow {
  ssid: string;
  security: PondWifiSecurity;
  signal: number;
  /** The Pond is on it now. */
  active: boolean;
  /** Saved on the Pond, so it can be joined without a password, and forgotten. */
  saved: boolean;
  /** Joining needs a password the Pond does not have yet. */
  needsPassword: boolean;
  /** The Pond refuses to join it (WEP, enterprise). */
  joinable: boolean;
}

const UNJOINABLE: readonly PondWifiSecurity[] = ['wep', 'enterprise'];

/**
 * One row per SSID, at its strongest access point: the network the Pond is on first, then saved
 * ones, then by signal.
 */
export function pondWifiRows(networks: readonly PondWifiNetwork[], activeSsid: string | null): PondWifiRow[] {
  const strongest = new Map<string, PondWifiNetwork>();
  for (const net of networks) {
    if (!net.ssid) continue;
    const seen = strongest.get(net.ssid);
    const best = !seen || net.signal > seen.signal ? net : seen;
    strongest.set(net.ssid, { ...best, known: net.known || (seen?.known ?? false) });
  }
  return [...strongest.values()]
    .map((net) => {
      const active = net.ssid === activeSsid;
      const saved = net.known || active;
      return {
        ssid: net.ssid,
        security: net.security,
        signal: net.signal,
        active,
        saved,
        needsPassword: net.security !== 'open' && !saved,
        joinable: !UNJOINABLE.includes(net.security),
      };
    })
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        Number(b.saved) - Number(a.saved) ||
        b.signal - a.signal ||
        a.ssid.localeCompare(b.ssid),
    );
}

/** The Pond's join refusals a person can act on (`WifiJoinError::code`). */
const JOIN_REFUSALS = ['wrong_password', 'not_found', 'no_address', 'timeout', 'busy', 'unsupported_security'] as const;
type JoinRefusal = (typeof JOIN_REFUSALS)[number];

/** The `pondWifi.errors.*` key for a refused join, from the Pond's code. */
export function pondWifiJoinErrorKey(
  code: string | null | undefined,
): `pondWifi.errors.${JoinRefusal}` | 'pondWifi.errors.joinFailed' {
  const known = JOIN_REFUSALS.find((refusal) => refusal === code);
  return known ? `pondWifi.errors.${known}` : 'pondWifi.errors.joinFailed';
}
