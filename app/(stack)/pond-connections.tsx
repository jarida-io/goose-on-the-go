import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, RefreshControl, StyleSheet, View } from 'react-native';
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

import { ContentUnavailable } from '@/components/patterns/content-unavailable';
import { SettingsScroll } from '@/components/settings/settings-scroll';
import { GIcon } from '@/components/ui/g-icon';
import { Spacing } from '@/constants/spacing';
import { isUnavailable } from '@/models/content-state';
import { pondWifiJoinErrorKey, pondWifiRows, type PondWifiNetwork, type PondWifiRow } from '@/models/pond-wifi';
import { ApiError, api } from '@/services/api-client';
import { selectionTick } from '@/services/haptics';
import { showSnackbar } from '@/services/snackbar';
import { timeoutSignal } from '@/services/http';
import { movePondWifi } from '@/services/pond-wifi-move';
import { useServer } from '@/providers/server-provider';
import { makePhoneDiscoverable } from '@/services/phone-discoverable';
import { phonePresenceSummaryKey } from '@/models/phone-presence';
import { logFailure } from '@/view-models/describe-error';
import { refusedForRole, useRefusal } from '@/view-models/use-caller';
import { useContentState } from '@/view-models/use-content-state';
import { usePhonePresence } from '@/view-models/use-phone-presence';

/** A Pond that has left the network answers nothing, so a status read gives up soon. */
const STATUS_TIMEOUT_MS = 4_000;

interface BtDevice {
  address: string;
  name: string;
  device_type?: string | null;
  paired: boolean;
  connected: boolean;
}

/** The Pond's reason a pairing failed, as the words for it. */
function pairingFailure(code: string | null | undefined) {
  switch (code) {
    case 'bluetooth_device_not_visible':
      return 'pondConnections.pairNotVisible' as const;
    case 'bluetooth_pairing_timed_out':
      return 'pondConnections.pairTimedOut' as const;
    // Declined on the device. Anything else BlueZ reports is a failure, not a refusal.
    case 'bluetooth_pairing_refused':
      return 'pondConnections.pairRefused' as const;
    case 'bluetooth_pairing_failed':
      return 'pondConnections.pairFailed' as const;
    default:
      return null;
  }
}

