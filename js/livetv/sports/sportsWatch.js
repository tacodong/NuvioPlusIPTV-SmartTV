// Sports (Nuvio + IPTV): the games you can switch to while watching (the
// strip over the video and Multiview's Sports list), ported from Android's
// SportsWatchPolicy.kt / SportsWatchViewModel.kt / SportsWatchLaunch.kt.
// It only uses channels already matched to games: it never searches the
// guide or opens a player by itself.

import { shownLeagues, sportOf, sportsOrder, SPORTS } from "./sportsCatalog.js";
import { buildSportsPage } from "./sportsPage.js";
import { dayStart, SportsRepository } from "./sportsRepository.js";
import { LocalStore } from "../../core/storage/localStore.js";
import { ProfileManager } from "../../core/profile/profileManager.js";
import { SportsLive } from "./sportsLive.js";

const MINUTE = 60000;
export const STARTING_SOON_MS = 30 * MINUTE;
export const STARTED_GRACE_MS = 15 * MINUTE;

export const FILTER_ALL = "all";
export const FILTER_LIVE = "live";
const FILTER_SPORT = "sport:";

/** On now, or about to start (Android SportsWatchPolicy.liveEvent). */
export function liveEvent(ev, now) {
  if (!ev) return false;
  if (ev.state === "LIVE") return true;
  if (ev.state === "PRE")
    return (
      Boolean(ev.hasTime) &&
      ev.startMs >= now - STARTED_GRACE_MS &&
      ev.startMs <= now + STARTING_SOON_MS
    );
  return false;
}

function distinctChannels(list) {
  const seen = new Set();
  return (list || []).filter((m) => {
    if (!m?.channel || seen.has(m.channel.id)) return false;
    seen.add(m.channel.id);
    return true;
  });
}

/**
 * The games that can be watched now or shortly, live first, then by start:
 * [{ event, channels }] with each game's matches best first.
 */
export function watchGames(events, matches, settings = {}, now = Date.now()) {
  if (settings.showInSidebar === false) return [];
  const shown = new Set(shownLeagues(settings).map((league) => league.id));
  const seen = new Set();
  return (events || [])
    .filter((ev) => {
      if (!liveEvent(ev, now) || !shown.has(ev.leagueId) || seen.has(ev.id)) return false;
      seen.add(ev.id);
      return true;
    })
    .sort(
      (a, b) =>
        (a.state === "LIVE" ? 0 : 1) - (b.state === "LIVE" ? 0 : 1) ||
        a.startMs - b.startMs ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    )
    .map((event) => ({ event, channels: distinctChannels(matches?.get(event.id)) }));
}

/**
 * The All Events page's section order with only games on now or shortly:
 * Live Now, Coming Up, This Week (Android SportsWatchPolicy.rows).
 */
export function watchRows(events, matches, settings = {}, now = Date.now(), filter = FILTER_ALL) {
  const games = watchGames(events, matches, settings, now);
  const byId = new Map(games.map((game) => [game.event.id, game]));
  const page = buildSportsPage({
    query: { dayStart: dayStart(0, now), dayEnd: dayStart(1, now), day: 0 },
    events: events || [],
    matches: matches || new Map(),
    settings,
    now
  });
  const keep = (ev) =>
    filter.indexOf(FILTER_SPORT) === 0 ? sportOf(ev.leagueId) === filter.slice(6) : true;
  const row = (key, title, list) => {
    const seen = new Set();
    const out = [];
    list.forEach((ev) => {
      const game = byId.get(ev.id);
      if (game && keep(ev) && !seen.has(ev.id)) {
        seen.add(ev.id);
        out.push(game);
      }
    });
    return out.length ? { key, title, games: out } : null;
  };
  const rows = [row("live", "Live Now", page.sections.live)];
  if (filter !== FILTER_LIVE) {
    rows.push(row("upcoming", "Coming Up", page.sections.upcoming));
    rows.push(row("week", "This Week", page.sections.weekLong));
  }
  return rows.filter(Boolean);
}

