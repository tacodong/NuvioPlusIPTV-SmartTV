// Sports (Nuvio + IPTV): channels you picked yourself (Fix channel: this
// game, its network, a team or a whole competition) and the ones you said
// aren't showing a game (Android SportsPickedChannels.kt, the picks part of
// SportsMatcher.kt and SportsRepository.pickChannel / blockChannel), and the
// search in the channel picker (ChannelPickerSearch.kt).
//
// Sports settings (Brian's names):
//   eventChannels   { eventId: "channelKey|startMs" }   this game
//   networkChannels { networkKey: channelKey }           every game on that network
//   teamChannels    { "family|teamId": channelKey }      every game of the team
//   leagueChannels  { leagueId: channelKey }             every event of the competition
//   blocked         ["eventId|channelId", ...]           "Not this channel" (the matcher reads it)
// A channel key is playlist + tvg-id + name, so a pick outlives a playlist
// reload; a renamed channel is found again by playlist + tvg-id.

import { leagueOf, norm } from "./sportsCatalog.js";
import {
  channelQuality,
  groupCopies,
  networkKey,
  orderMatches,
  preferenceRank
} from "./sportsMatcher.js";

const DAY = 24 * 3600000;
const NO_QUALITY = { height: 0, frameRate: 0, label: "" };
export const PICK_SCORES = { event: 200, team: 150, league: 140, network: 75 };
const MAX_BLOCKED = 400;
const PICKER_RESULTS = 80;

// Brian's SportsCatalog.teamFamily: leagues whose team ids are shared.
export function teamFamily(leagueId) {
  const id = String(leagueId || "");
  if (id.indexOf("tsdb/") === 0) return "tsdb";
  if (id.indexOf("soccer/") === 0) return "soccer";
  if (id.indexOf("rugby/") === 0) return "rugby";
  if (id.indexOf("lacrosse/") === 0) return "lacrosse";
  return id;
}

export function teamChannelKey(leagueId, teamId) {
  return `${teamFamily(leagueId)}|${teamId}`;
}

// playlist|tvg-id|name (an Xtream stream adds its id after "#").
export function pickKey(sourceId, channel) {
  if (!channel) return "";
  const stream = channel.streamId ? `#xt${channel.streamId}` : "";
  return `${channel.sourceId || sourceId || ""}|${channel.tvgId || ""}|${channel.name || ""}${stream}`;
}

// "playlist|tvg-id", or null without a tvg-id.
export function stableId(key) {
  const parts = String(key || "").split("|");
  if (parts.length < 3 || !parts[1] || parts[1] === "stalker") return null;
  return `${parts[0]}|${parts[1]}`;
}

function nameOfKey(key) {
  const parts = String(key || "").split("|");
  return parts.slice(2).join("|").split("#")[0];
}

function streamOfKey(key) {
  const m = /#xt([^|#]+)$/.exec(String(key || ""));
  return m ? m[1] : null;
}

function words(name) {
  return norm(name).trim().split(" ").filter(Boolean);
}

const indexCache = { channels: null, sourceId: null, index: null };

// Finds channels by their pick key (kept for the playlist that's loaded).
export function channelIndex(channels, sourceId) {
  if (indexCache.channels === channels && indexCache.sourceId === sourceId) return indexCache.index;
  const byKey = new Map();
  const byStable = new Map();
  const byStream = new Map();
  (channels || []).forEach((channel) => {
    const key = pickKey(sourceId, channel);
    if (!byKey.has(key)) byKey.set(key, channel);
    const stable = stableId(key);
    if (stable) {
      if (!byStable.has(stable)) byStable.set(stable, []);
      byStable.get(stable).push(channel);
    }
    if (channel.streamId)
      byStream.set(`${channel.sourceId || sourceId || ""}|${channel.streamId}`, channel);
  });
  const index = {
    sourceId,
    find(key) {
      if (!key) return null;
      if (byKey.has(key)) return byKey.get(key);
      const stream = streamOfKey(key);
      const scopedStream = `${String(key).split("|")[0]}|${stream}`;
      if (stream && byStream.has(scopedStream)) return byStream.get(scopedStream);
      const stable = stableId(key);
      const candidates = stable ? byStable.get(stable) : null;
      if (!candidates || !candidates.length) return null;
      // Several copies under one tvg-id: the one named most like the old one.
      const old = words(nameOfKey(key));
      let best = candidates[0];
      let bestHits = -1;
      candidates.forEach((c) => {
        const hits = words(c.name).filter((w) => old.indexOf(w) !== -1).length;
        if (hits > bestHits) {
          best = c;
          bestHits = hits;
        }
      });
      return best;
    }
  };
  indexCache.channels = channels;
  indexCache.sourceId = sourceId;
  indexCache.index = index;
  return index;
}

