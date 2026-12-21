// Sports (Nuvio + IPTV): the open game's stream checks, one at a time
// (Android probe/SportsProbeQueue.kt). A check only starts when nothing is
// playing and the provider account has a free connection; results are kept
// in a shared history (an hour) so another visit doesn't check again.
//
// engine.check(channel, { retryTimeout, signal }) -> Promise<result>; see
// sportsProbeEngine.js. Channel keys are the playlist's channel ids.

import {
  PROBE_TIMED_OUT,
  ProbeStatus,
  SportsProbeCache,
  needsRecheck,
  probeResult
} from "./sportsProbe.js";
import { PROBE_CANCELLED, probeSignal } from "./sportsProbeEngine.js";

const WATCH_MS = 250;

function deferred(message) {
  return probeResult(ProbeStatus.DEFERRED, { detail: message });
}

function signature(map) {
  const parts = [];
  map.forEach((r, key) => {
    parts.push(`${key}:${r.status}:${r.checkedAtMs}:${r.detail || ""}:${r.height}:${r.frameRate}`);
  });
  return parts.join("|");
}

export class SportsProbeQueue {
  constructor({
    engine,
    canCheck = () => true,
    busy = () => false,
    observation = () => null,
    epoch = () => 0,
    now = () => Date.now(),
    publishable = () => true,
    playingChannelKey = () => null,
    cache = new SportsProbeCache(),
    historyKey = (channel) => channel.id,
    accountHoldReason = () => null,
    onChange = () => {},
    watchMs = WATCH_MS
  }) {
    Object.assign(this, {
      engine,
      canCheck,
      busy,
      observation,
      epoch,
      now,
      publishable,
      playingChannelKey,
      cache,
      historyKey,
      accountHoldReason,
      onChange,
      watchMs
    });
    this.completed = new Map();
    this.results = new Map();
    this.lastSignature = "";
    this.blockedByPlayback = false;
    this.rechecking = false;
    this.event = null;
    this.channels = new Map();
    this.historyKeys = new Map();
    this.priority = [];
    this.automatic = false;
    this.requested = false;
    this.probeTimeoutMs = null;
    this.pendingRecheck = new Map(); // key -> whether the last one timed out
    this.closed = false;
    this.generation = 0;
    this.pageEpoch = epoch();
    this.active = null; // { work, signal }
    this.cancelledForPriority = false;
    this.running = false;
    this.wake = false;
  }

  // Opens (or updates) the game's list; automatic: check without being asked.
  open(eventId, channels, automatic, probeTimeoutMs = null) {
    if (this.closed) return;
    const next = new Map();
    channels.forEach((channel) => {
      if (channel && !next.has(channel.id)) next.set(channel.id, channel);
    });
    const newPage = this.event !== eventId;
    const nextKeys = new Map();
    next.forEach((channel, key) => {
      const old = this.channels.get(key);
      nextKeys.set(
        key,
        old && this.historyKeys.has(key) && this.sameChannel(old, channel)
          ? this.historyKeys.get(key)
          : this.historyKey(channel)
      );
    });
    const changedChannels = !this.sameList(next, nextKeys);
    const changedAutomatic = this.automatic !== automatic || this.probeTimeoutMs !== probeTimeoutMs;
    if (newPage || changedChannels || changedAutomatic) {
      this.cancelCurrent();
      this.completed.clear();
      if (newPage) this.priority = [];
      if (newPage || changedAutomatic) {
        this.pendingRecheck.clear();
        this.requested = automatic;
      } else {
        Array.from(this.pendingRecheck.keys()).forEach((key) => {
          if (!next.has(key) || this.historyKeys.get(key) !== nextKeys.get(key))
            this.pendingRecheck.delete(key);
        });
      }
      this.event = eventId;
      this.historyKeys = nextKeys;
      this.channels = next;
      this.automatic = automatic;
      this.probeTimeoutMs = probeTimeoutMs;
    }
    this.refresh();
  }

  sameChannel(a, b) {
    return a === b || this.historyKey(a) === this.historyKey(b);
  }

