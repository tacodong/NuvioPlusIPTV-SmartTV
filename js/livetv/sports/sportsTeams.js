// Sports (Nuvio + IPTV): the teams you can follow and the games of what you
// follow, from ESPN's free public feed (no key), as the Android app gets them
// (SportsRepository.kt teams / leagueTeams / team schedules, TeamPickerSearch.kt):
//  - a league's teams (ESPN /teams), kept for the session;
//  - a team's season (ESPN /teams/{id}/schedule, and its fixtures for football);
//  - a followed league's days around today (ESPN takes one day per request).
// The games come out in the same shape as sportsFeeds.js parseEvent.

import { fetchText } from "../data/xtreamClient.js";
import { LEAGUES } from "./sportsLeagues.js";
import { leagueOf, norm, orderedLeagues, shownLeagues } from "./sportsCatalog.js";
import { ESPN, easternDayKey, fetchScoreboard, parseEvent } from "./sportsFeeds.js";
import { teamFamily, teamKey } from "./sportsFollowsModel.js";

const HOUR = 3600000;
const DAY = 24 * HOUR;
const REFRESH_MS = 15 * 60 * 1000;
const LEAGUE_DAYS_BACK = 3;
const LEAGUE_DAYS_AHEAD = 7;
// Fight cards are weeks apart, and ESPN gives them all for one range of days.
const FIGHT_DAYS_BACK = 35;
const FIGHT_DAYS_AHEAD = 63;
// Sorts before the day keys, so a day asked for later wins (see events()).
const RANGE_KEY = "0";
const PARALLEL = 4;

const teamCache = new Map(); // league id -> teams
const teamLoads = new Map(); // league id -> promise
const scheduleCache = new Map(); // team key -> { at, events }
const leagueCache = new Map(); // league id -> { at, days: Map(day -> events) }
const loading = new Set();
const listeners = new Set();
let version = 0;

function notify() {
  version += 1;
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (_) {
      // A page that went away shouldn't stop the rest.
    }
  });
}

