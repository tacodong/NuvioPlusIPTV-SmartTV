// Sports (Nuvio + IPTV): My Sports as rows, ported from the Android app
// (SportsRows.kt): what's on now and next across everything you follow
// ("Live & Upcoming"), then a row per team you follow, a row per league you
// follow, and one per name. Each row runs left to right in date order and
// opens on the game that's on or next (results are to the left of it).
// The big card's games ("heroes") are the ones on now, then the next few.

import { leagueOf } from "./sportsCatalog.js";
import { followsInSport, isMine, rowKeys, teamFamily, teamKey } from "./sportsFollowsModel.js";

const HOUR = 3600000;
const DAY = 24 * HOUR;
// Results kept at the start of a team's row.
const RESULTS = 5;
// A league's row: a full NFL week of results; event leagues a whole season.
const LEAGUE_RESULTS = 16;
const SEASON_RESULTS = 80;
const SEASON_MONTHS = 12;
const LEAGUE_BACK_DAYS = 45;

function isOver(ev, now) {
  return (
    ev.state === "POST" ||
    (ev.state === "OFF" && ev.startMs < now) ||
    (ev.state === "PRE" && ev.hasTime && ev.startMs < now - 3 * HOUR)
  );
}

/** Games in date order: the last few results, then what's on and what's next. */
export function timeline(key, title, kind, games, now, extra = {}) {
  const sorted = games.slice().sort((a, b) => a.startMs - b.startMs);
  const done = sorted.filter((ev) => isOver(ev, now));
  const doneIds = new Set(done.map((ev) => ev.id));
  const ahead = sorted.filter((ev) => !doneIds.has(ev.id));
  const past = done.slice(Math.max(0, done.length - (extra.results || RESULTS)));
  return {
    key,
    title,
    kind,
    team: extra.team || null,
    league: extra.league || null,
    events: past.concat(ahead),
    startIndex: ahead.length ? past.length : Math.max(0, past.length - 1)
  };
}

function distinctById(list) {
  const seen = new Set();
  return list.filter((ev) => {
    if (seen.has(ev.id)) return false;
    seen.add(ev.id);
    return true;
  });
}

/**
 * The page: { heroes, rows }. With [sport], only that sport's teams, leagues
 * and games ("Football" from the top bar shows Arsenal and the Premier League,
 * not the NFL).
 */
export function buildMySports({ events, follows, now, sport = null }) {
  if (sport) {
    const f = followsInSport(follows, sport);
    const known = events.filter((ev) => leagueOf(ev.leagueId)?.sport === sport);
    return buildMySports({ events: known, follows: f, now });
  }
  const rows = [];

  // ---- Live & Upcoming: everything you follow, on now or in the next week
  const soon = events
    .filter(
      (ev) =>
        (isMine(ev, follows) || follows.pins.indexOf(ev.leagueId) !== -1) &&
        (ev.state === "LIVE" ||
          (ev.state === "PRE" && ev.startMs >= now - 3 * HOUR && ev.startMs <= now + 8 * DAY))
    )
    .sort(
      (a, b) => (a.state === "LIVE" ? 0 : 1) - (b.state === "LIVE" ? 0 : 1) || a.startMs - b.startMs
    )
    .slice(0, 24);
  if (soon.length) {
    rows.push({
      key: "up",
      title: "Live & Upcoming",
      kind: "UPCOMING",
      team: null,
      league: null,
      events: soon,
      startIndex: 0
    });
  }

  // ---- a row per team (its games in every competition of its family)
  follows.teams.forEach((t) => {
    const family = teamFamily(t.leagueId);
    const games = events.filter(
      (ev) =>
        teamFamily(ev.leagueId) === family &&
        [ev.away, ev.home].some((side) => side && String(side.team?.id) === t.teamId)
    );
    rows.push(timeline(`t:${teamKey(t)}`, t.name, "TEAM", games, now, { team: t }));
  });

  // ---- a row per league you follow
  follows.pins.forEach((id) => {
    const league = leagueOf(id);
    if (!league) return;
    const all = events.filter((ev) => ev.leagueId === id);
    const done = all.filter(
      (ev) => (ev.state === "POST" || ev.state === "OFF") && ev.startMs < now
    );
    const eventLeague = league.kind === "EVENT";
    let recent;
    if (eventLeague) {
      // Races, fight cards and tournaments: the whole season back.
      recent = done.filter((ev) => ev.startMs >= now - SEASON_MONTHS * 31 * DAY);
    } else {
      // The last week's results, or the league's last round when it hasn't played this week.
      recent = done.filter((ev) => ev.startMs >= now - 7 * DAY);
      if (!recent.length && done.length) {
        const newest = Math.max.apply(
          null,
          done.map((ev) => ev.startMs)
        );
        recent = done.filter(
          (ev) => ev.startMs >= now - LEAGUE_BACK_DAYS * DAY && ev.startMs >= newest - 4 * DAY
        );
      }
    }
    const ahead = all
      .filter(
        (ev) =>
          ev.state === "LIVE" ||
          ((ev.state === "PRE" || ev.state === "OFF") && ev.startMs >= now - 3 * HOUR)
      )
      .sort((a, b) => a.startMs - b.startMs)
      .slice(0, 60);
    const games = distinctById(recent.concat(ahead));
    if (!games.length) return;
    rows.push(
      timeline(`l:${id}`, league.name, "LEAGUE", games, now, {
        league,
        results: eventLeague ? SEASON_RESULTS : LEAGUE_RESULTS
      })
    );
  });

  // ---- names you follow (shows the guide finds with them)
  follows.words.forEach((w) => {
    const lower = w.toLowerCase();
    const games = events.filter((ev) => ev.word && String(ev.word).toLowerCase() === lower);
    if (games.length) rows.push(timeline(`w:${w}`, `\u201c${w}\u201d`, "WORD", games, now));
  });

  // The big card: games at a set time (not a week-long tournament), on now or next.
  const heroes = soon
    .filter(
      (ev) =>
        ev.hasTime && (ev.state === "LIVE" || (ev.state === "PRE" && ev.startMs >= now - HOUR))
    )
    .slice(0, 8);
  // Your order (Arrange My Sports); Live & Upcoming always first.
  const keys = rowKeys(follows);
  const rank = (row) => {
    const i = keys.indexOf(row.key);
    return i < 0 ? 1e9 : i;
  };
  const sorted = rows
    .filter((row) => row.kind === "UPCOMING")
    .concat(rows.filter((row) => row.kind !== "UPCOMING").sort((a, b) => rank(a) - rank(b)));
  return { heroes, rows: sorted };
}