/** Multiview's chips: All Events, Live Now, then each sport on now or soon. */
export function watchFilters(games, settings = {}) {
  const order = sportsOrder(settings);
  const sports = [];
  (games || []).forEach((game) => {
    const sport = sportOf(game.event.leagueId);
    if (sport && sports.indexOf(sport) === -1) sports.push(sport);
  });
  sports.sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  return [
    { key: FILTER_ALL, icon: "▦", label: "All Events" },
    { key: FILTER_LIVE, icon: "●", label: "Live Now" }
  ].concat(
    sports.map((sport) => ({
      key: FILTER_SPORT + sport,
      icon: SPORTS[sport]?.icon || "🏅",
      label: SPORTS[sport]?.label || sport
    }))
  );
}

/**
 * An explicit broadcast is a choice: losing it never tunes a different one.
 * Without a channel, the game's best match.
 */
const recentKey = (profile) => `nuvioIptv.sportsLastWorked.v1.${profile}`;
const profileId = () => ProfileManager.getActiveProfileId() || "1";

export function lastWorkingChannel(eventId, profile = profileId()) {
  if (!eventId) return null;
  const rows = LocalStore.get(recentKey(profile), []);
  return Array.isArray(rows) ? rows.find((row) => row?.[0] === eventId)?.[1] || null : null;
}

// Call only for confirmed live playback, including after a successful backup.
export function rememberWorkingChannel(eventId, channelId, profile = profileId()) {
  if (!eventId || !channelId || lastWorkingChannel(eventId, profile) === channelId) return;
  const key = recentKey(profile);
  const raw = LocalStore.get(key, []);
  const rows = Array.isArray(raw) ? raw.filter((row) => row?.[0] !== eventId) : [];
  LocalStore.set(key, rows.concat([[eventId, channelId]]).slice(-64));
}

export function resolveMatch(matches, channelId, eventId) {
  const list = matches || [];
  if (!channelId && eventId) {
    const preferred = lastWorkingChannel(eventId);
    const working = preferred && list.find((m) => m?.channel?.id === preferred);
    if (working) return working;
  }
  for (let i = 0; i < list.length; i += 1) {
    const m = list[i];
    if (!m?.channel) continue;
    if (channelId && m.channel.id !== channelId) continue;
    return m;
  }
  return null;
}

/** The channel id in the player's params ("livetv:<source>:<channel>"), or "". */
export function channelIdFromParams(params, sourceId) {
  const itemId = String(params?.itemId || "");
  if (sourceId === undefined) return /^livetv:[^:]+:(.+)$/.exec(itemId)?.[1] || "";
  const prefix = `livetv:${sourceId || ""}:`;
  return sourceId && itemId.indexOf(prefix) === 0 ? itemId.slice(prefix.length) : "";
}

export function channelById(id) {
  if (!id) return null;
  const list = SportsRepository.sportsChannels().channels;
  for (let i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
  return null;
}

/**
 * Sports' playback params for a channel, marked as Sports playback and with
 * the game picked to watch on it (the player's overlay reads both). Keep
 * stream links out of anything saved: these params only go to the router.
 */
export function playbackParamsFor(channel, eventId) {
  const params = channel ? SportsRepository.playbackParams(channel) : null;
  if (!params) return null;
  params.sportsWatch = true;
  if (eventId) params.sportsEventId = String(eventId);
  if (eventId) SportsLive.pick(channel.id, eventId);
  return params;
}

/**
 * One navigation handoff between the single player and Multiview (Android
 * SportsWatchLaunch). Channel ids stay in memory, never in saved state.
 */
let pending = null;
let single = null;
let gamePage = null;
export const SportsWatchLaunch = {
  request(panes, channelId, eventId) {
    single = null;
    pending = {
      panes: Math.max(1, Math.min(4, Number(panes) || 2)),
      channelId: channelId || null,
      eventId: eventId || null
    };
  },
  take() {
    const request = pending || { panes: 2, channelId: null, eventId: null };
    pending = null;
    return request;
  },
  /** Back from a Multiview opened while watching: this channel, strip open. */
  returnToSingle(channelId, eventId) {
    single = channelId ? { channelId, eventId: eventId || null } : null;
  },
  /** "Open full game page" from the panel: the Sports screen opens this game when it mounts. */
  openGame(eventId) {
    gamePage = eventId ? String(eventId) : null;
  },
  takeOpenGame() {
    const id = gamePage;
    gamePage = null;
    return id;
  },
  takeSingle(channelId) {
    if (!single || single.channelId !== channelId) return null;
    const out = single;
    single = null;
    return out;
  }
};
