import { sportOf } from "./sportsCatalog.js";
import { GameState } from "./sportsFeeds.js";
import { LocalStore } from "../../core/storage/localStore.js";
export const MINUTE = 60000;
export const HOUR = 60 * MINUTE;
export const FULL_EVERY_MS = 20 * MINUTE;
export const SCORE_DELAY_CHOICES = [0, 15, 30, 60, 120, 180, 300];
export const DEFAULT_SCORE_DELAY_SECONDS = 30;
export function scoreDelayLabel(seconds) {
  return seconds <= 0
    ? "Off"
    : seconds < 60
      ? `${seconds} seconds`
      : seconds === 60
        ? "1 minute"
        : `${seconds / 60} minutes`;
}
export function daysToFetch(all, busy, haveData, lastFullAt, now) {
  return all.length === 3 && busy && haveData && now - lastFullAt < FULL_EVERY_MS ? [all[1]] : all;
}
const MAX_LIVE_HOURS = {
  CRICKET: 144,
  AMERICAN_FOOTBALL: 7,
  BASEBALL: 9,
  BASKETBALL: 6,
  HOCKEY: 6,
  FOOTBALL: 5,
  RUGBY: 5,
  HANDBALL: 5
};
export function stalePre(ev, now) {
  return (
    ev.state === GameState.PRE && ev.hasTime && ev.home && ev.away && now - ev.startMs > 6 * HOUR
  );
}
export function fixStale(ev, now) {
  if (ev.state !== GameState.LIVE || !ev.hasTime) return ev;
  const stale =
    ev.endMs != null
      ? now > ev.endMs + 3 * HOUR
      : ev.home &&
        ev.away &&
        now - ev.startMs > (MAX_LIVE_HOURS[sportOf(ev.leagueId)] || 12) * HOUR;
  if (!stale) return ev;
  const noScore = (s) => (s ? { ...s, score: null, winner: false, onOffense: false } : s);
  return {
    ...ev,
    state: GameState.POST,
    status: "Ended",
    scoreStale: true,
    progress: null,
    situation: null,
    home: noScore(ev.home),
    away: noScore(ev.away)
  };
}
const FIELDS = ["state", "status", "situation", "progress", "standings"];
const SIDE_FIELDS = ["score", "winner", "onOffense", "linescores"];
const sideValues = (side) => side && SIDE_FIELDS.map((k) => side[k]);
const signature = (ev) =>
  JSON.stringify([...FIELDS.map((k) => ev[k]), sideValues(ev.away), sideValues(ev.home)]);
export function createScoreDelay() {
  const history = new Map();
  return (events, delayMs, now) => {
    let nextChangeAt = null;
    if (!(delayMs > 0)) {
      history.clear();
      return { events, nextChangeAt };
    }
    const seen = new Set();
    const delayed = events.map((ev) => {
      const track =
        ev.state === GameState.LIVE ||
        (ev.state === GameState.PRE && ev.startMs <= now + 30 * MINUTE) ||
        (ev.state === GameState.POST && ev.startMs >= now - 12 * HOUR);
      if (!track) return ev;
      seen.add(ev.id);
      const list = history.get(ev.id) || [];
      history.set(ev.id, list);
      const sig = signature(ev);
      if (list[list.length - 1]?.sig !== sig) list.push({ at: now, sig, ev });
      while (list.length > 1 && list[1].at <= now - delayMs) list.shift();
      if (list.length > 1) {
        const due = list[1].at + delayMs;
        if (nextChangeAt == null || due < nextChangeAt) nextChangeAt = due;
      }
      if (sig === list[0].sig) return ev;
      const past = list[0].ev,
        show = { ...ev };
      FIELDS.forEach((k) => {
        show[k] = past[k];
      });
      ["away", "home"].forEach((k) => {
        if (!ev[k] || !past[k]) {
          show[k] = past[k];
          return;
        }
        show[k] = { ...ev[k] };
        SIDE_FIELDS.forEach((f) => {
          show[k][f] = past[k][f];
        });
      });
      return show;
    });
    history.forEach((_, id) => {
      if (!seen.has(id)) history.delete(id);
    });
    return { events: delayed, nextChangeAt };
  };
}