export default function PondConnectionsScreen() {
  const { t } = useTranslation();
  const theme = useInkTheme();
  const { retryNow } = useServer();
  const [loading, setLoading] = useState(true);
  // Until one status read works, neither what it is joined to nor its adapter is known.
  const [known, setKnown] = useState(false);
  const [statusFailed, setStatusFailed] = useState(false);
  const status = useContentState({ loading, failed: statusFailed, hasContent: known });
  const [scanningWifi, setScanningWifi] = useState(false);
  const presence = usePhonePresence();
  const [scanningBt, setScanningBt] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The Pond's own answer: the phone that set it up may change these before it is linked to anyone.
  const [canChange, setCanChange] = useState(true);
  // The Pond also says no when it could not look up whose phone this is.
  const refused = useRefusal()('member');
  const visitor = refused !== null;
  const [wifiSsid, setWifiSsid] = useState<string | null>(null);
  const [wifiState, setWifiState] = useState<string>('unknown');
  const [networks, setNetworks] = useState<PondWifiNetwork[]>([]);
  const wifiRows = useMemo(() => pondWifiRows(networks, wifiSsid), [networks, wifiSsid]);

  const [btState, setBtState] = useState<string>('unknown');
  const [btPowered, setBtPowered] = useState<boolean>(true);
  const [btDiscoverable, setBtDiscoverable] = useState<boolean>(false);
  // Null until the list is read: a list that did not arrive is not an empty one.
  const [btDevices, setBtDevices] = useState<BtDevice[] | null>(null);
  const [btFailed, setBtFailed] = useState(false);
  const btList = useContentState({ loading: loading || !known, failed: btFailed, hasContent: btDevices !== null });
  // The list names members' phones, so the Pond keeps it from a visitor's, and the adapter's state with it.
  const [btWithheld, setBtWithheld] = useState(false);

  /** The network the Pond is being moved to, while that is under way. */
  const [movingTo, setMovingTo] = useState<string | null>(null);
  const [joiningNet, setJoiningNet] = useState<PondWifiRow | null>(null);
  const [passphrase, setPassphrase] = useState('');

  const load = useCallback(
    () =>
      api
        .connections()
        .then(async (conn) => {
          let withheld = visitor && !conn.can_change.allowed;
          const bt = withheld
            ? null
            : await api.bluetoothDevices().catch((e: unknown) => {
                withheld = refusedForRole('pond-bluetooth', e) !== null;
                if (!withheld) logFailure('pond-bluetooth', 'could not read the devices', e);
                return null;
              });
          setCanChange(conn.can_change.allowed);
          setWifiSsid(conn.wifi.ssid);
          setWifiState(conn.wifi.state);
          setBtState(conn.bluetooth.state);
          if (bt?.powered !== undefined) setBtPowered(bt.powered);
          if (bt?.discoverable !== undefined) setBtDiscoverable(bt.discoverable);
          setBtWithheld(withheld);
          setBtFailed(!withheld && bt === null);
          if (withheld) setBtDevices(null);
          else if (bt) setBtDevices(bt.devices ?? []);
          setKnown(true);
          setStatusFailed(false);
        })
        .catch((e: unknown) => {
          logFailure('pond-connections', 'could not read the status', e);
          setStatusFailed(true);
          setError(t('pondConnections.errors.status'));
        })
        .finally(() => setLoading(false)),
    [t, visitor],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const reload = async () => {
    setError(null);
    await load();
  };

  const scanWifi = useCallback(async () => {
    setScanningWifi(true);
    setError(null);
    try {
      const res = await api.wifiNetworks();
      setNetworks(res.networks ?? []);
    } catch (err) {
      console.warn('[pond-wifi] scan failed', err instanceof ApiError ? { status: err.status, code: err.detail } : err);
      setError(t('pondWifi.errors.scanFailed'));
    } finally {
      setScanningWifi(false);
    }
  }, [t]);

  // The list is what this screen is for: scan as soon as it opens.
  useEffect(() => {
    void scanWifi();
  }, [scanWifi]);

  const joinWifi = async (ssid: string, password?: string) => {
    setBusy(`wifi:${ssid}`);
    setMovingTo(ssid);
    setError(null);
    const move = await movePondWifi(ssid, {
      join: () => api.wifiJoin(ssid, password),
      status: async () => (await api.connections(timeoutSignal(STATUS_TIMEOUT_MS))).wifi,
      find: retryNow,
    });
    if (move.kind === 'joined') {
      showSnackbar({ message: t('pondWifi.joined', { ssid }), tone: 'success' });
      setJoiningNet(null);
      setPassphrase('');
      // Its status is enough to mark the new network; another scan would hold the page ten seconds.
      await load();
    } else {
      setError(move.kind === 'unseen' ? t('pondWifi.unseen', { ssid }) : t(pondWifiJoinErrorKey(move.code), { ssid }));
    }
    setMovingTo(null);
    setBusy(null);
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

  // This phone answers the Pond's scan only while discoverable, which Android grants on request.
  const findThisPhone = async () => {
    setScanningBt(true);
    try {
      const outcome = await makePhoneDiscoverable();
      if (outcome === 'denied') {
        showSnackbar({ message: t('pondConnections.findThisPhoneDenied'), tone: 'danger' });
        return;
      }
    } catch {
      showSnackbar({ message: t('pondConnections.findThisPhoneFailed'), tone: 'danger' });
      return;
    } finally {
      setScanningBt(false);
    }
    await scanBt();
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
        const res = await api.bluetoothConnect(device.address);
        showSnackbar({
          message:
            res.connected === false
              ? t('pondConnections.paired', { name: device.name })
              : t('pondConnections.deviceConnected', { name: device.name }),
          tone: 'success',
        });
      }
      const res = await api.bluetoothDevices();
      setBtDevices(res.devices ?? []);
    } catch (e) {
      const why = !device.connected && e instanceof ApiError ? pairingFailure(e.detail) : null;
      setError(
        why
          ? t(why, { name: device.name })
          : device.connected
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
      setBtDevices((prev) => prev?.filter((d) => d.address !== device.address) ?? null);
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
          {canChange ? null : <InkNotice tone="neutral">{refused ?? t('caller.uncertain')}</InkNotice>}
          {isUnavailable(status) ? (
            <ContentUnavailable compact state={status} reason={error} onRetry={reload} />
          ) : error ? (
            <InkNotice tone="danger">{error}</InkNotice>
          ) : null}
          {movingTo ? <InkNotice>{t('pondWifi.moving', { ssid: movingTo })}</InkNotice> : null}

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

            {known ? (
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
            ) : null}

            {scanningWifi ? (
              <View style={styles.spinnerRow}>
                <InkSpinner label={t('pondConnections.scanningWifi')} />
              </View>
            ) : null}

            {wifiRows.map((net) => (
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
                      net.active ? t('pondWifi.connected') : net.saved ? t('pondWifi.saved') : null,
                      net.security === 'open' ? t('pondWifi.open') : t('pondWifi.secured'),
                      net.joinable ? null : t('pondWifi.unsupported'),
                      `${net.signal}%`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </InkText>
                </View>
                {canChange ? (
                  <View style={styles.actions}>
                    {!net.active && net.joinable ? (
                      <InkButton
                        variant="primary"
                        size="sm"
                        loading={busy === `wifi:${net.ssid}`}
                        onPress={() => {
                          void selectionTick();
                          if (net.needsPassword) {
                            setError(null);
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
                ) : null}
              </View>
            ))}
          </InkCard>

          <InkCard contentStyle={styles.card}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitle}>
                <GIcon name="link" size={16} color={theme.color.accentLine} />
                <InkEyebrow>{t('pondConnections.bluetoothHeading')}</InkEyebrow>
              </View>
              {canChange ? (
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
              ) : null}
            </View>
            {canChange && Platform.OS === 'android' ? (
              <View style={styles.row}>
                <View style={styles.rowText}>
                  <InkText weight="semibold">{t('pondConnections.findThisPhone')}</InkText>
                  <InkText size="sm" tone="secondary">
                    {t('pondConnections.findThisPhoneHint')}
                  </InkText>
                </View>
                <InkButton
                  variant="quiet"
                  size="sm"
                  disabled={!btPowered || scanningBt}
                  onPress={() => {
                    void selectionTick();
                    void findThisPhone();
                  }}
                >
                  {t('pondConnections.findThisPhoneAction')}
                </InkButton>
              </View>
            ) : null}

            {visitor ? null : (
              <View style={styles.row}>
                <View style={styles.rowText}>
                  <InkText weight="semibold">{t('phonePresence.title')}</InkText>
                  <InkText size="sm" tone="secondary">
                    {t(phonePresenceSummaryKey(presence.status))}
                  </InkText>
                </View>
                <InkSwitch
                  checked={presence.status?.linked ?? false}
                  disabled={presence.busy}
                  onChange={(on) => {
                    void selectionTick();
                    presence.setEnabled(on);
                  }}
                  label={t('phonePresence.title')}
                />
              </View>
            )}

            {btWithheld ? (
              <View style={[styles.row, styles.divided, { borderTopColor: theme.color.chrome }]}>
                <InkText size="sm" tone="secondary" style={styles.rowText}>
                  {t('pondConnections.devicesNotShown')}
                </InkText>
              </View>
            ) : null}

            {btWithheld || !known ? null : (
              <View style={styles.row}>
                <View style={styles.rowText}>
                  <InkText weight="semibold">{t('pondConnections.bluetoothPower')}</InkText>
                  <InkText size="sm" tone="secondary">
                    {btPowered ? t('pondConnections.adapter', { state: btState }) : t('pondConnections.adapterOff')}
                  </InkText>
                </View>
                <InkSwitch
                  checked={btPowered}
                  disabled={!canChange || busy === 'bt-power'}
                  onChange={(next) => {
                    void selectionTick();
                    void setBluetoothAdapter({ powered: next, pairable: next });
                  }}
                  label={t('pondConnections.bluetoothPower')}
                />
              </View>
            )}

            {known && btPowered && !btWithheld ? (
              <View style={[styles.row, styles.divided, { borderTopColor: theme.color.chrome }]}>
                <View style={styles.rowText}>
                  <InkText weight="semibold">{t('pondConnections.discoverable')}</InkText>
                  <InkText size="sm" tone="secondary">
                    {t('pondConnections.discoverableHint')}
                  </InkText>
                </View>
                <InkSwitch
                  checked={btDiscoverable}
                  disabled={!canChange || busy === 'bt-power'}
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

            {isUnavailable(btList) && !btWithheld ? (
              <ContentUnavailable compact state={btList} onRetry={reload} />
            ) : null}

            {btDevices?.length === 0 && !scanningBt && !btWithheld ? (
              <View style={[styles.divided, { borderTopColor: theme.color.chrome }]}>
                <InkEmptyState icon="link" title={t('pondConnections.noDevicesTitle')}>
                  {canChange ? (
                    <InkText size="sm" tone="secondary">
                      {btPowered
                        ? t('pondConnections.noDevicesScan')
                        : t('pondConnections.noDevicesOff')}
                    </InkText>
                  ) : null}
                </InkEmptyState>
              </View>
            ) : null}

            {btDevices?.map((dev) => (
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
                {canChange ? (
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
                ) : null}
              </View>
            ))}
          </InkCard>

          <InkText size="xs" tone="secondary" style={styles.footerNote}>
            {t('pondConnections.footer')}
          </InkText>
        </View>
      </SettingsScroll>

      <InkSheet
        open={joiningNet !== null}
        onClose={() => setJoiningNet(null)}
        title={joiningNet?.ssid ?? ''}
        description={t('pondWifi.enterPassword', { ssid: joiningNet?.ssid ?? '' })}
      >
        <View style={styles.sheet}>
          {error ? <InkNotice tone="danger">{error}</InkNotice> : null}
          {movingTo ? <InkNotice>{t('pondWifi.moving', { ssid: movingTo })}</InkNotice> : null}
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
