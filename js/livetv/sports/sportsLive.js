// Sports (Nuvio + IPTV): the scores the rest of the app shows while you
// watch (Android SportsLive in SportsRepository.kt, rebuildLiveScores, the
// goal pop-up's check in LiveTvPlayerScreen.kt and SportsPins.kt): which live
// game a channel is showing, the game you picked to watch on a channel, the
// scores pinned to the corner, and whether the game on screen just scored.

import { sportOf } from "./sportsCatalog.js";

/** A match this sure is "the" game on the channel (Android ChannelMatch.sure). */
export const SURE_SCORE = 80;
/** A "maybe" match good enough when nothing else could be on that channel. */
export const LIKELY_SCORE = 52;
/** Up to three pinned scoreboards; a fourth replaces the oldest. */
export const MAX_PINS = 3;
/** A finished pinned game stays this long ("Final"), one that vanished this long. */
export const PIN_FINAL_MS = 2 * 60000;
export const PIN_GONE_MS = 10 * 60000;

// Sports where a score is an event (in basketball a pop-up would come every few seconds).
const FEW_SCORES = ["FOOTBALL", "HOCKEY", "AMERICAN_FOOTBALL", "BASEBALL", "RUGBY", "LACROSSE"];

export function fewScores(sport) {
  return FEW_SCORES.indexOf(sport) !== -1;
}

export function hasScore(ev) {
  return Boolean(ev?.away?.score && ev?.home?.score);
}

/**
 * Channel id -> the live game it's showing (Android rebuildLiveScores):
 *  - the game you picked to watch on that channel;
 *  - else a sure match; else a likely one when it's the only live game that
 *    channel could be showing; else any match when it's the only live game
 *    on that channel. Two live games and nothing sure: no game.
 * `cards` has every such game, `scores` only the ones with a score.
 */
export function liveGamesByChannel(events, matches, picked) {
  const byId = new Map();
  (events || []).forEach((ev) => byId.set(ev.id, ev));
  const perChannel = new Map();
  (matches || new Map()).forEach((list, id) => {
    const ev = byId.get(id);
    if (!ev || ev.state !== "LIVE") return;
    (list || []).forEach((m) => {
      if (!m?.channel || !(m.score > 0)) return;
      const key = m.channel.id;
      if (!perChannel.has(key)) perChannel.set(key, []);
      perChannel.get(key).push({ ev, m });
    });
  });
  const cards = new Map();
  const scores = new Map();
  const oneGame = (list) =>
    list.length > 0 && list.every((item) => item.ev.id === list[0].ev.id) ? list[0].ev : null;
  perChannel.forEach((found, key) => {
    const sure = found.filter((item) => item.m.score >= SURE_SCORE);
    const likely = found.filter((item) => item.m.score >= LIKELY_SCORE);
    let ev = null;
    if (sure.length) ev = sure.reduce((a, b) => (b.m.score > a.m.score ? b : a)).ev;
    else if (likely.length) ev = oneGame(likely);
    else ev = oneGame(found);
    if (!ev) return;
    cards.set(key, ev);
    if (hasScore(ev)) scores.set(key, ev);
  });
  // The game you picked on this channel wins: you told us what it's showing.
  if (picked?.channelId && picked.eventId) {
    const ev = byId.get(picked.eventId);
    if (ev && ev.state === "LIVE") {
      cards.set(picked.channelId, ev);
      if (hasScore(ev)) scores.set(picked.channelId, ev);
      else scores.delete(picked.channelId);
    }
  }
  return { cards, scores };
}

/** Team id -> score as a number, for the goal check (two sides with numbers, or null). */
export function scoreSnapshot(ev) {
  const out = {};
  let n = 0;
  [ev?.away, ev?.home].forEach((side) => {
    const value = side ? parseFloat(side.score) : NaN;
    if (side?.team && isFinite(value)) {
      out[side.team.id] = value;
      n += 1;
    }
  });
  return n === 2 ? out : null;
}

/**
 * The side whose score went up since `before` (Android's goal pop-up check):
 * the first look at a game (before is another game, or nothing) is no goal.
 */
export function scoringSide(before, ev) {
  if (!before || !ev || before.eventId !== ev.id || !before.scores) return null;
  const now = scoreSnapshot(ev);
  if (!now) return null;
  const sides = [ev.away, ev.home];
  for (let i = 0; i < sides.length; i += 1) {
    const side = sides[i];
    const was = before.scores[side.team.id];
    if (was != null && now[side.team.id] > was) return side;
  }
  return null;
}

/** Whether a goal pop-up shows for this game (settings: SportsRepository.settings()). */
export function goalPopupAllowed(ev, settings = {}) {
  if (settings.goalPopups === false || settings.hideScores) return false;
  if (!ev || ev.state !== "LIVE") return false;
  return fewScores(sportOf(ev.leagueId));
}

/** "GOAL · ARSENAL" or "BEARS SCORE!" (Android GoalPopup). */
export function goalHeading(ev, team) {
  const sport = sportOf(ev?.leagueId);
  const name = String(team?.name || "").toUpperCase();
  return sport === "FOOTBALL" || sport === "HOCKEY" || sport === "HANDBALL"
    ? `GOAL · ${name}`
    : `${name} SCORE!`;
}

/**
 * Pinned games to drop (Android SportsPinsHost housekeeping): one that ended
 * shows "Final" for two minutes, one that vanished from the lists ten.
 * `seen` keeps when each was first seen over/gone between calls.
 */
export function pinsToDrop(pins, eventsById, now, seen) {
  const drop = [];
  (pins || []).forEach((id) => {
    const ev = eventsById.get(id);
    const tag = ev ? `over:${id}` : `gone:${id}`;
    if (ev && ev.state === "LIVE") {
      delete seen[`over:${id}`];
      delete seen[`gone:${id}`];
      return;
    }
    if (seen[tag] == null) seen[tag] = now;
    if (now - seen[tag] > (ev ? PIN_FINAL_MS : PIN_GONE_MS)) drop.push(id);
  });
  return drop;
}

/** Adds or removes a pin; a fourth replaces the oldest. */
export function togglePin(pins, id) {
  const list = (pins || []).slice();
  const at = list.indexOf(id);
  if (at !== -1) {
    list.splice(at, 1);
    return { pins: list, pinned: false };
  }
  list.push(id);
  return { pins: list.slice(-MAX_PINS), pinned: true };
}

const listeners = new Set();

/**
 * In-memory only, like Android: a new start of the app clears the pins and
 * the picked game.
 */
export const SportsLive = {
  /** { channelId, eventId }: the game picked to watch on a channel. */
  picked: null,
  /** Pinned event ids, oldest first. */
  pins: [],
  /** The game on screen full screen: no second card for its goals. */
  watching: null,

  pick(channelId, eventId) {
    this.picked = channelId && eventId ? { channelId, eventId } : null;
    this.changed();
  },

  togglePin(id) {
    const next = togglePin(this.pins, id);
    this.pins = next.pins;
    this.changed();
    return next.pinned;
  },

  dropPins(ids) {
    if (!ids.length) return;
    this.pins = this.pins.filter((id) => ids.indexOf(id) === -1);
    this.changed();
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  changed() {
    listeners.forEach((listener) => {
      try {
        listener();
      } catch (_) {
        // One closed view doesn't stop the rest.
      }
    });
  }
};
