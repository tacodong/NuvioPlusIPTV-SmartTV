// Sports (Nuvio + IPTV): the games on the Sports page and the channels found
// for them. Like the Android app (SportsRepository.kt): the region's leagues
// from ESPN for yesterday to a week ahead, live games refreshed every minute
// while the page is open, and the active playlist searched for each game.

import { LocalStore } from "../../core/storage/localStore.js";
import { LiveTvSources } from "../data/liveTvSources.js";
import { LiveTvRepository } from "../data/liveTvRepository.js";
import { LiveTvGuide } from "../data/liveTvGuide.js";
import { shownLeagues } from "./sportsCatalog.js";
import { easternDayKey, fetchScoreboard, GameState } from "./sportsFeeds.js";
import { candidateChannels, matchChannels } from "./sportsMatcher.js";

const SETTINGS_KEY = "nuvioIptv.sportsSettings.v1";
const HOUR = 3600000;
export const DAYS_BACK = 7;
export const DAYS_AHEAD = 7;
const FULL_REFRESH_MS = 15 * 60 * 1000;
const PARALLEL = 6;
const GUIDE_CHECKS = 16;

let state = {
  days: new Map(), // ESPN day ("yyyyMMdd") -> { leagues: Map(league id -> events), loadedAt }
  loading: new Map(), // ESPN day -> promise
  errors: 0,
  version: 0
};
let matchState = { key: "", matches: new Map(), at: 0 };
const listeners = new Set();

function notify() {
  state.version += 1;
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (_) {
      // A page that went away shouldn't stop the rest.
    }
  });
}

// ESPN's day for a day on this TV (its middle, so time zones line up).
function dayKeyOf(offset) {
  return easternDayKey(dayStart(offset) + 12 * HOUR);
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
    const saved = LocalStore.get(SETTINGS_KEY, null);
    return saved && typeof saved === "object" ? saved : {};
  },

  updateSettings(change) {
    const next = { ...this.settings(), ...change };
    LocalStore.set(SETTINGS_KEY, next);
    matchState.key = "";
    notify();
    return next;
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  version() {
    return state.version;
  },

  isLoading() {
    return state.loading.size > 0;
  },

  dayLoaded(offset) {
    return Boolean(state.days.get(dayKeyOf(offset))?.loadedAt);
  },

  failedAll() {
    return state.loading.size === 0 && state.errors > 0 && this.events().length === 0;
  },

  // Every game known, each once (the latest answer wins).
  events() {
    const byId = new Map();
    Array.from(state.days.keys())
      .sort()
      .forEach((key) =>
        state.days.get(key).leagues.forEach((list) => list.forEach((ev) => byId.set(ev.id, ev)))
      );
    return Array.from(byId.values());
  },

  // The shown leagues for these days (offsets from today), a request a league
  // a day: ESPN turns down a range of days. Today goes first.
  loadDays(offsets, { force = false } = {}) {
    const leagues = shownLeagues(this.settings());
    const jobs = [];
    offsets.forEach((offset) => {
      const key = dayKeyOf(offset);
      if (state.loading.has(key)) {
        jobs.push(state.loading.get(key));
        return;
      }
      const day = state.days.get(key);
      if (!force && day?.loadedAt && Date.now() - day.loadedAt < FULL_REFRESH_MS) return;
      const entry = day || { leagues: new Map(), loadedAt: 0 };
      state.days.set(key, entry);
      const promise = runLimited(leagues, PARALLEL, async (league) => {
        try {
          entry.leagues.set(league.id, await fetchScoreboard(league, key, key));
        } catch (_) {
          state.errors += 1;
        }
        notify();
      }).then(() => {
        const shown = new Set(leagues.map((league) => league.id));
        Array.from(entry.leagues.keys()).forEach((id) => {
          if (!shown.has(id)) entry.leagues.delete(id);
        });
        entry.loadedAt = Date.now();
        state.loading.delete(key);
        notify();
      });
      state.loading.set(key, promise);
      jobs.push(promise);
    });
    return Promise.all(jobs);
  },

  // Yesterday, today and tomorrow, as Android loads them first.
  load({ force = false } = {}) {
    state.errors = 0;
    return this.loadDays([0, -1, 1], { force });
  },

  // Today's scoreboard again for leagues with a game on or about to start.
  async refreshLive(now = Date.now()) {
    const key = easternDayKey(now);
    const today = state.days.get(key);
    if (!today || state.loading.has(key)) return;
    const busy = [];
    this.events().forEach((ev) => {
      const soon =
        ev.state === GameState.PRE && ev.startMs <= now + 15 * 60000 && ev.startMs > now - 6 * HOUR;
      if ((ev.state === GameState.LIVE || soon) && busy.indexOf(ev.leagueId) === -1)
        busy.push(ev.leagueId);
    });
    if (!busy.length) return;
    const leagues = shownLeagues(this.settings()).filter(
      (league) => busy.indexOf(league.id) !== -1
    );
    await runLimited(leagues, PARALLEL, async (league) => {
      try {
        today.leagues.set(league.id, await fetchScoreboard(league, key, key));
      } catch (_) {
        // Keep the last scores; the next round tries again.
      }
    });
    matchState.key = "";
    notify();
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
    if (data) LiveTvGuide.attach(source, data);
    matchState.key = "";
    return data;
  },

  // Channels for every game in the search window, best first (kept until
  // the games, the playlist or the guide change).
  matches(now = Date.now()) {
    const data = this.playlist();
    if (!data?.channels?.length) return new Map();
    const guide = LiveTvGuide.status();
    const key = `${state.version}|${data.loadedAt}|${guide?.status || ""}|${guideVersion}`;
    if (matchState.key === key && now - matchState.at < 60000) return matchState.matches;
    const matches = matchChannels({
      events: this.events(),
      channels: data.channels,
      programmesFor: (channel) => LiveTvGuide.programmesFor(channel),
      settings: this.settings(),
      now
    });
    matchState = { key, matches, at: now };
    return matches;
  },

  // Xtream guides come a channel at a time: ask for the ones that might show
  // this game, so the next search can tell what they have on.
  checkGuide(event) {
    const data = this.playlist();
    if (!event || !data?.channels?.length) return;
    LiveTvGuide.request(candidateChannels(event, data.channels).slice(0, GUIDE_CHECKS));
  },

  playbackParams(channel) {
    return LiveTvRepository.playbackParams(this.source(), channel, { returnRoute: "sports" });
  }
};

// The guide changes a channel at a time; matching waits for a quiet moment.
let guideVersion = 0;
LiveTvGuide.subscribe(() => {
  guideVersion += 1;
});
