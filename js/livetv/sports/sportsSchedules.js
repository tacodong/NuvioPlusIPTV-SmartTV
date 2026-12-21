// Static, public event files: sporting-events.org and the nuvio-data TSDB export.
import { SPORTS, leagueOf, norm } from "./sportsCatalog.js";
import { GameState, parseIso } from "./sportsFeeds.js";
import { rows, text } from "./sportsOtherFeeds.js";
import { standIn } from "./sportsTeamColors.js";

export const DATA_URL = "https://raw.githubusercontent.com/homelessbrian/nuvio-data/main/";
const MINUTE = 60000;
const DATE_ONLY_MS = 30 * 60 * MINUTE;
const https = (v) => (/^https:\/\//.test(text(v)) ? text(v) : null);
const localDate = (value) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(text(value));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
};
const joined = (parts, sep) => parts.map(text).filter(Boolean).join(sep) || null;

function clubTeam(leagueId, id, name, logo = null) {
  const words = name
    .split(/[ -]/)
    .filter((w) => w && !/^(fc|afc|town|city|united|the|and|&)$/i.test(w));
  let abbr = (words[0] || name).slice(0, 3);
  if (words.length > 1) {
    abbr = words
      .slice(0, 3)
      .map((w) => w[0])
      .join("");
    while (abbr.length < 3) abbr += words[0][1] || "X";
  }
  return {
    leagueId,
    id,
    name,
    fullName: name,
    abbr: abbr.toUpperCase(),
    color: standIn(name),
    altColor: null,
    logo
  };
}

function logos(o) {
  return {
    logo: https(o.badge),
    brands: rows(o.brands)
      .map((b) => [norm(text(b.word)), https(b.badge)])
      .filter(([word, badge]) => word && badge)
  };
}

export function parseFootballIndex(root) {
  return rows(root?.leagues).reduce((out, o) => {
    const tsdbId = text(o.id);
    const name = text(o.name);
    if (!/^\d+$/.test(tsdbId) || !name) return out;
    const own = leagueOf(text(o.app));
    const league = own || {
      id: `tsdb/${tsdbId}`,
      name,
      sport: SPORTS[o.sport] ? o.sport : o.sport ? "OTHER" : "FOOTBALL",
      short: text(o.short) || name.slice(0, 6).toUpperCase(),
      kind: o.kind === "event" ? "EVENT" : "TEAMS",
      regions: rows(o.regions).map(text),
      guideWords: Array.from(new Set([name, ...rows(o.words).map(text).filter(Boolean)])),
      minutes: Number(o.minutes) > 0 ? Number(o.minutes) : 115,
      color: "#2e3b4e",
      feed: "tsdb"
    };
    const teams = new Map();
    rows(o.teams).forEach((t) => {
      const id = text(t.id),
        teamName = text(t.name);
      if (id && teamName) teams.set(id, clubTeam(league.id, id, teamName, https(t.badge)));
    });
    out.push({ league, tsdbId, alias: Boolean(own), teams, ...logos(o) });
    return out;
  }, []);
}

export function withoutAirDate(name) {
  return name
    .replace(
      /\s*[-–—:]\s*(?:jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)\s+\d{1,2}(?:st|nd|rd|th)?[,]?\s+\d{4}\s*$/i,
      ""
    )
    .trim();
}

function baseEvent(league, id, startMs, hasTime, endMs) {
  return {
    id,
    leagueId: league.id,
    startMs,
    endMs,
    hasTime,
    source: "FIXTURES",
    state: GameState.PRE,
    broadcasts: [],
    away: null,
    home: null,
    status: null,
    situation: null,
    progress: null,
    note: null
  };
}

export function namedState(start, end, hasTime, now) {
  if (!hasTime) return now >= start + DATE_ONLY_MS ? GameState.POST : GameState.PRE;
  return now >= end ? GameState.POST : now >= start ? GameState.LIVE : GameState.PRE;
}

