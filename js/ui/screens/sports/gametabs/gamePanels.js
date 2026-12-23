// Sports (Nuvio + IPTV): what each game tab shows (Android SportsGameExtras.kt
// FormPanel, InfoPanel, StatsPanel, LineupsPanel, ChancePanel;
// SportsGamePanel.kt EventsView; SportsTopPlayers.kt; SportsScreen.kt details
// and PeriodTable). Each returns the inside of its panel's box.

import { escapeAttribute, escapeHtml } from "../../home/homeUtils.js";
import {
  homeFirst,
  leagueOf,
  orderedSides,
  regionOf
} from "../../../../livetv/sports/sportsCatalog.js";
import {
  hasOdds,
  periodHeading,
  periodsAddUp,
  withExtraMoments
} from "../../../../livetv/sports/sportsGameData.js";
import {
  MONTHS,
  bandColor,
  formatTime,
  fullDate,
  showsScore,
  teamColor,
  teamLogo
} from "../sportsParts.js";

const AWAY_FALLBACK = [0x5b, 0x8d, 0xef];
const HOME_FALLBACK = [0xe5, 0x48, 0x4d];

// Basketball feeds list every basket; the panel shows the latest ones.
const MAX_EVENT_ROWS = 60;

const esc = escapeHtml;

function rgb(c, a) {
  return a == null ? `rgb(${c.join(",")})` : `rgba(${c.join(",")},${a})`;
}

// A team's colour for the panels (its band colour), else blue / red.
function sideColor(side, fallback) {
  const t = side?.team;
  if (!t || (!t.color && !t.altColor)) return fallback;
  return bandColor(teamColor(t));
}

// What every panel needs about the game.
export function panelContext(ev, host) {
  const league = leagueOf(ev.leagueId);
  const sport = league?.sport || "OTHER";
  const awayColor = sideColor(ev.away, AWAY_FALLBACK);
  const homeColor = sideColor(ev.home, HOME_FALLBACK);
  return {
    league,
    sport,
    sides: orderedSides(ev),
    hide: Boolean(host.settings().hideScores),
    us: regionUs(host),
    awayColor,
    homeColor,
    colorOf: (teamId) => (teamId != null && teamId === ev.home?.team?.id ? homeColor : awayColor)
  };
}

function regionUs(host) {
  try {
    return regionOf(host.settings()) === "US";
  } catch (_) {
    return false;
  }
}

function title(text) {
  return `<div class="sgt-title">${esc(text)}</div>`;
}

function thousands(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ",");
}

// ---- Overview (SportsScreen.kt details, PeriodTable) ----------------------------------

function startLabel(ev) {
  if (ev.hasTime) return formatTime(ev.startMs);
  if (ev.endMs != null && ev.endMs - ev.startMs > 20 * 3600000) return "Starts";
  return "All day";
}

function periodTable(sides) {
  const n = sides.reduce((m, side) => Math.max(m, side.periods.length), 0);
  let head = "";
  for (let i = 1; i <= n; i += 1) head += `<span class="sgt-pt-cell">${i > 9 ? `E${i}` : i}</span>`;
  const rows = sides
    .map((side) => {
      let cells = "";
      for (let i = 0; i < n; i += 1)
        cells += `<span class="sgt-pt-cell">${esc(side.periods[i] == null ? "–" : side.periods[i])}</span>`;
      return `
        <div class="sgt-pt-line"></div>
        <div class="sgt-pt-row">
          <span class="sgt-pt-dot" style="background:${rgb(teamColor(side.team))}"></span>
          <span class="sgt-pt-name">${esc(side.team.name)}</span>
          ${cells}<span class="sgt-pt-cell sgt-pt-total">${esc(side.score || "")}</span>
        </div>`;
    })
    .join("");
  return `
    <div class="sgt-pt">
      <div class="sgt-pt-head"><span class="sgt-pt-name"></span>${head}<span class="sgt-pt-cell">T</span></div>
      ${rows}
    </div>`;
}

function standingRow(st, wide) {
  return `
    <div class="sgt-pt-line"></div>
    <div class="sgt-st-row">
      <span class="sgt-st-pos${wide ? " is-wide" : ""}${st.pos === "1" ? " is-first" : ""}">${esc(st.pos)}</span>
      <span class="sgt-st-name">${esc(st.name)}</span>
      ${st.detail ? `<span class="sgt-st-detail">${esc(st.detail)}</span>` : ""}
    </div>`;
}

