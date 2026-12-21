// Sports (Nuvio + IPTV): more about one game, for the tabs on its page. Ported
// from the Android app: SportsFeeds.kt (summary, parseSummary, standingsOf,
// matchesOf, periodLabel), SportsExtras.kt (GameExtras), SportsMatchIncidents.kt
// and SportsPreGame.kt (preGameTeams).
//
// Everything comes from ESPN's public game summary (no key): the scoring, team
// stats, leaders, line-ups, form, the table around the two teams, venue,
// officials and the chances. Races, golf, tennis and fight cards take their
// order from the scoreboard instead (it has every driver, player or bout).
// Every part is optional: ESPN gives different things for different sports and
// at different times, and a part it doesn't give simply isn't shown.

import { fetchText } from "../data/xtreamClient.js";
import { homeFirst, leagueOf } from "./sportsCatalog.js";
import { ESPN, easternDayKey, parseIso, scoreboardUrl } from "./sportsFeeds.js";

const MINUTE = 60000;
const HOUR = 60 * MINUTE;

// ---- small JSON helpers (Android's JSONObject.str / objs) -----------------------

function s(object, name) {
  const value = object?.[name];
  if (value == null) return null;
  if (typeof value === "object") return null;
  const text = String(value).trim();
  return text && text !== "null" ? text : null;
}

function objs(list) {
  return Array.isArray(list) ? list.filter((item) => item && typeof item === "object") : [];
}