function sidesOf(ev) {
  return [ev?.away, ev?.home].filter((side) => side && side.team && side.team.id != null);
}

// The game's picked channels as matches, like the matcher scores them:
// this game 200, a team 150, the competition 140, a network 75.
export function pickedMatches(ev, index, settings = {}) {
  if (!ev || !index) return [];
  const found = new Map();
  const add = (key, score, how) => {
    const channel = index.find(key);
    if (!channel) return;
    const cur = found.get(channel.id);
    if (cur && cur.score >= score) return;
    found.set(channel.id, {
      channel,
      score,
      how,
      program: null,
      quality: channelQuality(channel.name) || NO_QUALITY,
      picked: true
    });
  };
  const events = settings.eventChannels || {};
  if (events[ev.id]) {
    const value = String(events[ev.id]);
    add(
      value.slice(0, value.lastIndexOf("|") > 0 ? value.lastIndexOf("|") : value.length),
      PICK_SCORES.event,
      "Your pick"
    );
  }
  const leagues = settings.leagueChannels || {};
  if (leagues[ev.leagueId])
    add(
      leagues[ev.leagueId],
      PICK_SCORES.league,
      `Your channel for ${leagueOf(ev.leagueId)?.name || "this competition"}`
    );
  const teams = settings.teamChannels || {};
  sidesOf(ev).forEach((side) => {
    const key = teams[teamChannelKey(ev.leagueId, side.team.id)];
    if (key) add(key, PICK_SCORES.team, `Your channel for ${side.team.name}`);
  });
  const networks = settings.networkChannels || {};
  (ev.broadcasts || []).forEach((b) => {
    const key = networks[networkKey(b)];
    if (key) add(key, PICK_SCORES.network, `Your channel for ${b}`);
  });
  return Array.from(found.values());
}

export function isBlocked(settings, eventId, channelId) {
  const blocked = settings?.blocked;
  return Array.isArray(blocked) && blocked.indexOf(`${eventId}|${channelId}`) !== -1;
}

// The game's matches with your picks added and "Not this channel" taken out,
// in the matcher's order (your picks first). matches: best first.
export function withPicks(matches, picks, ev, settings = {}, language) {
  const list = [];
  const at = new Map();
  (matches || []).forEach((m) => {
    if (isBlocked(settings, ev.id, m.channel.id) || at.has(m.channel.id)) return;
    at.set(m.channel.id, list.length);
    list.push(m);
  });
  let changed = list.length !== (matches || []).length;
  picks.forEach((p) => {
    if (isBlocked(settings, ev.id, p.channel.id)) return;
    if (at.has(p.channel.id)) {
      const i = at.get(p.channel.id);
      if (list[i].score < p.score) {
        list[i] = { ...list[i], score: p.score, how: p.how, picked: true };
        changed = true;
      }
      return;
    }
    at.set(p.channel.id, list.length);
    list.push(p);
    changed = true;
  });
  if (!changed) return list;
  return orderMatches(
    list,
    preferenceRank(settings, language),
    settings.bestChannelFirst !== false
  );
}

// True when you've picked a channel for any game, team, competition or network.
export function hasPicks(settings = {}) {
  return ["eventChannels", "teamChannels", "leagueChannels", "networkChannels"].some(
    (name) => settings[name] && Object.keys(settings[name]).length > 0
  );
}

// What changes the picks: for the matcher's cache key.
export function picksSignature(settings = {}) {
  if (!hasPicks(settings) && !(settings.blocked || []).length) return "";
  return JSON.stringify([
    settings.eventChannels || {},
    settings.teamChannels || {},
    settings.leagueChannels || {},
    settings.networkChannels || {},
    settings.blocked || []
  ]);
}

