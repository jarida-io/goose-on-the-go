import { PondTrustError } from './pond-trust';
/** Shared, bounded endpoint selection for REST and foreground SSE. */
import type { ConnectionOutage, ConnectionProfile, ConnectionState, UnreachableReason } from '@/models/connection';
import { normalizeHttpsUrl, isLocalPairingUrl, remoteRoutes, unreachableReason } from '@/models/connection';

export interface ConnectionSnapshot {
  state: ConnectionState;
  url: string | null;
  /** Set while the connection is not working (`reconnecting`, `disconnected`, `trust`). */
  outage?: ConnectionOutage;
}
export interface ConnectionDependencies {
  probe: (url: string) => Promise<boolean>;
  discover: (host: string, port: number) => Promise<string | null>;
  trust: (urls: string[], pin: string) => Promise<void>;
  changed: (snapshot: ConnectionSnapshot) => void;
  /**
   * The last route that worked for each Pond, owned by the caller so it can outlive this manager.
   * Android recreates the activity on a return to the app and React builds a new manager with it;
   * starting from nothing then meant a reconnect, and a banner pushing every screen down, for a
   * route that had not changed. A hint only: used when the profile still lists the URL, and
   * re-checked straight away.
   */
  routes?: Map<string, ConnectionSnapshot>;
  /**
   * Resolves once this phone's own tailnet node can carry a request, or false when it will not
   * soon. Until then a probe of the tailnet address can only fail. Omitted, the probe decides.
   */
  remoteReady?: (abandoned: () => boolean) => Promise<boolean>;
  /**
   * Whether this phone is sharing a network of its own, such as a hotspot. It reports being on
   * mobile data then, but a Pond on that network is one hop away. Omitted, it shares none.
   */
  hostsNetwork?: () => Promise<boolean>;
}

/**
 * How long local endpoints get to answer before the tailnet is tried alongside them, the
 * head start RFC 8305 gives IPv6. Local still wins whenever it answers first; this only stops a
 * home address that never answers -- on any Wi-Fi but the home one -- from holding up remote
 * access for its whole three-second timeout, once per saved address.
 */
const LOCAL_HEAD_START_MS = 250;

/**
 * The pause before a route that was working is checked once more, rather than its first failure
 * being announced. On cellular the tailnet path drops for about a second now and then -- seen on
 * the A57 on 2026-10-05 as a request failing instantly and the retry a second later succeeding --
 * and each of those showed "Pond unavailable" and failed a refresh for nothing.
 */
const SECOND_CHANCE_MS = 1_000;

/**
 * A probe this long has already waited out a remote address, which gets longer to answer than a
 * home one. Another would only report a real outage twice as late.
 */
const LONG_PROBE_MS = 5_000;

/**
 * The longest wait between checks of a Pond that is not answering, kept up for as long as the app
 * is in front. Six tries and a stop, about a minute, left "Pond is unavailable" on screen for two
 * hours after the Pond came back, on the iPhone simulator on 2026-10-24.
 */
const MAX_BACKOFF_MS = 30_000;
const BACKOFF_STEPS = 6;

/** What a probe came to: `refused` is an answer under another key, `silent` no usable answer. */
type ProbeResult = 'answered' | 'refused' | 'silent';
type Route = { state: 'local' | 'remote'; url: string; discovered?: boolean };

