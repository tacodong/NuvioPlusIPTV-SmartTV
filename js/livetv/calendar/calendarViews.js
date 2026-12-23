// Calendar (Nuvio + IPTV): what each view shows, worked out from the days
// (Android MuiCalendar.kt). No page code here.

import {
  addLocalDays,
  calendarDayNumber,
  localDateKey
} from "../../core/util/episodeReleaseDate.js";
import { buildMonthGrid, calendarItemKey } from "../../core/calendar/calendarDays.js";

export const CALENDAR_VIEWS = ["agenda", "week", "month"];
export const CALENDAR_FILTERS = ["shows", "tv", "games"];
// How long an episode counts as on now when the guide doesn't say.
const EPISODE_MS = 45 * 60000;

export function isOnNow(item, hit, now) {
  if (item.kind === "game") return Boolean(item.live);
  return hit ? hit.start <= now && now < hit.end : false;
}

function isOver(item, hit, now) {
  if (item.kind === "game") return item.hasAired;
  if (hit) return hit.end <= now;
  return item.hasAired && item.releaseTimestamp + EPISODE_MS < now;
}

// Days with their games added, and only what the filter lets through.
export function mergeCalendarDays(days, games, filter, hits) {
  const byDate = new Map();
  const add = (date, item) => {
    if (filter === "shows" && item.kind === "game") return;
    if (filter === "games" && item.kind !== "game") return;
    if (filter === "tv" && !hits.has(calendarItemKey(item))) return;
    const key = localDateKey(date);
    if (!byDate.has(key)) byDate.set(key, { date, items: [] });
    byDate.get(key).items.push(item);
  };
  (days || []).forEach((day) => day.items.forEach((item) => add(day.date, item)));
  (games || []).forEach((item) => add(item.date, item));
  return Array.from(byDate.values())
    .sort((a, b) => a.date - b.date)
    .map((day) => ({
      ...day,
      items: day.items.sort(
        (a, b) => a.sortTimestamp - b.sortTimestamp || a.name.localeCompare(b.name)
      )
    }));
}

// Agenda: the next 7 days, what's after them, and what has aired.
export function agendaRails(days, today, now, hits = new Map()) {
  const first = calendarDayNumber(today);
  const soon = [];
  const later = [];
  const past = [];
  (days || []).forEach((day) => {
    const offset = calendarDayNumber(day.date) - first;
    day.items.forEach((item) => {
      const hit = hits.get(calendarItemKey(item));
      // Episodes without an air time stay under "Coming up" all day.
      if (offset < 0 || (offset === 0 && item.kind === "game" && isOver(item, hit, now)))
        past.push(item);
      else (offset < 7 ? soon : later).push(item);
    });
  });
  return [
    { key: "soon", items: soon },
    { key: "later", items: later },
    { key: "past", items: past.reverse() }
  ].filter((rail) => rail.items.length);
}

export function weekStart(date, firstDayOfWeek) {
  return addLocalDays(date, -((date.getDay() - (Number(firstDayOfWeek) || 0) + 7) % 7));
}

export function weekColumns(start, today, byDate) {
  const todayKey = localDateKey(today);
  return Array.from({ length: 7 }, (_, index) => {
    const date = addLocalDays(start, index);
    const key = localDateKey(date);
    return { date, key, isToday: key === todayKey, items: byDate.get(key)?.items || [] };
  });
}

// The month's weeks, without a last week that's all next month.
export function monthCells(options) {
  const cells = buildMonthGrid(options);
  while (cells.length > 28 && !cells.slice(-7).some((cell) => cell.inMonth)) cells.length -= 7;
  return cells;
}

export function comingUpAfter(days, date, count) {
  const key = localDateKey(date);
  const out = [];
  for (const day of days || []) {
    if (localDateKey(day.date) <= key) continue;
    for (const item of day.items) {
      out.push(item);
      if (out.length === count) return out;
    }
  }
  return out;
}

// The cards to have on the page around the one you're on.
export function cardWindow(index, count, before, after) {
  return [Math.max(0, index - before), Math.min(count - 1, index + after)];
}

// A picture no bigger than it's shown: a full-size one takes many times the
// memory on the TV.
export function sizedArtwork(url, width) {
  const sized = String(url || "").replace(
    /^(https?:\/\/image\.tmdb\.org\/t\/p\/)(original|w\d+)\//i,
    `$1w${width}/`
  );
  // Its wide pictures come as 480 across, or 1920: 8 MB each once on screen.
  return width > 500
    ? sized
    : sized.replace(
        /^(https?:\/\/images\.metahub\.space\/background\/)(medium|large)\//i,
        "$1small/"
      );
}

// The first and last month to go to: the episodes' own, and any with games.
export function monthsWithGames([first, last], games) {
  return games.reduce(
    ([from, to], game) => {
      const month = localDateKey(game.date).slice(0, 7);
      return [month < from ? month : from, month > to ? month : to];
    },
    [first, last]
  );
}
