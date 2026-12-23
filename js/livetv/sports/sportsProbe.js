// Sports (Nuvio + IPTV): stream checks for a game's channels, the parts that
// don't touch the network (Android probe/SportsProbeModels.kt,
// SportsProbeHistory.kt, SportsProbePresentation.kt, SportsProbeOrder.kt,
// SportsRowQuality.kt, SportsProbeFrameRate.kt, SportsProbeAccounts.kt).
// What a check found is transport evidence about one feed, kept apart from
// the guide's say on what's on it. Nothing here is written to disk, and no
// stream link or login is ever kept in a message.

import { channelQuality } from "./sportsMatcher.js";

export const ProbeStatus = {
  QUEUED: "QUEUED",
  CHECKING: "CHECKING",
  WORKING: "WORKING",
  UNAVAILABLE: "UNAVAILABLE",
  UNVERIFIED: "UNVERIFIED",
  PROTECTED: "PROTECTED",
  DEFERRED: "DEFERRED"
};

export const PROBE_TIMED_OUT = "Timed out";
export const PROBE_ACCOUNT_BUSY = "Busy · check later";
export const PROBE_ACCOUNT_WAITING = "Waiting for connection status";
export const PROBE_UNKNOWN_FORMAT = "Unknown stream format";

// { status, width, height, checkedAtMs, detail, playbackVerified, frameRate,
//   failedOver, retryAfterMs, waitingForAccount }
export function probeResult(status, fields = {}) {
  return {
    status,
    width: 0,
    height: 0,
    checkedAtMs: 0,
    detail: null,
    playbackVerified: false,
    frameRate: 0,
    failedOver: false,
    retryAfterMs: 0,
    waitingForAccount: false,
    ...fields
  };
}

export function needsRecheck(result) {
  if (result && result.waitingForAccount) return false;
  if (!result) return true;
  return (
    result.status === ProbeStatus.UNAVAILABLE ||
    result.status === ProbeStatus.UNVERIFIED ||
    result.status === ProbeStatus.QUEUED ||
    result.status === ProbeStatus.DEFERRED
  );
}

// ---- frame rate (SportsProbeFrameRate.kt) -----------------------------------

// Video can arrive in decode order: compare distinct presentation times in
// display order and leave out the two outer gaps. An unsteady or sparse
// cadence stays unknown (0).
export function probeFrameRate(timestampsUs, count = timestampsUs.length) {
  if (count < 9) return 0;
  const seen = {};
  const ordered = [];
  for (let i = 0; i < count; i += 1) {
    const t = timestampsUs[i];
    if (!seen[t]) {
      seen[t] = true;
      ordered.push(t);
    }
  }
  ordered.sort((a, b) => a - b);
  if (ordered.length < 9) return 0;
  const last = ordered.length - 1;
  const meanUs = (ordered[last - 1] - ordered[1]) / (ordered.length - 3);
  const rate = 1000000 / meanUs;
  if (!(rate >= 1 && rate <= 240)) return 0;
  const tolerance = Math.max(1100, meanUs * 0.03);
  for (let i = 2; i < last; i += 1) {
    if (Math.abs(ordered[i] - ordered[i - 1] - meanUs) > tolerance) return 0;
  }
  return rate;
}

// ---- history (SportsProbeHistory.kt) -----------------------------------------

const RETENTION_MS = 60 * 60000;
const MAX_ENTRIES = 128;
const COMPLETED = [
  ProbeStatus.WORKING,
  ProbeStatus.UNAVAILABLE,
  ProbeStatus.UNVERIFIED,
  ProbeStatus.PROTECTED
];

function sameResult(a, b) {
  const keys = Object.keys(a);
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i] !== "checkedAtMs" && a[keys[i]] !== b[keys[i]]) return false;
  }
  return true;
}

// Shared by every game page for as long as the app runs; an hour at most.
export class SportsProbeCache {
  constructor() {
    this.entries = new Map(); // key -> { result, savedAt }, oldest first
    this.backupSwitches = 0;
  }

  find(key, now) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    const age = now - entry.savedAt;
    if (age >= 0 && age < RETENTION_MS) {
      // Most recently used goes last.
      this.entries.delete(key);
      this.entries.set(key, entry);
      return entry.result;
    }
    this.entries.delete(key);
    return null;
  }

  remember(key, result, now, refreshAge = false) {
    if (COMPLETED.indexOf(result.status) === -1) return result;
    const old = this.find(key, now);
    // A stream check can't overturn a playback failure; a new playback can.
    if (old && old.failedOver && !result.playbackVerified) return old;
    const saved = result.playbackVerified
      ? { ...result, playbackVerified: false, detail: null }
      : result;
    if (!refreshAge && old && sameResult(old, saved)) return old;
    this.entries.delete(key);
    this.entries.set(key, { result: saved, savedAt: now });
    while (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value);
    return saved;
  }

  recordBackup(key, now) {
    const previous = this.find(key, now) || probeResult(ProbeStatus.UNAVAILABLE);
    this.entries.delete(key);
    this.entries.set(key, {
      result: {
        ...previous,
        status: ProbeStatus.UNAVAILABLE,
        checkedAtMs: now,
        detail: "Used backup",
        playbackVerified: false,
        failedOver: true
      },
      savedAt: now
    });
    this.backupSwitches += 1;
  }
}