// One scoring play: the scoring team's colour along the line, its logo, its number bold.
function playRow(p, sport, sides) {
  const ab = String(p.teamAbbr || "").toLowerCase();
  const scorer = ab
    ? sides.find((side) => String(side.team.abbr || "").toLowerCase() === ab)
    : null;
  const c = scorer ? bandColor(teamColor(scorer.team)) : null;
  const style = c
    ? ` style="background:-webkit-linear-gradient(left, ${rgb(c, 0.55)} 0%, ${rgb(c, 0.12)} 45%, rgba(0,0,0,0) 80%);background:linear-gradient(to right, ${rgb(c, 0.55)} 0%, ${rgb(c, 0.12)} 45%, rgba(0,0,0,0) 80%)"`
    : "";
  let who = "";
  if (scorer) who = teamLogo(scorer.team, 36, "sgt-play-logo");
  else if (p.teamAbbr) who = `<span class="sgt-play-abbr">${esc(p.teamAbbr)}</span>`;
  let score = "";
  if (p.awayScore != null && p.homeScore != null) {
    const hf = homeFirst(sport);
    const first = hf ? p.homeScore : p.awayScore;
    const second = hf ? p.awayScore : p.homeScore;
    const firstScored = Boolean(scorer) && scorer.home === hf;
    const secondScored = Boolean(scorer) && !firstScored;
    score = `
      <span class="sgt-play-score">
        <span class="${secondScored ? "is-dim" : ""}${firstScored ? " is-scored" : ""}">${esc(first)}</span><span class="is-dim"> – </span><span class="${firstScored ? "is-dim" : ""}${secondScored ? " is-scored" : ""}">${esc(second)}</span>
      </span>`;
  }
  return `
    <div class="sgt-play"${style}>
      <span class="sgt-play-bar"${c ? ` style="background:${rgb(c)}"` : ""}></span>
      <span class="sgt-play-clock">${esc(p.clock)}</span>
      ${who}
      <span class="sgt-play-text">${esc(p.text)}</span>
      ${score}
    </div>`;
}

// The Overview tab: the score by period above, then what the game is about.
export function overviewHtml(ev, data, ctx, focusedBox) {
  const { sport, sides, hide, league } = ctx;
  const showScore = showsScore(ev, hide);
  const periods = data?.periods || {};
  const withPeriods = sides.map((side) => ({
    team: side.team,
    score: side.score,
    home: side.home,
    periods: periods[side.team.id] || []
  }));
  let out = "";
  if (
    sides.length === 2 &&
    showScore &&
    withPeriods.some((side) => side.periods.length) &&
    (sport !== "RUGBY" || periodsAddUp(withPeriods))
  ) {
    out += `<div class="sgt-card sgt-card-periods">${title(periodHeading(sport))}${periodTable(withPeriods)}</div>`;
  }
  const plays = hide ? [] : data?.plays || [];
  const standings = data?.standings || [];
  let body;
  if (hide && ev.state !== "PRE") {
    body = `<div class="sgt-ov-dim">Select Show Scores in the Sports Hub.</div>`;
  } else if (standings.length) {
    // A race's finishing order (running order while it's on), a golf leaderboard.
    let heading;
    if (sport === "TENNIS") heading = "MATCHES";
    else if (sport === "FIGHTING") heading = ev.state === "PRE" ? "FIGHT CARD" : "RESULTS";
    else if (sport === "GOLF") heading = ev.state === "LIVE" ? "LEADERBOARD" : "FINAL LEADERBOARD";
    else heading = ev.state === "LIVE" ? "RUNNING ORDER" : "RESULTS";
    const wide = standings.some((st) => String(st.pos).length > 4);
    body = `${title(heading)}${standings.map((st) => standingRow(st, wide)).join("")}`;
  } else if (!hide && (data?.extras?.moments?.length || data?.extras?.incidents?.length)) {
    body = eventsHtml(ev, data.extras, plays);
  } else if (plays.length) {
    body = `${title("LATEST SCORING")}${plays
      .slice(-4)
      .reverse()
      .map((p) => playRow(p, sport, sides))
      .join("")}`;
  } else if (ev.state === "PRE") {
    body = `<div class="sgt-ov-date">${esc(`${fullDate(ev.startMs)} · ${startLabel(ev)}`)}</div>`;
    if (ev.broadcasts?.length)
      body += `<div class="sgt-ov-dim">${esc(`On TV: ${ev.broadcasts.join(", ")}`)}</div>`;
  } else if (ev.state === "LIVE" && !(ev.away?.score && ev.home?.score)) {
    body = `<div class="sgt-ov-dim">No live score for this event. The time bar runs from the start time.</div>`;
  } else {
    body = `<div class="sgt-ov-dim sgt-lines-3">${esc(ev.note || ev.subtitle || league?.name || "")}</div>`;
  }
  if (!hide && data?.extras?.stats?.length) body += statsHtml(data.extras, ctx);
  if (!hide && data?.extras?.lineups?.length) body += lineupsHtml(data.extras);
  // What the show or event is (wrestling).
  if (ev.about) body += `<div class="sgt-ov-about">${esc(ev.about)}</div>`;
  out += `<div class="sgt-card sgt-card-details focusable${focusedBox ? " focused" : ""}" data-zone="tab:overview" data-pos="0">${body}</div>`;
  return out;
}

