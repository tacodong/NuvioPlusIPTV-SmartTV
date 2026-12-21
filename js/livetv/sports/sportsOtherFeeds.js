// Keyless score adapters from OtherFeeds in SportsFeeds.kt. Normalize to
// the ESPN scoreboard schema so all three providers use the same card parser.
import { ESPN, easternDayKey, parseScoreboard } from "./sportsFeeds.js";

export function rows(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}
export function text(value) {
  return value == null || value === "null" ? "" : String(value).trim();
}

function fullCricketNames(event) {
  const comp = event.competitions?.[0];
  if (!comp) return event;
  const competitors = rows(comp.competitors).map((co) => {
    const t = co.team;
    if (!t) return co;
    const full = text(t.displayName) || text(t.name);
    const short = text(t.shortDisplayName);
    return full && (short.length <= 4 || short === t.abbreviation)
      ? { ...co, team: { ...t, shortDisplayName: full } }
      : co;
  });
  return { ...event, competitions: [{ ...comp, competitors }, ...event.competitions.slice(1)] };
}

export function parseCricketPanel(league, root, now) {
  const events = new Map();
  rows(root?.scores).forEach((block) =>
    rows(block.events).forEach((ev) => {
      if (
        text(ev.id) &&
        /^(Test|ODI|T20I)$/.test(text(ev.competitions?.[0]?.class?.generalClassCard))
      ) {
        events.set(String(ev.id), fullCricketNames(ev));
      }
    })
  );
  return parseScoreboard(league, { events: Array.from(events.values()) }, now);
}

export function cricketYears(root, day) {
  const years = new Set([day.slice(0, 4)]);
  const league = root?.leagues?.[0];
  if (Number(league?.season?.year) > 2000) years.add(String(league.season.year));
  rows(league?.links).forEach(({ href }) => {
    const match = /\/season\/(\d{4})(?:\/|$)/.exec(text(href));
    if (match) years.add(match[1]);
  });
  return Array.from(years).sort();
}

export function parseCricketSeasons(league, roots, day, now) {
  const events = new Map();
  roots.forEach((root) =>
    rows(root?.events).forEach((ev) => {
      if (text(ev.id)) events.set(String(ev.id), fullCricketNames(ev));
    })
  );
  return parseScoreboard(
    league,
    {
      leagues: roots.find((root) => root?.leagues?.length)?.leagues,
      events: Array.from(events.values())
    },
    now
  ).filter((ev) => easternDayKey(ev.startMs) === day);
}

export function parseMilb(league, root, now) {
  const events = [];
  rows(root?.dates).forEach((date) =>
    rows(date.games).forEach((g) => {
      if (!(Number(g.gamePk) > 0)) return;
      const detailed = text(g.status?.detailedState);
      const off = /postponed|cancelled|canceled|suspended/i.test(detailed);
      const abstract = g.status?.abstractGameState;
      const state = off
        ? "pre"
        : abstract === "Final"
          ? "post"
          : abstract === "Live"
            ? "in"
            : "pre";
      const line = g.linescore;
      const inning = [
        text(line?.inningState) || text(line?.inningHalf),
        text(line?.currentInningOrdinal)
      ]
        .filter(Boolean)
        .join(" ");
      const status = {
        type: {
          state,
          name: off ? "STATUS_POSTPONED" : "",
          description: detailed,
          shortDetail: state === "in" ? inning || "Live" : state === "post" ? "Final" : ""
        }
      };
      const competitors = ["home", "away"].map((side) => {
        const s = g.teams?.[side];
        const t = s?.team;
        if (!t || !(Number(t.id) > 0) || !text(t.name)) return null;
        return {
          homeAway: side,
          team: {
            id: t.id,
            displayName: t.name,
            shortDisplayName: t.teamName || t.name,
            abbreviation: t.abbreviation || t.name.slice(0, 3).toUpperCase(),
            location: t.locationName,
            logo: `https://www.mlbstatic.com/team-logos/${t.id}.svg`
          },
          score: off ? null : s.score,
          winner: s.isWinner,
          linescores:
            state === "pre"
              ? []
              : rows(line?.innings).map((i) => ({ displayValue: i[side]?.runs ?? "-" }))
        };
      });
      if (competitors.some((co) => !co)) return;
      const tv = rows(g.broadcasts)
        .filter((b) => !b.type || /^tv$/i.test(b.type))
        .map((b) => text(b.name))
        .filter(Boolean);
      events.push({
        id: `milb-${g.gamePk}`,
        date: g.gameDate,
        status,
        competitions: [
          { status, competitors, broadcasts: [{ names: tv }], venue: { fullName: g.venue?.name } }
        ]
      });
    })
  );
  return parseScoreboard(league, { events }, now);
}

export async function fetchOtherScoreboard(league, day, get, now = Date.now()) {
  const minute = 60000;
  if (league.id === "cricket/panel") {
    const root = await get(
      `https://site.web.api.espn.com/apis/site/v2/sports/cricket/scorepanel?dates=${day}`,
      3 * minute
    );
    if (!Array.isArray(root?.scores)) throw new Error("Invalid cricket score panel");
    return parseCricketPanel(league, root, now);
  }
  if (league.feed === "milb") {
    const date = day.replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3");
    const id = league.id.slice(5);
    const url = `https://statsapi.mlb.com/api/v1/schedule?sportId=${id}&startDate=${date}&endDate=${date}&hydrate=team,venue,linescore,broadcasts(all)`;
    const root = await get(url, day === easternDayKey(now) ? minute : 30 * minute, 30 * minute);
    if (!Array.isArray(root?.dates)) throw new Error("Invalid MiLB schedule");
    return parseMilb(league, root, now);
  }
  const url = `${ESPN}${league.id}/scoreboard`;
  const optional = (url, ttl) => get(url, ttl).catch(() => null);
  const base = await optional(url, 30 * minute);
  const seasons = await Promise.all(
    cricketYears(base, day).map((year) => optional(`${url}?season=${year}`, 4 * minute))
  );
  const roots = [base, ...seasons].filter((root) => Array.isArray(root?.events));
  if (!roots.length) throw new Error("No cricket scoreboard available");
  return parseCricketSeasons(league, roots, day, now);
}
