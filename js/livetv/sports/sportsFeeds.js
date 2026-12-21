// Sports (Nuvio + IPTV): ESPN's public scoreboard feed, as the Android app
// reads it (SportsFeeds.kt). Free, no key, and it answers cross-origin
// requests, so the TV asks it directly. Scores aren't private, and no browser
// name is made up (ESPN turns away requests that pretend to be Chrome).

import { fetchText } from "../data/xtreamClient.js";
import { homeFirst, leagueOf } from "./sportsCatalog.js";

export const ESPN = "https://site.api.espn.com/apis/site/v2/sports/";
const HOUR = 3600000;
const MINUTE = 60000;

export const GameState = { PRE: "PRE", LIVE: "LIVE", POST: "POST", OFF: "OFF" };

// ESPN uses US Eastern days. US daylight-saving rules have been stable
// since 2007; the Sports window only asks for dates around today.
export function easternDayKey(ms) {
  const year = new Date(ms).getUTCFullYear();
  const march = new Date(Date.UTC(year, 2, 1)).getUTCDay();
  const november = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const summer =
    ms >= Date.UTC(year, 2, 8 + ((7 - march) % 7), 7) &&
    ms < Date.UTC(year, 10, 1 + ((7 - november) % 7), 6);
  const d = new Date(ms - (summer ? 4 : 5) * HOUR);
  const pad = (n) => (n < 10 ? `0${n}` : String(n));
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

export function scoreboardUrl(league, fromDay, toDay) {
  const dates = fromDay === toDay ? fromDay : `${fromDay}-${toDay}`;
  return `${ESPN}${league.espnPath || league.id}/scoreboard?dates=${dates}&limit=1000${league.espnQuery || ""}`;
}

export async function fetchScoreboard(league, fromDay, toDay) {
  const text = await fetchText(scoreboardUrl(league, fromDay, toDay), {
    headers: { Accept: "application/json" },
    timeoutMs: 20000
  });
  const root = JSON.parse(text);
  if (!Array.isArray(root?.events)) throw new Error("Invalid ESPN scoreboard");
  return parseScoreboard(league, root);
}

function str(object, name) {
  const value = object?.[name];
  if (value == null) return null;
  const text = String(value);
  return text.trim() && text !== "null" ? text : null;
}

export function parseIso(value) {
  if (!value) return null;
  // ESPN writes "2026-12-21T18:00Z" (no seconds), which old TVs can't parse.
  const text = String(value).replace(/T(\d{2}):(\d{2})Z$/, "T$1:$2:00Z");
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

function hexColor(value) {
  const hex = String(value || "")
    .trim()
    .replace(/^#/, "");
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toLowerCase()}` : null;
}

// The normal logo (not the one made for dark backgrounds).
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

function teamOf(league, team, athlete) {
  if (team) {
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
  if (athlete) {
    const name = str(athlete, "displayName") || str(athlete, "fullName");
    if (!name) return null;
    return {
      leagueId: league.id,
      id: str(athlete, "id") || name,
      name: str(athlete, "shortName") || name,
      fullName: name,
      abbr: (name.split(" ").pop() || "").slice(0, 3).toUpperCase(),
      location: null,
      color: null,
      altColor: null,
      logo: str(athlete.headshot, "href") || str(athlete.flag, "href")
    };
  }
  return null;
}

const CLOCK_FIRST = /^(\d{1,2}:\d{2}(?:\.\d)?)\s*-\s*(.+)$/;
const OFF_STATUS = /POSTPONED|CANCEL|SUSPENDED|FORFEIT|ABANDON/;

function progressOf(league, period, clockSec, displayClock) {
  if (period <= 0) return null;
  const countdown = (periods, len) => {
    if (!Number.isFinite(clockSec)) return null;
    const done = Math.min(period - 1, periods) * len + (len - Math.max(0, Math.min(len, clockSec)));
    return Math.max(0, Math.min(1, done / (periods * len)));
  };
  switch (league.sport) {
    case "AMERICAN_FOOTBALL":
      return countdown(4, 900);
    case "BASKETBALL":
      if (league.id === "basketball/nba") return countdown(4, 720);
      if (league.id === "basketball/mens-college-basketball") return countdown(2, 1200);
      return countdown(4, 600);
    case "HOCKEY":
      return countdown(3, 1200);
    case "BASEBALL":
      return Math.max(0, Math.min(1, (period - 0.5) / 9));
    case "FOOTBALL": {
      const minute = /^(\d+)/.exec(String(displayClock || ""));
      return minute ? Math.max(0, Math.min(1, Number(minute[1]) / 90)) : null;
    }
    default:
      return null;
  }
}

// Best first, since the first is what a game shows: national channels, then
// the home team's, then the away team's; apps and websites after real channels.
function broadcastsOf(competition) {
  const ranked = [];
  const marketRank = (market) => {
    const m = String(market || "").toLowerCase();
    if (m === "national") return 0;
    if (m === "home") return 1;
    if (m === "away") return 2;
    return 3;
  };
  (competition?.broadcasts || []).forEach((b) => {
    const rank = marketRank(str(b, "market"));
    (b?.names || []).forEach((name) => {
      if (name) ranked.push({ name: String(name), rank });
    });
  });
  (competition?.geoBroadcasts || []).forEach((b) => {
    const rank = marketRank(str(b?.market, "type"));
    const name = str(b?.media, "shortName");
    if (name) ranked.push({ name, rank });
  });
  const isApp = (name) => {
    const n = name.toLowerCase();
    return (
      n.slice(-4) === " app" ||
      n.indexOf(".com") !== -1 ||
      n.indexOf("league pass") !== -1 ||
      n.slice(-1) === "+"
    );
  };
  const out = [];
  ranked
    .map((entry, index) => ({ ...entry, index }))
    .sort(
      (a, b) =>
        a.rank - b.rank || (isApp(a.name) ? 1 : 0) - (isApp(b.name) ? 1 : 0) || a.index - b.index
    )
    .forEach((entry) => {
      if (out.indexOf(entry.name) === -1) out.push(entry.name);
    });
  return out;
}

// A session's name as people say it: "Practice 1", "Qualifying", "Race".
function sessionOf(competition, raceMinutes) {
  const at = parseIso(str(competition, "date"));
  if (at == null) return null;
  const type = competition.type || {};
  const abbr = str(type, "abbreviation") || "";
  const words = [abbr, str(type, "text"), str(type, "name")]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const practice = /\bfp\s?(\d)|practice\s?(\d)?/.exec(words);
  let label;
  let minutes = 60;
  if (/\b(ss|sq)\b|sprint (shootout|qual)/.test(words)) {
    label = "Sprint Qualifying";
    minutes = 45;
  } else if (/\bsprint\b/.test(words)) {
    label = "Sprint";
    minutes = 45;
  } else if (/\bqual/.test(words) || words.trim() === "q") {
    label = "Qualifying";
  } else if (practice) {
    const n = practice[1] || practice[2];
    label = n ? `Practice ${n}` : "Practice";
  } else if (/\brace\b/.test(words) || words.trim() === "r") {
    label = "Race";
    minutes = raceMinutes;
  } else {
    label = str(type, "text") || abbr || "Session";
  }
  const state = str(competition.status?.type, "state") || "pre";
  return { label, start: at, state, minutes, race: label === "Race" };
}

const DAY_NAME = (ms) => {
  try {
    return new Date(ms).toLocaleDateString(undefined, { weekday: "long" });
  } catch (_) {
    return "";
  }
};

// A race weekend from its sessions: live only while one is on, otherwise the
// next session's time, finished once the race is over.
function raceWeekend(league, ev, espnId, weekendState, broadcasts, subtitle, now) {
  if (weekendState === GameState.OFF) return null;
  const sessions = (ev.competitions || [])
    .map((c) => sessionOf(c, league.minutes))
    .filter(Boolean)
    .sort((a, b) => a.start - b.start);
  if (!sessions.length) return null;
  const race = sessions.filter((s) => s.race).pop() || sessions[sessions.length - 1];
  const on = (s) => s.state === "in" && now < s.start + s.minutes * 2 * MINUTE;
  const over = (s) =>
    s.state === "post" ||
    (s.state === "in" && !on(s)) ||
    (s.state !== "in" && now > s.start + s.minutes * 3 * MINUTE);
  const live = sessions.filter(on).pop();
  const next = sessions.find((s) => !over(s) && !on(s) && s.start + 30 * MINUTE > now);
  let state;
  let session;
  if (live) {
    state = GameState.LIVE;
    session = live;
  } else if (over(race)) {
    state = GameState.POST;
    session = race;
  } else {
    state = GameState.PRE;
    session = next || race;
  }
  let note = null;
  if (state === GameState.LIVE) note = session.race ? "Race · Live" : `${session.label} · Live`;
  else if (state === GameState.PRE) {
    note = session.race ? "Race" : `Next: ${session.label} · Race ${DAY_NAME(race.start)}`;
  }
  return {
    id: `espn:${league.id}:${espnId}`,
    leagueId: league.id,
    startMs: session.start,
    hasTime: true,
    state,
    title: str(ev, "name") || str(ev, "shortName") || league.name,
    subtitle,
    status: state === GameState.POST ? "Final" : null,
    away: null,
    home: null,
    broadcasts,
    espnId,
    endMs: session.start + session.minutes * MINUTE,
    note
  };
}

function scoreOf(competitor, state) {
  if (state === GameState.PRE) return null;
  const score = competitor.score;
  if (score == null) return null;
  if (typeof score === "object") return str(score, "displayValue");
  const text = String(score).trim();
  return text || null;
}

export function parseEvent(league, ev, now = Date.now()) {
  const espnId = str(ev, "id");
  const start = parseIso(str(ev, "date"));
  if (!espnId || start == null) return null;
  const end = parseIso(str(ev, "endDate"));
  const comp = (ev.competitions || [])[0] || null;
  const st = league.kind === "EVENT" ? ev.status || comp?.status : comp?.status || ev.status;
  const type = st?.type || null;
  const stateRaw = str(type, "state");
  const name = str(type, "name") || "";
  let state = GameState.PRE;
  if (OFF_STATUS.test(name)) state = GameState.OFF;
  else if (stateRaw === "in") state = GameState.LIVE;
  else if (stateRaw === "post") state = GameState.POST;
  // Cricket says where the match stands ("India need 45 runs").
  const short =
    (league.sport === "CRICKET" ? str(st, "summary") || str(ev.status, "summary") : null) ||
    str(type, "shortDetail") ||
    str(type, "detail");
  let status = null;
  if (state === GameState.LIVE && short) {
    const m = CLOCK_FIRST.exec(short);
    status = m ? `${m[2]} · ${m[1]}` : short;
  } else if (state === GameState.POST) status = short || "Final";
  else if (state === GameState.OFF) status = str(type, "description") || "Postponed";
  const period = Number(st?.period || 0);
  const clock = st?.clock == null ? NaN : Number(st.clock);
  const progress =
    state === GameState.LIVE ? progressOf(league, period, clock, str(st, "displayClock")) : null;
  const broadcasts = broadcastsOf(comp);
  const venue = str(comp?.venue, "fullName") || str(ev.circuit, "fullName");
  const week = Number(ev.week?.number || 0) > 0 ? `Week ${ev.week.number}` : null;
  const headline = str((comp?.notes || [])[0], "headline");

  if (league.kind === "EVENT" && league.sport === "RACING") {
    const weekend = raceWeekend(
      league,
      ev,
      espnId,
      state,
      broadcasts,
      [headline, venue].filter(Boolean).join(" · ") || null,
      now
    );
    if (weekend) return weekend;
  }

  if (league.kind === "EVENT") {
    // A tournament over several days: under way until its last day.
    const multiDay = end != null && end - start > 20 * HOUR;
    const underWay = multiDay && end + 24 * HOUR > now && start <= now;
    const evState =
      underWay && (state === GameState.POST || state === GameState.PRE) ? GameState.LIVE : state;
    let note = null;
    if (multiDay) {
      try {
        note = `Until ${new Date(end).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}`;
      } catch (_) {
        note = null;
      }
    }
    return {
      id: `espn:${league.id}:${espnId}`,
      leagueId: league.id,
      startMs: start,
      hasTime: !multiDay,
      state: evState,
      title: str(ev, "name") || str(ev, "shortName") || league.name,
      subtitle: [headline, venue].filter(Boolean).join(" · ") || null,
      status,
      away: null,
      home: null,
      broadcasts,
      espnId,
      endMs: end,
      note
    };
  }

  const competitors = comp?.competitors;
  if (!Array.isArray(competitors)) return null;
  let home = null;
  let away = null;
  competitors.forEach((co) => {
    const team = teamOf(league, co?.team, co?.athlete);
    if (!team) return;
    const side = {
      team,
      score: scoreOf(co, state),
      record: str((co.records || [])[0], "summary"),
      winner: Boolean(co.winner),
      linescores: Array.isArray(co.linescores)
        ? co.linescores.map((line) => str(line, "displayValue") || str(line, "value"))
        : [],
      home: str(co, "homeAway") === "home",
      collegeRank:
        league.id === "football/college-football" &&
        co.curatedRank?.current >= 1 &&
        co.curatedRank.current <= 25
          ? co.curatedRank.current
          : null
    };
    if (side.home && !home) home = side;
    else if (!away) away = side;
    else if (!home) home = side;
  });
  if (!home || !away) return null;
  const situation = comp?.situation;
  const downDistance =
    state === GameState.LIVE
      ? str(situation, "downDistanceText") || str(situation, "shortDownDistanceText")
      : null;
  const title = homeFirst(league.sport)
    ? `${home.team.name} v ${away.team.name}`
    : `${away.team.name} at ${home.team.name}`;
  return {
    id: `espn:${league.id}:${espnId}`,
    leagueId: league.id,
    startMs: start,
    hasTime: true,
    state,
    title,
    subtitle: [headline, week, venue].filter(Boolean).join(" · ") || null,
    status,
    away,
    home,
    broadcasts,
    situation: downDistance,
    progress,
    espnId
  };
}

export function parseScoreboard(league, root, now = Date.now()) {
  const out = [];
  // The league's logo (the mark on each game, as on Android).
  const leagueLogo = pickLogo((root?.leagues || [])[0]?.logos);
  (root?.events || []).forEach((ev) => {
    try {
      const parsed = parseEvent(league, ev, now);
      if (parsed) {
        parsed.source = "ESPN";
        if (leagueLogo) parsed.leagueLogo = leagueLogo;
        out.push(parsed);
      }
    } catch (_) {
      // One odd event shouldn't lose the rest of the league.
    }
  });
  return out;
}

export function leagueForEvent(event) {
  return leagueOf(event?.leagueId);
}
