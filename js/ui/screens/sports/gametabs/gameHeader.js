import { escapeHtml, escapeAttribute } from "../../home/homeUtils.js";
import { homeFirst, leagueOf, orderedSides } from "../../../../livetv/sports/sportsCatalog.js";
import { tableSnapshot } from "../../../../livetv/sports/sportsStandings.js";
import { gameData, preGameTeams } from "../../../../livetv/sports/sportsGameData.js";
import {
  formatTime,
  fullDate,
  leagueMark,
  showsScore,
  teamColor,
  teamLogo
} from "../sportsParts.js";

const HOUR = 3600000;
const esc = escapeHtml;

export function ordinal(n) {
  const tail = n % 100;
  return `${n}${tail >= 11 && tail <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"}`;
}

function countdown(ms, now) {
  const minutes = Math.max(0, Math.floor((ms - now) / 60000));
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `in ${days} ${days === 1 ? "day" : "days"} ${hours % 24} h`;
  }
  return hours ? `in ${hours} h ${minutes % 60} m` : `in ${minutes} m`;
}

function stat(label, value) {
  return value == null
    ? ""
    : `<span class="sports-pregame-stat"><small>${label}</small>${esc(value)}</span>`;
}

function preTeam(side, data, end) {
  const { place, win, form } = data || {};
  const forms = form
    ? Array.from(
        form,
        (r) => `<i class="is-${r === "W" ? "win" : r === "L" ? "loss" : "draw"}"></i>`
      ).join("")
    : "";
  const stats = `<div class="sports-pregame-stats"><div class="sports-pregame-facts">${stat("TABLE", place == null ? null : ordinal(place))}${stat("WIN", win == null ? null : `${Math.round(win)}%`)}</div>${forms ? `<small>FORM</small><div class="sports-pregame-form" aria-label="${escapeAttribute(form)}">${forms}</div>` : ""}</div>`;
  const logo = teamLogo(side.team, 109, "sports-game-crest");
  return `<div class="sports-pregame-side${end ? " is-end" : ""}">${end ? stats + logo : logo + stats}</div>`;
}

function paint(colors) {
  return `background:linear-gradient(113deg, rgba(${colors[0]},.76), rgba(10,12,18,.56) 50%, rgba(${colors[1]},.78)),linear-gradient(20deg,rgba(${colors[0]},.6),rgba(${colors[1]},.45))`;
}