  sameList(next, nextKeys) {
    if (next.size !== this.channels.size) return false;
    const a = Array.from(next.keys());
    const b = Array.from(this.channels.keys());
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i] || nextKeys.get(a[i]) !== this.historyKeys.get(a[i])) return false;
    }
    return true;
  }

  // Again for the game's broken, unsure and unchecked streams. False: nothing to do.
  recheck(eventId) {
    if (this.closed || this.event !== eventId || this.rechecking) return false;
    let added = false;
    this.channels.forEach((channel, key) => {
      const previous = this.results.get(key);
      if (needsRecheck(previous) && this.publishable(channel)) {
        const fresh = !this.pendingRecheck.has(key);
        this.pendingRecheck.set(
          key,
          Boolean(
            previous &&
            previous.status === ProbeStatus.UNVERIFIED &&
            previous.detail === PROBE_TIMED_OUT
          )
        );
        if (fresh) {
          this.completed.delete(key);
          added = true;
        }
      }
    });
    if (!added) return false;
    this.refresh();
    return true;
  }

  close(eventId) {
    if (this.event !== eventId) return;
    this.cancelCurrent();
    this.event = null;
    this.channels = new Map();
    this.historyKeys = new Map();
    this.priority = [];
    this.requested = false;
    this.pendingRecheck.clear();
    this.completed.clear();
    this.seed();
  }

  prioritize(keys) {
    if (this.closed) return;
    const seen = new Set();
    this.priority = keys.filter((key) => {
      if (seen.has(key) || !this.channels.has(key)) return false;
      seen.add(key);
      return true;
    });
    this.pump();
  }

  // Something changed (playback, an account, the page): look again.
  refresh() {
    if (this.closed) return;
    this.syncEpoch();
    const checking = this.active?.work.channel;
    if (
      checking &&
      (this.busy() ||
        checking.id === this.playingChannelKey() ||
        this.accountHoldReason(checking) != null)
    ) {
      this.cancelledForPriority = true;
      this.active.signal.cancel();
    }
    if (this.active && !this.publishable(this.active.work.channel)) this.active.signal.cancel();
    this.seed();
    this.pump();
  }

  invalidate() {
    if (this.closed) return;
    this.cancelCurrent();
    this.completed.clear();
    this.pageEpoch = this.epoch();
    this.refresh();
  }

  stop() {
    this.requested = false;
    this.pendingRecheck.clear();
    this.cancelCurrent();
    this.seed();
  }

  // Back on the page after playback: carry on checking.
  resume(eventId) {
    if (this.closed || this.event !== eventId || !this.automatic) return;
    this.requested = true;
    this.refresh();
  }

  dispose() {
    if (this.closed) return;
    this.stop();
    this.closed = true;
    this.event = null;
    this.channels = new Map();
    this.historyKeys = new Map();
    this.completed.clear();
    this.results = new Map();
  }

  cancelCurrent() {
    this.generation += 1;
    if (this.active) this.active.signal.cancel();
  }

  syncEpoch() {
    const next = this.epoch();
    if (this.pageEpoch !== next) {
      this.cancelCurrent();
      this.pageEpoch = next;
      this.completed.clear();
    }
  }

  current(work) {
    return (
      !this.closed &&
      (this.requested || this.pendingRecheck.has(work.key)) &&
      this.event != null &&
      work.generation === this.generation &&
      work.epoch === this.epoch() &&
      this.channels.get(work.key) === work.channel &&
      this.publishable(work.channel)
    );
  }

  async permitted(channel) {
    try {
      return Boolean(await this.canCheck(channel));
    } catch (_) {
      return false;
    }
  }

  pump() {
    if (this.closed) return;
    if (this.running) {
      this.wake = true;
      return;
    }
    this.running = true;
    const loop = async () => {
      try {
        while (!this.closed) {
          this.wake = false;
          const more = await this.step();
          if (!more && !this.wake) break;
        }
      } finally {
        this.running = false;
      }
    };
    loop().catch(() => {
      this.running = false;
    });
  }

  nextQueued() {
    const order = this.priority.concat(Array.from(this.channels.keys()));
    for (let i = 0; i < order.length; i += 1) {
      const channel = this.channels.get(order[i]);
      if (channel && this.results.get(order[i])?.status === ProbeStatus.QUEUED) return channel;
    }
    return null;
  }

  // One round of Android's worker loop: false when there's nothing to do now.
  async step() {
    this.syncEpoch();
    this.seed();
    const channel = this.nextQueued();
    if (!channel) return false;
    const key = channel.id;
    const work = { key, channel, epoch: this.pageEpoch, generation: this.generation };
    const allowed = await this.permitted(channel);
    if (!this.current(work)) return true;
    if (!allowed) {
      this.pendingRecheck.delete(key);
      this.completed.set(key, deferred("Channel is no longer available"));
      return true;
    }
    const historyKey = this.historyKeys.get(key);
    const saved = this.pendingRecheck.has(key) ? null : this.cache.find(historyKey, this.now());
    if (saved) {
      this.completed.set(key, saved);
      return true;
    }
    if (this.busy()) {
      this.seed();
      return false;
    }
    if (key === this.playingChannelKey() || this.accountHoldReason(channel) != null) return true;
    const retryTimeout = this.pendingRecheck.get(key) === true;
    this.results.set(key, probeResult(ProbeStatus.CHECKING));
    this.publish();
    const signal = probeSignal();
    this.cancelledForPriority = false;
    this.active = { work, signal };
    const limit = this.probeTimeoutMs;
    let budgetExpired = false;
    let result;
    let wasCancelled = false;
    let watch = null;
    try {
      result = await new Promise((resolve, reject) => {
        let timer = null;
        signal.onCancel(() => {
          if (timer != null) clearTimeout(timer);
          reject(Object.assign(new Error("cancelled"), { name: PROBE_CANCELLED }));
        });
        if (limit != null)
          timer = setTimeout(() => {
            budgetExpired = true;
            resolve(probeResult(ProbeStatus.UNVERIFIED, { detail: PROBE_TIMED_OUT }));
            signal.cancel();
          }, limit);
        // Playback, a closed page or a busy account stops the check at once.
        watch = setInterval(() => {
          if (this.busy() || this.accountHoldReason(channel) != null) {
            this.cancelledForPriority = true;
            signal.cancel();
          } else if (!this.current(work)) signal.cancel();
        }, this.watchMs);
        Promise.resolve()
          .then(() => this.engine.check(channel, { retryTimeout, signal }))
          .then(
            (value) => {
              if (timer != null) clearTimeout(timer);
              resolve(value);
            },
            (error) => {
              if (timer != null) clearTimeout(timer);
              reject(error);
            }
          );
      });
    } catch (error) {
      if (error && error.name === PROBE_CANCELLED) wasCancelled = true;
      else result = probeResult(ProbeStatus.UNVERIFIED);
    } finally {
      if (watch != null) clearInterval(watch);
      if (this.active && this.active.signal === signal) this.active = null;
      signal.cancel();
    }
    if (wasCancelled && !budgetExpired) {
      if (
        this.current(work) &&
        !this.busy() &&
        !this.cancelledForPriority &&
        this.accountHoldReason(channel) == null
      ) {
        this.pendingRecheck.delete(key);
        this.completed.set(key, deferred("Check cancelled"));
      }
      return true;
    }
    if (!this.current(work) || !(await this.permitted(channel)) || !this.current(work)) {
      if (this.current(work)) {
        this.pendingRecheck.delete(key);
        this.completed.set(key, deferred("Channel changed; check again"));
      }
      return true;
    }
    // Playback or an account change can race a check that just finished.
    if (this.cancelledForPriority || this.accountHoldReason(channel) != null) return true;
    const observed = {
      ...result,
      checkedAtMs: result.checkedAtMs > 0 ? result.checkedAtMs : this.now()
    };
    const rechecked = this.pendingRecheck.delete(key);
    // A shortened check isn't a full result for later pages.
    this.completed.set(
      key,
      budgetExpired ? observed : this.cache.remember(historyKey, observed, this.now(), rechecked)
    );
    this.seed();
    return true;
  }

  seed() {
    const waiting = (this.requested || this.pendingRecheck.size > 0) && this.busy();
    const playing = this.playingChannelKey();
    const time = this.now();
    const values = new Map();
    let blocked = false;
    this.channels.forEach((channel, key) => {
      if (!this.publishable(channel)) {
        this.pendingRecheck.delete(key);
        this.completed.delete(key);
        return;
      }
      const historyKey = this.historyKeys.get(key);
      const pageResult = this.completed.get(key) || null;
      const shared = this.pendingRecheck.has(key) ? null : this.cache.find(historyKey, time);
      const previous =
        shared && (shared.failedOver || pageResult?.failedOver) ? shared : pageResult || shared;
      if (previous) this.completed.set(key, previous);
      let observed = this.observation(channel);
      if (observed) {
        const savedRate =
          previous && previous.width === observed.width && previous.height === observed.height
            ? previous.frameRate
            : 0;
        observed = {
          ...observed,
          checkedAtMs: observed.checkedAtMs > 0 ? observed.checkedAtMs : time,
          frameRate: observed.frameRate > 0 ? observed.frameRate : savedRate || 0
        };
        if (observed.status === ProbeStatus.WORKING) {
          this.pendingRecheck.delete(key);
          this.completed.set(key, this.cache.remember(historyKey, observed, time));
        }
      }
      let value =
        observed && (!previous || !previous.failedOver || observed.playbackVerified)
          ? observed
          : previous;
      if (!value) {
        if (!this.requested && !this.pendingRecheck.has(key)) value = null;
        else if (waiting) {
          value = deferred("Video playing");
          blocked = true;
        } else if (key === playing) value = deferred("Video info pending");
        else {
          const reason = this.accountHoldReason(channel);
          if (reason != null)
            value = probeResult(ProbeStatus.DEFERRED, { detail: reason, waitingForAccount: true });
          else
            value = probeResult(
              this.active && this.active.work.key === key && this.current(this.active.work)
                ? ProbeStatus.CHECKING
                : ProbeStatus.QUEUED
            );
        }
      }
      if (value) values.set(key, value);
    });
    this.results = values;
    this.blockedByPlayback = blocked;
    let rechecking = false;
    this.pendingRecheck.forEach((_, key) => {
      if (!values.get(key)?.waitingForAccount) rechecking = true;
    });
    this.rechecking = rechecking;
    this.publish();
  }

  publish() {
    const next = `${signature(this.results)}|${this.blockedByPlayback}|${this.rechecking}`;
    if (next === this.lastSignature) return;
    this.lastSignature = next;
    try {
      this.onChange();
    } catch (_) {
      // A page that went away doesn't stop the checks.
    }
  }
}