// The cache key: what decides the stream (playlist, channel, its link and
// headers), folded into a short hash so no link is kept as a key.
export function probeHistoryKey(parts) {
  const text = parts
    .map((value) => (value == null ? "-1:" : `${String(value).length}:${value}`))
    .join("");
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    b ^= b >>> 15;
  }
  return `${a.toString(16)}${b.toString(16)}:${text.length}`;
}

// ---- what a channel's picture is (SportsRowQuality.kt) ------------------------

function formatRate(value) {
  const rounded = Math.round(value * 100) / 100;
  return rounded === Math.floor(rounded) ? String(rounded) : String(rounded);
}

export function qualityTier(height) {
  if (height >= 1800) return "4K";
  if (height >= 900) return "FHD";
  if (height >= 650) return "HD";
  if (height > 0) return "SD";
  return null;
}

export function rateBadge(frameRate) {
  return frameRate >= 10 && frameRate <= 240 ? `${Math.round(frameRate)}fps` : null;
}

// { height, frameRate, label, source, sizeMeasured, rateMeasured, tier, rank }
function rowQuality(height, frameRate, label, source, sizeMeasured, rateMeasured) {
  return {
    height,
    frameRate,
    label,
    source,
    sizeMeasured: Boolean(sizeMeasured),
    rateMeasured: Boolean(rateMeasured),
    tier: qualityTier(height),
    rateBadge: rateBadge(frameRate),
    rank: height * 1000 + Math.round(frameRate)
  };
}

// What we can say about this copy's picture, and where it came from.
export function sportsRowQuality(match, probe) {
  const name = match?.channel?.name || "";
  const advertised = channelQuality(name);
  const fallback =
    advertised || (match?.quality && match.quality.height > 0 ? match.quality : null);
  const height = probe ? probe.height || 0 : 0;
  const measured = probe && probe.frameRate >= 1 && probe.frameRate <= 240 ? probe.frameRate : null;
  if (height > 0) {
    const size = probe.width > 0 ? `${probe.width}×${height}` : `${height} lines`;
    const report =
      advertised && advertised.height === height && advertised.frameRate > 0 ? advertised : null;
    const label = measured == null ? size : `${size} · ${formatRate(measured)} fps`;
    const source =
      measured == null && report ? `${formatRate(report.frameRate)} fps reported` : "Measured";
    return rowQuality(
      height,
      measured != null ? measured : report ? report.frameRate : 0,
      label,
      source,
      true,
      measured != null
    );
  }
  if (!fallback) {
    return measured == null
      ? null
      : rowQuality(0, measured, `${formatRate(measured)} fps`, "Measured", false, true);
  }
  const source = "Reported";
  return measured == null
    ? rowQuality(fallback.height, fallback.frameRate, fallback.label, source, false, false)
    : rowQuality(
        fallback.height,
        measured,
        `${formatRate(measured)} fps`,
        `${fallback.label} reported`,
        false,
        true
      );
}

// ---- what the page says (SportsProbePresentation.kt) ----------------------------

function ago(seconds) {
  if (seconds < 60) return null;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}

// A card's check line ("Unavailable · HTTP 404 · 3m ago") and its colour.
export function probeStatusLine(result, now) {
  const status = result ? result.status : null;
  let tone = "dim";
  if (status === ProbeStatus.WORKING) tone = "good";
  else if (status === ProbeStatus.UNAVAILABLE) tone = "bad";
  else if (status === ProbeStatus.UNVERIFIED || status === ProbeStatus.PROTECTED) tone = "warn";
  let word;
  if (status === ProbeStatus.QUEUED) word = "Waiting";
  else if (status === ProbeStatus.CHECKING) word = "Checking…";
  else if (status === ProbeStatus.WORKING) word = result.playbackVerified ? "Playing" : "Working";
  else if (status === ProbeStatus.UNAVAILABLE) word = "Unavailable";
  else if (status === ProbeStatus.UNVERIFIED) word = "Unverified";
  else if (status === ProbeStatus.PROTECTED) word = "Protected";
  else if (status === ProbeStatus.DEFERRED) word = result.waitingForAccount ? null : "On hold";
  else word = "Not checked";
  const unknownSize =
    status === ProbeStatus.WORKING && !(result.height > 0) ? "Size unknown" : null;
  const check = result && !result.playbackVerified ? result : null;
  const detail = check && check.detail ? check.detail : null;
  const age =
    check && check.checkedAtMs > 0
      ? ago(Math.floor(Math.max(0, now - check.checkedAtMs) / 1000))
      : null;
  const text = [word, unknownSize, detail, age].filter(Boolean).join(" · ");
  return { text, tone };
}