export class ConnectionManager {
  private profile: ConnectionProfile | null = null;
  private pin = '';
  private generation = 0;
  private active = true;
  private cellular = false;
  private flight: Promise<string | null> | null = null;
  /** Ends the search in progress at once, so whoever waits on it is not held by its last probe. */
  private abandon: (() => void) | null = null;
  /**
   * Changes when a check's answer stops being meant for whoever asked: another pairing, a refusal,
   * or the app leaving the front. A network change alone does not; see `replaced`.
   */
  private era = 0;
  private retryAfter = 0;
  private attempts = 0;
  private localRechecks = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private clearTimer() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
  private snapshot: ConnectionSnapshot = { state: 'unpaired', url: null };
  /**
   * What the screens are told about an outage. `failures` counts checks since the Pond last
   * answered and, unlike `attempts`, is not reset by a network change or a person asking: those
   * restart the back-off, not the outage.
   */
  private failures = 0;
  private reason: UnreachableReason | null = null;
  private nextCheckAt: number | null = null;
  private lastConnectedAt: number | null = null;
  /** An address someone chose to try for this Pond, checked under its pin in place of discovery. */
  private candidate: string | null = null;
  /**
   * Set once the Pond has refused this phone's credentials outright. It stops
   * `recover` doing anything at all, because what it does -- probe endpoints
   * without a bearer token -- cannot distinguish a Pond that has forgotten this
   * phone from one that is working perfectly. Cleared only by `configure`,
   * which is what pairing again calls.
   */
  private revoked = false;
  constructor(private readonly deps: ConnectionDependencies) {}
  /** A route answered: the outage, if there was one, is over. */
  private answered(route: 'local' | 'remote') {
    if (this.failures > 0) console.info('[connection] reached after failed checks', { kind: 'route_recovered', route, failures: this.failures });
    this.failures = 0; this.reason = null; this.nextCheckAt = null;
  }
  private routeKey(): string | null {
    return this.profile ? `${this.pin}|${this.profile.host}:${this.profile.port}` : null;
  }
  /** `lastSeen` is when a working route was last known to work, for a check that ends in losing it. */
  private publish(state: ConnectionState, url: string | null = null, lastSeen = Date.now()) {
    const working = state === 'local' || state === 'remote';
    if (!working && (this.snapshot.state === 'local' || this.snapshot.state === 'remote')) this.lastConnectedAt = lastSeen;
    const outage = state === 'reconnecting' || state === 'disconnected' || state === 'trust'
      ? { failures: this.failures, reason: this.reason, nextCheckAt: this.nextCheckAt, lastConnectedAt: this.lastConnectedAt }
      : undefined;
    this.snapshot = outage ? { state, url, outage } : { state, url };
    const key = this.routeKey();
    if (key && this.deps.routes) {
      if ((state === 'local' || state === 'remote') && url) this.deps.routes.set(key, this.snapshot);
      else if (state === 'disconnected' || state === 'trust' || state === 'revoked') this.deps.routes.delete(key);
    }
    this.deps.changed(this.snapshot);
  }
  /** The remembered route for this profile, if the profile still names its URL. */
  private rememberedRoute(profile: ConnectionProfile): ConnectionSnapshot | null {
    const key = this.routeKey();
    const route = key ? this.deps.routes?.get(key) : undefined;
    if (!route?.url) return null;
    if (route.state === 'local' && profile.localUrls.includes(route.url)) return route;
    if (route.state === 'remote' && remoteRoutes(profile).includes(route.url)) return route;
    return null;
  }
  /** Drop the check in progress, whose answer is about a network or a pairing that has changed. */
  private supersede() {
    this.generation++; this.flight = null;
    this.abandon?.(); this.abandon = null;
  }
  /**
   * What a check dropped part way through tells whoever waited on it: the answer of the check that
   * took its place, or nothing once `era` has moved on, so a request never follows to another Pond.
   */
  private replaced(era: number): Promise<string | null> {
    if (era !== this.era) return Promise.resolve(null);
    return this.flight ?? Promise.resolve(this.snapshot.url);
  }
  get current(): ConnectionSnapshot { return this.snapshot; }
  get savedProfile(): ConnectionProfile | null { return this.profile; }
  async configure(profile: ConnectionProfile | null, pin = '', upgrade = false): Promise<void> {
    this.clearTimer();
    this.era++; this.supersede(); this.retryAfter = 0; this.attempts = 0; this.localRechecks = 0;
    this.revoked = false;
    const before = this.routeKey();
    this.profile = profile; this.pin = pin;
    this.failures = 0; this.reason = null; this.nextCheckAt = null; this.candidate = null;
    if (this.routeKey() !== before) this.lastConnectedAt = null;
    // A saved pairing is never "unpaired", even for the moment before its first probe.
    const remembered = profile ? this.rememberedRoute(profile) : null;
    if (remembered) this.publish(remembered.state, remembered.url);
    else this.publish(profile ? 'reconnecting' : upgrade ? 'upgrade' : 'unpaired');
    await this.deps.trust(profile ? [...profile.localUrls, ...remoteRoutes(profile)] : [], pin);
  }
  /**
   * The Pond answered, and said it does not know this phone: its session token
   * was refused and the refresh token could not replace it. Terminal until
   * `configure` runs again.
   *
   * Announced once. Repeat calls are ignored rather than republished, because
   * the callers are a request path and an event stream that will both keep
   * hitting the same 401 and would otherwise take turns redrawing the banner.
   */
  revoke(): void {
    if (this.revoked) return;
    this.clearTimer();
    this.era++; this.supersede();
    this.revoked = true;
    this.publish('revoked');
  }

