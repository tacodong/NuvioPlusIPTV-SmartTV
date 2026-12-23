// Live TV on Home: fills the Live TV and Sports rows and keeps them current
// while Home is open (Android: HomeLiveRowsViewModel.kt).
//
// Made for TVs with little memory. A row is a list of positions in the
// playlist that is loaded anyway, never a copy of its channels, and only the
// cards around the highlighted one exist. Nothing starts before Home has drawn,
// nothing at all happens without a row that is turned on, and closing Home
// drops everything but the few cards that are on screen.

import { shownLeagues, sportOf } from "../sports/sportsCatalog.js";
import { SportsRepository } from "../sports/sportsRepository.js";
import { liveEvent } from "../sports/sportsWatch.js";
import { LiveTvChannelPrefs } from "../data/liveTvChannelPrefs.js";
import { HOME_GUIDE_CHANNELS, LiveTvGuide } from "../data/liveTvGuide.js";
import { isLocked } from "../data/liveTvLock.js";
import { LiveTvRecents } from "../data/liveTvRecents.js";
import { ALL_CHANNELS_GROUP, LiveTvRepository } from "../data/liveTvRepository.js";
import { LiveTvSources } from "../data/liveTvSources.js";
import { titleMarks } from "../data/titleMarks.js";
import { formatTime } from "../../ui/screens/sports/sportsParts.js";
import { I18n } from "../../i18n/index.js";
import { HOME_LIVE_ROW, homeGameHtml } from "./homeLiveRowsCards.js";
import { channelHero, gameHero, nextLine } from "./homeLiveRowsHero.js";
import { homeLiveRowKey } from "./homeLiveRowsKeys.js";
import {
  GROUP_PREFIX,
  HomeLiveRowsStore,
  KIND_SPORTS,
  SOURCE_RECENTS
} from "./homeLiveRowsStore.js";
import {
  WINDOW,
  channelPositions,
  isPlaceholder,
  needsListings,
  nowAndNext,
  rowGames,
  rowHasLeague,
  rowTitle,
  samePositions,
  shownPositions,
  windowStart
} from "./homeLiveRowsModel.js";

const TICK_MS = 30000;
const SCORES_MS = 2 * 60 * 1000;
const COLD_DELAY_MS = 1500;
const SETTLE_MS = 400;
// Xtream guides come one channel at a time: a row that needs the listings of
// all its channels looks at this many.
const XTREAM_ROW_CHANNELS = 200;

export function t(key, fallback, params = []) {
  return I18n.t(key, params, { fallback });
}

const entries = new Map(); // row key -> entry, see makeEntry
let host = null; // { onChange(kind), focusedKey(), focusedId(), stride(), isBusy() } while Home is open
let data = null; // the loaded playlist, only while Home is open
let source = null;
let run = 0;
let timers = [];
let ticker = null;
let settleTimer = null;
let scoresAt = 0;
let unsubscribe = [];

function makeEntry(config) {
  const key = homeLiveRowKey(config.id);
  const entry = {
    key,
    config,
    base: null, // positions before listings are looked at
    shown: null, // positions as shown
    games: null,
    checked: false,
    // Shared with every copy Home makes of the row.
    live: { start: 0, spacer: 0, stride: 0, offset: 0, heroFor: null },
    data: { items: [], hasMore: false, supportsSkip: false }
  };
  entry.live.heroFor = (item) => heroFor(entry, item);
  return entry;
}

function channelAt(entry, item) {
  const position = entry.shown?.[item.index];
  const channel = position == null ? null : data?.channels[position];
  return channel && `livetv:${channel.id}` === item.id ? channel : null;
}

function programmesOf(channel) {
  if (isLocked(channel.sourceId, channel)) return [];
  return LiveTvGuide.programmesFor(channel);
}

