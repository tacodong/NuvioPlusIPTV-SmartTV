// Sports (Nuvio + IPTV): the games on the Sports page and the channels found
// for them. Like the Android app (SportsRepository.kt): the region's leagues
// from ESPN for yesterday to a week ahead, live games refreshed every minute
// while the page is open, and the active playlist searched for each game.

import { LocalStore } from "../../core/storage/localStore.js";
import { withSportsDefaults } from "./sportsFollowsModel.js";
import { LiveTvSources, sourceLabel } from "../data/liveTvSources.js";
import { LiveTvRepository } from "../data/liveTvRepository.js";
import { LiveTvGuide } from "../data/liveTvGuide.js";
import { leagueOf, isShown, shownLeagues } from "./sportsCatalog.js";
import { easternDayKey, fetchScoreboard, GameState } from "./sportsFeeds.js";
import { fetchOtherScoreboard } from "./sportsOtherFeeds.js";
import {
  fixStale,
  SportsScoreRefusals,
  SportsScoreBackoff,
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
import {
  blendListings,
  guideEventsSliced,
  guideTitleExcluded,
  listingAt
} from "./sportsListings.js";
import {
  decorateSports,
  getPublicJson,
  refreshSupplement,
  supplementEvents
} from "./sportsSupplement.js";
import { ADDON_SOURCE, findAddonMatches, liveAddonNames } from "./sportsAddonSource.js";
import { channelSort } from "./sportsChannelSort.js";
import { candidateChannelsSliced, inMatchWindow, matchChannelsSliced } from "./sportsMatcher.js";
import { applyPicks } from "./sportsPickedChannels.js";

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
const EMPTY_CHANNELS = [];
let matchState = { key: "", base: new Map(), eventKeys: new Map(), scanKey: "" };
let matchJob = null;
let fallbackChannels = null;
let addonRevision = 0;
let addonNames = [];
let matchView = null;
let matchInputs = null;
let settingsMemo = null;

function matchEventKey(ev, now) {
  return JSON.stringify([
    ev.id,
    ev.leagueId,
    ev.title,
    ev.startMs,
    ev.endMs,
    ev.hasTime,
    ev.state === "POST" ? (ev.startMs < now - 5 * HOUR ? "old" : "finished") : "open",
    ev.startMs > now - 5 * HOUR,
    ev.broadcasts,
    [ev.away, ev.home].map((s) => s?.team),
    (ev.guideHits || []).map(({ channelId, programme }) => [channelId, programme])
  ]);
}

function scanSettings(settings) {
  return JSON.stringify([
    settings.region,
    settings.preferredGroups,
    settings.backupSourceOrder,
    settings.preferredLanguage,
    settings.bestChannelFirst,
    settings.includeHiddenGroups,
    settings.guideShiftMinutes,
    settings.excludedGuideTitles
  ]);
}
const listeners = new Set();
const delay = createScoreDelay();
const publicSnapshots = new Map();
const addonMatches = new Map();
let diskLoaded = false,
  diskTimer = null,
  delayTimer = null;
let guideMemo = { key: "", events: [] };
let guideJob = null;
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

const refusals = new SportsScoreRefusals();
const backoff = new SportsScoreBackoff();
function usesEspn(league) {
  return league.id.indexOf("cricket/") !== 0 && league.feed !== "milb";
}
function refusalFor(league, now) {
  return refusals.codeFor(league.id, usesEspn(league) ? "ESPN" : "OTHER", now);
}
async function fetchLeague(league, day, now) {
  if (!usesEspn(league)) return fetchOtherScoreboard(league, day, getPublicJson, now);
  const code = refusalFor(league, now);
  if (code) throw Object.assign(new Error("Scoreboard cooling down"), { status: code });
  try {
    const events = await fetchScoreboard(league, day, day);
    refusals.record(league.id, 200, now);
    return events;
  } catch (error) {
    refusals.record(league.id, error?.status, now);
    throw error;
  }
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
    const revision = LocalStore.revision(SETTINGS_KEY);
    if (settingsMemo?.revision !== revision) {
      const saved = typeof localStorage === "undefined" ? null : LocalStore.get(SETTINGS_KEY, null);
      settingsMemo = {
        revision,
        settings: withSportsDefaults({
          scoreDelaySeconds: DEFAULT_SCORE_DELAY_SECONDS,
          ...(saved && typeof saved === "object" ? saved : {})
        })
      };
    }
    return { ...settingsMemo.settings };
  },

  updateSettings(change) {
    const next = { ...this.settings(), ...change };
    if (SCORE_DELAY_CHOICES.indexOf(Number(next.scoreDelaySeconds)) === -1)
      next.scoreDelaySeconds = DEFAULT_SCORE_DELAY_SECONDS;
    LocalStore.set(SETTINGS_KEY, next);
    guideMemo.key = "";
    guideJob = null;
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
    const { channels, version } = this.sportsChannels(settings);
    const sourceId = this.source()?.id;
    const dateKey = sameDateKey(now);
    const revision = guideVersion;
    const guideKey = JSON.stringify([
      sourceId,
      version,
      revision,
      dateKey,
      settings.words,
      settings.excludedGuideTitles,
      settings.guideShiftMinutes,
      settings.region,
      settings.hiddenLeagues,
      settings.includeHiddenGroups,
      settings.blocked
    ]);
    const key = `${state.version}|${Math.floor(now / MINUTE)}|${guideKey}`;
    if (eventMemo?.key === key && (eventMemo.next == null || now < eventMemo.next))
      return eventMemo.events;
    if (guideMemo.key !== guideKey && guideJob?.key !== guideKey) {
      const token = { key: guideKey };
      guideJob = token;
      const valid = () =>
        guideJob === token && revision === guideVersion && this.source()?.id === sourceId;
      setTimeout(async () => {
        try {
          if (!valid()) return;
          const result = await guideEventsSliced(
            [
              channels,
              (ch) => LiveTvGuide.programmesFor(ch),
              shownLeagues(settings),
              settings,
              dayStart(-1, now),
              dayStart(2, now),
              now
            ],
            { isCurrent: valid }
          );
          if (!result || !valid() || this.sportsChannels().version !== version) return;
          const changed = result.length || guideMemo.events.length;
          guideMemo = { key: guideKey, events: result, sourceId };
          if (changed) notify();
        } catch (_) {
          // Keep the previous guide rows until another listing revision arrives.
        } finally {
          if (guideJob === token) guideJob = null;
        }
      }, 0);
    }
    const visible = (e) =>
      e.leagueId === "guide/other" ||
      (leagueOf(e.leagueId) && isShown(leagueOf(e.leagueId), settings));
    const publicList = publicEvents().filter(visible);
    const schedule = supplementEvents()
      .filter(visible)
      .filter((e) => !stalePre(e, now))
      .map((e) => listingAt(e, now));
    const guide =
      guideMemo.sourceId === sourceId ? guideMemo.events.map((e) => listingAt(e, now)) : [];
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
      const needed = leagues.filter(
        (league) =>
          !refusalFor(league, now) &&
          backoff.isDue(league.id, now) &&
          (!allowed || allowed(key, league))
      );
      if (!needed.length && allowed) return;
      owned.push({ key, entry, needed });
      needed.forEach((league) => jobs.push({ key, entry, league }));
    });
    if (owned.length) {
      // One pool for the entire day window; the current day is passed first.
      const successes = new Set();
      const failures = new Set();
      let reachedProvider = false;
      const pending = runLimited(jobs, PARALLEL, async ({ key, entry, league }) => {
        try {
          const fresh = await fetchLeague(league, key, now);
          successes.add(league.id);
          entry.leagues.set(league.id, fresh);
          saveDay(key, league.id, fresh);
        } catch (error) {
          reachedProvider =
            reachedProvider || Number(error?.status) > 0 || error instanceof SyntaxError;
          state.errors += 1;
          if (!refusalFor(league, now)) failures.add(league.id);
          if (entry.leagues.has(league.id)) {
            entry.leagues.set(
              league.id,
              entry.leagues
                .get(league.id)
                .map((event) =>
                  event.state === GameState.LIVE ? { ...event, scoreStale: true } : event
                )
            );
          }
        }
      }).finally(() => {
        backoff.recordBatch(successes, failures, now, reachedProvider);
        owned.forEach(({ key, entry, needed }) => {
          if (
            needed.length === leagues.length &&
            !needed.some((league) => refusalFor(league, now) || failures.has(league.id))
          ) {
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

  // ---- Home's sports rows ---------------------------------------------------
  // The public schedule for some leagues only. Unlike load() and events() it
  // never looks at the playlist or its guide, so Home needs neither for it.

  loadForHome(leagueIds, offsets, { force = false } = {}) {
    restoredDisk();
    const now = Date.now();
    const keys = new Set();
    offsets.forEach((offset) => offsetsFor(offset, now).forEach((key) => keys.add(key)));
    return this.loadKeys(Array.from(keys), {
      force,
      now,
      allowed: (key, league) =>
        leagueIds.has(league.id) && (force || !state.days.get(key)?.leagues.has(league.id))
    });
  },

  homeEvents(leagueIds, now = Date.now()) {
    restoredDisk();
    return publicEvents()
      .filter((ev) => leagueIds.has(ev.leagueId) && !stalePre(ev, now))
      .map((ev) => fixStale(ev, now));
  },

  load({ force = false } = {}) {
    state.errors = 0;
    return this.loadDays([0, -1, 1], { force });
  },

  refreshLive(now = Date.now()) {
    if (state.liveJob) return state.liveJob;
    this.requestGuideSports(this.sportsChannels());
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
      if (!isBusy && haveData && !backoff.pending(l.id) && now - fullAt < FULL_REFRESH_MS)
        return false;
      const days = daysToFetch(all, isBusy, haveData, fullAt, now);
      if (days.length === all.length) fullDays.add(l.id);
      return days.indexOf(key) !== -1 || Boolean(busyDays.get(l.id)?.has(key));
    };
    state.liveJob = Promise.all([
      this.loadKeys([today, all[0], all[2]], { force: true, now, allowed: isDue }),
      auxiliary(now, false)
    ])
      .then((result) => {
        fullDays.forEach((id) => {
          if (
            all.every((day) => state.days.get(day)?.leagues.has(id)) &&
            backoff.isDue(id, now) &&
            !refusalFor(leagueOf(id), now)
          )
            state.lastFull.set(id, now);
        });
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

  sourceFor(channel) {
    // An add-on's stream belongs to no playlist (or its login).
    if (channel?.sourceId === ADDON_SOURCE)
      return { id: ADDON_SOURCE, type: "m3u", name: channel.sourceName || "" };
    return (channel?.sourceId && LiveTvSources.get?.(channel.sourceId)) || this.source();
  },

  // The playlists and add-ons Sports finds channels in, for Channel Order.
  // others: playlists it leaves out (only the one Live TV shows is used, and
  // Sports Hub Only ones).
  channelSources() {
    const used = LiveTvSources.forSports();
    return {
      playlists: used.map((source) => ({ id: source.id, name: sourceLabel(source) })),
      addons: addonNames,
      others: LiveTvSources.list().length - used.length
    };
  },

  async loadAddonNames() {
    const names = await liveAddonNames().catch(() => null);
    if (!names || names.join("\n") === addonNames.join("\n")) return;
    addonNames = names;
    notify();
  },

  sportsChannels(settings = this.settings()) {
    const includeHidden = Boolean(settings.includeHiddenGroups);
    if (typeof LiveTvRepository.sportsChannels === "function")
      return LiveTvRepository.sportsChannels({ includeHidden });
    const data = this.playlist();
    const channels = data?.channels || EMPTY_CHANNELS;
    const version = `${data?.sourceId || ""}|${data?.loadedAt || 0}|${includeHidden}`;
    if (includeHidden || typeof LiveTvRepository.isHidden !== "function")
      return { channels, version };
    if (fallbackChannels?.input === channels && fallbackChannels.version === version)
      return fallbackChannels;
    fallbackChannels = {
      input: channels,
      version,
      channels: channels.filter((ch) => !LiveTvRepository.isHidden(ch))
    };
    return fallbackChannels;
  },

  playlist() {
    const source = this.source();
    return source ? LiveTvRepository.getLoaded(source.id) : null;
  },

  async loadPlaylist({ force = false } = {}) {
    if (typeof LiveTvRepository.loadForSports === "function") {
      await LiveTvRepository.loadForSports({ force });
      const data = this.playlist();
      const source = this.source();
      if (source && data) LiveTvGuide.attach(source, data);
      this.requestGuideSports(this.sportsChannels());
      guideMemo.key = "";
      notify();
      return data;
    }
    const source = this.source();
    if (!source) return null;
    const data = await LiveTvRepository.load(source, { force });
    if (data && this.source()?.id === source.id) {
      LiveTvGuide.attach(source, data);
      this.requestGuideSports(data);
    }
    guideMemo.key = "";
    notify();
    return data;
  },

  requestGuideSports(data) {
    if (
      !data?.channels?.length ||
      (this.warmedChannels === data.channels && Date.now() < this.warmUntil)
    )
      return;
    this.warmedChannels = data.channels;
    const xml = new Map();
    const sources =
      typeof LiveTvSources.forSports === "function" ? LiveTvSources.forSports() : [this.source()];
    sources.forEach((source) => {
      if (source?.type === "m3u" && source.sportsOnly) xml.set(source.id, null);
    });
    // Xtream only exposes a per-channel short EPG. Warm the clearly sports
    // channels in its existing bounded queue; never crawl an entire provider.
    const seen = new Set();
    const sports =
      /\b(sports?|espn\d*|bein|dazn|tnt|tsn\d*|supersport|willow|eurosport|wwe|darts|snooker|rugby|cricket)\b/i;
    const picks = [];
    for (const ch of data.channels) {
      if (xml.get(ch.sourceId) === null) xml.set(ch.sourceId, ch);
      if (picks.length >= 48 || ch.streamId == null || !sports.test(`${ch.name} ${ch.group || ""}`))
        continue;
      const base = String(ch.name)
        .replace(/\b(fhd|uhd|hd|sd|4k|hevc|backup|vip)\b/gi, "")
        .trim()
        .toLowerCase();
      const key = `${ch.sourceId || ""}|${base}`;
      if (seen.has(key)) continue;
      seen.add(key);
      picks.push(ch);
    }
    LiveTvGuide.request(picks.concat(Array.from(xml.values()).filter(Boolean)));
    this.warmUntil = Date.now() + MINUTE;
  },

  // Channels for every game in the search window, best first (kept until
  // the games, the playlist or the guide change).
  isMatching() {
    return matchJob !== null;
  },

  matches(now = Date.now()) {
    const settings = this.settings();
    const revision = LocalStore.revision(SETTINGS_KEY);
    const sourceId = this.source()?.id;
    const { channels, version } = this.sportsChannels(settings);
    const events = this.events(now);
    const minute = Math.floor(now / MINUTE);
    const guides = guideVersion;
    if (
      matchView?.inputs === matchInputs &&
      matchInputs &&
      matchInputs.events === events &&
      matchInputs.minute === minute &&
      matchInputs.version === version &&
      matchInputs.revision === revision &&
      matchInputs.guides === guides &&
      matchInputs.channels === channels &&
      matchInputs.sourceId === sourceId &&
      matchView.base === matchState.base &&
      matchView.addonRevision === addonRevision &&
      now >= matchView.at &&
      now < matchView.addonExpiry &&
      (matchInputs.key === matchState.key || matchInputs.key === matchJob?.key)
    )
      return matchView.matches;
    if (
      !matchInputs ||
      matchInputs.events !== events ||
      matchInputs.minute !== minute ||
      matchInputs.version !== version ||
      matchInputs.revision !== revision ||
      matchInputs.guides !== guides ||
      matchInputs.channels !== channels ||
      matchInputs.sourceId !== sourceId
    ) {
      const options = scanSettings(settings);
      const eligible = events.filter((ev) => inMatchWindow(ev, now));
      const eventKeys = new Map(eligible.map((ev) => [ev.id, matchEventKey(ev, now)]));
      const scanKey = JSON.stringify([sourceId, version, guides, options]);
      // Untimed events can disambiguate each other (e.g. overlapping tournaments).
      const coupled = eligible.some(
        (ev) =>
          !ev.hasTime ||
          (leagueOf(ev.leagueId)?.kind === "EVENT" && leagueOf(ev.leagueId)?.sport === "RACING")
      );
      const key = JSON.stringify([
        scanKey,
        Array.from(eventKeys.values()),
        coupled ? Math.floor(now / MINUTE) : 0
      ]);
      matchInputs = {
        events,
        minute,
        version,
        revision,
        guides,
        channels,
        sourceId,
        eligible,
        eventKeys,
        options,
        scanKey,
        coupled,
        key
      };
    }
    const { eligible, eventKeys, options, scanKey, coupled, key } = matchInputs;
    if (key !== matchState.key && key !== matchJob?.key) {
      const previous = matchState;
      const reusable = !coupled && !previous.coupled && scanKey === previous.scanKey;
      const needed = reusable
        ? eligible.filter((ev) => previous.eventKeys.get(ev.id) !== eventKeys.get(ev.id))
        : eligible;
      const token = { key };
      matchJob = token;
      const isCurrent = () => {
        if (matchJob !== token || guideVersion !== guides || this.source()?.id !== sourceId)
          return false;
        const currentSettings = this.settings();
        const current = this.sportsChannels(currentSettings);
        return (
          scanSettings(currentSettings) === options &&
          current.version === version &&
          current.channels === channels
        );
      };
      // Keep the complete old map until the replacement is ready. Start on the
      // next task so subscribers can render the loading indicator first.
      setTimeout(async () => {
        try {
          if (!isCurrent()) return;
          const excluded = settings.excludedGuideTitles;
          const shift = (Number(settings.guideShiftMinutes) || 0) * MINUTE;
          const fresh =
            needed.length && channels.length
              ? await matchChannelsSliced(
                  {
                    events: needed,
                    guideRevision: scanKey,
                    channels,
                    programmesFor: (channel) => {
                      const list = LiveTvGuide.programmesFor(channel);
                      if (!list?.length || !shift) return list;
                      return list.map((p) => ({
                        ...p,
                        start: p.start + shift,
                        end: p.end + shift
                      }));
                    },
                    isGuideTitleExcluded: (title) =>
                      excluded?.length && guideTitleExcluded(title, excluded),
                    settings: { ...settings, blocked: [] },
                    now
                  },
                  { isCurrent: () => matchJob === token && guideVersion === guides }
                )
              : new Map();
          if (!fresh || !isCurrent()) return;
          const base = new Map();
          eligible.forEach((ev) => {
            const list =
              reusable && previous.eventKeys.get(ev.id) === eventKeys.get(ev.id)
                ? previous.base.get(ev.id)
                : fresh.get(ev.id);
            if (list?.length) base.set(ev.id, list);
          });
          matchState = { key, scanKey, base, eventKeys, coupled };
        } catch (_) {
          // A guide/provider refresh can invalidate the captured channels mid-scan.
        } finally {
          if (matchJob === token) {
            matchJob = null;
            notify();
          }
        }
      }, 0);
    } else if (key === matchState.key && matchJob && matchJob.key !== key) {
      matchJob = null;
    }
    // User picks and blocks are immediate. Never apply them to the underlying
    // complete scan, so removing a pick can restore a normal channel match.
    const blocked = new Set(settings.blocked || []);
    const addonExpiry = Array.from(addonMatches.values()).reduce((next, entry) => {
      const expiry = entry.at + 2 * MINUTE;
      return expiry > now ? Math.min(next, expiry) : next;
    }, Infinity);
    const matches = new Map();
    matchState.base.forEach((list, id) => {
      const kept = list.filter(
        (m) => !blocked.has(m.channel.id) && !blocked.has(`${id}|${m.channel.id}`)
      );
      if (kept.length) matches.set(id, kept);
    });
    applyPicks(matches, events, channels, sourceId, settings);
    addonMatches.forEach((entry, id) => {
      if (!entry.list || now - entry.at >= 2 * MINUTE) return;
      const extra = entry.list.filter((m) => !blocked.has(`${id}|${m.channel.id}`));
      if (extra.length)
        matches.set(
          id,
          [...(matches.get(id) || []), ...extra].sort((a, b) => b.score - a.score)
        );
    });
    // Your channel order (Android orders a game's channels here too), so
    // reminders, the game panel and Multiview follow it like the game page.
    const sort = channelSort(settings);
    if (sort.enabled)
      matches.forEach((list, id) =>
        matches.set(
          id,
          sort.ordered(list, (m) => m.quality?.height || 0)
        )
      );
    matchView = {
      base: matchState.base,
      inputs: matchInputs,
      addonRevision,
      addonExpiry,
      at: now,
      matches
    };
    return matches;
  },

  // Xtream guides come a channel at a time: ask for the ones that might show
  // this game, so the next search can tell what they have on.
  checkGuide(event) {
    const data = this.sportsChannels();
    if (!event) return;
    if (data?.channels?.length)
      void candidateChannelsSliced(event, data.channels, {
        isCurrent: () => this.sportsChannels().version === data.version
      }).then((channels) => {
        if (channels && this.sportsChannels().version === data.version)
          LiveTvGuide.request(channels.slice(0, GUIDE_CHECKS));
      });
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
        if (changed) {
          addonRevision += 1;
          notify();
        }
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
    return LiveTvRepository.playbackParams(this.sourceFor(channel), channel, {
      returnRoute: "sports"
    });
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