async function getJson(url) {
  return JSON.parse(await fetchText(url, { headers: { Accept: "application/json" } }));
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

function str(object, name) {
  const value = object?.[name];
  if (value == null) return null;
  const text = String(value);
  return text.trim() && text !== "null" ? text : null;
}

function hexColor(value) {
  const hex = String(value || "")
    .trim()
    .replace(/^#/, "");
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toLowerCase()}` : null;
}

function pickLogo(logos) {
  let first = null;
  for (const logo of logos || []) {
    const href = str(logo, "href");
    if (!href) continue;
    if (!first) first = href;
    const rel = Array.isArray(logo.rel) ? logo.rel : [];
    if (rel.indexOf("default") !== -1 && rel.indexOf("dark") === -1) return href;
  }
  return first;
}

/** A team in ESPN's teams list, in the shape parseEvent gives a side's team. */
export function teamFromEspn(league, team) {
  const id = str(team, "id");
  const name = str(team, "shortDisplayName") || str(team, "name") || str(team, "displayName");
  if (!id || !name) return null;
  return {
    leagueId: league.id,
    id,
    name,
    fullName: str(team, "displayName") || str(team, "name") || "",
    abbr: str(team, "abbreviation") || "",
    location: str(team, "location"),
    color: hexColor(str(team, "color")),
    altColor: hexColor(str(team, "alternateColor")),
    logo: str(team, "logo") || pickLogo(team.logos)
  };
}

export function parseTeams(league, root) {
  const teams = root?.sports?.[0]?.leagues?.[0]?.teams || [];
  return teams
    .map((entry) => teamFromEspn(league, entry?.team))
    .filter((t) => t && t.fullName)
    .sort((a, b) =>
      String(a.location || a.fullName)
        .toLowerCase()
        .localeCompare(String(b.location || b.fullName).toLowerCase())
    );
}

async function leagueTeams(league) {
  if (teamCache.has(league.id)) return teamCache.get(league.id);
  if (teamLoads.has(league.id)) return teamLoads.get(league.id);
  const job = getJson(`${ESPN}${league.espnPath || league.id}/teams?limit=1000`)
    .then((root) => {
      const list = parseTeams(league, root);
      if (list.length) teamCache.set(league.id, list);
      return list;
    })
    .catch(() => [])
    .then((list) => {
      teamLoads.delete(league.id);
      return list;
    });
  teamLoads.set(league.id, job);
  return job;
}

function nationalGroup(league) {
  return `${league.sport}${league.women ? "|w" : ""}`;
}

/**
 * A league's teams (Follow Teams & Leagues). Countries: every country ESPN
 * lists in any of that sport's international competitions, so England is
 * there between tournaments too.
 */
export async function teamsOf(league) {
  if (!league) return [];
  if (!league.national) return leagueTeams(league);
  const all = new Map();
  const group = LEAGUES.filter((l) => l.national && nationalGroup(l) === nationalGroup(league));
  const lists = await Promise.all(group.map((l) => leagueTeams(l)));
  lists.forEach((list, i) =>
    list.forEach((t) => {
      if (!all.has(t.id))
        all.set(t.id, group[i].id === league.id ? t : { ...t, leagueId: league.id });
    })
  );
  return Array.from(all.values()).sort((a, b) =>
    a.fullName.toLowerCase().localeCompare(b.fullName.toLowerCase())
  );
}

/** Teams already fetched for a league (null: not yet). */
export function cachedTeams(leagueId) {
  return teamCache.get(leagueId) || null;
}

/** The leagues team search looks in: your region's first, then every other, countries once. */
export function searchLeagues(settings) {
  const teamLeague = (l) => l.kind !== "EVENT" && !l.national;
  const out = [];
  const add = (l) => {
    if (out.indexOf(l) === -1) out.push(l);
  };
  shownLeagues(settings).filter(teamLeague).forEach(add);
  orderedLeagues(settings).filter(teamLeague).forEach(add);
  const groups = new Set();
  LEAGUES.filter((l) => l.national).forEach((l) => {
    if (groups.has(nationalGroup(l))) return;
    groups.add(nationalGroup(l));
    add(l);
  });
  return out;
}

/** Teams whose names match (TeamPickerSearch): a club in several competitions once. */
export function matchTeams(teams, query) {
  const q = norm(query).trim();
  if (q.length < 2) return [];
  const seen = new Set();
  return teams.filter((t) => {
    const hit = [t.fullName, t.name, t.location, t.abbr]
      .filter(Boolean)
      .some((name) => norm(name).indexOf(q) !== -1);
    if (!hit) return false;
    const key = `${teamFamily(t.leagueId)}|${t.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Searches every league's teams eight leagues at a time; onResults(list)
 * after each batch. isCancelled() stops it (a newer search started).
 */
export async function searchTeams(settings, query, onResults, isCancelled) {
  const leagues = searchLeagues(settings);
  const found = [];
  for (let i = 0; i < leagues.length; i += 8) {
    if (isCancelled()) return;
    const batch = leagues.slice(i, i + 8);
    const lists = await Promise.all(batch.map((l) => teamsOf(l)));
    if (isCancelled()) return;
    lists.forEach((list) => list.forEach((t) => found.push(t)));
    onResults(matchTeams(found, query));
  }
}

/** Leagues whose name, short name or guide name matches. */
export function matchLeagues(settings, query) {
  const q = norm(query).trim();
  if (q.length < 2) return [];
  const shown = new Set(shownLeagues(settings).map((l) => l.id));
  return orderedLeagues(settings)
    .filter((l) =>
      [l.name, l.short].concat(l.guideWords || []).some((name) => norm(name).indexOf(q) !== -1)
    )
    .sort(
      (a, b) =>
        (norm(b.name).trim().indexOf(q) === 0 ? 1 : 0) -
          (norm(a.name).trim().indexOf(q) === 0 ? 1 : 0) ||
        (shown.has(b.id) ? 1 : 0) - (shown.has(a.id) ? 1 : 0)
    );
}

// ---- the games of what you follow ------------------------------------------------

/** A team's schedule: each game under its own competition when the feed says which. */
export function parseSchedule(league, root, now = Date.now()) {
  const prefix = String(league.espnPath || league.id).split("/")[0];
  const out = [];
  (root?.events || []).forEach((ev) => {
    try {
      const slug = str(ev.league, "slug") || str(ev.competitions?.[0]?.league, "slug");
      const own = (slug && leagueOf(`${prefix}/${slug}`)) || league;
      const parsed = parseEvent(own, ev, now);
      if (parsed) out.push(parsed);
    } catch (_) {
      // One odd game shouldn't lose the rest.
    }
  });
  return out;
}

async function loadSchedule(team) {
  const league = leagueOf(team.leagueId);
  if (!league) return;
  const base = `${ESPN}${league.espnPath || league.id}/teams/${encodeURIComponent(team.teamId)}/schedule`;
  const urls = [base];
  // Football: the results so far, and (separately) the games still to play.
  if (league.id.indexOf("soccer/") === 0 || league.national) urls.push(`${base}?fixture=true`);
  const events = [];
  await Promise.all(
    urls.map((url) =>
      getJson(url)
        .then((root) => parseSchedule(league, root).forEach((ev) => events.push(ev)))
        .catch(() => {})
    )
  );
  // Schedules leave out team colours: the league's teams list has them.
  const teams = await leagueTeams(league);
  const colours = new Map(teams.map((t) => [t.id, t]));
  events.forEach((ev) =>
    [ev.away, ev.home].forEach((side) => {
      const known = side && colours.get(side.team.id);
      if (known && !side.team.color) {
        side.team.color = known.color;
        side.team.altColor = known.altColor;
      }
    })
  );
  scheduleCache.set(teamKey(team), { at: Date.now(), events });
}

async function loadLeagueDays(league, now) {
  const entry = leagueCache.get(league.id) || { at: 0, days: new Map() };
  leagueCache.set(league.id, entry);
  if (league.sport === "FIGHTING") {
    try {
      entry.days.set(
        RANGE_KEY,
        await fetchScoreboard(
          league,
          easternDayKey(now - FIGHT_DAYS_BACK * DAY),
          easternDayKey(now + FIGHT_DAYS_AHEAD * DAY)
        )
      );
    } catch (_) {
      // Keep what we had.
    }
    entry.at = Date.now();
    return;
  }
  const days = [];
  for (let d = -LEAGUE_DAYS_BACK; d <= LEAGUE_DAYS_AHEAD; d += 1) {
    days.push(easternDayKey(now + d * DAY));
  }
  await runLimited(days, PARALLEL, async (day) => {
    try {
      entry.days.set(day, await fetchScoreboard(league, day, day));
    } catch (_) {
      // Keep what we had for that day.
    }
  });
  entry.at = Date.now();
}

export const SportsMyFeed = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  version() {
    return version;
  },

  isLoading() {
    return loading.size > 0;
  },

  // Your teams' seasons and your leagues' days (each kept 15 minutes).
  load(follows, { force = false, now = Date.now() } = {}) {
    const jobs = [];
    follows.teams.forEach((team) => {
      const key = `t:${teamKey(team)}`;
      const had = scheduleCache.get(teamKey(team));
      if (loading.has(key) || (!force && had && now - had.at < REFRESH_MS)) return;
      loading.add(key);
      jobs.push(
        loadSchedule(team).then(() => {
          loading.delete(key);
          notify();
        })
      );
    });
    follows.pins.forEach((id) => {
      const league = leagueOf(id);
      const key = `l:${id}`;
      const had = leagueCache.get(id);
      if (!league || loading.has(key) || (!force && had && now - had.at < REFRESH_MS)) return;
      loading.add(key);
      jobs.push(
        loadLeagueDays(league, now).then(() => {
          loading.delete(key);
          notify();
        })
      );
    });
    if (jobs.length) notify();
    return Promise.all(jobs);
  },

  // Today's scoreboard again for these leagues (live games' scores).
  async refreshToday(leagueIds, now = Date.now()) {
    const day = easternDayKey(now);
    const leagues = leagueIds.map((id) => leagueOf(id)).filter(Boolean);
    await runLimited(leagues, PARALLEL, async (league) => {
      try {
        const events = await fetchScoreboard(league, day, day);
        const entry = leagueCache.get(league.id) || { at: 0, days: new Map() };
        entry.days.set(day, events);
        leagueCache.set(league.id, entry);
      } catch (_) {
        // The next round tries again.
      }
    });
    if (leagues.length) notify();
  },

  // Every game these feeds found (newest answer for a game wins).
  events() {
    const byId = new Map();
    scheduleCache.forEach((entry) => entry.events.forEach((ev) => byId.set(ev.id, ev)));
    leagueCache.forEach((entry) =>
      Array.from(entry.days.keys())
        .sort()
        .forEach((day) => entry.days.get(day).forEach((ev) => byId.set(ev.id, ev)))
    );
    return Array.from(byId.values());
  }
};

/**
 * The games My Sports, reminders and alerts look at: the Sports page's (the
 * freshest for the leagues it shows) over these feeds'.
 */
export function mergeEvents(primary, extra) {
  const byId = new Map();
  extra.forEach((ev) => byId.set(ev.id, ev));
  primary.forEach((ev) => {
    const other = byId.get(ev.id);
    // A scoreboard game wins, but keeps colours a schedule may have had.
    byId.set(ev.id, other ? { ...other, ...ev } : ev);
  });
  return Array.from(byId.values());
}

export async function suggestedTeams(follows, { load = teamsOf, isCancelled = () => false } = {}) {
  const leagues = Array.from(
    new Set(follows.teams.map((t) => t.leagueId).concat(follows.pins, follows.leagues))
  )
    .map(leagueOf)
    .filter((league) => league && league.kind !== "EVENT" && !league.guideOnly)
    .slice(0, 3);
  const following = new Set(follows.teams.map((t) => `${teamFamily(t.leagueId)}|${t.teamId}`));
  const seen = new Set();
  const out = [];
  for (const league of leagues) {
    if (isCancelled()) return [];
    const list = await Promise.resolve()
      .then(() => load(league))
      .catch(() => []);
    if (isCancelled()) return [];
    list
      .filter((t) => !following.has(`${teamFamily(t.leagueId)}|${t.id}`))
      .slice(0, 4)
      .forEach((t) => {
        // Ids repeat between sports.
        const key = `${teamFamily(t.leagueId)}|${t.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(t);
        }
      });
    if (out.length >= 8) break;
  }
  return out.slice(0, 8);
}