function namedEvent(league, row, id, start, hasTime, now, meta) {
  const name = text(row.name);
  if (!name) return null;
  const title = league.sport === "WRESTLING" ? withoutAirDate(name) : name;
  const end = start + league.minutes * MINUTE;
  const state = namedState(start, end, hasTime, now);
  return {
    ...baseEvent(league, id, start, hasTime, end),
    title,
    state,
    clockDerived: true,
    note:
      !hasTime && state !== GameState.POST
        ? "Time to be confirmed"
        : joined([row.venue, row.city], " · "),
    subtitle: joined([row.venue, row.city, row.country], ", "),
    about: text(row.about) || null,
    leagueLogo: meta?.logo,
    eventLogo: meta?.brands.find(([word]) => norm(title).includes(word))?.[1],
    standings: rows(row.results)
      .filter((r) => text(r.name))
      .map((r) => ({
        pos: Number(r.pos) > 0 ? String(r.pos) : "",
        name: text(r.name),
        detail: text(r.detail) || null
      }))
  };
}

export function parseFootballLeague(entry, root, now = Date.now()) {
  const { league, teams } = entry;
  return rows(root?.events)
    .map((e) => {
      const id = text(e.id);
      const hasTime = e.hasTime !== false;
      const start = hasTime ? parseIso(e.start) : localDate(e.start);
      if (!id || start == null) return null;
      const key = `tsdb:${league.id}:${id}`;
      if (!text(e.home)) return namedEvent(league, e, key, start, hasTime, now, entry);
      const state =
        { in: GameState.LIVE, post: GameState.POST, off: GameState.OFF }[e.state] || GameState.PRE;
      const scoreAt = (key) =>
        state === GameState.POST || state === GameState.LIVE ? text(e[key]) || null : null;
      const side = (key, scoreKey, other) => {
        const n = text(e[key]);
        if (!n) return null;
        const tid = text(e[`${key}Id`]) || n;
        const score = scoreAt(scoreKey),
          otherScore = scoreAt(other);
        return {
          team: teams.get(tid) || clubTeam(league.id, tid, n),
          score,
          home: key === "home",
          record: null,
          collegeRank: null,
          winner:
            state === GameState.POST &&
            score != null &&
            otherScore != null &&
            Number(score) > Number(otherScore)
        };
      };
      const home = side("home", "hs", "as"),
        away = side("away", "as", "hs");
      if (!home || !away) return null;
      return {
        ...baseEvent(league, key, start, hasTime, start + league.minutes * MINUTE),
        home,
        away,
        state,
        title: `${home.team.name} v ${away.team.name}`,
        leagueLogo: entry.logo,
        subtitle: joined([Number(e.round) > 0 ? `Round ${e.round}` : "", e.venue], " · "),
        note: hasTime ? null : "Time to be confirmed",
        status:
          state === GameState.LIVE
            ? text(e.status) || "Live"
            : state === GameState.POST
              ? "FT"
              : state === GameState.OFF
                ? text(e.status) || "Postponed"
                : null
      };
    })
    .filter(Boolean);
}

function wrestlingId(key) {
  return `guide/${/^(wwe|aew|boxing)$/.test(key) ? key : "wrestling"}`;
}

export function parseWrestling(root, now = Date.now()) {
  const meta = new Map(rows(root?.leagues).map((o) => [wrestlingId(o.key), logos(o)]));
  return rows(root?.events)
    .map((e) => {
      const league = leagueOf(wrestlingId(e.league));
      const hasTime = e.hasTime !== false;
      const start = hasTime ? parseIso(e.start) : localDate(e.start);
      if (!league || start == null) return null;
      return namedEvent(
        league,
        e,
        `tsdb:${text(e.id) || `${league.id}:${withoutAirDate(text(e.name))}:${start}`}`,
        start,
        hasTime,
        now,
        meta.get(league.id)
      );
    })
    .filter(Boolean);
}

export function parseFixtures(league, root) {
  return rows(root?.events)
    .map((e, i) => {
      const date = text(e.date_utc),
        time = text(e.time_utc),
        title = text(e.fixture);
      const start = time ? parseIso(`${date}T${time.slice(0, 5)}Z`) : localDate(date);
      if (!title || start == null) return null;
      const home = text(e.home_team),
        away = text(e.away_team);
      return {
        ...baseEvent(
          league,
          `fx:${league.id}:${text(e.match) || i}:${date}`,
          start,
          Boolean(time),
          null
        ),
        title: home && away ? `${home} v ${away}` : title,
        state: /finish/i.test(text(e.status)) ? GameState.POST : GameState.PRE,
        subtitle: joined([e.city, e.country], ", "),
        broadcasts: [text(e.broadcast)].filter(Boolean),
        note: time ? null : "Starts today"
      };
    })
    .filter(Boolean);
}