// Brian's matcher step 4: your own picks join every game's matches (the hub's
// channel pill, My Sports and the alerts read these), however far off the game
// is. matches: the matcher's Map of event id -> matches; changed in place.
export function applyPicks(matches, events, channels, sourceId, settings = {}, language) {
  if (!matches || !hasPicks(settings) || !channels?.length) return matches;
  const index = channelIndex(channels, sourceId);
  (events || []).forEach((ev) => {
    if (!ev || ev.state === "OFF") return;
    const picks = pickedMatches(ev, index, settings);
    if (!picks.length) return;
    const list = withPicks(matches.get(ev.id) || [], picks, ev, settings, language);
    if (list.length || matches.has(ev.id)) matches.set(ev.id, list);
  });
  return matches;
}

export function flattenGroups(groups) {
  const out = [];
  (groups || []).forEach((group) => group.forEach((m) => out.push(m)));
  return out;
}

export { groupCopies };

// ---- saving picks (SportsRepository.pickChannel / blockChannel) ---------------------

// The settings change for "this is the right channel" for ev; with forNetwork
// (one of its networks), forTeam (a side's team) or forLeague, also for every
// such game from now on.
export function pickChange(settings, ev, key, channelId, options = {}, now = Date.now()) {
  const { forNetwork = null, forTeam = null, forLeague = false } = options;
  const events = {};
  const saved = settings.eventChannels || {};
  Object.keys(saved).forEach((id) => {
    const when = Number(String(saved[id]).split("|").pop()) || 0;
    if (when > now - 3 * DAY) events[id] = saved[id];
  });
  events[ev.id] = `${key}|${ev.startMs || 0}`;
  const change = {
    eventChannels: events,
    blocked: (settings.blocked || []).filter((b) => b !== `${ev.id}|${channelId}`)
  };
  if (forNetwork)
    change.networkChannels = { ...(settings.networkChannels || {}), [networkKey(forNetwork)]: key };
  if (forTeam)
    change.teamChannels = {
      ...(settings.teamChannels || {}),
      [teamChannelKey(ev.leagueId, forTeam.id)]: key
    };
  if (forLeague) change.leagueChannels = { ...(settings.leagueChannels || {}), [ev.leagueId]: key };
  return change;
}

function without(map, drop) {
  const out = {};
  Object.keys(map || {}).forEach((k) => {
    if (!drop(k, map[k])) out[k] = map[k];
  });
  return out;
}

// "Not this channel" for ev (it also stops being used for the game's networks,
// teams and competition).
export function blockChange(settings, ev, key, channelId) {
  const blocked = (settings.blocked || []).filter((b) => b !== `${ev.id}|${channelId}`);
  blocked.push(`${ev.id}|${channelId}`);
  const networks = (ev.broadcasts || []).map((b) => networkKey(b));
  const teams = sidesOf(ev).map((side) => teamChannelKey(ev.leagueId, side.team.id));
  return {
    blocked: blocked.slice(-MAX_BLOCKED),
    eventChannels: without(
      settings.eventChannels,
      (id, v) => id === ev.id && String(v).slice(0, String(v).lastIndexOf("|")) === key
    ),
    networkChannels: without(
      settings.networkChannels,
      (n, v) => v === key && networks.indexOf(n) !== -1
    ),
    teamChannels: without(settings.teamChannels, (t, v) => v === key && teams.indexOf(t) !== -1),
    leagueChannels: without(settings.leagueChannels, (l, v) => v === key && l === ev.leagueId)
  };
}

// ---- the channel picker's search (ChannelPickerSearch.kt) ---------------------------

const searchCache = { channels: null, index: null };

function searchIndex(channels) {
  if (searchCache.channels === channels) return searchCache.index;
  const index = (channels || []).map((channel) => [channel, norm(channel.name)]);
  searchCache.channels = channels;
  searchCache.index = index;
  return index;
}

// Channels whose name has the typed text (2 letters at least), 80 at most.
// Tagged with the query, so an old answer never shows under a new one.
export function channelPickerSearch(channels, query) {
  const wanted = norm(query).trim();
  const out = [];
  if (wanted.length >= 2) {
    const index = searchIndex(channels);
    for (let i = 0; i < index.length && out.length < PICKER_RESULTS; i += 1) {
      if (index[i][1].indexOf(wanted) !== -1) out.push(index[i][0]);
    }
  }
  return { query, channels: out };
}

export function resultsFor(result, currentQuery) {
  return result && result.query === currentQuery ? result.channels : [];
}
