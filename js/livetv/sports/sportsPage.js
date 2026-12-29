// Sports (Nuvio + IPTV): what the All Events page shows for a day, ported
// from the Android app (SportsPageLists.kt): the day's games in the shown
// leagues, its sports (for the sport row), and the sections LIVE NOW,
// COMING UP, THIS WEEK and FINISHED, each in Android's order.

import { orderedLeagues, shownLeagues, sportOf, sportsOrder } from "./sportsCatalog.js";
import { isMine } from "./sportsFollowsModel.js";

function onDay(ev, dayStart, dayEnd, now) {
  // A finished game shows on the day it finished only.
  if (ev.state === "POST") {
    const finished = ev.hasTime ? ev.startMs : Math.min(ev.endMs || ev.startMs, now);
    return finished >= dayStart && finished < dayEnd;
  }
  if (ev.hasTime) return ev.startMs >= dayStart && ev.startMs < dayEnd;
  // A tournament still to come: on the day it starts only.
  if (ev.state === "PRE") return ev.startMs >= dayStart && ev.startMs < dayEnd;
  // One under way: today and the days ahead it still runs.
  return dayEnd > now && ev.startMs < dayEnd && (ev.endMs || ev.startMs + 1) >= dayStart;
}

/**
 * query:   { dayStart, dayEnd, day (offset from today), sport, league }
 * events:  every game known
 * matches: event id -> channels found (Map)
 * follows: what you follow; "Only Games on My Channels" never hides those games
 */
export function buildSportsPage({
  query,
  events,
  matches = new Map(),
  settings = {},
  follows = null,
  now = Date.now(),
  dayStartOf
}) {
  const active = new Set(shownLeagues(settings).map((league) => league.id));
  // "Only Games on My Channels": once channels have been found, games on now or
  // coming up that none of them show are left out. Results and yours stay.
  const onlyMine =
    settings.onlyOnMyChannels === true &&
    Array.from(matches.values()).some((list) => list && list.length > 0);
  const yours = (ev) =>
    Boolean(ev.word) ||
    Boolean(
      follows && ((follows.leagues || []).indexOf(ev.leagueId) !== -1 || isMine(ev, follows))
    );
  const inDay = (ev, from, to) =>
    (active.has(ev.leagueId) || ev.leagueId === "guide/other") &&
    onDay(ev, from, to, now) &&
    (!onlyMine || ev.state === "POST" || (matches.get(ev.id) || []).length > 0 || yours(ev));
  const dayEvents = events.filter((ev) => inDay(ev, query.dayStart, query.dayEnd));
  const order = sportsOrder(settings);
  const allSports = [];
  dayEvents.forEach((ev) => {
    const sport = sportOf(ev.leagueId);
    if (allSports.indexOf(sport) === -1) allSports.push(sport);
  });
  allSports.sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const sport = query.sport && allSports.indexOf(query.sport) !== -1 ? query.sport : null;

  // A sport picked: its leagues (ones with games this day first).
  let sportLeagues = [];
  if (sport) {
    const withGames = new Set(dayEvents.map((ev) => ev.leagueId));
    sportLeagues = orderedLeagues(settings)
      .filter((league) => league.sport === sport && active.has(league.id))
      .sort((a, b) => (withGames.has(a.id) ? 0 : 1) - (withGames.has(b.id) ? 0 : 1));
  }
  const league =
    query.league && sportLeagues.some((l) => l.id === query.league) ? query.league : null;

  // The picked league with nothing this day: its next match day instead.
  let nextDay = null;
  let shown;
  if (league) {
    shown = dayEvents.filter((ev) => ev.leagueId === league);
    if (!shown.length && dayStartOf) {
      for (let d = (query.day || 0) + 1; d <= 7; d += 1) {
        const games = events.filter(
          (ev) => ev.leagueId === league && inDay(ev, dayStartOf(d), dayStartOf(d + 1))
        );
        if (games.length) {
          nextDay = d;
          shown = games;
          break;
        }
      }
    }
  } else if (sport) {
    shown = dayEvents.filter((ev) => sportOf(ev.leagueId) === sport);
  } else {
    shown = dayEvents;
  }

  const leagueRank = new Map(orderedLeagues(settings).map((l, i) => [l.id, i]));
  const rank = (ev) => (leagueRank.has(ev.leagueId) ? leagueRank.get(ev.leagueId) : 999);
  const hasChannels = (ev) => (matches.get(ev.id) || []).length > 0;
  // Golf, tennis, a race weekend: "in progress" all week. Live Now only while
  // one of your channels is showing it; otherwise under This Week.
  const airingNow = (ev) =>
    (matches.get(ev.id) || []).some(
      (m) => m.program && now >= m.program.start && now < m.program.end
    );
  const weekLong = shown.filter((ev) => !ev.hasTime && ev.state === "LIVE" && !airingNow(ev));
  const weekIds = new Set(weekLong.map((ev) => ev.id));
  const live = shown
    .filter((ev) => ev.state === "LIVE" && !weekIds.has(ev.id))
    .sort(
      (a, b) =>
        (hasChannels(b) ? 1 : 0) - (hasChannels(a) ? 1 : 0) ||
        rank(a) - rank(b) ||
        a.startMs - b.startMs
    );
  const upcoming = shown
    .filter((ev) => ev.state === "PRE" || ev.state === "OFF")
    .sort(
      (a, b) =>
        (a.hasTime ? a.startMs : -Infinity) - (b.hasTime ? b.startMs : -Infinity) ||
        rank(a) - rank(b)
    );
  const finished = shown
    .filter((ev) => ev.state === "POST")
    .sort((a, b) => b.startMs - a.startMs || rank(a) - rank(b));
  const liveCount = dayEvents.filter(
    (ev) => ev.state === "LIVE" && (ev.hasTime || airingNow(ev))
  ).length;
  return {
    dayEvents,
    allSports,
    sport,
    sportLeagues,
    league,
    nextDay,
    sections: { live, upcoming, weekLong, finished },
    liveCount
  };
}

// "COMING UP" on today, "SCHEDULE" ahead, "DIDN'T START" for past days.
export function upcomingLabel(day) {
  if (day === 0) return "COMING UP";
  return day > 0 ? "SCHEDULE" : "DIDN'T START";
}

export function finishedLabel(day) {
  return day < 0 ? "RESULTS" : "FINISHED";
}
