// Live TV on Home: what a row holds and in which order. Nothing here touches
// the screen or the network. Channels are only ever named by their position in
// the playlist, so a row of a big playlist costs a few bytes per channel.

import {
  GROUP_PREFIX,
  KIND_SPORTS,
  SOURCE_FAVORITES,
  SOURCE_RECENTS
} from "./homeLiveRowsStore.js";

const DAY = 24 * 60 * 60 * 1000;

/** Cards of a row that are in the page at once. */
export const WINDOW = 24;
const STEP = 8;
const KEEP_BEFORE = 4;
const KEEP_AFTER = 8;
/** Grid has no sideways scrolling, so it shows the start of the row. */
export const GRID_CARDS = 15;
export const MAX_GAMES = 40;
const UPCOMING_MS = 7 * DAY;

/** What a row is called until you rename it. */
export function ownRowTitle(row, t) {
  if (row.kind === KIND_SPORTS) {
    return row.source
      ? t("home_rows_title_sport", "Live Now: %s", [row.sourceName])
      : t("home_rows_title_sports", "Live Sports Now");
  }
  if (row.source === SOURCE_FAVORITES) return t("home_rows_title_favorites", "Favorite Channels");
  if (row.source === SOURCE_RECENTS)
    return t("home_rows_title_recents", "Recently Watched Channels");
  return row.sourceName || t("home_rows_title_channels", "Channels");
}

export function rowTitle(row, t) {
  return row.title || ownRowTitle(row, t);
}

/** Which cards to keep in the page with card [focus] highlighted. */
export function windowStart(focus, start, total) {
  const last = Math.max(0, total - WINDOW);
  const before = focus - start;
  const after = start + WINDOW - 1 - focus;
  const fits =
    start <= last &&
    before >= 0 &&
    after >= 0 &&
    (before >= KEEP_BEFORE || start === 0) &&
    (after >= KEEP_AFTER || start === last);
  if (fits) return start;
  return Math.max(0, Math.min(last, Math.floor((focus - STEP) / STEP) * STEP));
}

export function nowAndNext(programmes, now) {
  let current = null;
  let next = null;
  for (let i = 0; programmes && i < programmes.length; i += 1) {
    const entry = programmes[i];
    if (entry.start <= now && entry.end > now) current = entry;
    else if (entry.start >= (current ? current.end : now)) {
      if (!next || entry.start < next.start) next = entry;
    }
  }
  return { current, next };
}

/** A channel the guide has nothing for, or only a filler listing. */
export function isPlaceholder(current) {
  return !current || /^\s*(no information|no info|no data|n\/a)?\s*\.?\s*$/i.test(current.title);
}

export function needsListings(row) {
  return row.hidePlaceholders || row.sort === "ending";
}

/**
 * The row's channels in playlist order (Recents: newest first), as positions
 * in [channels]. Hidden channels are left out.
 */
export function channelPositions(
  row,
  channels,
  { isFavorite, isHidden, recentIds = [], custom = null, everything = false }
) {
  const out = [];
  const listed =
    row.source === SOURCE_RECENTS
      ? recentIds
      : row.source.indexOf(GROUP_PREFIX) === 0 && custom
        ? custom
        : null;
  if (listed) {
    const wanted = new Map(listed.map((id) => [id, -1]));
    if (!wanted.size) return out;
    for (let i = 0; i < channels.length; i += 1) {
      if (wanted.get(channels[i].id) === -1 && !isHidden(channels[i]))
        wanted.set(channels[i].id, i);
    }
    wanted.forEach((position) => position >= 0 && out.push(position));
    if (row.source !== SOURCE_RECENTS) out.sort((a, b) => a - b);
  } else {
    const favorites = row.source === SOURCE_FAVORITES;
    const group = row.source.slice(GROUP_PREFIX.length);
    for (let i = 0; i < channels.length; i += 1) {
      const channel = channels[i];
      const wanted =
        everything || (favorites ? isFavorite(channel) : (channel.group || "Other") === group);
      if (wanted && !isHidden(channel)) out.push(i);
    }
  }
  if (row.sort === "number") {
    const number = (position) => {
      const value = parseFloat(channels[position].number);
      return Number.isFinite(value) ? value : Infinity;
    };
    out.sort((a, b) => {
      const left = number(a);
      const right = number(b);
      return left === right ? a - b : left - right;
    });
  }
  return out;
}

/**
 * The positions to show now: without the channels that have no listing, or by
 * what ends first. The same array when the row asks for neither.
 */
export function shownPositions(row, base, { programmesAt, now }) {
  if (!needsListings(row)) return base;
  const kept = [];
  const ends = new Map();
  for (let i = 0; i < base.length; i += 1) {
    const { current } = nowAndNext(programmesAt(base[i]), now);
    const empty = isPlaceholder(current);
    if (empty && row.hidePlaceholders) continue;
    kept.push(base[i]);
    if (row.sort === "ending") ends.set(base[i], empty ? Infinity : current.end);
  }
  if (row.sort === "ending") {
    const place = new Map(kept.map((position, i) => [position, i]));
    kept.sort((a, b) =>
      ends.get(a) === ends.get(b) ? place.get(a) - place.get(b) : ends.get(a) - ends.get(b)
    );
  }
  return kept;
}

export function samePositions(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/** Whether a sports row is about this league. */
export function rowHasLeague(row, league) {
  if (!row.source) return true;
  if (row.source.indexOf("sport:") === 0) return league.sport === row.source.slice(6);
  return row.source === `league:${league.id}`;
}

/**
 * The games of a sports row: on now, then starting soon. With neither, the
 * ones coming up in the next week, so the row isn't blank between match days.
 */
export function rowGames(events, leagueIds, { isLive, now }) {
  const seen = new Set();
  const mine = (events || []).filter((ev) => {
    if (!leagueIds.has(ev.leagueId) || seen.has(ev.id)) return false;
    seen.add(ev.id);
    return true;
  });
  const order = (a, b) =>
    (a.state === "LIVE" ? 0 : 1) - (b.state === "LIVE" ? 0 : 1) ||
    a.startMs - b.startMs ||
    (a.id < b.id ? -1 : 1);
  const current = mine.filter((ev) => isLive(ev, now));
  const list = current.length
    ? current
    : mine.filter(
        (ev) =>
          ev.state === "PRE" && ev.hasTime && ev.startMs > now && ev.startMs <= now + UPCOMING_MS
      );
  return list.sort(order).slice(0, MAX_GAMES);
}