function heroFor(entry, item) {
  if (!item) return null;
  const now = Date.now();
  if (item.type === "livegame") {
    const ev = entry.games?.find((game) => `livegame:${game.id}` === item.id) || null;
    return ev ? gameHero(item, ev, t) : channelHero(item, { now, t });
  }
  const channel = channelAt(entry, item);
  if (!channel) return channelHero(item, { now, t });
  const { current, next } = nowAndNext(programmesOf(channel), now);
  return channelHero(item, {
    channel,
    current: isPlaceholder(current) ? null : current,
    next,
    now,
    t
  });
}

function channelItem(entry, index, now) {
  const channel = data.channels[entry.shown[index]];
  const locked = isLocked(channel.sourceId, channel);
  const found = nowAndNext(locked ? [] : LiveTvGuide.programmesFor(channel), now);
  const current = isPlaceholder(found.current) ? null : found.current;
  let line = "";
  if (locked) line = t("home_rows_locked", "Locked");
  else if (entry.config.showNext && found.next) line = nextLine(found.next, t);
  else if (current) line = t("home_rows_until", "Until %s", [formatTime(current.end)]);
  else line = channel.group || "";
  return {
    id: `livetv:${channel.id}`,
    type: "livetv",
    index,
    name: channel.name,
    number: channel.number ? String(channel.number) : "",
    logo: channel.logo || "",
    title: current ? titleMarks(current.title).title : channel.name,
    line,
    progress: current
      ? Math.round((100 * (now - current.start)) / Math.max(1, current.end - current.start))
      : -1,
    locked
  };
}

function gameItem(entry, index, now) {
  const ev = entry.games[index];
  return {
    id: `livegame:${ev.id}`,
    type: "livegame",
    index,
    name: ev.title,
    title: ev.title,
    html: homeGameHtml(ev, { now, cardStyle: SportsRepository.settings().cardStyle })
  };
}

function countOf(entry) {
  return (entry.config.kind === KIND_SPORTS ? entry.games : entry.shown)?.length || 0;
}

function buildItems(entry, from, to) {
  const now = Date.now();
  const make = entry.config.kind === KIND_SPORTS ? gameItem : channelItem;
  const items = [];
  for (let i = from; i < Math.min(to, countOf(entry)); i += 1) items.push(make(entry, i, now));
  return items;
}

function sameItems(a, b) {
  return a.length === b.length && a.every((item, i) => item.id === b[i].id);
}

// Puts the current state into the row Home draws. Returns "" (nothing new),
// "text" (the same cards say something else) or "cards".
function refreshItems(entry) {
  const before = entry.data.items;
  const total = countOf(entry);
  entry.checked = true;
  entry.live.start = Math.min(entry.live.start, Math.max(0, total - WINDOW));
  if (entry.live.start > 0) {
    entry.live.stride = entry.live.stride || host?.stride() || 0;
    entry.live.spacer = entry.live.start * entry.live.stride + entry.live.offset;
  }
  const items = buildItems(entry, entry.live.start, entry.live.start + WINDOW);
  entry.data.items = items;
  if (!sameItems(before, items)) return "cards";
  if (entry.config.kind === KIND_SPORTS)
    return items.some((item, i) => item.html !== before[i].html) ? "cards" : "";
  return items.some(
    (item, i) =>
      item.title !== before[i].title ||
      item.line !== before[i].line ||
      item.progress !== before[i].progress
  )
    ? "text"
    : "";
}

function announce(results) {
  if (!host) return;
  if (results.indexOf("cards") >= 0) host.onChange("cards");
  else if (results.indexOf("text") >= 0) host.onChange("text");
}

function channelEntries() {
  return Array.from(entries.values()).filter(({ config }) => config.kind !== KIND_SPORTS);
}

function sportsEntries() {
  return Array.from(entries.values()).filter(({ config }) => config.kind === KIND_SPORTS);
}

function customGroup(id) {
  const groups = LiveTvChannelPrefs.get(source.id, "layout", "customGroups").groups || [];
  return groups.find((group) => group.id === id)?.channels || null;
}

