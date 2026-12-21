// Sports (Nuvio + IPTV): the games on the Sports page and the channels found
// for them. Like the Android app (SportsRepository.kt): the region's leagues
// from ESPN for yesterday to a week ahead, live games refreshed every minute
// while the page is open, and the active playlist searched for each game.

import { LocalStore } from "../../core/storage/localStore.js";
import { withSportsDefaults } from "./sportsFollowsModel.js";
import { LiveTvSources } from "../data/liveTvSources.js";
import { LiveTvRepository } from "../data/liveTvRepository.js";
import { LiveTvGuide } from "../data/liveTvGuide.js";
import { leagueOf, isShown, shownLeagues } from "./sportsCatalog.js";
import { easternDayKey, fetchScoreboard, GameState } from "./sportsFeeds.js";
import { fetchOtherScoreboard } from "./sportsOtherFeeds.js";
import {
  fixStale,
  stalePre,
  createScoreDelay,
  daysToFetch,
  readFeedDisk,
  writeFeedDisk,
  DISK_MAX_AGE,
  DEFAULT_SCORE_DELAY_SECONDS,
  SCORE_DELAY_CHOICES,
  HOUR,
  MINUTE
} from "./sportsFeedPolicy.js";
import { blendListings, guideEvents, guideTitleExcluded, listingAt } from "./sportsListings.js";
import {
  decorateSports,
  getPublicJson,
  refreshSupplement,
  supplementEvents
} from "./sportsSupplement.js";
import { ADDON_SOURCE, findAddonMatches } from "./sportsAddonSource.js";
import { candidateChannels, matchChannels } from "./sportsMatcher.js";
import { applyPicks, picksSignature } from "./sportsPickedChannels.js";

const SETTINGS_KEY = "nuvioIptv.sportsSettings.v1";
export { SCORE_DELAY_CHOICES, scoreDelayLabel } from "./sportsFeedPolicy.js";
export const DAYS_BACK = 7;
export const DAYS_AHEAD = 7;
const FULL_REFRESH_MS = 20 * MINUTE;
const PARALLEL = 6;
const GUIDE_CHECKS = 16;

let state = {
  days: new Map(), // ESPN day ("yyyyMMdd") -> { leagues: Map(league id -> events), loadedAt }
  loading: new Map(), // ESPN day -> promise
  errors: 0,
  lastFull: new Map(),
  liveJob: null,
  version: 0
};
let matchState = { key: "", matches: new Map(), at: 0 };
const listeners = new Set();
const delay = createScoreDelay();
const publicSnapshots = new Map();
const addonMatches = new Map();
let diskLoaded = false,
  diskTimer = null,
  delayTimer = null;
let guideMemo = { key: "", events: [] };
let eventMemo = null;

function restoredDisk() {
  if (diskLoaded) return;
  diskLoaded = true;
  readFeedDisk().forEach((row) => {
    const league = leagueOf(row.league);
    if (
      !league ||
      row.events.some((e) => !e || e.leagueId !== row.league || !Number.isFinite(e.startMs))
    )
      return;
    publicSnapshots.set(`${row.day}|${row.league}`, row);
    const day = state.days.get(row.day) || { leagues: new Map(), loadedAt: 0, signature: "" };
    day.leagues.set(
      row.league,
      row.events.filter((e) => !stalePre(e, Date.now()))
    );
    state.days.set(row.day, day);
  });
}

function saveDay(day, league, events) {
  const at = Date.now();
  publicSnapshots.set(`${day}|${league}`, { day, league, events, at });
  if (diskTimer) return;
  diskTimer = setTimeout(() => {
    diskTimer = null;
    publicSnapshots.forEach((r, k) => {
      if (at - r.at > DISK_MAX_AGE) publicSnapshots.delete(k);
    });
    const today = easternDayKey(at);
    const rows = Array.from(publicSnapshots.values()).sort(
      (a, b) => Number(b.day === today) - Number(a.day === today) || b.at - a.at
    );
    writeFeedDisk(rows);
  }, 1000);
}

function fetchLeague(league, day, now) {
  return league.id.indexOf("cricket/") === 0 || league.feed === "milb"
    ? fetchOtherScoreboard(league, day, getPublicJson, now)
    : fetchScoreboard(league, day, day);
}
function offsetsFor(offset, now) {
  // The local day can straddle two ESPN dates. Use each Eastern date once.
  const first = easternDayKey(dayStart(offset, now));
  const last = easternDayKey(dayStart(offset + 1, now) - 1);
  return first === last ? [first] : [first, last];
}
function publicEvents() {
  const byId = new Map();
  state.days.forEach((day, key) =>
    day.leagues.forEach((list) =>
      list.forEach((ev) => {
        if (!byId.has(ev.id) || easternDayKey(ev.startMs) === key) byId.set(ev.id, ev);
      })
    )
  );
  return Array.from(byId.values());
}
function auxiliary(now, force) {
  return refreshSupplement({ now, force, events: publicEvents(), runLimited, onChange: notify });
}
function scoreLeagues(settings) {
  return shownLeagues(settings).filter((l) => !l.guideOnly && l.feed !== "tsdb");
}
function sameDateKey(now) {
  return String(dayStart(0, now));
}