// Problems (and account holds) replace the guide line; a working check needs no words.
export function isProbeProblem(result) {
  if (!result) return false;
  return (
    result.status === ProbeStatus.UNAVAILABLE ||
    result.status === ProbeStatus.UNVERIFIED ||
    result.status === ProbeStatus.PROTECTED ||
    result.waitingForAccount
  );
}

// One line for the whole list: "Checking channels…", "7 of 8 working · checked
// 2m ago"… tone "good" when nothing is broken, "warn" otherwise, "dim" while
// checking. Null before anything has been checked.
export function checkSummary(results, now) {
  const done = results.filter(Boolean);
  if (!done.length) return null;
  const isBusy = (r) => r.status === ProbeStatus.QUEUED || r.status === ProbeStatus.CHECKING;
  const busy = done.some(isBusy);
  const working = done.filter((r) => r.status === ProbeStatus.WORKING).length;
  // Only one checked and found broken counts against the list; one the check
  // couldn't finish is "not checked".
  const broken = done.filter((r) => r.status === ProbeStatus.UNAVAILABLE).length;
  if (busy && working + broken === 0) return { text: "Checking channels…", tone: "dim" };
  const total = results.length;
  const notChecked = total - working - broken - done.filter(isBusy).length;
  let count = null;
  if (working === total) count = total === 1 ? "Working" : `All ${total} working`;
  else if (working + broken === 0) count = null;
  else if (broken === 0) count = `${working} working`;
  else count = `${working} of ${working + broken} working`;
  const unchecked = !busy && notChecked > 0 ? `${notChecked} not checked` : null;
  const newest = done.reduce((max, r) => Math.max(max, r.checkedAtMs || 0), 0);
  const seconds = newest > 0 ? Math.floor(Math.max(0, now - newest) / 1000) : -1;
  let age = null;
  if (busy) age = "checking…";
  else if (seconds < 0) age = null;
  else if (seconds < 60) age = "checked just now";
  else if (seconds < 3600) age = `checked ${Math.floor(seconds / 60)}m ago`;
  else age = `checked ${Math.floor(seconds / 3600)}h ago`;
  if (count == null && unchecked == null) return null;
  return {
    text: [count, unchecked, age].filter(Boolean).join(" · "),
    tone: broken === 0 ? "good" : "warn"
  };
}

// The row to tag BEST: of those not found broken, the biggest picture, then
// the smoothest. Null with one row, nothing known, or nothing standing out.
export function bestChannelKey(rows, checks, showChecks = true) {
  if (rows.length < 2) return null;
  const eligible = rows.filter((m) => {
    const result = checks?.get(m.channel.id);
    return !result?.failedOver && !(showChecks && result?.status === ProbeStatus.UNAVAILABLE);
  });
  const visible = (m) => (showChecks ? checks?.get(m.channel.id) : null);
  const health = eligible.reduce((min, m) => Math.min(min, probeHealthRank(visible(m))), Infinity);
  const ranked = eligible
    .filter((m) => probeHealthRank(visible(m)) === health)
    .map((m) => ({ key: m.channel.id, rank: sportsRowQuality(m, visible(m))?.rank || 0 }))
    .filter((q) => q.rank > 0);
  if (!ranked.length) return null;
  const top = ranked.reduce((max, q) => Math.max(max, q.rank), 0);
  if (ranked.length === rows.length && ranked.every((q) => q.rank === top)) return null;
  return ranked.find((q) => q.rank === top).key;
}

// ---- the order of a game's channels (SportsProbeOrder.kt) ------------------------

// Working feeds first, then unchecked ones, then those found broken.
export function probeHealthRank(result) {
  if (result && result.status === ProbeStatus.WORKING) return 0;
  if (result && result.status === ProbeStatus.UNAVAILABLE) return 2;
  return 1;
}

function stableSort(list, compare) {
  return list
    .map((item, index) => ({ item, index }))
    .sort((a, b) => compare(a.item, b.item) || a.index - b.index)
    .map((entry) => entry.item);
}

