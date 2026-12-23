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

// Material's filled icons, the ones Android uses.
const paths = {
  channels:
    "M21 6h-7.59l3.29-3.29L16 2l-4 4-4-4-.71.71L10.59 6H3c-1.1 0-2 .89-2 2v12c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.11-.9-2-2-2zm0 14H3V8h18v12zM9 10v8l7-4z",
  overview: "M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z",
  replays:
    "M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z",
  form: "M23 8c0 1.1-.9 2-2 2-.18 0-.35-.02-.51-.07l-3.56 3.55c.05.16.07.34.07.52 0 1.1-.9 2-2 2s-2-.9-2-2c0-.18.02-.36.07-.52l-2.55-2.55c-.16.05-.34.07-.52.07s-.36-.02-.52-.07l-4.55 4.56c.05.16.07.33.07.51 0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2c.18 0 .35.02.51.07l4.56-4.55C8.02 9.36 8 9.18 8 9c0-1.1.9-2 2-2s2 .9 2 2c0 .18-.02.36-.07.52l2.55 2.55c.16-.05.34-.07.52-.07s.36.02.52.07l3.55-3.56C19.02 8.35 19 8.18 19 8c0-1.1.9-2 2-2s2 .9 2 2z",
  table: "M7.5 21H2V9h5.5v12zm7.25-18h-5.5v18h5.5V3zM22 11h-5.5v10H22V11z",
  info: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z",
  leaders:
    "M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z",
  chance:
    "M7.5 11C9.43 11 11 9.43 11 7.5S9.43 4 7.5 4 4 5.57 4 7.5 5.57 11 7.5 11zm0-5C8.33 6 9 6.67 9 7.5S8.33 9 7.5 9 6 8.33 6 7.5 6.67 6 7.5 6zM4 18.58L18.59 4 20 5.41 5.42 20zM16.5 13c-1.93 0-3.5 1.57-3.5 3.5s1.57 3.5 3.5 3.5 3.5-1.57 3.5-3.5-1.57-3.5-3.5-3.5zm0 5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z",
  alerts:
    "M18 11v2h4v-2h-4zm-2 6.61c.96.71 2.21 1.65 3.2 2.39.4-.53.8-1.07 1.2-1.6-.99-.74-2.24-1.68-3.2-2.4-.4.54-.8 1.08-1.2 1.61zM20.4 5.6c-.4-.53-.8-1.07-1.2-1.6-.99.74-2.24 1.68-3.2 2.4.4.53.8 1.07 1.2 1.6.96-.72 2.21-1.65 3.2-2.4zM4 9c-1.1 0-2 .9-2 2v2c0 1.1.9 2 2 2h1v4h2v-4h1l5 3V6L8 9H4zm11.5 3c0-1.33-.58-2.53-1.5-3.35v6.69c.92-.81 1.5-2.01 1.5-3.34z",
  pin: "M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z",
  fixChannel:
    "M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z",
  sort: "M16 17.01V10h-2v7.01h-3L15 21l4-3.99h-3zM9 3L5 6.99h3V14h2V6.99h3L9 3z"
};

export function gameGlyph(key) {
  const path = paths[key];
  return path
    ? `<svg class="sports-game-glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" fill="currentColor"/></svg>`
    : "";
}