// ---- before it starts ------------------------------------------------------------

function meetingDate(ms) {
  if (ms == null) return "";
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function formHtml(x) {
  let out = "";
  if (x.form.length) {
    out += title("FORM · LAST FIVE");
    x.form.forEach((f) => {
      const squares = f.results
        .map((r) => {
          const kind = r === "W" ? "is-win" : r === "L" ? "is-loss" : "is-draw";
          return `<span class="sgt-form-sq ${kind}">${esc(r)}</span>`;
        })
        .join("");
      out += `<div class="sgt-form-row"><span class="sgt-form-team">${esc(f.team)}</span>${squares}</div>`;
    });
  }
  if (x.meetings.length) {
    out += `<div class="${x.form.length ? "sgt-gap" : ""}">${title("LAST MEETINGS")}</div>`;
    x.meetings.forEach((m) => {
      out += `<div class="sgt-meet"><span class="sgt-meet-date">${esc(meetingDate(m.dateMs))}</span><span class="sgt-meet-text">${esc(m.text)}</span></div>`;
    });
  }
  return out;
}

// "58% · 24% · 18%" as one bar in the teams' colours (home team first for football).
function chanceBar(ev, x, ctx) {
  const h = [x.homeWin || 0, ctx.homeColor, ev.home?.team?.abbr || "HOME"];
  const a = [x.awayWin || 0, ctx.awayColor, ev.away?.team?.abbr || "AWAY"];
  const d = x.draw != null ? [x.draw, [0x5a, 0x5f, 0x6e], "DRAW"] : null;
  const parts = (homeFirst(ctx.sport) ? [h, d, a] : [a, d, h]).filter((p) => p && p[0] > 0.5);
  const total = parts.reduce((sum, p) => sum + p[0], 0) || 1;
  const bar = parts
    .map(
      (p) =>
        `<span class="sgt-chance-part" style="width:${((p[0] / total) * 100).toFixed(2)}%;background:${rgb(p[1])}">${p[0] >= 12 ? `${Math.round(p[0])}%` : ""}</span>`
    )
    .join("");
  const labels = parts.map((p) => `<span>${esc(String(p[2]).toUpperCase())}</span>`).join("");
  return `<div class="sgt-chance-bar">${bar}</div><div class="sgt-chance-labels">${labels}</div>`;
}

export function infoHtml(ev, x, ctx, showOdds) {
  let out = `<div class="sgt-card">${title("GAME INFO")}${ev.startMs ? `<div class="sgt-info-line">${esc(`${fullDate(ev.startMs)} · ${startLabel(ev)}`)}</div>` : ""}${ev.broadcasts?.length ? `<div class="sgt-info-line">${esc(ev.broadcasts.join(" · "))}</div>` : ""}</div>`;
  if (x.venue != null || x.tempF != null || x.referee != null || x.attendance != null) {
    out += title("MATCH INFO");
    const lines = [];
    const place = [x.venue, x.city].filter(Boolean).join(", ");
    if (place) lines.push(place);
    if (x.tempF != null) {
      const t = ctx.us ? `${x.tempF}°F` : `${Math.round((x.tempF - 32) / 1.8)}°C`;
      lines.push([x.conditions, t].filter(Boolean).join(" · "));
    }
    if (x.referee) lines.push(`Referee: ${x.referee}`);
    if (x.attendance) lines.push(`Attendance: ${thousands(x.attendance)}`);
    lines.forEach((line, i) => {
      out += `<div class="sgt-info-line${i === 0 ? " is-first" : ""}">${esc(line)}</div>`;
    });
  }
  if (showOdds && hasOdds(x)) {
    out += `<div class="sgt-gap">${title("WIN PROBABILITY")}</div>${chanceBar(ev, x, ctx)}`;
  }
  return out;
}

function upperText(text) {
  return String(text || "").toUpperCase();
}

// ---- while it's on, and after ------------------------------------------------------

export function statsHtml(x, ctx) {
  // In the order the page shows the teams (home first for football).
  const hf = ctx.sides[0]?.home === true;
  const rows = x.stats
    .map((st) => {
      const lv = hf ? st.home : st.away;
      const rv = hf ? st.away : st.home;
      const ln = hf ? st.homeValue : st.awayValue;
      const rn = hf ? st.awayValue : st.homeValue;
      const lc = hf ? ctx.homeColor : ctx.awayColor;
      const rc = hf ? ctx.awayColor : ctx.homeColor;
      const total = (ln || 0) + (rn || 0);
      const lw = total > 0 ? Math.max(0.03, Math.min(0.97, (ln || 0) / total)) : 0.5;
      return `
        <div class="sgt-stat">
          <div class="sgt-stat-top">
            <span class="sgt-stat-val">${esc(lv)}</span>
            <span class="sgt-stat-label">${esc(st.label)}</span>
            <span class="sgt-stat-val">${esc(rv)}</span>
          </div>
          <div class="sgt-stat-bars">
            <span class="sgt-stat-bar" style="width:${(lw * 100).toFixed(2)}%;background:${rgb(lc)}"></span><span class="sgt-stat-bar is-right" style="background:${rgb(rc)}"></span>
          </div>
        </div>`;
    })
    .join("");
  return `${title("TEAM STATS")}${rows}`;
}

export function lineupsHtml(x) {
  const cols = x.lineups
    .map(
      (l) => `
        <div class="sgt-lu-col">
          <div class="sgt-lu-team">${esc([l.team, l.formation].filter(Boolean).join(" · "))}</div>
          ${l.players
            .slice(0, 11)
            .map((p) => `<div class="sgt-lu-player">${esc(p)}</div>`)
            .join("")}
        </div>`
    )
    .join("");
  return `${title("LINE-UPS")}<div class="sgt-lu">${cols}</div>`;
}

export function chanceHtml(ev, x, ctx) {
  let out = title("WIN PROBABILITY");
  const home = x.homeWin;
  const away = x.awayWin;
  if (home != null && away != null) {
    const side = home >= away ? ev.home : ev.away;
    out += `<div class="sgt-chance-lead">${esc(`${side?.team?.name || ""} ${Math.round(Math.max(home, away))}%`)}</div>`;
  }
  const hist = x.winHistory || [];
  if (hist.length >= 2) {
    // The home team's chance through the game: up is home, down is away, the middle is even.
    const points = hist
      .map((p, i) => {
        const px = (100 * i) / (hist.length - 1);
        const py = 100 * (1 - Math.max(0, Math.min(1, p)));
        return `${px.toFixed(2)},${py.toFixed(2)}`;
      })
      .join(" ");
    const c = hist[hist.length - 1] >= 0.5 ? ctx.homeColor : ctx.awayColor;
    out += `
      <svg class="sgt-chance-chart" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" y1="50" x2="100" y2="50" stroke="rgba(255,255,255,0.15)" stroke-width="2" stroke-dasharray="8 8" vector-effect="non-scaling-stroke"/>
        <polyline points="${points}" fill="none" stroke="${rgb(c)}" stroke-width="4" vector-effect="non-scaling-stroke"/>
      </svg>
      <div class="sgt-chance-labels"><span>START</span><span>${ev.state === "LIVE" ? "NOW" : "END"}</span></div>`;
  } else if (home != null && away != null) {
    out += chanceBar(ev, x, ctx);
  }
  if (x.attendance) {
    out += `<div class="sgt-info-line sgt-gap-small">${esc([x.venue, `attendance ${thousands(x.attendance)}`].filter(Boolean).join(" · "))}</div>`;
  }
  return out;
}

// ---- Events (SportsGamePanel.kt EventsView) ----------------------------------------

function badge(text, kind) {
  return `<span class="sgt-badge is-${kind}">${esc(text)}</span>`;
}

function card(kind) {
  return `<span class="sgt-cardmark is-${kind}"></span>`;
}

function momentMark(kind) {
  switch (kind) {
    case "GOAL":
      return badge("GOAL", "goal");
    case "SUB":
      return badge("SUB", "sub");
    case "YELLOW":
      return card("yellow");
    case "RED":
      return card("red");
    case "INJURY":
      return badge("INJ", "inj");
    case "TACTIC":
      return badge("TAC", "sub");
    default:
      return "";
  }
}

function incidentMark(kind) {
  switch (kind) {
    case "SCORE":
      return badge("SCORE", "goal");
    case "SUBSTITUTION":
      return badge("SUB", "sub");
    case "INJURY":
      return badge("INJ", "inj");
    case "TACTICAL_CHANGE":
      return badge("TAC", "sub");
    case "YELLOW_CARD":
      return card("yellow");
    case "RED_CARD":
      return card("red");
    case "CARD":
      return card("grey");
    default:
      return "";
  }
}

function momentRow(m, team) {
  if (m.kind === "BREAK") return `<div class="sgt-ev-break">${esc(upperText(m.title))}</div>`;
  return `
    <div class="sgt-ev-row${m.kind === "GOAL" ? " is-goal" : ""}">
      <span class="sgt-ev-clock">${esc(m.clock)}</span>
      <span class="sgt-ev-mark">${momentMark(m.kind)}</span>
      ${team ? teamLogo(team, 40, "sgt-ev-logo") : ""}
      <span class="sgt-ev-text">
        <span class="sgt-ev-title${m.kind === "GOAL" ? " is-strong" : ""}">${esc(m.title)}</span>
        ${m.detail ? `<span class="sgt-ev-detail">${esc(m.detail)}</span>` : ""}
      </span>
    </div>`;
}

function incidentRow(i, team) {
  const scored = i.kind === "SCORE";
  let who = "";
  if (team) who = teamLogo(team, 40, "sgt-ev-logo");
  else if (i.teamAbbr) who = `<span class="sgt-ev-abbr">${esc(i.teamAbbr)}</span>`;
  return `
    <div class="sgt-ev-row is-incident${scored ? " is-goal" : ""}">
      <span class="sgt-ev-clock is-wide">${esc(i.clock)}</span>
      <span class="sgt-ev-mark">${incidentMark(i.kind)}</span>
      ${who}
      <span class="sgt-ev-text"><span class="sgt-ev-title sgt-lines-2${scored ? " is-strong" : ""}">${esc(i.text)}</span></span>
      ${i.awayScore != null && i.homeScore != null ? `<span class="sgt-ev-score">${esc(`${i.awayScore}–${i.homeScore}`)}</span>` : ""}
    </div>`;
}

function simplePlayRow(p) {
  return `
    <div class="sgt-ev-row is-incident">
      <span class="sgt-ev-clock is-wide">${esc(p.clock)}</span>
      <span class="sgt-ev-abbr">${esc(p.teamAbbr || "")}</span>
      <span class="sgt-ev-text"><span class="sgt-ev-title sgt-lines-2">${esc(p.text)}</span></span>
      ${p.awayScore != null && p.homeScore != null ? `<span class="sgt-ev-score">${esc(`${p.awayScore}–${p.homeScore}`)}</span>` : ""}
    </div>`;
}

export function eventsHtml(ev, x, plays) {
  const home = ev.home?.team || null;
  const away = ev.away?.team || null;
  if (x.moments.length) {
    const rows = withExtraMoments(x.moments, x.incidents, home?.id)
      .slice()
      .reverse()
      .map((m) => momentRow(m, m.home === true ? home : m.home === false ? away : null))
      .join("");
    return `<div class="sgt-ev-head">Newest first</div>${rows}`;
  }
  // Hockey, basketball, baseball and the rest: what the feed reports.
  if (x.incidents.length) {
    const rows = x.incidents
      .slice(-MAX_EVENT_ROWS)
      .reverse()
      .map((i) => {
        const team =
          i.teamId == null
            ? null
            : i.teamId === home?.id
              ? home
              : i.teamId === away?.id
                ? away
                : null;
        return incidentRow(i, team);
      })
      .join("");
    return `<div class="sgt-ev-head">Newest first</div>${rows}`;
  }
  return `<div class="sgt-ev-head">Scoring, newest first</div>${plays
    .slice()
    .reverse()
    .map(simplePlayRow)
    .join("")}`;
}

// ---- Top Players (SportsTopPlayers.kt) ---------------------------------------------

function isNumber(text) {
  return /^-?[0-9]+([.][0-9]+)?$/.test(String(text || "").trim());
}

function initials(name) {
  const words = String(name || "")
    .split(" ")
    .filter((w) => w && /[A-Za-z\u00C0-\u024F]/.test(w[0]));
  if (!words.length) return "";
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}

const SHORT_LABELS = {
  POINTS: "PTS",
  REBOUNDS: "REB",
  ASSISTS: "AST",
  STEALS: "STL",
  BLOCKS: "BLK",
  GOALS: "G",
  SAVES: "SV",
  HITS: "H",
  "HOME RUNS": "HR",
  STRIKEOUTS: "K"
};

// "POINTS" -> "PTS" under a number.
export function shortLabel(category) {
  const c = upperText(category);
  return SHORT_LABELS[c] || c;
}

// ESPN's headshots at about the size they're shown (the full ones are large).
function headshotUrl(url, size) {
  const m = /^https?:\/\/a\d?\.espncdn\.com(\/i\/headshots\/[^?#]+)/i.exec(String(url || ""));
  if (!m) return url;
  const w = size * 2;
  return `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${w}&h=${Math.round((w * 254) / 350)}`;
}

export function playerPhoto(url, name, color, size, dim, ring) {
  const bg = `background:-webkit-linear-gradient(top, ${rgb(color, 0.95)}, ${rgb(color, 0.55)});background:linear-gradient(to bottom, ${rgb(color, 0.95)}, ${rgb(color, 0.55)})`;
  return `
    <span class="sgt-photo${dim ? " is-dim" : ""}" style="width:${size}px;height:${size}px;border-width:${ring || 4}px;${bg}">
      <span class="sgt-photo-initials" style="font-size:${Math.round(size * 0.32)}px">${esc(initials(name))}</span>
      ${url ? `<img src="${escapeAttribute(headshotUrl(url, size))}" alt="" onload="this.previousElementSibling.style.visibility='hidden'" onerror="this.style.display='none'">` : ""}
    </span>`;
}

function sameAs(a, b) {
  return a.athleteId != null && b.athleteId != null
    ? a.athleteId === b.athleteId
    : a.name === b.name;
}

// A player's numbers in this game: "21 PTS · 8 AST" (or the feed's own line).
export function gameLine(perf, p) {
  return perf
    .filter((q) => sameAs(q, p))
    .map((q) => {
      if (isNumber(q.line)) return `${q.line} ${shortLabel(q.category)}`;
      const cat = q.category.toLowerCase();
      return `${cat.charAt(0).toUpperCase()}${cat.slice(1)} ${q.line}`;
    })
    .join(" · ");
}

function teamKey(side, color, end) {
  const dot = `<span class="sgt-tp-dot" style="background:${rgb(color)}"></span>`;
  const rec = side.record ? `<span class="sgt-tp-rec">${esc(side.record)}</span>` : "";
  const name = `<span class="sgt-tp-team">${esc(side.team.name)}</span>`;
  return `<span class="sgt-tp-key${end ? " is-end" : ""}">${end ? `${rec}${name}${dot}` : `${dot}${name}${rec}`}</span>`;
}

function leaderSide(p, mirrored, bright, color, item) {
  if (!p) return `<span class="sgt-tp-side is-empty${mirrored ? " is-end" : ""}">–</span>`;
  let big = "";
  if (isNumber(p.line)) big = p.line;
  else if (p.value != null) big = p.value % 1 === 0 ? String(Math.trunc(p.value)) : String(p.value);
  const sub =
    isNumber(p.line) || !String(p.line || "").trim()
      ? [p.position, p.jersey ? `#${p.jersey}` : null].filter(Boolean).join(" · ")
      : p.line;
  const text = `
    <span class="sgt-tp-text${mirrored ? " is-end" : ""}">
      <span class="sgt-tp-name">${esc(p.name)}</span>
      ${sub ? `<span class="sgt-tp-sub">${esc(sub)}</span>` : ""}
    </span>`;
  const num = `<span class="sgt-tp-num${bright ? "" : " is-dim"}">${esc(big)}</span>`;
  const photo = playerPhoto(p.photo, p.name, color, 76, !bright);
  return `
    <span class="sgt-tp-side sgt-tile sgt-item focusable" ${item}>
      ${mirrored ? `${num}${text}${photo}` : `${photo}${text}${num}`}
    </span>`;
}

// The leaders face to face, then other players who did well. `items` collects
// what OK on each tile opens; tiles are laid out in rows and columns for the keys.
export function topPlayersHtml(ev, x, ctx, items) {
  const perf = x.performers;
  const sides = ctx.sides;
  const leftId = sides[0]?.team?.id || null;
  const rightId = sides[1]?.team?.id || null;
  const cats = distinct(perf.map((p) => p.category));
  const attrs = (row, col, pick) => {
    const pos = items.length;
    items.push(pick);
    return `data-zone="tab:leaders" data-pos="${pos}" data-row="${row}" data-col="${col}"`;
  };
  const pickOf = (p) => ({
    name: p.name,
    teamId: p.teamId,
    photo: p.photo,
    jersey: p.jersey,
    position: p.position,
    thisGame: gameLine(perf, p)
  });
  let out = `
    <div class="sgt-tp-keys">
      ${sides[0] ? teamKey(sides[0], ctx.colorOf(sides[0].team.id), false) : "<span></span>"}
      <span class="sgt-title sgt-tp-leaders">LEADERS</span>
      ${sides[1] ? teamKey(sides[1], ctx.colorOf(sides[1].team.id), true) : "<span></span>"}
    </div>`;
  cats.forEach((cat, row) => {
    const inCat = perf.filter((p) => p.category === cat);
    const l =
      inCat.find((p) => leftId != null && p.teamId === leftId) ||
      (leftId == null ? inCat[0] : null);
    const r =
      inCat.find((p) => rightId != null && p.teamId === rightId) ||
      (rightId == null ? inCat[1] : null);
    const lv = l ? l.value : null;
    const rv = r ? r.value : null;
    const lBright = lv == null || rv == null || lv >= rv;
    const rBright = lv == null || rv == null || rv >= lv;
    const total = (lv || 0) + (rv || 0);
    const lw = total > 0 ? Math.max(0.05, Math.min(0.95, (lv || 0) / total)) : 0.5;
    const lc = ctx.colorOf(leftId);
    const rc = ctx.colorOf(rightId);
    let col = 0;
    const left = leaderSide(
      l,
      false,
      lBright,
      ctx.colorOf(l?.teamId || leftId),
      l ? attrs(row, col++, pickOf(l)) : ""
    );
    const right = leaderSide(
      r,
      true,
      rBright,
      ctx.colorOf(r?.teamId || rightId),
      r ? attrs(row, col++, pickOf(r)) : ""
    );
    out += `
      <div class="sgt-tp-row">
        ${left}
        <span class="sgt-tp-mid">
          <span class="sgt-title sgt-tp-cat">${esc(cat)}</span>
          <span class="sgt-tp-bars"><span style="width:${(lw * 100).toFixed(2)}%;background:${rgb(lc, lBright ? 1 : 0.45)}"></span><span class="is-right" style="background:${rgb(rc, rBright ? 1 : 0.45)}"></span></span>
          ${lv != null && rv != null && lv === rv ? `<span class="sgt-tp-tied">tied</span>` : ""}
        </span>
        ${right}
      </div>`;
  });
  const shown = perf.map((p) => p.name);
  const standouts = x.standouts.filter((st) => shown.indexOf(st.name) === -1).slice(0, 3);
  if (standouts.length) {
    const row = cats.length;
    const tiles = standouts
      .map(
        (st, i) => `
        <span class="sgt-tp-standout sgt-tile sgt-item focusable" ${attrs(row, i, {
          name: st.name,
          teamId: st.teamId,
          photo: st.photo,
          jersey: st.jersey,
          position: st.position,
          thisGame: st.line
        })}>
          ${playerPhoto(st.photo, st.name, ctx.colorOf(st.teamId), 64, false)}
          <span class="sgt-tp-text">
            <span class="sgt-tp-name is-small">${esc(st.name)}</span>
            <span class="sgt-tp-sub">${esc(st.line)}</span>
          </span>
        </span>`
      )
      .join("");
    let fill = "";
    for (let i = standouts.length; i < 3; i += 1)
      fill += `<span class="sgt-tp-standout is-blank"></span>`;
    out += `<div class="sgt-title sgt-tp-also">ALSO STOOD OUT</div><div class="sgt-tp-standouts">${tiles}${fill}</div>`;
  }
  return out;
}

function distinct(list) {
  return list.filter((item, i) => list.indexOf(item) === i);
}