function findChannels(entry) {
  const row = entry.config;
  const everything = row.source === `${GROUP_PREFIX}${ALL_CHANNELS_GROUP}`;
  const isHidden = LiveTvChannelPrefs.hasHidden(source.id)
    ? (channel) => LiveTvRepository.isHidden(channel)
    : () => false;
  entry.base = channelPositions(row, data.channels, {
    isFavorite: (channel) => LiveTvChannelPrefs.isFavorite(source.id, channel),
    isHidden,
    recentIds: row.source === SOURCE_RECENTS ? LiveTvRecents.ids(source.id) : [],
    custom:
      row.source.indexOf(GROUP_PREFIX) === 0 && !everything
        ? customGroup(row.source.slice(GROUP_PREFIX.length))
        : null,
    everything
  });
}

// Which channels to read listings for: what a row could show first.
function askForListings() {
  const wanted = [];
  const taken = new Set();
  const xtream = source.type === "xtream";
  const take = (position) => {
    if (taken.has(position) || wanted.length >= HOME_GUIDE_CHANNELS) return;
    taken.add(position);
    wanted.push(data.channels[position]);
  };
  const rows = channelEntries().filter((entry) => entry.base);
  if (xtream) {
    LiveTvGuide.attachHome(source, data, []);
    rows.forEach((entry) => {
      if (needsListings(entry.config)) entry.base.slice(0, XTREAM_ROW_CHANNELS).forEach(take);
      else
        (entry.shown || entry.base)
          .slice(entry.live.start, entry.live.start + WINDOW)
          .forEach(take);
    });
    LiveTvGuide.request(wanted);
    return;
  }
  // Every row's share first, so one huge group can't leave the others without.
  const share = Math.floor(HOME_GUIDE_CHANNELS / Math.max(1, rows.length));
  rows.forEach((entry) => entry.base.slice(0, share).forEach(take));
  rows.forEach((entry) => entry.base.slice(share, HOME_GUIDE_CHANNELS).forEach(take));
  LiveTvGuide.attachHome(source, data, wanted);
}

function refreshChannelRow(entry, { force = false } = {}) {
  if (!entry.base) return "";
  const row = entry.config;
  const considered =
    source.type === "xtream" && needsListings(row)
      ? entry.base.slice(0, XTREAM_ROW_CHANNELS)
      : entry.base;
  const next = shownPositions(row, considered, {
    programmesAt: (position) => programmesOf(data.channels[position]),
    now: Date.now()
  });
  if (!samePositions(next, entry.shown)) {
    const busy = host?.focusedKey() === entry.key;
    // Cards never move under the highlight; the new order waits until you
    // leave the row.
    if (!entry.shown || force || !busy) {
      const first = entry.data.items[0];
      const at = first ? next.findIndex((i) => `livetv:${data.channels[i].id}` === first.id) : -1;
      entry.shown = next;
      const focused = busy ? host.focusedId() : "";
      const focus = focused
        ? next.findIndex((i) => `livetv:${data.channels[i].id}` === focused)
        : -1;
      if (focus >= 0) entry.live.start = windowStart(focus, entry.live.start, next.length);
      else if (at !== entry.live.start) entry.live.start = 0;
    }
  }
  return refreshItems(entry);
}

function refreshChannels(options) {
  if (!data || !source) return;
  const results = channelEntries().map((entry) => refreshChannelRow(entry, options));
  // Back on Home, the same cards can be up, but the hero has no listing yet.
  if (options?.force) results.push("text");
  announce(results);
}

function leaguesFor(entry) {
  return new Set(
    shownLeagues(SportsRepository.settings())
      .filter((league) => rowHasLeague(entry.config, { id: league.id, sport: sportOf(league.id) }))
      .map((league) => league.id)
  );
}

function refreshSports() {
  const now = Date.now();
  announce(
    sportsEntries().map((entry) => {
      const leagues = leaguesFor(entry);
      const events = SportsRepository.homeEvents(leagues, now);
      if (entry.games && host?.focusedKey() === entry.key) {
        // Same games in the same places while the highlight is on them.
        const fresh = new Map(events.map((ev) => [ev.id, ev]));
        entry.games = entry.games.map((ev) => fresh.get(ev.id) || ev);
      } else {
        entry.games = rowGames(events, leagues, { isLive: liveEvent, now });
      }
      return refreshItems(entry);
    })
  );
}