function notify() {
  eventMemo = null;
  state.version += 1;
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (_) {
      // A page that went away shouldn't stop the rest.
    }
  });
}

export function dayStart(offset, now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.getTime();
}

async function runLimited(items, limit, task) {
  let next = 0;
  const workers = [];
  for (let i = 0; i < Math.min(limit, items.length); i += 1) {
    workers.push(
      (async () => {
        while (next < items.length) {
          const item = items[next];
          next += 1;
          await task(item);
        }
      })()
    );
  }
  await Promise.all(workers);
}

export const SportsRepository = {
  settings() {
    const saved = typeof localStorage === "undefined" ? null : LocalStore.get(SETTINGS_KEY, null);
    // Android's defaults for anything never saved (SportsSettings).
    return withSportsDefaults({
      scoreDelaySeconds: DEFAULT_SCORE_DELAY_SECONDS,
      ...(saved && typeof saved === "object" ? saved : {})
    });
  },

  updateSettings(change) {
    const next = { ...this.settings(), ...change };
    if (SCORE_DELAY_CHOICES.indexOf(Number(next.scoreDelaySeconds)) === -1)
      next.scoreDelaySeconds = DEFAULT_SCORE_DELAY_SECONDS;
    LocalStore.set(SETTINGS_KEY, next);
    matchState.key = "";
    guideMemo.key = "";
    notify();
    return next;
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size && delayTimer) {
        clearTimeout(delayTimer);
        delayTimer = null;
        eventMemo = null;
      }
    };
  },

  version() {
    return state.version;
  },
  isLoading() {
    return state.loading.size > 0;
  },
  dayLoaded(offset) {
    const now = Date.now();
    const sig = scoreLeagues(this.settings())
      .map((l) => l.id)
      .join("|");
    return offsetsFor(offset, now).every(
      (key) => state.days.get(key)?.signature === sig && state.days.get(key)?.loadedAt
    );
  },
  failedAll() {
    return state.loading.size === 0 && state.errors > 0 && this.events().length === 0;
  },

  events(now = Date.now()) {
    restoredDisk();
    const settings = this.settings();
    const data = this.playlist();
    const source = this.source();
    const dateKey = sameDateKey(now);
    const guideKey = `${data?.sourceId || ""}|${data?.loadedAt || 0}|${guideVersion}|${dateKey}`;
    const key = `${state.version}|${Math.floor(now / MINUTE)}|${guideKey}`;
    if (eventMemo?.key === key && (eventMemo.next == null || now < eventMemo.next))
      return eventMemo.events;
    if (guideMemo.key !== guideKey) {
      guideMemo = {
        key: guideKey,
        events:
          data?.sourceId && data.sourceId === source?.id
            ? guideEvents(
                data.channels,
                (ch) => LiveTvGuide.programmesFor(ch),
                shownLeagues(settings),
                settings,
                dayStart(-1, now),
                dayStart(2, now),
                now
              )
            : []
      };
    }
    const visible = (e) =>
      e.leagueId === "guide/other" ||
      (leagueOf(e.leagueId) && isShown(leagueOf(e.leagueId), settings));
    const publicList = publicEvents().filter(visible);
    const schedule = supplementEvents()
      .filter(visible)
      .filter((e) => !stalePre(e, now))
      .map((e) => listingAt(e, now));
    const guide = guideMemo.events.map((e) => listingAt(e, now));
    const scored = [...publicList, ...schedule.filter((ev) => ev.home && ev.away)];
    const named = schedule.filter((ev) => !ev.home || !ev.away);
    const blended = blendListings(scored, named, guide, settings);
    const unique = Array.from(new Map(blended.map((e) => [e.id, e])).values());
    const active = decorateSports(
      unique.map((e) => fixStale(e, now)),
      settings,
      now
    );
    const { events, nextChangeAt } = delay(active, Number(settings.scoreDelaySeconds) * 1000, now);
    if (delayTimer) {
      clearTimeout(delayTimer);
      delayTimer = null;
    }
    if (listeners.size && nextChangeAt != null)
      delayTimer = setTimeout(
        () => {
          delayTimer = null;
          notify();
        },
        Math.max(1, nextChangeAt - Date.now())
      );
    eventMemo = { key, events, next: nextChangeAt };
    return events;
  },

  loadDays(offsets, { force = false } = {}) {
    restoredDisk();
    const now = Date.now();
    const keys = new Set();
    offsets.forEach((offset) => offsetsFor(offset, now).forEach((k) => keys.add(k)));
    return Promise.all([this.loadKeys(Array.from(keys), { force, now }), auxiliary(now, force)]);
  },

  async loadKeys(keys, { force = false, now = Date.now(), allowed = null } = {}) {
    const leagues = scoreLeagues(this.settings());
    const signature = leagues.map((l) => l.id).join("|");
    const jobs = [],
      existing = [],
      owned = [];
    keys.forEach((key) => {
      if (state.loading.has(key)) {
        existing.push(state.loading.get(key));
        return;
      }
      const entry = state.days.get(key) || { leagues: new Map(), loadedAt: 0, signature: "" };
      if (!force && entry.signature === signature && now - entry.loadedAt < FULL_REFRESH_MS) return;
      state.days.set(key, entry);
      const needed = leagues.filter((league) => !allowed || allowed(key, league));
      if (!needed.length && allowed) return;
      owned.push({ key, entry, needed });
      needed.forEach((league) => jobs.push({ key, entry, league }));
    });
    if (owned.length) {
      // One pool for the entire day window; the current day is passed first.
      const pending = runLimited(jobs, PARALLEL, async ({ key, entry, league }) => {
        try {
          const fresh = await fetchLeague(league, key, now);
          entry.leagues.set(league.id, fresh);
          saveDay(key, league.id, fresh);
        } catch (_) {
          state.errors += 1;
        }
        notify();
      }).finally(() => {
        owned.forEach(({ key, entry, needed }) => {
          if (needed.length === leagues.length) {
            entry.signature = signature;
            entry.loadedAt = Date.now();
          }
          state.loading.delete(key);
        });
        const oldest = easternDayKey(dayStart(-DAYS_BACK - 2, now));
        state.days.forEach((_, k) => {
          if (k < oldest && !state.loading.has(k)) state.days.delete(k);
        });
        notify();
      });
      owned.forEach(({ key }) => state.loading.set(key, pending));
      existing.push(pending);
    }
    await Promise.all(existing);
  },

  load({ force = false } = {}) {
    state.errors = 0;
    return this.loadDays([0, -1, 1], { force });
  },

  refreshLive(now = Date.now()) {
    if (state.liveJob) return state.liveJob;
    this.requestGuideSports(this.playlist());
    const today = easternDayKey(now);
    const d = (offset) => easternDayKey(now + offset * 24 * HOUR);
    const all = [d(-1), today, d(1)];
    const games = publicEvents();
    const busyDays = new Map();
    const busy = new Set(
      games
        .filter(
          (e) =>
            fixStale(e, now).state === GameState.LIVE ||
            (e.state === GameState.PRE &&
              e.startMs >= now - 15 * MINUTE &&
              e.startMs <= now + 10 * MINUTE)
        )
        .map((e) => {
          const keys = busyDays.get(e.leagueId) || new Set();
          keys.add(easternDayKey(e.startMs));
          busyDays.set(e.leagueId, keys);
          return e.leagueId;
        })
    );
    const fullDays = new Set();
    const isDue = (key, l) => {
      const haveData = all.every((k) => state.days.get(k)?.leagues.has(l.id));
      const fullAt =
        state.lastFull.get(l.id) || Math.min(...all.map((k) => state.days.get(k)?.loadedAt || 0));
      const isBusy = busy.has(l.id);
      if (!isBusy && now - fullAt < FULL_REFRESH_MS) return false;
      const days = daysToFetch(all, isBusy, haveData, fullAt, now);
      if (days.length === all.length) fullDays.add(l.id);
      return days.indexOf(key) !== -1 || Boolean(busyDays.get(l.id)?.has(key));
    };
    state.liveJob = Promise.all([
      this.loadKeys([today, all[0], all[2]], { force: true, now, allowed: isDue }),
      auxiliary(now, false)
    ])
      .then((result) => {
        fullDays.forEach((id) => state.lastFull.set(id, now));
        return result;
      })
      .finally(() => {
        state.liveJob = null;
        notify();
      });
    return state.liveJob;
  },

  // ---- your channels --------------------------------------------------------

  source() {
    return LiveTvSources.getActive();
  },

  playlist() {
    const source = this.source();
    return source ? LiveTvRepository.getLoaded(source.id) : null;
  },

  async loadPlaylist() {
    const source = this.source();
    if (!source) return null;
    const data = await LiveTvRepository.load(source);
    if (data && this.source()?.id === source.id) {
      LiveTvGuide.attach(source, data);
      this.requestGuideSports(data);
    }
    guideMemo.key = "";
    matchState.key = "";
    notify();
    return data;
  },

  requestGuideSports(data) {
    if (LiveTvGuide.status()?.kind !== "xtream" || !data?.channels?.length) return;
    // Xtream only exposes a per-channel short EPG. Warm the clearly sports
    // channels in its existing bounded queue; never crawl an entire provider.
    const seen = new Set();
    const sports =
      /\b(sports?|espn\d*|bein|dazn|tnt|tsn\d*|supersport|willow|eurosport|wwe|darts|snooker|rugby|cricket)\b/i;
    const picks = data.channels.filter((ch) => {
      if (ch.streamId == null || !sports.test(`${ch.name} ${ch.group || ""}`)) return false;
      const base = String(ch.name)
        .replace(/\b(fhd|uhd|hd|sd|4k|hevc|backup|vip)\b/gi, "")
        .trim()
        .toLowerCase();
      if (seen.has(base)) return false;
      seen.add(base);
      return true;
    });
    LiveTvGuide.request(picks.slice(0, 48));
  },

  // Channels for every game in the search window, best first (kept until
  // the games, the playlist or the guide change).
  matches(now = Date.now()) {
    const data = this.playlist();
    const settings = this.settings();
    const guide = LiveTvGuide.status();
    const key = `${state.version}|${data?.loadedAt}|${guide?.status || ""}|${guideVersion}|${picksSignature(settings)}`;
    if (matchState.key === key && now - matchState.at < 60000) return matchState.matches;
    const matches = matchChannels({
      events: this.events(now),
      channels: data?.channels || [],
      programmesFor: (channel) => {
        const programmes = LiveTvGuide.programmesFor(channel);
        const excluded = settings.excludedGuideTitles;
        return excluded?.length
          ? programmes?.filter((p) => !guideTitleExcluded(p.title, excluded))
          : programmes;
      },
      settings,
      now
    });
    // Your own picks (Fix channel), for every game: the hub's pill shows them too.
    const events = this.events(now);
    applyPicks(matches, events, data?.channels || [], this.source()?.id, settings);
    const blocked = new Set(settings.blocked || []);
    addonMatches.forEach((entry, id) => {
      if (!entry.list || now - entry.at >= 2 * MINUTE) return;
      const extra = entry.list.filter((m) => !blocked.has(`${id}|${m.channel.id}`));
      if (extra.length)
        matches.set(
          id,
          [...(matches.get(id) || []), ...extra].sort((a, b) => b.score - a.score)
        );
    });
    matchState = { key, matches, at: now };
    return matches;
  },

  // Xtream guides come a channel at a time: ask for the ones that might show
  // this game, so the next search can tell what they have on.
  checkGuide(event) {
    const data = this.playlist();
    if (!event) return;
    if (data?.channels?.length)
      LiveTvGuide.request(candidateChannels(event, data.channels).slice(0, GUIDE_CHECKS));
    if (listeners.size) void this.loadAddonMatches(event);
  },

  loadAddonMatches(event) {
    if (!event) return Promise.resolve([]);
    const now = Date.now();
    const current = addonMatches.get(event.id);
    if (current?.job) return current.job;
    if (current && now - current.at < 90000) return Promise.resolve(current.list);
    if (addonMatches.size > 50) addonMatches.delete(addonMatches.keys().next().value);
    const entry = { at: now, list: current?.list || [], job: null };
    entry.job = findAddonMatches(event, now)
      .catch(() => [])
      .then((list) => {
        const changed = list.length || entry.list.length;
        entry.list = list;
        entry.job = null;
        if (changed) notify();
        return list;
      });
    addonMatches.set(event.id, entry);
    return entry.job;
  },

  playbackParams(channel) {
    if (channel?.sourceId === ADDON_SOURCE) {
      const params = LiveTvRepository.playbackParams({ id: ADDON_SOURCE, type: "m3u" }, channel, {
        returnRoute: "sports"
      });
      if (params && channel.requestHeaders)
        params.streamCandidates[0].behaviorHints = {
          proxyHeaders: { request: channel.requestHeaders }
        };
      return params;
    }
    return LiveTvRepository.playbackParams(this.source(), channel, { returnRoute: "sports" });
  }
};

// The guide changes a channel at a time; matching waits for a quiet moment.
let guideVersion = 0;
let guideNotify = null;
LiveTvGuide.subscribe(() => {
  guideVersion += 1;
  // Batch per-channel Xtream arrivals instead of rescanning the playlist on each one.
  if (listeners.size && !guideNotify)
    guideNotify = setTimeout(() => {
      guideNotify = null;
      notify();
    }, 250);
});