// A game's channel rows. With checks shown or Best Channel First, every feed
// is its own row (health, then picture quality, decide the order); with your
// channel order set, that order leads and health and quality break ties.
// groups: [[match, ...], ...]; checks: Map channel id -> result.
export function sportsGameChannelRows(groups, checks, automatic, bestChannelFirst, channelSort) {
  const advanced = channelSort && channelSort.enabled ? channelSort : null;
  const failed = new Set();
  checks.forEach((value, key) => {
    if (value && value.failedOver) failed.add(key);
  });
  const failedRows = [];
  let remaining = groups;
  if (failed.size) {
    const seen = new Set();
    groups.forEach((group) =>
      group.forEach((m) => {
        if (failed.has(m.channel.id) && !seen.has(m.channel.id)) {
          seen.add(m.channel.id);
          failedRows.push([m]);
        }
      })
    );
    remaining = groups
      .map((group) => group.filter((m) => !failed.has(m.channel.id)))
      .filter((group) => group.length);
  }
  if (!automatic && !bestChannelFirst && !advanced)
    return failedRows.length ? remaining.concat(failedRows) : groups;
  const seen = new Set();
  const candidates = [];
  remaining.forEach((group) =>
    group.forEach((m) => {
      if (seen.has(m.channel.id)) return;
      seen.add(m.channel.id);
      candidates.push(m);
    })
  );
  const quality = new Map();
  if (bestChannelFirst || advanced) {
    candidates.forEach((m) =>
      quality.set(m.channel.id, sportsRowQuality(m, automatic ? checks.get(m.channel.id) : null))
    );
  }
  const height = (m) => quality.get(m.channel.id)?.height || 0;
  const rate = (m) => quality.get(m.channel.id)?.frameRate || 0;
  const byQuality = (a, b) => height(b) - height(a) || rate(b) - rate(a);
  const byHealth = (a, b) =>
    probeHealthRank(checks.get(a.channel.id)) - probeHealthRank(checks.get(b.channel.id));
  let ranked = candidates;
  if (automatic && bestChannelFirst)
    ranked = stableSort(candidates, (a, b) => byHealth(a, b) || byQuality(a, b));
  else if (automatic) ranked = stableSort(candidates, byHealth);
  else if (bestChannelFirst) ranked = stableSort(candidates, byQuality);
  const ordered = (advanced ? advanced.ordered(ranked, height) : ranked).map((m) => [m]);
  return ordered.concat(failedRows);
}

// ---- provider connections (SportsProbeAccounts.kt) ---------------------------------

const ACCOUNT_REFRESH_MS = 45000;
const ACCOUNT_READS = 2;

// Reads how many connections an account has in use, only when a check would
// share it with something still holding one of its slots.
// readUsage(source) -> Promise<{ active, max } | null>
export class SportsProbeAccounts {
  constructor({
    readUsage,
    onUsageChanged = () => {},
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id)
  }) {
    this.readUsage = readUsage;
    this.onUsageChanged = onUsageChanged;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.reads = new Map(); // account key -> { usage, timer, done }
    this.running = 0;
    this.waiting = [];
  }

  // source: the check's playlist; playingSource: the one holding a slot.
  holdReason(source, playingSource, accountKey = (s) => s && s.id) {
    const account = source ? accountKey(source) : null;
    if (!account) return PROBE_ACCOUNT_WAITING;
    const playing = playingSource ? accountKey(playingSource) : null;
    if (!playing) return PROBE_ACCOUNT_WAITING;
    const local = account === playing;
    const read = this.reads.get(account) || this.readAccount(account, source, local);
    const usage = read.usage;
    if (!read.done || !usage) return PROBE_ACCOUNT_WAITING;
    // The provider's count usually includes our own stream: count it once.
    const active = local ? Math.max(1, usage.active) : usage.active;
    return active >= usage.max ? PROBE_ACCOUNT_BUSY : null;
  }

  readAccount(account, source, local) {
    const read = { usage: null, timer: null, done: false };
    this.reads.set(account, read);
    const start = () => {
      this.running += 1;
      Promise.resolve()
        .then(() => this.readUsage(source))
        .then(
          (usage) => usage,
          () => null
        )
        .then((usage) => {
          this.running -= 1;
          const next = this.waiting.shift();
          if (next) next();
          if (this.reads.get(account) !== read) return;
          read.usage = usage;
          read.done = true;
          this.onUsageChanged();
          // A one-slot account stays busy until our own stream lets go.
          if (local && usage && usage.max === 1) return;
          read.timer = this.setTimer(() => {
            if (this.reads.get(account) === read) {
              this.reads.delete(account);
              this.onUsageChanged();
            }
          }, ACCOUNT_REFRESH_MS);
        });
    };
    if (this.running < ACCOUNT_READS) start();
    else this.waiting.push(start);
    return read;
  }

  reset() {
    this.reads.forEach((read) => {
      if (read.timer != null) this.clearTimer(read.timer);
    });
    this.reads.clear();
    this.waiting = [];
  }
}