function later(callback, ms) {
  const id = setTimeout(() => {
    timers = timers.filter((timer) => timer !== id);
    callback();
  }, ms);
  timers.push(id);
}

// Guide listings and scores arrive in bursts: one refresh for each.
function settle() {
  if (settleTimer) return;
  settleTimer = setTimeout(() => {
    settleTimer = null;
    if (!host) return;
    refreshChannels();
  }, SETTLE_MS);
}

async function loadSports(token) {
  const all = new Set();
  sportsEntries().forEach((entry) => leaguesFor(entry).forEach((id) => all.add(id)));
  if (!all.size) return;
  scoresAt = Date.now();
  // Games that began yesterday can still be on just after midnight.
  const days = new Date().getHours() < 6 ? [0, -1] : [0];
  await SportsRepository.loadForHome(all, days).catch(() => {});
  if (token !== run) return;
  refreshSports();
  // Nothing on today: look further ahead, a day at a time, until something is.
  for (let day = 1; day <= 7; day += 1) {
    const empty = new Set();
    sportsEntries().forEach((entry) => {
      if (!countOf(entry)) leaguesFor(entry).forEach((id) => empty.add(id));
    });
    if (!empty.size) return;
    await SportsRepository.loadForHome(empty, [day]).catch(() => {});
    if (token !== run) return;
    refreshSports();
  }
}

function refreshScores() {
  if (Date.now() - scoresAt < SCORES_MS) return;
  scoresAt = Date.now();
  // Only leagues with a game on, or about to be.
  const busy = new Set();
  sportsEntries().forEach((entry) =>
    (entry.games || []).forEach((ev) => liveEvent(ev, Date.now()) && busy.add(ev.leagueId))
  );
  const token = run;
  if (busy.size)
    void SportsRepository.loadForHome(busy, [0], { force: true })
      .catch(() => {})
      .then(() => token === run && refreshSports());
}

function useData(loaded, options) {
  data = loaded;
  channelEntries().forEach(findChannels);
  askForListings();
  refreshChannels(options);
}

async function loadChannels(token) {
  source = LiveTvSources.getActive();
  if (!source) {
    dropChannels();
    return;
  }
  const active = source;
  let loaded = LiveTvRepository.getLoaded(active.id);
  if (!loaded) {
    try {
      loaded = await LiveTvRepository.load(active);
    } catch (error) {
      console.warn("Live TV on Home: couldn't load the playlist", error);
    }
  }
  if (token !== run || !loaded) return;
  unsubscribe.push(
    LiveTvGuide.subscribe(settle),
    LiveTvRepository.onRefresh((fresh) => {
      if (fresh.sourceId === source?.id) useData(fresh, { force: true });
    }),
    LiveTvChannelPrefs.subscribe(() => {
      if (data) useData(data, { force: true });
    })
  );
  useData(loaded, { force: true });
}

function dropChannels() {
  let had = false;
  channelEntries().forEach((entry) => {
    had = had || entry.data.items.length > 0;
    entry.shown = null;
    entry.base = null;
    entry.data.items = [];
    entry.live.start = 0;
  });
  if (had) host?.onChange("cards");
}

function begin(token) {
  if (token !== run || !host) return;
  // Home's own rows come first.
  if (host.isBusy()) {
    later(() => begin(token), SETTLE_MS);
    return;
  }
  if (channelEntries().length) void loadChannels(token);
  if (sportsEntries().length) {
    unsubscribe.push(SportsRepository.subscribe(() => host && refreshSports()));
    void loadSports(token);
  }
  ticker = setInterval(() => {
    // The listings of a row's first channels, once more when they have aged.
    if (data) askForListings();
    refreshChannels();
    if (sportsEntries().length) {
      refreshSports();
      refreshScores();
    }
  }, TICK_MS);
}