function obj(object, name) {
  const value = object?.[name];
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function upper(text) {
  return String(text || "").toUpperCase();
}

function distinctBy(list, key) {
  const seen = {};
  return list.filter((item) => {
    const k = key(item);
    if (seen[`#${k}`]) return false;
    seen[`#${k}`] = true;
    return true;
  });
}

// ---- the summary's address ---------------------------------------------------------

export function summaryUrl(league, espnId) {
  return `${ESPN}${league.espnPath || league.id}/summary?event=${encodeURIComponent(espnId)}`;
}

// ---- latest scoring (SportsFeeds.parseSummary) -------------------------------------

export function periodLabel(p) {
  if (p === 1) return "1st";
  if (p === 2) return "2nd";
  if (p === 3) return "3rd";
  return `${p}th`;
}

const SCORE_WORDS = /\b(goal|try|conversion|scored|touchdown)\b/i;
const NOT_SCORED = /\b(missed|no goal|disallowed|saved|attempt)\b/i;

function scoreText(value) {
  if (value == null || typeof value === "object") return null;
  return String(value);
}

// A game's scoring plays, oldest first: { clock, teamAbbr, text, awayScore, homeScore }.
export function parseScoringPlays(root) {
  const out = [];
  objs(root?.scoringPlays).forEach((p) => {
    const period = Number(obj(p, "period")?.number || 0);
    const clock = s(obj(p, "clock"), "displayValue");
    const type = s(obj(p, "scoringType"), "abbreviation") || s(obj(p, "type"), "abbreviation");
    const team = obj(p, "team");
    out.push({
      clock: [period > 0 ? periodLabel(period) : null, clock].filter(Boolean).join(" "),
      teamAbbr: team ? s(team, "abbreviation") || s(team, "displayName") : null,
      text: [type, s(p, "text")].filter(Boolean).join(" · "),
      awayScore: scoreText(p.awayScore),
      homeScore: scoreText(p.homeScore)
    });
  });
  // Hockey, baseball, basketball: no scoring list, but every play, with scoring ones marked.
  if (!out.length && Array.isArray(root?.plays)) {
    const abbrs = {};
    objs(obj(root, "header")?.competitions?.[0]?.competitors).forEach((co) => {
      const t = obj(co, "team");
      const id = s(t, "id");
      const abbr = s(t, "abbreviation") || s(t, "shortDisplayName");
      if (id && abbr) abbrs[id] = abbr;
    });
    objs(root.plays).forEach((p) => {
      if (p.scoringPlay !== true) return;
      const per = obj(p, "period");
      let periodText = s(per, "displayValue");
      if (periodText) periodText = periodText.replace(/\s*(Period|Quarter|Half)$/i, "");
      else if (Number(per?.number || 0) > 0) periodText = periodLabel(Number(per.number));
      const clock = s(obj(p, "clock"), "displayValue");
      const t = obj(p, "team");
      const team = t
        ? s(t, "abbreviation") || (s(t, "id") ? abbrs[s(t, "id")] || null : null)
        : null;
      out.push({
        clock: [periodText, clock && (clock !== "0:00" || !periodText) ? clock : null]
          .filter(Boolean)
          .join(" "),
        teamAbbr: team,
        text: s(p, "text") || s(obj(p, "type"), "text") || "Score",
        awayScore: scoreText(p.awayScore),
        homeScore: scoreText(p.homeScore)
      });
    });
  }
  if (!out.length) {
    objs(root?.keyEvents).forEach((p) => {
      // Goals, and rugby's tries, conversions, penalty and drop goals (no "scoring" flag there).
      const kind = s(obj(p, "type"), "text") || "";
      const goal = p.scoringPlay === true || (SCORE_WORDS.test(kind) && !NOT_SCORED.test(kind));
      if (!goal) return;
      const team = obj(p, "team");
      out.push({
        clock: s(obj(p, "clock"), "displayValue") || "",
        teamAbbr: team ? s(team, "abbreviation") || s(team, "displayName") : null,
        text: s(p, "text") || s(obj(p, "type"), "text") || "Goal",
        awayScore: null,
        homeScore: null
      });
    });
  }
  // Some summaries (college sports) only list a game's moments under its header.
  if (!out.length) {
    objs(obj(root, "header")?.competitions?.[0]?.details).forEach((p) => {
      if (p.scoringPlay !== true) return;
      const first = objs(p.athletesInvolved)[0];
      const who = first ? s(first, "displayName") || s(first, "shortName") : null;
      const team = obj(p, "team");
      out.push({
        clock: s(obj(p, "clock"), "displayValue") || "",
        teamAbbr: team ? s(team, "abbreviation") || s(team, "displayName") : null,
        text: [s(obj(p, "type"), "text"), who].filter(Boolean).join(" · ") || "Score",
        awayScore: null,
        homeScore: null
      });
    });
  }
  return out;
}

// ---- the score by period (the scoreboard's linescores) ------------------------------

// Each team's score in each period, by team id: { "359": ["2", "1"] }.
export function parsePeriods(root) {
  const out = {};
  objs(obj(root, "header")?.competitions?.[0]?.competitors).forEach((co) => {
    const id = s(obj(co, "team"), "id") || s(obj(co, "athlete"), "id");
    if (!id) return;
    const periods = [];
    objs(co.linescores).forEach((l) => {
      const shown = s(l, "displayValue");
      if (shown) periods.push(shown);
      else if (Number.isFinite(Number(l.value)) && l.value !== null && l.value !== "")
        periods.push(String(Math.trunc(Number(l.value))));
    });
    out[id] = periods;
  });
  return out;
}

// Whether each side's scores by period add up to its score. ESPN's live rugby
// leaves them at 0 all game (0-0 halves beside a 32-12 score): such a table is
// left out for rugby.
export function periodsAddUp(sides) {
  return sides.every((side) => {
    const total = Number(side.score);
    if (side.score == null || !Number.isFinite(total)) return true;
    const parts = side.periods || [];
    let sum = 0;
    for (let i = 0; i < parts.length; i += 1) {
      const n = Number(parts[i]);
      if (!Number.isFinite(n)) return true;
      sum += n;
    }
    return !parts.length || Math.abs(sum - total) < 0.01;
  });
}

export function periodHeading(sport) {
  if (sport === "BASEBALL") return "BY INNING";
  if (sport === "HOCKEY") return "BY PERIOD";
  if (sport === "FOOTBALL" || sport === "RUGBY" || sport === "HANDBALL") return "BY HALF";
  if (sport === "AMERICAN_FOOTBALL") return "BY QUARTER";
  return "BY PERIOD";
}

// ---- a race's order, a leaderboard, a fight card (SportsFeeds standingsOf / matchesOf) --

// A race's finishing order (or the running order while it's on), a golf
// leaderboard: from the race itself when the event has practice and qualifying
// too, otherwise the session with the most drivers or players.
export function standingsOf(ev) {
  const all = objs(ev?.competitions).filter((c) => objs(c.competitors).length >= 3);
  if (!all.length) return [];
  const isRace = (c) => {
    const t = obj(c, "type");
    const words = [s(t, "abbreviation"), s(t, "text"), s(t, "name")]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return /\brace\b/.test(words) || words.trim() === "r";
  };
  const stateOf = (c) => s(obj(obj(c, "status"), "type"), "state");
  const started = all.filter((c) => stateOf(c) === "in" || stateOf(c) === "post");
  const lastOf = (list, test) => {
    for (let i = list.length - 1; i >= 0; i -= 1) if (test(list[i])) return list[i];
    return null;
  };
  let pick =
    lastOf(started, isRace) ||
    lastOf(all, (c) => isRace(c) && started.indexOf(c) !== -1) ||
    started.reduce(
      (best, c) => (!best || objs(c.competitors).length > objs(best.competitors).length ? c : best),
      null
    );
  if (!pick) return [];
  const rows = [];
  objs(pick.competitors).forEach((co, i) => {
    const athlete = obj(co, "athlete");
    const team = obj(co, "team");
    const name =
      (athlete &&
        (s(athlete, "displayName") || s(athlete, "shortName") || s(athlete, "fullName"))) ||
      (team && (s(team, "displayName") || s(team, "name")));
    if (!name) return;
    const order = Number(co.order) > 0 ? Number(co.order) : i + 1;
    let score = null;
    if (co.score && typeof co.score === "object") score = s(co.score, "displayValue");
    else if (typeof co.score === "string" && co.score.trim()) score = co.score.trim();
    if (score === "0" || score === "-") score = null;
    rows.push({ order, line: { pos: String(order), name, detail: score } });
  });
  return rows
    .sort((a, b) => a.order - b.order)
    .map((row) => row.line)
    .slice(0, 20);
}

// "Quarterfinal" -> "QF", "Round of 16" -> "R16"; a fight's weight class is kept
// readable ("Middleweight", "W Flyweight").
function roundShort(r) {
  if (/weight/i.test(r))
    return r.replace(/^women'?s\s+/i, "W ").replace(/light heavyweight/i, "Light Heavy");
  if (/quarter/i.test(r)) return "QF";
  if (/semi/i.test(r)) return "SF";
  if (/^finals?$/i.test(r)) return "F";
  const n = /(\d+)/.exec(r);
  if (n && r.length > 4) return `R${n[1]}`;
  return r.slice(0, 4);
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function shortDayTime(ms) {
  const d = new Date(ms);
  let time;
  try {
    time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  } catch (_) {
    time = `${d.getHours()}:${d.getMinutes() < 10 ? "0" : ""}${d.getMinutes()}`;
  }
  return `${WEEKDAY_SHORT[d.getDay()]} ${time}`;
}

// A tennis tournament's matches (the ones on now, then today's results, then the
// next ones), or a fight card's bouts (the main event first): "Sinner def. Rune",
// "6-4 6-3".
export function matchesOf(ev, mainFirst = false, now = Date.now()) {
  const comps = [];
  objs(ev?.groupings).forEach((g) => objs(g.competitions).forEach((c) => comps.push(c)));
  objs(ev?.competitions).forEach((c) => comps.push(c));
  const name = (co) => {
    const athlete = obj(co, "athlete");
    if (athlete) return s(athlete, "shortName") || s(athlete, "displayName");
    return s(obj(co, "team"), "displayName");
  };
  const sets = (co) =>
    objs(co?.linescores)
      .map((l) => Number(l.value))
      .filter((v) => Number.isFinite(v))
      .map((v) => Math.trunc(v));
  const all = [];
  comps.forEach((c) => {
    const cos = Array.isArray(c.competitors) ? c.competitors : null;
    if (!cos || cos.length !== 2) return;
    const a = cos[0];
    const b = cos[1];
    const an = name(a);
    const bn = name(b);
    if (!an || !bn) return;
    const st = obj(obj(c, "status"), "type");
    const state = s(st, "state") || "pre";
    const at = parseIso(s(c, "date") || s(c, "startDate")) || 0;
    const aw = a?.winner === true;
    const bw = b?.winner === true;
    // The winner first: "Sinner def. Rune 6-4 6-3".
    const first = bw ? bn : an;
    const second = bw ? an : bn;
    const fs = bw ? sets(b) : sets(a);
    const ss = bw ? sets(a) : sets(b);
    const score = fs
      .slice(0, Math.min(fs.length, ss.length))
      .map((x, i) => `${x}-${ss[i]}`)
      .join(" ");
    const roundRaw = s(obj(c, "round"), "displayName") || s(obj(c, "type"), "abbreviation");
    const round = roundRaw ? roundShort(roundRaw) : "";
    let line;
    if (state === "post")
      line = {
        pos: round,
        name: aw || bw ? `${first} def. ${second}` : `${first} v ${second}`,
        detail: score || s(st, "shortDetail")
      };
    else if (state === "in")
      line = { pos: "LIVE", name: `${an} v ${bn}`, detail: score || s(st, "shortDetail") };
    else line = { pos: round, name: `${an} v ${bn}`, detail: at > 0 ? shortDayTime(at) : null };
    all.push({ state, at, line });
  });
  const live = all.filter((m) => m.state === "in");
  // A fight card: the main event first (it's the last bout in the feed).
  if (mainFirst) {
    return live
      .concat(all.filter((m) => m.state !== "in").reverse())
      .map((m) => m.line)
      .slice(0, 14);
  }
  const done = all
    .filter((m) => m.state === "post" && now - m.at < 30 * HOUR)
    .sort((x, y) => y.at - x.at);
  const next = all
    .filter((m) => m.state === "pre" && m.at >= now - HOUR)
    .sort((x, y) => x.at - y.at);
  return live
    .concat(done, next)
    .map((m) => m.line)
    .slice(0, 12);
}

// What the Overview lists for a race, golf, tennis or fight event (Android's
// ev.standings), from that event in ESPN's scoreboard.
export function eventStandings(league, raw, state, now = Date.now()) {
  if (!raw) return [];
  if (league.sport === "TENNIS" || league.sport === "FIGHTING")
    return matchesOf(raw, league.sport === "FIGHTING", now);
  if (league.sport === "RACING") {
    const begun = objs(raw.competitions).some(
      (c) => (s(obj(obj(c, "status"), "type"), "state") || "pre") !== "pre"
    );
    return state === "PRE" && !begun ? [] : standingsOf(raw);
  }
  return state === "PRE" ? [] : standingsOf(raw);
}

// ---- the extras (SportsExtras.parse) ------------------------------------------------

// "54.2%", "24:12", "4-11", "331" -> a number for the bars (the first one in "4-11").
export function num(value) {
  if (value == null) return null;
  const t = String(value).trim().replace(/%$/, "");
  const time = /^(\d+):(\d{2})$/.exec(t);
  if (time) return Number(time[1]) * 60 + Number(time[2]);
  const m = /^-?\d+(?:\.\d+)?/.exec(t);
  return m ? Number(m[0]) : null;
}

// The stats worth a line, per sport, in order (ESPN's own names). Others fill in up to six.
function preferred(sport) {
  switch (sport) {
    case "AMERICAN_FOOTBALL":
      return [
        "totalYards",
        "netPassingYards",
        "rushingYards",
        "turnovers",
        "possessionTime",
        "thirdDownEff"
      ];
    case "FOOTBALL":
      return [
        "possessionPct",
        "totalShots",
        "shotsOnTarget",
        "wonCorners",
        "foulsCommitted",
        "saves"
      ];
    case "BASKETBALL":
      return [
        "fieldGoalPct",
        "threePointFieldGoalPct",
        "totalRebounds",
        "assists",
        "turnovers",
        "steals"
      ];
    case "HOCKEY":
      return [
        "shotsTotal",
        "powerPlayGoals",
        "hits",
        "blockedShots",
        "takeaways",
        "faceoffPercent"
      ];
    case "BASEBALL":
      return ["hits", "runs", "errors", "homeRuns", "strikeouts", "walks"];
    default:
      return [];
  }
}

function teamStatLines(root, sport, homeId) {
  const teams = objs(obj(root, "boxscore")?.teams);
  if (teams.length !== 2) return [];
  const isHome = (t) =>
    s(t, "homeAway") === "home" || (homeId != null && s(obj(t, "team"), "id") === homeId);
  const home = teams.find(isHome) || teams[1];
  const away = teams.find((t) => t !== home) || teams[0];
  // Some sports group their stats ("batting": [...]): one flat list either way.
  const flat = (t) => {
    const out = { keys: [], map: {} };
    const add = (o) => {
      const name = s(o, "name");
      const value = s(o, "displayValue");
      if (!name || !value || out.map[`#${name}`]) return;
      out.map[`#${name}`] = { label: s(o, "label") || s(o, "displayName") || name, value };
      out.keys.push(name);
    };
    objs(t.statistics).forEach((o) => {
      if (Array.isArray(o.stats)) objs(o.stats).forEach(add);
      else add(o);
    });
    return out;
  };
  const h = flat(home);
  const a = flat(away);
  const has = (side, k) => Boolean(side.map[`#${k}`]);
  const keys = preferred(sport).filter((k) => has(h, k) && has(a, k));
  if (keys.length < 4) {
    h.keys
      .filter((k) => has(a, k) && keys.indexOf(k) === -1)
      .slice(0, 6 - keys.length)
      .forEach((k) => keys.push(k));
  }
  return keys.slice(0, 6).map((k) => {
    const av = a.map[`#${k}`].value;
    const hv = h.map[`#${k}`].value;
    return {
      label: upper(h.map[`#${k}`].label || k),
      away: av,
      home: hv,
      awayValue: num(av),
      homeValue: num(hv)
    };
  });
}

function performersOf(root) {
  const perTeam = objs(root?.leaders);
  if (!perTeam.length) return [];
  // [{team, leaders: [{displayName, leaders: [{displayValue, value, athlete}]}]}], one per team.
  const byTeam = perTeam.map((t) => {
    const teamId = s(obj(t, "team"), "id");
    const list = [];
    objs(t.leaders).forEach((cat) => {
      const top = objs(cat.leaders)[0];
      if (!top) return;
      const athlete = obj(top, "athlete");
      const name = athlete ? s(athlete, "displayName") || s(athlete, "shortName") : null;
      if (!name) return;
      const shown = s(top, "displayValue") || "";
      const position = obj(athlete, "position");
      const value = Number(top.value);
      list.push({
        category: upper(s(cat, "shortDisplayName") || s(cat, "displayName") || s(cat, "name") || "")
          .replace(/ YARDS/g, "")
          .replace(/YARDS/g, "")
          .trim(),
        name,
        line: shown,
        teamId,
        athleteId: s(athlete, "id"),
        photo: s(obj(athlete, "headshot"), "href"),
        jersey: s(athlete, "jersey"),
        position: position ? s(position, "abbreviation") || s(position, "displayName") : null,
        value: top.value != null && Number.isFinite(value) ? value : num(shown)
      });
    });
    return distinctBy(list, (p) => p.category).slice(0, 5);
  });
  // Every kind both teams have (points, rebounds, assists…), each team's leader in turn.
  const out = [];
  for (let i = 0; i < 5; i += 1) byTeam.forEach((list) => list[i] && out.push(list[i]));
  return distinctBy(out, (p) => p.name + p.category);
}

// Other players who did well (box scores with points: basketball).
function standoutsOf(root) {
  const rows = [];
  objs(obj(root, "boxscore")?.players).forEach((t) => {
    const teamId = s(obj(t, "team"), "id");
    const group = objs(t.statistics)[0];
    if (!group) return;
    const labels = (Array.isArray(group.labels) ? group.labels : group.names || []).map((l) =>
      upper(l)
    );
    const iPts = labels.indexOf("PTS");
    if (iPts < 0) return;
    const shown = ["PTS", "REB", "AST"]
      .map((k) => [k, labels.indexOf(k)])
      .filter((pair) => pair[1] >= 0);
    objs(group.athletes).forEach((a) => {
      if (a.didNotPlay === true) return;
      const stats = Array.isArray(a.stats) ? a.stats : null;
      const ath = obj(a, "athlete");
      if (!stats || !ath) return;
      const name = s(ath, "displayName") || s(ath, "shortName");
      if (!name) return;
      const pts = num(stats[iPts]);
      if (pts == null) return;
      const line = shown
        .map((pair) => {
          const v = stats[pair[1]] == null ? "" : String(stats[pair[1]]);
          return v.trim() && v !== "--" ? `${v} ${pair[0]}` : null;
        })
        .filter(Boolean)
        .join(" · ");
      const position = obj(ath, "position");
      rows.push({
        pts,
        standout: {
          name,
          line,
          teamId,
          athleteId: s(ath, "id"),
          photo: s(obj(ath, "headshot"), "href"),
          jersey: s(ath, "jersey"),
          position: position ? s(position, "abbreviation") || s(position, "displayName") : null
        }
      });
    });
  });
  return rows
    .sort((x, y) => y.pts - x.pts)
    .map((row) => row.standout)
    .slice(0, 8);
}

function formOf(root, nameOf) {
  let lists = objs(root?.lastFiveGames);
  if (!lists.length) lists = objs(obj(root, "boxscore")?.form);
  const out = [];
  lists.forEach((t) => {
    const team = obj(t, "team");
    const id = s(team, "id");
    const results = objs(t.events)
      .map((e) => s(e, "gameResult"))
      .filter(Boolean)
      .map((r) => upper(r).slice(0, 1));
    if (!results.length) return;
    out.push({
      teamId: id,
      team: nameOf(id, s(team, "displayName") || s(team, "shortDisplayName")),
      results: results.slice(0, 5).reverse()
    });
  });
  return out.slice(0, 2);
}

function dateOf(text) {
  if (!text) return null;
  const ms = Date.parse(`${String(text).slice(0, 16)}:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function meetingsOf(root, nameOf) {
  const t = objs(root?.headToHeadGames)[0];
  if (!t) return [];
  const team = obj(t, "team");
  const teamId = s(team, "id");
  const teamName = nameOf(teamId, s(team, "displayName"));
  const out = [];
  objs(t.events).forEach((e) => {
    const opp = obj(e, "opponent");
    const oppName = nameOf(s(opp, "id"), s(opp, "displayName") || s(opp, "abbreviation"));
    const hs = s(e, "homeTeamScore");
    const as = s(e, "awayTeamScore");
    const homeIsTeam = s(e, "homeTeamId") === teamId;
    let text;
    if (hs != null && as != null)
      text = homeIsTeam
        ? `${teamName} ${hs}–${as} ${oppName}`
        : `${oppName} ${hs}–${as} ${teamName}`;
    else if (s(e, "score")) text = `${teamName} ${s(e, "score")} ${oppName}`;
    else return;
    out.push({ dateMs: dateOf(s(e, "gameDate")), text });
  });
  return out.slice(0, 3);
}

function lineupsOf(root, nameOf) {
  const out = [];
  objs(root?.rosters).forEach((r) => {
    const team = obj(r, "team");
    const starters = [];
    objs(r.roster).forEach((p) => {
      if (p.starter !== true) return;
      const athlete = obj(p, "athlete");
      const n = athlete ? s(athlete, "shortName") || s(athlete, "displayName") : null;
      if (!n) return;
      starters.push([s(p, "jersey"), n].filter(Boolean).join(" "));
    });
    if (starters.length < 5) return;
    out.push({
      team: nameOf(s(team, "id"), s(team, "displayName")),
      teamId: s(team, "id"),
      formation: s(r, "formation"),
      players: starters
    });
  });
  return out.slice(0, 2);
}

// ---- the Events list: ESPN's key events (football, rugby) ---------------------------

const MISSED = /miss|saved|disallow|cancel/i;

// Half time, the second half, full time…: the breaks worth a line (null for anything else).
function breakName(slug, words) {
  if (
    slug === "halftime" ||
    slug === "end-1st-half" ||
    words.indexOf("half time") !== -1 ||
    words.indexOf("halftime") !== -1
  )
    return "Half time";
  if (slug.indexOf("start-2nd") === 0) return "Second half";
  if (slug.indexOf("start-extra") === 0 || slug === "start-1st-extra-time") return "Extra time";
  if (
    slug.indexOf("start-shootout") === 0 ||
    (slug.indexOf("shootout") !== -1 && slug.indexOf("start") === 0)
  )
    return "Penalties";
  if (
    slug === "end-regular-time" ||
    slug === "end-extra-time" ||
    slug === "end-game" ||
    slug === "end" ||
    words.indexOf("full time") !== -1 ||
    words.indexOf("full-time") !== -1
  )
    return "Full time";
  return null;
}

// Goals, cards, substitutions and breaks, in game order:
// { clock, kind: GOAL|YELLOW|RED|SUB|BREAK|INJURY|TACTIC, home: bool|null, title, detail }.
export function parseMoments(root, homeId) {
  const out = [];
  objs(root?.keyEvents).forEach((k) => {
    const type = obj(k, "type");
    const slug = (s(type, "type") || "").toLowerCase();
    const label = s(type, "text") || "";
    const words = `${slug} ${label}`.toLowerCase();
    const brk = breakName(slug, words);
    let kind;
    if (words.indexOf("delay") !== -1) return;
    if (brk != null) kind = "BREAK";
    else if (words.indexOf("substitution") !== -1) kind = "SUB";
    else if (words.indexOf("red card") !== -1 || words.indexOf("red-card") !== -1) kind = "RED";
    else if (words.indexOf("yellow card") !== -1 || words.indexOf("yellow-card") !== -1)
      kind = "YELLOW";
    else if (
      (k.scoringPlay === true || words.indexOf("goal") !== -1 || words.indexOf("try") !== -1) &&
      !MISSED.test(words)
    )
      kind = "GOAL";
    else return;
    const clock = s(obj(k, "clock"), "displayValue") || "";
    const teamId = s(obj(k, "team"), "id");
    let home = null;
    if (kind !== "BREAK" && teamId != null) {
      const side = s(k, "homeAway");
      home = side ? side === "home" : homeId != null && teamId === homeId;
    }
    const people = objs(k.participants)
      .map((p) => {
        const a = obj(p, "athlete");
        return a ? s(a, "displayName") || s(a, "shortName") : null;
      })
      .filter(Boolean);
    const text = s(k, "text") || "";
    if (kind === "BREAK") out.push({ clock, kind, home: null, title: brk || "", detail: null });
    else if (kind === "SUB") {
      // "Substitution, Arsenal. Harry Maguire replaces Bryan Mbeumo." — on first, off second.
      const onMatch = /\.\s*(.+?) replaces/.exec(text);
      const offMatch = /replaces (.+?)\.?$/.exec(text);
      const on = people[0] || (onMatch ? onMatch[1] : null);
      const off = people[1] || (offMatch ? offMatch[1] : null);
      out.push({
        clock,
        kind,
        home,
        title: on || "Substitution",
        detail: off ? `Off: ${off}` : null
      });
    } else if (kind === "GOAL") {
      const at = label.indexOf(" - ");
      const how = at !== -1 && label.slice(at + 3).trim() ? label.slice(at + 3) : null;
      const own = words.indexOf("own goal") !== -1 || words.indexOf("own-goal") !== -1;
      const assist = own ? null : people[1] || null;
      const detail = [own ? "Own goal" : how, assist ? `Assist: ${assist}` : null, s(k, "detail")]
        .filter(Boolean)
        .join(" · ");
      out.push({
        clock,
        kind,
        home,
        title: people[0] || label || "Goal",
        detail: detail || null
      });
    } else {
      out.push({
        clock,
        kind,
        home,
        title: people[0] || s(k, "shortText") || label,
        detail: s(k, "detail")
      });
    }
  });
  return out;
}

// ---- every sport's reported events (SportsMatchIncidents.kt, ESPN's part) -----------

const MATCH_MINUTE = /^(\d{1,3})\s*['’]?\s*(?:\+\s*(\d{1,2})\s*['’]?)?$/;
const INNING_CLOCK = /^(?:(top|bot(?:tom)?)\s+)?(\d+)(?:st|nd|rd|th)?$/i;
const TIME_CLOCK = /^(\d{1,3}):(\d{2}(?:\.\d+)?)$/;
const INJURY_DELAY = /^Delay in (?:the )?match because of an injury\b/i;
const INVALID_SCORE =
  /\b(disallowed|overturned|cancelled|canceled|miss(?:ed)?|saved|attempt|no goal|goal kick)\b/;
const SCORING_TYPES = [
  "goal",
  "normal goal",
  "own goal",
  "penalty goal",
  "penalty scored",
  "made penalty",
  "goal header",
  "goal penalty",
  "goal free kick",
  "goal right footed",
  "goal left footed",
  "goal volley",
  "try",
  "penalty try",
  "conversion",
  "drop goal",
  "touchdown",
  "field goal"
];

function field(object, key) {
  const value = object?.[key];
  if (typeof value === "string") {
    const t = value.trim();
    return t && t !== "null" ? t : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function classify(labels, explicitScore) {
  const kinds = labels.map((label) =>
    String(label)
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
  );
  for (let i = 0; i < kinds.length; i += 1) {
    switch (kinds[i]) {
      case "second yellow":
      case "second yellow card":
      case "yellow red card":
      case "red card":
      case "red":
        return "RED_CARD";
      case "yellow card":
      case "yellow":
      case "booking":
        return "YELLOW_CARD";
      case "sub":
      case "subst":
      case "substitution":
      case "substitute":
      case "player substitution":
      case "injury substitution":
      case "tactical substitution":
      case "offensive substitution":
      case "defensive substitution":
      case "pitching substitution":
        return "SUBSTITUTION";
      case "injury":
      case "injury delay":
      case "injury timeout":
      case "injury stoppage":
        return "INJURY";
      case "formation change":
      case "change of formation":
      case "tactical change":
      case "tactical adjustment":
        return "TACTICAL_CHANGE";
      default:
        break;
    }
  }
  if (kinds.indexOf("card") !== -1) return "CARD";
  if (kinds.some((k) => INVALID_SCORE.test(k))) return null;
  const isScore =
    explicitScore != null ? explicitScore : kinds.some((k) => SCORING_TYPES.indexOf(k) !== -1);
  return isScore ? "SCORE" : null;
}

function matchOrder(sport, clock, period, periodText, clockValue) {
  // A new half can start on the same displayed minute as the preceding half's stoppage time.
  if (homeFirst(sport)) {
    const m = MATCH_MINUTE.exec(clock);
    if (m) {
      const minute = Number(m[1]);
      const stoppage = m[2] ? Number(m[2]) : 0;
      const newPeriodAt = { 2: 45, 3: 90, 4: 105, 5: 120 }[period];
      const startsNewPeriod = sport === "FOOTBALL" && newPeriodAt != null && minute === newPeriodAt;
      const secondsPart =
        Number.isFinite(clockValue) && clockValue >= 0 ? Math.trunc(clockValue) % 60 : 0;
      return minute * 6000 + (startsNewPeriod ? 5999 : stoppage * 60 + secondsPart);
    }
  }
  if (sport === "BASEBALL") {
    const inning = INNING_CLOCK.exec(clock) || (periodText ? INNING_CLOCK.exec(periodText) : null);
    const number = inning ? Number(inning[2]) : period;
    if (number == null || !Number.isFinite(number)) return null;
    return number * 2 + (inning && /^bot/i.test(inning[1] || "") ? 1 : 0);
  }
  let seconds = null;
  const t = TIME_CLOCK.exec(clock);
  if (t) seconds = Number(t[1]) * 60 + Number(t[2]);
  else if (Number.isFinite(clockValue) && clockValue >= 0) seconds = clockValue;
  else if (clock && Number.isFinite(Number(clock)) && Number(clock) >= 0) seconds = Number(clock);
  if (seconds == null && period == null) return null;
  if (homeFirst(sport) && seconds != null)
    return Math.floor(Math.trunc(seconds) / 60) * 6000 + (Math.trunc(seconds) % 60);
  // ESPN hockey summaries use time elapsed; football and basketball count down.
  const elapsed = seconds == null ? null : sport === "HOCKEY" ? seconds : -seconds;
  return (period || 0) * 100000000 + (elapsed == null ? 50000000 : Math.trunc(elapsed * 1000));
}

function summaryIncident(row, sport, path, index, abbreviations) {
  // Commentary entries may carry their structured event under "play".
  const play = obj(row, "play") || row;
  const type = obj(play, "type");
  const labels = [
    field(type, "text"),
    field(type, "type"),
    field(type, "name"),
    field(play, "type")
  ].filter(Boolean);
  const commentaryText = field(row, "text");
  let kind;
  if (play.redCard === true) kind = "RED_CARD";
  else if (play.yellowCard === true) kind = "YELLOW_CARD";
  // ESPN supplies explicitly announced injury stoppages as commentary without a play object.
  else if (
    path === "commentary" &&
    row === play &&
    commentaryText &&
    INJURY_DELAY.test(commentaryText)
  )
    kind = "INJURY";
  else
    kind = classify(
      labels,
      path === "scoringPlays"
        ? true
        : typeof play.scoringPlay === "boolean"
          ? play.scoringPlay
          : null
    );
  if (!kind) return null;
  const team = obj(play, "team");
  const teamId = field(team, "id") || field(play, "teamId");
  const teamName =
    field(team, "abbreviation") ||
    (teamId ? abbreviations[teamId] : null) ||
    field(team, "displayName");
  const clockObject = obj(play, "clock") || obj(row, "time");
  const rawClock =
    field(clockObject, "displayValue") || field(play, "clock") || field(row, "time") || "";
  const period = obj(play, "period");
  const periodNumber = Number(period?.number) > 0 ? Number(period.number) : null;
  const periodText =
    field(period, "displayValue") || (periodNumber ? periodLabel(periodNumber) : null);
  const clock =
    homeFirst(sport) || (sport === "BASEBALL" && INNING_CLOCK.test(rawClock))
      ? rawClock
      : [periodText, rawClock || null].filter(Boolean).join(" · ");
  const people = Array.isArray(play.participants)
    ? play.participants
    : Array.isArray(play.athletesInvolved)
      ? play.athletesInvolved
      : [];
  const players = objs(people)
    .map((athlete) => {
      const a = obj(athlete, "athlete") || athlete;
      return field(a, "displayName") || field(a, "shortName");
    })
    .filter(Boolean)
    .join(" · ");
  const description =
    field(play, "text") ||
    commentaryText ||
    field(play, "shortText") ||
    field(play, "description") ||
    players ||
    labels[0] ||
    null;
  if (!description) return null;
  const providerId = field(play, "id");
  const clockValue = clockObject ? Number(clockObject.value) : NaN;
  const sequence = field(play, "sequenceNumber") || field(row, "sequence");
  return {
    incident: {
      id: `ESPN:${providerId ? `id:${providerId}` : `${path}:${index}`}`,
      kind,
      clock,
      teamId,
      teamAbbr: teamName,
      text: description,
      awayScore: field(play, "awayScore"),
      homeScore: field(play, "homeScore")
    },
    path,
    providerId,
    order: matchOrder(sport, rawClock, periodNumber, periodText, clockValue),
    sequence: sequence != null && Number.isFinite(Number(sequence)) ? Number(sequence) : null,
    descriptionKey: description.toLowerCase().replace(/\s+/g, " ")
  };
}

function uniqueIncidents(candidates) {
  const result = [];
  const ids = {};
  const descriptions = {};
  candidates.forEach((candidate) => {
    const row = candidate.incident;
    const id = candidate.providerId;
    const key = [
      row.kind,
      row.teamAbbr || row.teamId || "",
      row.clock,
      candidate.descriptionKey
    ].join("\u0001");
    let index = id != null && ids[`#${id}`] != null ? ids[`#${id}`] : null;
    if (index == null) {
      const d = descriptions[`#${key}`];
      if (d != null && result[d].path !== candidate.path && row.clock) index = d;
    }
    if (index == null) {
      const next = result.length;
      if (id != null) ids[`#${id}`] = next;
      if (descriptions[`#${key}`] == null) descriptions[`#${key}`] = next;
      result.push(candidate);
    } else {
      if (id != null) ids[`#${id}`] = index;
      const previous = result[index];
      const p = previous.incident;
      result[index] = {
        incident: {
          id: p.id,
          kind: p.kind === "CARD" ? row.kind : p.kind,
          clock: p.clock || row.clock,
          teamId: p.teamId || row.teamId,
          teamAbbr: p.teamAbbr || row.teamAbbr,
          text: p.text,
          awayScore: p.awayScore || row.awayScore,
          homeScore: p.homeScore || row.homeScore
        },
        path: previous.path,
        providerId: previous.providerId,
        order: previous.order != null ? previous.order : candidate.order,
        sequence: previous.sequence != null ? previous.sequence : candidate.sequence,
        descriptionKey: previous.descriptionKey
      };
    }
  });
  return result;
}

// Scores, cards, subs, injuries and tactical changes the feed reports, oldest first:
// { id, kind: SCORE|SUBSTITUTION|YELLOW_CARD|RED_CARD|CARD|INJURY|TACTICAL_CHANGE,
//   clock, teamId, teamAbbr, text, awayScore, homeScore }.
export function parseIncidents(root, ev, sport) {
  const competition = obj(root, "header")?.competitions?.[0] || null;
  const abbreviations = {};
  [ev?.away, ev?.home].forEach((side) => {
    if (side?.team?.id) abbreviations[side.team.id] = side.team.abbr || side.team.name;
  });
  objs(competition?.competitors).forEach((co) => {
    const team = obj(co, "team");
    const id = field(team, "id");
    const abbr = field(team, "abbreviation") || field(team, "shortDisplayName");
    if (id && abbr) abbreviations[id] = abbr;
  });
  const candidates = [];
  [
    ["plays", root?.plays],
    ["keyEvents", root?.keyEvents],
    ["scoringPlays", root?.scoringPlays],
    ["details", competition?.details],
    ["commentary", root?.commentary]
  ].forEach((pair) => {
    objs(pair[1]).forEach((row, index) => {
      const c = summaryIncident(row, sport, pair[0], index, abbreviations);
      if (c) candidates.push(c);
    });
  });
  const BIG = Number.MAX_VALUE;
  return uniqueIncidents(candidates)
    .map((c, i) => ({ c, i }))
    .sort((x, y) => {
      const a = x.c.order == null ? BIG : x.c.order;
      const b = y.c.order == null ? BIG : y.c.order;
      if (a !== b) return a < b ? -1 : 1;
      const sa = x.c.sequence == null ? BIG : x.c.sequence;
      const sb = y.c.sequence == null ? BIG : y.c.sequence;
      if (sa !== sb) return sa < sb ? -1 : 1;
      return x.i - y.i;
    })
    .map((x) => x.c.incident);
}

// "67'" -> 67, "45'+2'" -> 45.02; null when there's no minute (breaks).
function minuteOf(clock) {
  const m = /(\d{1,3})\s*['’]?\s*(?:\+\s*(\d{1,2}))?/.exec(String(clock || ""));
  if (!m) return null;
  return Number(m[1]) + (m[2] ? Number(m[2]) : 0) / 100;
}

// Football and rugby: ESPN's key events, plus the injuries and tactical changes
// only the wider match feed reports, each put in at its minute.
export function withExtraMoments(moments, incidents, homeId) {
  const extra = [];
  incidents.forEach((i) => {
    let kind = null;
    if (i.kind === "INJURY") kind = "INJURY";
    else if (i.kind === "TACTICAL_CHANGE") kind = "TACTIC";
    if (!kind) return;
    extra.push({
      clock: i.clock,
      kind,
      home: i.teamId != null ? i.teamId === homeId : null,
      title: i.text,
      detail: null
    });
  });
  if (!extra.length) return moments;
  const out = moments.slice();
  extra.forEach((m) => {
    const at = minuteOf(m.clock);
    if (at == null) {
      out.push(m);
      return;
    }
    const index = out.findIndex((o) => {
      const om = minuteOf(o.clock);
      return om != null && om > at;
    });
    if (index < 0) out.push(m);
    else out.splice(index, 0, m);
  });
  return out;
}

// ---- standings: the top three and the rows around this game's teams -----------------

function tableOf(root, ids, teamNames) {
  const st = obj(root, "standings");
  if (!st) return null;
  const groups = objs(st.groups);
  const entries = (g) => objs(obj(g, "standings")?.entries);
  const nameOfEntry = (en) => s(en, "team") || s(obj(en, "team"), "displayName");
  const isMine = (en) =>
    ids.indexOf(s(en, "id")) !== -1 || teamNames.indexOf(nameOfEntry(en)) !== -1;
  // Each team's own group: two divisions when the teams are in different ones.
  let mineGroups = groups.filter((g) => entries(g).some(isMine)).slice(0, 2);
  if (!mineGroups.length && groups.length) mineGroups = [groups[0]];
  if (!mineGroups.length || mineGroups.every((g) => !entries(g).length)) return null;
  const stat = (en, names) => {
    const stats = objs(en.stats);
    for (let i = 0; i < names.length; i += 1) {
      const hit = stats.find((x) => s(x, "name") === names[i] || s(x, "type") === names[i]);
      if (hit && s(hit, "displayValue")) return s(hit, "displayValue");
    }
    return null;
  };
  const sample = [];
  mineGroups.forEach((g) => entries(g).forEach((en) => sample.push(en)));
  const soccerLike = sample.some(
    (en) => stat(en, ["points"]) != null && stat(en, ["gamesPlayed"]) != null
  );
  const head = soccerLike ? ["P", "GD", "Pts"] : ["W", "L", "PCT"];
  const rowsOf = (g) =>
    entries(g).map((en, i) => {
      const pos = stat(en, ["rank", "position"]) || String(i + 1);
      const name = nameOfEntry(en) || "?";
      return soccerLike
        ? {
            pos,
            team: name,
            a: stat(en, ["gamesPlayed"]) || "",
            b: stat(en, ["pointDifferential", "differential"]) || "",
            c: stat(en, ["points"]) || "",
            mine: isMine(en),
            group: null
          }
        : {
            pos,
            team: name,
            a: stat(en, ["wins"]) || "",
            b: stat(en, ["losses"]) || "",
            c: stat(en, ["winPercent", "leagueWinPercent"]) || "",
            mine: isMine(en),
            group: null
          };
    });
  // A small group (a division of four) is shown whole. A bigger one: the top
  // three, and one either side of this game's teams (in table order).
  const cut = (rows, limit) => {
    if (rows.length <= limit) return rows;
    const keep = [0, 1, 2];
    rows.forEach((r, i) => {
      if (r.mine) keep.push(i - 1, i, i + 1);
    });
    const sorted = distinctBy(
      keep.filter((i) => i >= 0 && i < rows.length).sort((x, y) => x - y),
      (i) => i
    );
    return sorted.map((i) => rows[i]).slice(0, limit);
  };
  const limit = mineGroups.length > 1 ? 5 : 8;
  const slice = [];
  mineGroups.forEach((g, gi) => {
    const rows = cut(rowsOf(g), limit);
    rows.forEach((row, ri) => {
      if (gi > 0 && ri === 0) row.group = s(g, "header") || s(g, "name") || "";
      slice.push(row);
    });
  });
  if (!slice.length) return null;
  return { title: s(mineGroups[0], "header") || s(st, "header"), head, rows: slice };
}

// ---- venue, weather, referee, attendance ----------------------------------------------

function infoOf(root) {
  const gi = obj(root, "gameInfo");
  if (!gi) return {};
  const venue = obj(gi, "venue");
  const addr = obj(venue, "address");
  const weather = obj(gi, "weather");
  const refs = objs(gi.officials);
  let ref = refs.find((o) => /^referee$/i.test(s(obj(o, "position"), "name") || ""));
  if (!ref && refs.length) {
    ref = refs.reduce((best, o) => {
      const order = Number.isFinite(Number(o.order)) ? Number(o.order) : 99;
      const bestOrder = Number.isFinite(Number(best.order)) ? Number(best.order) : 99;
      return order < bestOrder ? o : best;
    }, refs[0]);
  }
  const temp =
    weather && weather.temperature != null ? Math.trunc(Number(weather.temperature)) : null;
  const conditionId = s(weather, "conditionId");
  const attendance = Math.trunc(Number(gi.attendance) || 0);
  return {
    venue: s(venue, "fullName"),
    city:
      [s(addr, "city"), s(addr, "state") || s(addr, "country")].filter(Boolean).join(", ") || null,
    tempF: Number.isFinite(temp) ? temp : null,
    conditions: weather
      ? s(weather, "displayValue") ||
        (conditionId && /[a-z]/i.test(conditionId) ? conditionId : null)
      : null,
    referee: ref ? s(ref, "displayName") || s(ref, "fullName") : null,
    attendance: attendance > 0 ? attendance : null
  };
}

// ---- chances: ESPN's prediction before the game, its win probability during it --------

function oddsOf(root) {
  const probs = objs(root?.winprobability).filter((p) => p.homeWinPercentage != null);
  const history = probs.map((p) => Number(p.homeWinPercentage)).filter((v) => Number.isFinite(v));
  const sampled =
    history.length <= 60
      ? history
      : Array.from({ length: 60 }, (_, i) => history[Math.floor((i * (history.length - 1)) / 59)]);
  let home = null;
  let away = null;
  let draw = null;
  const p = obj(root, "predictor");
  if (p) {
    const n = (v) =>
      v != null && Number.isFinite(Number(v)) && String(v).trim() ? Number(v) : null;
    home = n(s(obj(p, "homeTeam"), "gameProjection"));
    away = n(s(obj(p, "awayTeam"), "gameProjection"));
    draw = n(s(p, "tieProjection"));
    if (draw == null) draw = n(s(obj(p, "homeTeam"), "tieProjection"));
  }
  // During the game: the latest probability wins over the prediction.
  const last = probs[probs.length - 1];
  if (last && Number.isFinite(Number(last.homeWinPercentage))) {
    const h = Number(last.homeWinPercentage) * 100;
    const t = last.tiePercentage != null ? Number(last.tiePercentage) * 100 || 0 : 0;
    home = h;
    draw = t > 0.5 ? t : null;
    away = Math.max(0, 100 - h - t);
  }
  if (draw == null && home != null && away != null && 100 - home - away > 1)
    draw = 100 - home - away;
  return { homeWin: home, awayWin: away, draw, winHistory: sampled };
}

// The extras for a game (Android GameExtras): stats, performers, standouts,
// form, meetings, lineups, moments, incidents, table, info and chances.
export function parseExtras(root, ev, sport) {
  const homeId = ev?.home?.team?.id || null;
  const awayId = ev?.away?.team?.id || null;
  const names = {};
  [ev?.home, ev?.away].forEach((side) => {
    if (side?.team?.id) names[side.team.id] = side.team.name;
  });
  const nameOf = (id, fallback) => (id != null && names[id]) || fallback || "";
  const safe = (fn, fallback) => {
    try {
      return fn();
    } catch (_) {
      return fallback;
    }
  };
  const x = {
    stats: safe(() => teamStatLines(root, sport, homeId), []),
    performers: safe(() => performersOf(root), []),
    standouts: safe(() => standoutsOf(root), []),
    form: safe(() => formOf(root, nameOf), []),
    meetings: safe(() => meetingsOf(root, nameOf), []),
    lineups: safe(() => lineupsOf(root, nameOf), []),
    moments: safe(() => parseMoments(root, homeId), []),
    incidents: safe(() => parseIncidents(root, ev, sport), []),
    tableTitle: null,
    tableHead: [],
    table: [],
    venue: null,
    city: null,
    tempF: null,
    conditions: null,
    referee: null,
    attendance: null,
    homeWin: null,
    awayWin: null,
    draw: null,
    winHistory: []
  };
  const table = safe(
    () =>
      tableOf(
        root,
        [homeId, awayId].filter(Boolean),
        Object.keys(names).map((k) => names[k])
      ),
    null
  );
  if (table) {
    x.tableTitle = table.title;
    x.tableHead = table.head;
    x.table = table.rows;
  }
  const info = safe(() => infoOf(root), {});
  Object.keys(info).forEach((k) => {
    x[k] = info[k];
  });
  const odds = safe(() => oddsOf(root), null);
  if (odds) Object.keys(odds).forEach((k) => (x[k] = odds[k]));
  return x;
}

export function hasMatchInfo(x) {
  return Boolean(
    x && (x.venue != null || x.tempF != null || x.referee != null || x.attendance != null)
  );
}

export function hasOdds(x) {
  return Boolean(x && x.homeWin != null && x.awayWin != null);
}

// ---- before a game: each team's place, form and chance (SportsPreGame.kt) ------------

// By team id: { place, form: "WWLDW", win }. The place comes from the table rows
// the summary has (this game's teams are always among them).
export function preGameTeams(ev, x) {
  const out = {};
  [ev?.away, ev?.home].forEach((side) => {
    if (!side?.team) return;
    const team = side.team;
    const row = (x?.table || []).find(
      (r) => r.mine && String(r.team).toLowerCase() === String(team.name).toLowerCase()
    );
    const form = (x?.form || []).find(
      (f) =>
        f.teamId === team.id || String(f.team).toLowerCase() === String(team.name).toLowerCase()
    );
    const place = row && /^\d+$/.test(row.pos) ? Number(row.pos) : null;
    const letters = form ? form.results.map((r) => r.slice(0, 1)).join("") : "";
    out[team.id] = {
      place,
      form: letters ? upper(letters.slice(-5)) : null,
      win: side.home ? (x ? x.homeWin : null) : x ? x.awayWin : null
    };
  });
  return out;
}

// ---- fetching, kept briefly ---------------------------------------------------------

// A game on now is asked again every 30 seconds (Android: the scoring every
// 30 seconds, the extras every minute); others are kept ten minutes.
const LIVE_MS = 30000;
const KEEP_MS = 10 * MINUTE;
const RETRY_MS = MINUTE;

const kept = {};

function espnIdOf(ev) {
  if (ev?.espnId) return String(ev.espnId);
  const m = /^espn:[^:]+\/[^:]+:(.+)$/.exec(String(ev?.id || ""));
  return m ? m[1] : null;
}

// Whether ESPN has a game page for this game.
export function hasGameData(ev) {
  return Boolean(
    ev && leagueOf(ev.leagueId) && espnIdOf(ev) && String(ev.id).indexOf("espn:") === 0
  );
}

async function getJson(url) {
  const text = await fetchText(url, { headers: { Accept: "application/json" }, timeoutMs: 20000 });
  return JSON.parse(text);
}

async function loadGame(ev, now) {
  const league = leagueOf(ev.leagueId);
  const espnId = espnIdOf(ev);
  const sport = league.sport;
  const out = { plays: [], extras: null, periods: {}, standings: [], failed: false };
  const jobs = [];
  jobs.push(
    getJson(summaryUrl(league, espnId)).then(
      (root) => {
        out.plays = parseScoringPlays(root);
        out.extras = parseExtras(root, ev, sport);
        out.periods = parsePeriods(root);
      },
      () => {
        out.failed = true;
      }
    )
  );
  // Races, golf, tennis and fight cards: their order is in the scoreboard.
  if (league.kind === "EVENT") {
    // Today's while it's on (a tournament's last day once it's past it), else its first day.
    const at = ev.state === "LIVE" ? Math.min(now, ev.endMs || now) : ev.startMs;
    const day = easternDayKey(at);
    jobs.push(
      getJson(scoreboardUrl(league, day, day)).then(
        (root) => {
          const raw = objs(root?.events).find((e) => String(e.id) === espnId);
          out.standings = eventStandings(league, raw, ev.state, now);
        },
        () => {}
      )
    );
  }
  await Promise.all(jobs);
  return out;
}

// What's known about the game now (null until the first answer).
export function gameData(ev) {
  const entry = ev ? kept[ev.id] : null;
  return entry ? entry.data : null;
}

// Asks ESPN when nothing fresh is kept; `done` is called when an answer comes.
export function ensureGameData(ev, done, now = Date.now()) {
  if (!hasGameData(ev)) return;
  const entry = kept[ev.id];
  if (entry?.loading) return;
  if (entry) {
    const age = now - entry.at;
    const maxAge = entry.data?.failed ? RETRY_MS : ev.state === "LIVE" ? LIVE_MS : KEEP_MS;
    if (age < maxAge && entry.state === ev.state) return;
  }
  const next = { at: now, state: ev.state, data: entry ? entry.data : null, loading: true };
  kept[ev.id] = next;
  // Only a few games are kept.
  const ids = Object.keys(kept);
  if (ids.length > 12) {
    ids
      .filter((id) => id !== ev.id && !kept[id].loading)
      .sort((a, b) => kept[a].at - kept[b].at)
      .slice(0, ids.length - 12)
      .forEach((id) => delete kept[id]);
  }
  loadGame(ev, now).then(
    (data) => {
      // A failed refresh keeps what was shown.
      next.data = data.failed && next.data ? { ...next.data, failed: true } : data;
      next.at = Date.now();
      next.loading = false;
      if (done) done(ev);
    },
    () => {
      next.loading = false;
      next.at = Date.now();
    }
  );
}

export function forgetGameData() {
  Object.keys(kept).forEach((id) => delete kept[id]);
}