  environment(cellular: boolean, active: boolean): void {
    this.cellular = cellular; this.active = active;
    this.clearTimer();
    if (!active) this.era++;
    this.supersede(); this.retryAfter = 0; this.attempts = 0; this.localRechecks = 0;
    if (!active || this.revoked) return;
    if (this.failures > 0) console.info('[connection] back-off reset', { kind: 'route_backoff_reset', cellular, failures: this.failures });
    void this.recover();
  }
  /**
   * Re-select an endpoint now, for someone who asked: a pull to refresh, or the screen reader's
   * action on the connection strip. The automatic back-off stops recovery from hammering a Pond
   * that is down, but a person pulling expects an attempt, so this clears the wait and starts the
   * retry count afresh. An attempt already in flight is shared, as with `recover`.
   */
  retryNow = (): Promise<string | null> => {
    if (!this.flight) {
      this.retryAfter = 0; this.attempts = 0;
      if (this.profile && !this.revoked) console.info('[connection] check asked for', { kind: 'route_retry_now', failures: this.failures });
    }
    return this.recover();
  };
  /**
   * Try `url` for this Pond: an address it was seen announcing on this network. It is checked as
   * a discovered address is, under the saved pin, so an address that answers with any other key is
   * refused, and kept only once it has answered.
   */
  tryAddress = async (url: string): Promise<string | null> => {
    if (this.flight) await this.flight;
    this.candidate = url;
    try { return await this.retryNow(); } finally { this.candidate = null; }
  };
  /**
   * Find an endpoint that answers. A route that was working stays on screen while it is checked,
   * whoever asked: one slow request on a busy Pond asks too, and only a failed check is news.
   * With no working route the search is announced at once, unless `quiet`.
   */
  recover = (quiet = false): Promise<string | null> => {
    if (!this.active || !this.profile || this.revoked) return Promise.resolve(null);
    if (this.flight) return this.flight;
    if (Date.now() < this.retryAfter) return Promise.resolve(null);
    this.clearTimer();
    this.nextCheckAt = null;
    let trustRejected = false;
    const generation = this.generation;
    const era = this.era;
    const profile = this.profile;
    const started = Date.now();
    const { state: before, url: workingUrl } = this.snapshot;
    const wasWorking = before === 'local' || before === 'remote';
    // This line and the one in `checked` let false banners be counted: any outage reported between
    // them was announced before it was known.
    if (wasWorking) console.info('[connection] checking a working route', { kind: 'route_check_started', route: before });
    else if (!quiet) this.publish('reconnecting');
    const checked = (result: ConnectionState | 'replaced') => {
      if (wasWorking) console.info('[connection] working route checked', { kind: 'route_check_finished', route: before, result, latencyMs: Date.now() - started });
    };
    const current = () => generation === this.generation && this.active;
    const probe = async (url: string): Promise<ProbeResult> => {
      try { return await this.deps.probe(url) ? 'answered' : 'silent'; }
      catch (error) {
        if (!(error instanceof PondTrustError)) return 'silent';
        if (current()) trustRejected = true;
        return 'refused';
      }
    };
    const remote = profile.remoteAccess?.mode === 'embedded' && profile.remoteUrl ? profile.remoteUrl : null;
    // The household's public tunnel needs no embedded node, so it is probed as soon as the
    // remote routes start, beside the tailnet one, under the same pin.
    const tunnel = profile.tunnelUrl ?? null;
    // Probe only configured endpoints, without a bearer header. Every saved local address at
    // once; remote after the head start, or as soon as every local one has failed; discovery,
    // which can take seconds, alongside remote rather than ahead of it.
    // What the remote route came to on the last pass, for the log when nothing answers.
    let remoteOutcome: 'none' | 'node_not_ready' | 'no_answer' = remote === null && tunnel === null ? 'none' : 'no_answer';
    // On mobile data with no network of this phone's own, no home address can be reached.
    let mobileOnly = this.cellular;
    const race = () => new Promise<Route | null>((resolve) => {
      const local = mobileOnly ? [] : [...profile.localUrls];
      let pendingLocal = local.length;
      let remoteStarted = false;
      let remoteDone = remote === null;
      let tunnelDone = tunnel === null;
      // An address someone chose is tried whatever this phone reports: the Pond may just have given it.
      let discoveryDone = mobileOnly && !this.candidate;
      let settled = false;
      let headStart: ReturnType<typeof setTimeout> | null = null;
      let secondLook: ReturnType<typeof setTimeout> | null = null;
      let lookingAgain = false;
      const finish = (route: Route | null) => {
        if (settled) return;
        settled = true;
        if (headStart) clearTimeout(headStart);
        if (secondLook) clearTimeout(secondLook);
        resolve(route);
      };
      this.abandon = () => finish(null);
      const failIfExhausted = () => { if (pendingLocal === 0 && remoteDone && tunnelDone && discoveryDone && !lookingAgain) finish(null); };
      // The route that was working is probed once more, a second after its own probe failed, while
      // the other routes go on being tried. A refused certificate is no blip, so it gets no second look.
      const lookAgain = (route: Route, result: ProbeResult, askedAt: number) => {
        if (settled || result === 'refused' || !wasWorking || route.url !== workingUrl || Date.now() - askedAt >= LONG_PROBE_MS) return;
        lookingAgain = true;
        secondLook = setTimeout(() => {
          void probe(route.url).then((again) => {
            lookingAgain = false;
            if (again === 'answered') finish(route); else failIfExhausted();
          });
        }, SECOND_CHANCE_MS);
      };
      const startRemote = () => {
        if (remoteStarted || (remote === null && tunnel === null)) return;
        remoteStarted = true;
        if (tunnel !== null) {
          void (async () => {
            const askedAt = Date.now();
            const result = !settled && current() ? await probe(tunnel) : 'silent';
            tunnelDone = true;
            if (result === 'answered') { finish({ state: 'remote', url: tunnel }); return; }
            lookAgain({ state: 'remote', url: tunnel }, result, askedAt);
            failIfExhausted();
          })();
        }
        if (remote === null) return;
        void (async () => {
          const ready = this.deps.remoteReady ? await this.deps.remoteReady(() => settled || !current()) : true;
          remoteOutcome = ready ? 'no_answer' : 'node_not_ready';
          const askedAt = Date.now();
          const result = ready && !settled && current() ? await probe(remote) : 'silent';
          remoteDone = true;
          if (result === 'answered') { finish({ state: 'remote', url: remote }); return; }
          if (ready) lookAgain({ state: 'remote', url: remote }, result, askedAt);
          failIfExhausted();
        })();
      };
      const startDiscovery = () => {
        if (discoveryDone) return;
        void (async () => {
          try {
            const found = this.candidate ?? await this.deps.discover(profile.host, profile.port);
            if (settled || !current() || !found || !isLocalPairingUrl(found)) return;
            const url = normalizeHttpsUrl(found);
            await this.deps.trust([...new Set([...profile.localUrls, url, ...remoteRoutes(profile)])], this.pin);
            if (!settled && current() && await probe(url) === 'answered') finish({ state: 'local', url, discovered: true });
          } catch {
            // A discovery failure only means this route is unavailable.
          } finally {
            discoveryDone = true;
            failIfExhausted();
          }
        })();
      };
      const localAskedAt = Date.now();
      for (const url of local) {
        void probe(url).then((result) => {
          pendingLocal--;
          if (result === 'answered') { finish({ state: 'local', url }); return; }
          lookAgain({ state: 'local', url }, result, localAskedAt);
          if (pendingLocal === 0) { startRemote(); startDiscovery(); failIfExhausted(); }
        });
      }
      if (local.length === 0) { startRemote(); startDiscovery(); failIfExhausted(); }
      else if (remote !== null || tunnel !== null) headStart = setTimeout(() => { headStart = null; if (!settled && current()) startRemote(); }, LOCAL_HEAD_START_MS);
    });
    const work = async () => {
      try {
        if (this.cellular) mobileOnly = !await this.deps.hostsNetwork?.();
        const answer = current() ? await race() : null;
        const route = current() ? answer : null;
        if (route) {
          // Nothing on screen says a route was refused once another works, so the log must.
          if (trustRejected) console.warn('[connection] a route was refused on trust; another answered', { kind: 'route_trust_rejected', using: route.state, discovered: !!route.discovered });
          this.answered(route.state); checked(route.state);
        }
        if (route?.state === 'local') {
          if (route.discovered) this.profile = { ...profile, localUrls: [...new Set([route.url, ...profile.localUrls])].slice(0, 8) };
          this.clearTimer(); this.attempts = 0; this.localRechecks = 0; this.publish('local', route.url); return route.url;
        }
        if (route?.state === 'remote') {
          this.attempts = 0; this.publish('remote', route.url);
          // While on Wi-Fi, periodically reconsider LAN after a temporary local outage.
          // Stop after six unsuccessful passes; network/resume events reset this budget.
          if (!mobileOnly && this.localRechecks++ < 6) {
            this.timer = setTimeout(() => { this.timer = null; if (current()) void this.recover(); }, 30_000);
          }
          return route.url;
        }
      } catch {
        // Native TLS validation and discovery failures cannot change the saved pin.
      }
      if (!current()) { checked('replaced'); return this.replaced(era); }
      console.info('[connection] no route answered', {
        kind: 'route_unavailable', cellular: this.cellular, hosting: this.cellular && !mobileOnly, local: mobileOnly ? 0 : profile.localUrls.length,
        remote: remoteOutcome, trustRejected, attempt: this.attempts + 1,
      });
      this.retryAfter = Date.now() + Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(this.attempts, BACKOFF_STEPS - 1)) * (0.75 + Math.random() * 0.5);
      this.attempts = Math.min(this.attempts + 1, BACKOFF_STEPS);
      this.failures++; this.reason = unreachableReason(mobileOnly, remoteOutcome); this.nextCheckAt = this.retryAfter;
      console.info('[connection] next check scheduled', {
        kind: 'route_retry_scheduled', reason: trustRejected ? 'trust' : this.reason, failures: this.failures,
        cellular: this.cellular, remote: remoteOutcome, inMs: Math.max(0, Math.round(this.retryAfter - Date.now())),
      });
      checked(trustRejected ? 'trust' : 'disconnected');
      this.publish(trustRejected ? 'trust' : 'disconnected', null, started);
      // At the cap the check is quiet: dropping to `reconnecting` every 30 s would swap Home's card
      // and take the banner away and back each time, for as long as the Pond stays down.
      const quietly = this.attempts === BACKOFF_STEPS;
      this.timer = setTimeout(() => { this.timer = null; if (current()) void this.recover(quietly); }, Math.max(1, Math.ceil(this.retryAfter - Date.now())));
      return null;
    };
    const flight = work().finally(() => { if (this.flight === flight) this.flight = null; });
    this.flight = flight;
    return flight;
  };
}
