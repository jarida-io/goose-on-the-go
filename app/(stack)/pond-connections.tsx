import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  InkBadge,
  InkButton,
  InkCard,
  InkEmptyState,
  InkEyebrow,
  InkInput,
  InkNotice,
  InkSheet,
  InkSpinner,
  InkSwitch,
  InkText,
  useInkTheme,
} from '@/components/ui/ink';

import { SettingsScroll } from '@/components/settings/settings-scroll';
import { GIcon } from '@/components/ui/g-icon';
import { Spacing } from '@/constants/spacing';
import { api } from '@/services/api-client';
import { selectionTick } from '@/services/haptics';
import { showSnackbar } from '@/services/snackbar';

interface WifiNet {
  ssid: string;
  signal: number | null;
  secured: boolean;
  saved: boolean;
  active: boolean;
}

interface BtDevice {
  address: string;
  name: string;
  device_type?: string | null;
  paired: boolean;
  connected: boolean;
}

export default function PondConnectionsScreen() {
  const { t } = useTranslation();
  const theme = useInkTheme();
  const [loading, setLoading] = useState(true);
  const [scanningWifi, setScanningWifi] = useState(false);
  const [scanningBt, setScanningBt] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [wifiSsid, setWifiSsid] = useState<string | null>(null);
  const [wifiState, setWifiState] = useState<string>('unknown');
  const [networks, setNetworks] = useState<WifiNet[]>([]);

  const [btState, setBtState] = useState<string>('unknown');
  const [btPowered, setBtPowered] = useState<boolean>(true);
  const [btDiscoverable, setBtDiscoverable] = useState<boolean>(false);
  const [btDevices, setBtDevices] = useState<BtDevice[]>([]);

  const [joiningNet, setJoiningNet] = useState<WifiNet | null>(null);
  const [passphrase, setPassphrase] = useState('');

  const load = useCallback(
    () =>
      Promise.all([
        api.connections(),
        api.bluetoothDevices().catch(() => ({
          powered: undefined,
          discoverable: undefined,
          devices: [],
        })),
      ])
        .then(([conn, bt]) => {
          setWifiSsid(conn.wifi.ssid);
          setWifiState(conn.wifi.state);
          setBtState(conn.bluetooth.state);
          if (bt.powered !== undefined) setBtPowered(bt.powered);
          if (bt.discoverable !== undefined) setBtDiscoverable(bt.discoverable);
          setBtDevices(bt.devices);
        })
        .catch(() => setError(t('pondConnections.errors.status')))
        .finally(() => setLoading(false)),
    [t],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const reload = async () => {
    setError(null);
    await load();
  };

  const scanWifi = async () => {
    setScanningWifi(true);
    setError(null);
    try {
      const res = await api.wifiNetworks();
      setNetworks(res.networks ?? []);
    } catch {
      setError(t('pondConnections.errors.scanWifi'));
    } finally {
      setScanningWifi(false);
    }
  };

  const joinWifi = async (ssid: string, password?: string) => {
    setBusy(`wifi:${ssid}`);
    setError(null);
    try {
      await api.wifiJoin(ssid, password);
      showSnackbar({ message: t('pondConnections.joined', { ssid }), tone: 'success' });
      setJoiningNet(null);
      setPassphrase('');
      await reload();
    } catch {
      setError(t('pondConnections.errors.join', { ssid }));
    } finally {
      setBusy(null);
    }
  };

  const forgetWifi = async (ssid: string) => {
    setBusy(`forget-wifi:${ssid}`);
    try {
      await api.wifiForget(ssid);
      showSnackbar({ message: t('pondConnections.forgot', { ssid }), tone: 'success' });
      await scanWifi();
    } catch {
      setError(t('pondConnections.errors.forget', { ssid }));
    } finally {
      setBusy(null);
    }
  };

  const scanBt = async () => {
    setScanningBt(true);
    setError(null);
    try {
      const res = await api.bluetoothScan();
      if (res.powered !== undefined) setBtPowered(res.powered);
      if (res.discoverable !== undefined) setBtDiscoverable(res.discoverable);
      setBtDevices(res.devices ?? []);
    } catch {
      setError(t('pondConnections.errors.scanBluetooth'));
    } finally {
      setScanningBt(false);
    }
  };

  const setBluetoothAdapter = async (patch: { powered?: boolean; discoverable?: boolean; pairable?: boolean }) => {
    setBusy('bt-power');
    setError(null);
    try {
      const res = await api.bluetoothPower(patch);
      setBtPowered(res.powered);
      setBtDiscoverable(res.discoverable);
      if (!res.powered) setBtDevices([]);
      else void api.bluetoothDevices().then((d) => setBtDevices(d.devices ?? [])).catch(() => {});
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('pondConnections.errors.bluetoothSettings'));
    } finally {
      setBusy(null);
    }
  };

  const toggleBt = async (device: BtDevice) => {
    setBusy(`bt:${device.address}`);
    setError(null);
    try {
      if (device.connected) {
        await api.bluetoothDisconnect(device.address);
        showSnackbar({ message: t('pondConnections.deviceDisconnected', { name: device.name }), tone: 'success' });
      } else {
        await api.bluetoothConnect(device.address);
        showSnackbar({ message: t('pondConnections.deviceConnected', { name: device.name }), tone: 'success' });
      }
      const res = await api.bluetoothDevices();
      setBtDevices(res.devices ?? []);
    } catch {
      setError(
        device.connected
          ? t('pondConnections.errors.disconnect', { name: device.name })
          : t('pondConnections.errors.connect', { name: device.name }),
      );
    } finally {
      setBusy(null);
    }
  };

  const forgetBt = async (device: BtDevice) => {
    setBusy(`bt-del:${device.address}`);
    try {
      await api.bluetoothForget(device.address);
      setBtDevices((prev) => prev.filter((d) => d.address !== device.address));
      showSnackbar({ message: t('pondConnections.deviceRemoved', { name: device.name }), tone: 'success' });
    } catch {
      setError(t('pondConnections.errors.remove', { name: device.name }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <SettingsScroll refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}>
        <View style={styles.page}>
          {error ? <InkNotice tone="danger">{error}</InkNotice> : null}

          <InkCard contentStyle={styles.card}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitle}>
                <GIcon name="wifi" size={16} color={theme.color.accentLine} />
                <InkEyebrow>{t('pondConnections.wifiHeading')}</InkEyebrow>
              </View>
              <InkButton
                variant="primary"
                size="sm"
                loading={scanningWifi}
                onPress={() => {
                  void selectionTick();
                  void scanWifi();
                }}
              >
                {t('pondConnections.scan')}
              </InkButton>
            </View>

            <View style={[styles.row, styles.rowPad]}>
              <View style={styles.rowText}>
                <InkText weight="semibold">{wifiSsid ?? t('pondConnections.notConnected')}</InkText>
                <InkText size="sm" tone="secondary">
                  {t('pondConnections.status', { state: wifiState })}
                </InkText>
              </View>
              {wifiSsid ? (
                <InkBadge tone="success">{t('pondConnections.connected')}</InkBadge>
              ) : (
                <InkBadge tone="neutral">{t('common.offline')}</InkBadge>
              )}
            </View>

            {scanningWifi ? (
              <View style={styles.spinnerRow}>
                <InkSpinner label={t('pondConnections.scanningWifi')} />
              </View>
            ) : null}

            {networks.map((net) => (
              <View
                key={net.ssid}
                style={[styles.row, styles.divided, { borderTopColor: theme.color.chrome }]}
              >
                <View style={styles.rowText}>
                  <InkText weight="semibold" numberOfLines={1}>
                    {net.ssid}
                  </InkText>
                  <InkText size="sm" tone="secondary">
                    {[
                      net.active ? t('pondConnections.connected') : null,
                      net.secured ? t('bleSetup.wifi.security.secured') : t('bleSetup.wifi.security.open'),
                      net.signal !== null ? `${net.signal}%` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </InkText>
                </View>
                <View style={styles.actions}>
                  {!net.active ? (
                    <InkButton
                      variant="primary"
                      size="sm"
                      loading={busy === `wifi:${net.ssid}`}
                      onPress={() => {
                        void selectionTick();
                        if (net.secured && !net.saved) {
                          setJoiningNet(net);
                          setPassphrase('');
                        } else {
                          void joinWifi(net.ssid);
                        }
                      }}
                    >
                      {t('bleSetup.wifi.join')}
                    </InkButton>
                  ) : null}
                  {net.saved && !net.active ? (
                    <InkButton
                      variant="quiet"
                      size="sm"
                      loading={busy === `forget-wifi:${net.ssid}`}
                      onPress={() => {
                        void selectionTick();
                        void forgetWifi(net.ssid);
                      }}
                    >
                      {t('pondConnections.forget')}
                    </InkButton>
                  ) : null}
                </View>
              </View>
            ))}
          </InkCard>

          <InkCard contentStyle={styles.card}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitle}>
                <GIcon name="link" size={16} color={theme.color.accentLine} />
                <InkEyebrow>{t('pondConnections.bluetoothHeading')}</InkEyebrow>
              </View>
              <InkButton
                variant="primary"
                size="sm"
                loading={scanningBt}
                disabled={!btPowered}
                onPress={() => {
                  void selectionTick();
                  void scanBt();
                }}
              >
                {t('pondConnections.scan')}
              </InkButton>
            </View>

            <View style={styles.row}>
              <View style={styles.rowText}>
                <InkText weight="semibold">{t('pondConnections.bluetoothPower')}</InkText>
                <InkText size="sm" tone="secondary">
                  {btPowered ? t('pondConnections.adapter', { state: btState }) : t('pondConnections.adapterOff')}
                </InkText>
              </View>
              <InkSwitch
                checked={btPowered}
                disabled={busy === 'bt-power'}
                onChange={(next) => {
                  void selectionTick();
                  void setBluetoothAdapter({ powered: next, pairable: next });
                }}
                label={t('pondConnections.bluetoothPower')}
              />
            </View>

            {btPowered ? (
              <View style={[styles.row, styles.divided, { borderTopColor: theme.color.chrome }]}>
                <View style={styles.rowText}>
                  <InkText weight="semibold">{t('pondConnections.discoverable')}</InkText>
                  <InkText size="sm" tone="secondary">
                    {t('pondConnections.discoverableHint')}
                  </InkText>
                </View>
                <InkSwitch
                  checked={btDiscoverable}
                  disabled={busy === 'bt-power'}
                  onChange={(next) => {
                    void selectionTick();
                    void setBluetoothAdapter({ discoverable: next });
                  }}
                  label={t('pondConnections.discoverable')}
                />
              </View>
            ) : null}

            {scanningBt ? (
              <View style={[styles.spinnerRow, styles.divided, { borderTopColor: theme.color.chrome }]}>
                <InkSpinner label={t('pondConnections.scanningBluetooth')} />
              </View>
            ) : null}

            {btDevices.length === 0 && !scanningBt ? (
              <View style={[styles.divided, { borderTopColor: theme.color.chrome }]}>
                <InkEmptyState icon="link" title={t('pondConnections.noDevicesTitle')}>
                  <InkText size="sm" tone="secondary">
                    {btPowered
                      ? t('pondConnections.noDevicesScan')
                      : t('pondConnections.noDevicesOff')}
                  </InkText>
                </InkEmptyState>
              </View>
            ) : null}

            {btDevices.map((dev) => (
              <View
                key={dev.address}
                style={[styles.row, styles.divided, { borderTopColor: theme.color.chrome }]}
              >
                <View style={styles.rowText}>
                  <View style={styles.deviceHead}>
                    <InkText weight="semibold" numberOfLines={1} style={styles.deviceName}>
                      {dev.name || t('pondConnections.unnamed', { type: dev.device_type || t('pondConnections.accessory') })}
                    </InkText>
                    <InkBadge tone={dev.connected ? 'success' : dev.paired ? 'info' : 'neutral'}>
                      {dev.device_type || t('pondConnections.accessory')}
                    </InkBadge>
                  </View>
                  <InkText size="xs" tone="secondary">
                    {[
                      dev.connected
                        ? t('pondConnections.connected')
                        : dev.paired
                          ? t('pondConnections.pairedState')
                          : t('pondConnections.available'),
                      dev.address,
                    ].join(' · ')}
                  </InkText>
                </View>
                <View style={styles.actions}>
                  <InkButton
                    variant={dev.connected ? 'quiet' : 'primary'}
                    size="sm"
                    loading={busy === `bt:${dev.address}`}
                    onPress={() => {
                      void selectionTick();
                      void toggleBt(dev);
                    }}
                  >
                    {dev.connected
                      ? t('pondConnections.disconnect')
                      : dev.paired
                        ? t('pondConnections.connect')
                        : t('pondConnections.pair')}
                  </InkButton>
                  {dev.paired ? (
                    <InkButton
                      variant="quiet"
                      size="sm"
                      loading={busy === `bt-del:${dev.address}`}
                      onPress={() => {
                        void selectionTick();
                        void forgetBt(dev);
                      }}
                    >
                      {t('pondConnections.forget')}
                    </InkButton>
                  ) : null}
                </View>
              </View>
            ))}
          </InkCard>

          <InkText size="xs" tone="secondary" style={styles.footerNote}>
            {t('pondConnections.footer')}
          </InkText>
        </View>
      </SettingsScroll>

      <InkSheet open={joiningNet !== null} onClose={() => setJoiningNet(null)} title={joiningNet?.ssid ?? t('pondConnections.joinTitle')} scroll>
        <View style={styles.sheet}>
          <InkCard>
            <InkText size="sm" tone="secondary">
              {t('pondConnections.enterPassword', { ssid: joiningNet?.ssid ?? '' })}
            </InkText>
          </InkCard>
          <InkInput
            label={t('bleSetup.wifi.password')}
            value={passphrase}
            onChange={setPassphrase}
            placeholder={t('pondConnections.passwordPlaceholder')}
          />
          <InkButton
            variant="primary"
            block
            loading={joiningNet !== null && busy === `wifi:${joiningNet.ssid}`}
            disabled={!passphrase.trim() || busy !== null}
            onPress={() => joiningNet && void joinWifi(joiningNet.ssid, passphrase)}
          >
            {t('pondConnections.connect')}
          </InkButton>
        </View>
      </InkSheet>
    </>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.md, paddingBottom: Spacing['2xl'] },
  card: { padding: Spacing.md, gap: Spacing.sm },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md },
  rowPad: { paddingVertical: 4 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.sm },
  rowText: { flex: 1, gap: 2 },
  deviceHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, flexWrap: 'wrap' },
  deviceName: { flexShrink: 1 },
  spinnerRow: { paddingVertical: Spacing.sm },
  actions: { flexDirection: 'row', gap: Spacing.xs, alignItems: 'center' },
  footerNote: { paddingHorizontal: Spacing.xs },
  sheet: { gap: Spacing.md, paddingBottom: Spacing.xl },
});