/** "Today", "Tomorrow", "Yesterday", or null (another day: the caller writes the date). */
export function dayWordOffset(ms, now) {
  const day = (t) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  return Math.round((day(ms) - day(now)) / DAY);
}

/** The round or week from a game's subtitle ("Round 12", "Week 8"), and the rest (the ground). */
export function splitSubtitle(ev) {
  const parts = ev.subtitle ? String(ev.subtitle).split(" · ") : [];
  const round =
    parts.find(
      (p) => p.indexOf("Round ") === 0 || p.indexOf("Week ") === 0 || p.indexOf("Matchday ") === 0
    ) || null;
  const rest = parts.filter((p) => p !== round);
  return { round, place: rest.length ? rest[rest.length - 1] : null };
}

export function rowStartAt(row, now) {
  const i = row.events.findIndex((ev) => !isOver(ev, now));
  return i >= 0 ? i : Math.max(0, row.events.length - 1);
}

export function lastResultBefore(row, start) {
  for (let i = Math.min(start, row.events.length) - 1; i >= 0; i -= 1) {
    const ev = row.events[i];
    if (ev.state === "POST" && ev.away && ev.home) return ev;
  }
  return null;
}

// Keep only the row layout; rebind to the current events, never cache scores.
export function createSportsRowSnapshot() {
  let previous = null;
  return (input) => {
    const { events, follows, now, sport, profile } = input;
    const gates = [
      -8 * DAY,
      0,
      HOUR,
      3 * HOUR,
      7 * DAY,
      LEAGUE_BACK_DAYS * DAY,
      SEASON_MONTHS * 31 * DAY
    ];
    const signature = JSON.stringify([
      profile,
      sport,
      follows,
      events.map((ev) => [
        ev.id,
        ev.leagueId,
        ev.state,
        ev.source,
        ev.word,
        ev.away?.team?.id,
        ev.home?.team?.id,
        ev.hasTime,
        ev.startMs,
        gates.map((limit) => now - ev.startMs > limit)
      ])
    ]);
    if (previous?.signature !== signature) {
      const page = buildMySports(input);
      previous = {
        signature,
        heroes: page.heroes.map((ev) => ev.id),
        rows: page.rows.map((row) => ({
          ...row,
          events: row.events.map((ev) => ev.id)
        }))
      };
      return page;
    }
    const fresh = new Map(events.map((ev) => [ev.id, ev]));
    return {
      heroes: previous.heroes.map((id) => fresh.get(id)),
      rows: previous.rows.map((row) => ({
        ...row,
        events: row.events.map((id) => fresh.get(id))
      }))
    };
  };
}