export function gameHeading(ev, hide, now, compact) {
  const sides = orderedSides(ev);
  const league = leagueOf(ev.leagueId);
  const { extras } = gameData(ev) || {};
  const two = sides.length === 2 && league?.sport !== "TENNIS";
  const pre = preGameTeams(ev, extras);
  if (!hide && two && league) {
    const table = tableSnapshot(league).table;
    for (const { team } of sides) {
      let row;
      for (const group of table?.groups || []) {
        row = group.rows.find((r) => r.id === team.id || r.shortName === team.name);
        if (row) break;
      }
      if (row && pre[team.id]) {
        if (pre[team.id].place == null) pre[team.id].place = row.pos || null;
        if (!pre[team.id].form && Array.isArray(row.form))
          pre[team.id].form = row.form.slice(-5).join("");
      }
    }
  }
  const colors = two
    ? sides.map(({ team }) => teamColor(team).join(","))
    : [teamColor({ color: league?.color }).join(","), "27,29,38"];
  const name = league?.short || league?.name || "";
  const art = ev.art || ev.image || ev.thumb;
  const matchup = two
    ? `${sides[0].team.name} ${homeFirst(league?.sport) ? "vs" : "at"} ${sides[1].team.name}`
    : ev.title;
  const places =
    !hide && two && sides.every(({ team }) => pre[team.id]?.place != null)
      ? `${ordinal(pre[sides[0].team.id].place)} · ${ordinal(pre[sides[1].team.id].place)} in the table`
      : "";
  const record =
    two && sides.every((side) => side.record) && !hide
      ? sides.map((side) => side.record).join(" · ")
      : "";
  const detail = two
    ? [extras?.venue || ev.venue, places || record].filter(Boolean).join(" · ")
    : [name, ev.subtitle].filter(Boolean).join(" · ");
  const start = ev.hasTime ? formatTime(ev.startMs) : ev.note || "All day";
  const rich =
    two &&
    ev.state === "PRE" &&
    !hide &&
    !compact &&
    (sides.some(({ team }) => Object.values(pre[team.id] || {}).some((value) => value != null)) ||
      extras?.meetings?.length);
  let inside;
  if (rich) {
    const meet = extras?.meetings?.[0];
    const last = meet
      ? sides.reduce(
          (text, { team }) => (team.abbr ? text.split(team.name).join(team.abbr) : text),
          meet.text || ""
        )
      : "";
    inside = `${preTeam(sides[0], pre[sides[0].team.id], false)}<div class="sports-game-center"><div class="sports-pregame-time${ev.hasTime ? "" : " is-no-time"}">${esc(start)}</div>${ev.hasTime ? `<div class="sports-pregame-count">${esc(countdown(ev.startMs, now))}</div>` : ""}<span class="sports-game-league">${esc(name)}</span>${last ? `<div class="sports-pregame-last mui-ellipsis">Last met ${esc(last)}</div>` : ""}</div>${preTeam(sides[1], pre[sides[1].team.id], true)}`;
  } else {
    const status =
      ev.state === "LIVE"
        ? ["LIVE", !hide && ev.status !== "LIVE" && ev.status].filter(Boolean).join(" · ")
        : ev.state === "POST"
          ? (hide ? "FINAL" : ev.status || "FINAL").toUpperCase()
          : ev.state === "PRE"
            ? ev.hasTime && Math.abs(ev.startMs - now) >= 24 * HOUR
              ? `${fullDate(ev.startMs)} · ${start}`
              : start
            : (ev.status || "Postponed").toUpperCase();
    const score = two && showsScore(ev, hide);
    const crest = ({ team }) => teamLogo(team, compact ? 97 : 121, "sports-game-crest");
    inside = `${!two && art ? `<img class="sports-game-event-art" src="${escapeAttribute(art)}" alt="">` : ""}${two ? crest(sides[0]) : ""}<div class="sports-game-center"><span class="sports-game-state${ev.state === "LIVE" ? " is-live" : ev.state === "PRE" ? "" : " mui-strong"}">${esc(status)}</span><div class="sports-game-result mui-ellipsis${score ? " is-score" : ""}">${esc(two ? (score ? `${sides[0].score} – ${sides[1].score}` : "vs") : ev.title)}</div><span class="sports-game-league">${ev.leagueLogo ? leagueMark(ev, "sports-game-league-mark") : ""}${esc(name)}</span></div>${two ? crest(sides[1]) : ""}`;
  }
  return {
    matchup,
    detail,
    score: `<div class="sports-game-banner${rich ? " is-pregame" : ""}${compact ? " is-compact" : ""}" style="${paint(colors)}">${inside}</div>`
  };
}

const paths = {
  channels: "M7 3l5 4 5-4m-9 9 5 3-5 3zM3 8h18v13H3z",
  replays: "M3 12a9 9 0 1 1 3 7m-3-7V5m0 7h7m1-4 6 4-6 4z",
  form: "m2 18 6-7 5 4 8-9m-4 0h4v4",
  table: "M4 20v-7m5 7V9m5 11V4m5 16V11",
  info: "M12 11v6m0-10v1m9 4a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  leaders: "M7 3h10v7a5 5 0 0 1-10 0zm0 2H3v3a4 4 0 0 0 4 4m10-7h4v3a4 4 0 0 1-4 4m-5 3v6m-4 0h8",
  chance: "m5 19 14-14M8 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm12 14a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  alerts: "M4 9h4l8-5v16l-8-5H4zm4 6 2 5m9-12 2-2m-2 6h3m-3 4 2 2",
  pin: "M7 3h10m-8 0v8l-3 4h12l-3-4V3m-3 12v6",
  fixChannel: "M14 6l4 4 3-3a6 6 0 0 1-7 7l-7 7-4-4 7-7a6 6 0 0 1 7-7z",
  sort: "M8 3v18m-3-15 3-3 3 3m5 15V3m-3 15 3 3 3-3"
};

export function gameGlyph(key) {
  const path = paths[key];
  return path
    ? `<svg class="sports-game-glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    : "";
}