// Parsed public event snapshots only: never save playlist, guide, add-on URLs or credentials.
const DISK_KEY = "nuvioIptv.sportsFeedCache.v1";
const MAX_DISK_CHARS = 450000;
export const DISK_MAX_AGE = 48 * HOUR;
export function readFeedDisk(now = Date.now()) {
  if (typeof localStorage === "undefined") return [];
  const value = LocalStore.get(DISK_KEY, []);
  return Array.isArray(value)
    ? value.filter(
        (row) =>
          row &&
          /^\d{8}$/.test(row.day) &&
          typeof row.league === "string" &&
          Number.isFinite(row.at) &&
          now - row.at <= DISK_MAX_AGE &&
          Array.isArray(row.events)
      )
    : [];
}
export function writeFeedDisk(entries) {
  if (typeof localStorage === "undefined") return;
  const saved = [];
  let size = 2;
  entries.forEach((row) => {
    const line = JSON.stringify(row);
    if (size + line.length + 1 > MAX_DISK_CHARS) return;
    size += line.length + 1;
    saved.push(line);
  });
  try {
    LocalStore.setRaw(DISK_KEY, `[${saved.join(",")}]`);
  } catch (_) {
    /* A full TV cache shouldn't interrupt scores. */
  }
}
export function createFeedCache(load, clock = Date.now) {
  const entries = new Map(),
    pending = new Map();
  let lastSweep = -Infinity;
  return (key, maxAge, retain = maxAge) => {
    const now = clock();
    if (now - lastSweep >= MINUTE) {
      entries.forEach((e, k) => {
        if (now - e.at >= e.retain) entries.delete(k);
      });
      lastSweep = now;
    }
    const old = entries.get(key);
    if (old && now - old.at < maxAge) return Promise.resolve(old.value);
    if (pending.has(key)) return pending.get(key);
    const job = Promise.resolve()
      .then(() => load(key))
      .then((value) => {
        entries.set(key, { value, at: clock(), retain: Math.max(maxAge, retain) });
        return value;
      })
      .finally(() => pending.delete(key));
    pending.set(key, job);
    return job;
  };
}

// Authorization/availability refusals cool down individually; ESPN's rate limit
// applies to its API, not to independent public score providers.
export class SportsScoreRefusals {
  constructor() {
    this.denied = new Map();
    this.rateLimitedUntil = 0;
  }

  codeFor(leagueId, provider, now) {
    if (provider !== "ESPN") return null;
    if (now < this.rateLimitedUntil) return 429;
    const refusal = this.denied.get(leagueId);
    return refusal && now < refusal.retryAt ? refusal.code : null;
  }

  record(leagueId, code, now) {
    if ([401, 403, 451].indexOf(code) !== -1)
      this.denied.set(leagueId, { code, retryAt: now + 2 * MINUTE });
    else if (code === 429)
      this.rateLimitedUntil = Math.max(this.rateLimitedUntil, now + 30 * MINUTE);
    else if (code >= 200 && code < 300) this.denied.delete(leagueId);
  }
}

// Count one failure per league per successful network round, not once per day.
// With no successful request, there is no evidence that the failures are league-specific.
export class SportsScoreBackoff {
  constructor() {
    this.waits = new Map();
  }

  pending(id) {
    return this.waits.has(id);
  }

  isDue(id, now) {
    return now >= (this.waits.get(id)?.retryAt || 0);
  }

  recordBatch(successes, failures, now, reachedProvider = false) {
    if (!successes.size && !reachedProvider) return;
    successes.forEach((id) => {
      if (!failures.has(id)) this.waits.delete(id);
    });
    failures.forEach((id) => {
      const count = Math.min(6, (this.waits.get(id)?.count || 0) + 1);
      const wait = Math.min(FULL_EVERY_MS, MINUTE * Math.pow(2, count - 1));
      this.waits.set(id, { count, retryAt: now + wait });
    });
  }
}