export const HomeLiveRows = {
  /** Home is on screen and has drawn. */
  start(nextHost) {
    this.stop();
    const rows = HomeLiveRowsStore.enabled();
    const wanted = new Map(rows.map((row) => [homeLiveRowKey(row.id), row]));
    Array.from(entries.keys()).forEach((key) => wanted.has(key) || entries.delete(key));
    if (!wanted.size) return;
    wanted.forEach((config, key) => {
      const old = entries.get(key);
      if (!old || JSON.stringify(old.config) !== JSON.stringify(config))
        entries.set(key, makeEntry(config));
    });
    host = nextHost;
    const token = run;
    const active = rows.some((row) => row.kind !== KIND_SPORTS) && LiveTvSources.getActive();
    const ready =
      channelEntries().some((entry) => entry.data.items.length) ||
      (active && LiveTvRepository.getLoaded(active.id));
    unsubscribe.push(
      LiveTvSources.onChange(() => {
        if (host === nextHost) this.start(nextHost);
      })
    );
    later(() => begin(token), ready ? 0 : COLD_DELAY_MS);
  },

  /** Home closed: only the cards it still has on screen are kept. */
  stop() {
    run += 1;
    timers.forEach(clearTimeout);
    timers = [];
    clearInterval(ticker);
    clearTimeout(settleTimer);
    ticker = null;
    settleTimer = null;
    unsubscribe.forEach((undo) => undo());
    unsubscribe = [];
    if (host) LiveTvGuide.leaveHome();
    host = null;
    data = null;
    source = null;
    entries.forEach((entry) => {
      entry.base = null;
      entry.shown = null;
      entry.games = null;
    });
  },

  /** Signed out: nothing is kept. */
  clear() {
    this.stop();
    entries.clear();
  },

  /** The rows with something to show, as Home's own row objects. */
  rows() {
    if (!entries.size) return [];
    const out = [];
    HomeLiveRowsStore.list().forEach((config) => {
      const entry = entries.get(homeLiveRowKey(config.id));
      if (!entry || !entry.data.items.length) return;
      out.push({
        rowKind: HOME_LIVE_ROW,
        type: HOME_LIVE_ROW,
        addonId: HOME_LIVE_ROW,
        addonName: "",
        catalogId: entry.key,
        catalogName: rowTitle(config, t),
        homeCatalogKey: entry.key,
        homeCatalogDisableKey: entry.key,
        supportsSkip: false,
        live: entry.live,
        result: { status: "success", data: entry.data }
      });
    });
    return out;
  },

  /** The items on screen of a row (for its texts). */
  items(key) {
    return entries.get(key)?.data.items || [];
  },

  /** Whether Home looked and found nothing for this row. */
  isEmpty(key) {
    const entry = entries.get(key);
    return Boolean(entry && entry.checked && !entry.data.items.length);
  },

  /**
   * Moves the window of row [key] so card [index] has neighbours on both
   * sides. Returns null when it already has, else the change to make.
   */
  follow(key, index) {
    const entry = entries.get(key);
    if (!entry || !host) return null;
    const total = countOf(entry);
    if (!total) return null;
    const from = entry.live.start;
    const start = windowStart(index, from, total);
    if (start === from) return null;
    const old = entry.data.items;
    const kept = old.filter((item) => item.index >= start && item.index < start + WINDOW);
    const before = buildItems(entry, start, Math.min(from, start + WINDOW));
    const after = buildItems(entry, Math.max(from + old.length, start), start + WINDOW);
    entry.live.start = start;
    entry.data.items = before.concat(kept, after);
    if (source?.type === "xtream") askForListings();
    return { live: entry.live, from, start, before, after };
  },

  /** The channel or game of a card: { source, channel } or { event }. */
  open(key, id) {
    const entry = entries.get(key);
    const item = entry?.data.items.find((candidate) => candidate.id === id);
    if (!item) return null;
    if (item.type === "livegame") return { eventId: id.slice("livegame:".length) };
    const active = LiveTvSources.getActive();
    const channel =
      channelAt(entry, item) ||
      (active &&
        LiveTvRepository.getLoaded(active.id)?.channels.find(
          (candidate) => `livetv:${candidate.id}` === id
        ));
    return active && channel ? { source: active, channel } : null;
  }
};
