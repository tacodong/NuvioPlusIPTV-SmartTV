// Sports (Nuvio + IPTV): the drawing pieces every Sports page uses (Android
// SportsDesign.kt / SportsUi.kt): times and days, team colours, logos,
// the state badge, team bands, the scoreboard and a channel's guide line.
// Pages added to the hub (see sportsExtensions.js) import them from here.

import { escapeAttribute, escapeHtml } from "../home/homeUtils.js";
import { LiveTvGuide } from "../../../livetv/data/liveTvGuide.js";
import { SPORTS, homeFirst, leagueOf, orderedSides } from "../../../livetv/sports/sportsCatalog.js";
import { dayStart } from "../../../livetv/sports/sportsRepository.js";
import { ensureGameData, gameData } from "../../../livetv/sports/sportsGameData.js";
import { ufcHasRealTime } from "../../../livetv/sports/sportsCurated.js";
import { SportsFollows } from "../../../livetv/sports/sportsFollows.js";
import { followsTeam } from "../../../livetv/sports/sportsFollowsModel.js";
import { matchCardArt, matchCardStyle } from "../../../livetv/sportsCardLook.js";
import {
  hasStandingsFeed,
  loadStandings,
  tableSnapshot
} from "../../../livetv/sports/sportsStandings.js";

export const MINUTE = 60000;
export const HOUR = 60 * MINUTE;

export const USE_12_HOUR = (() => {
  try {
    return /am|pm/i.test(new Date(2020, 0, 1, 13, 0).toLocaleTimeString());
  } catch (_) {
    return false;
  }
})();

export const ICONS = {
  play: "M8 5v14l11-7z",
  pause: "M6 5h4v14H6zm8 0h4v14h-4z",
  next: "m9 18 6-6-6-6-1.4 1.4 4.6 4.6-4.6 4.6z",
  previous: "m15 18 1.4-1.4-4.6-4.6 4.6-4.6L15 6l-6 6z",
  check: "m9 16.2-4.2-4.2L3.4 13.4 9 19l12-12-1.4-1.4z",
  all: "M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z",
  dot: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  starOutline:
    "m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2L7 14.2l-5-4.9 6.9-1L12 2zm0 4.5-1.8 3.7-4.1.6 3 2.9-.7 4.1 3.6-1.9 3.6 1.9-.7-4.1 3-2.9-4.1-.6z",
  star: "m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2L7 14.2l-5-4.9 6.9-1z",
  edit: "m3 17 12-12 4 4L7 21H3zm13-13 2-2 4 4-2 2z",
  bell: "M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zM4 18v-2l2-2V9a6 6 0 0 1 5-6V2h2v1a6 6 0 0 1 5 6v5l2 2v2z",
  event:
    "M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z",
  eye: "M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z",
  eyeOff:
    "M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"
};

export function icon(name) {
  return `<svg class="sports-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function pad2(value) {
  return value < 10 ? `0${value}` : String(value);
}

export function timeParts(ms) {
  const d = new Date(ms);
  const h = d.getHours();
  if (!USE_12_HOUR) return { main: `${pad2(h)}:${pad2(d.getMinutes())}`, ampm: "" };
  return { main: `${h % 12 || 12}:${pad2(d.getMinutes())}`, ampm: h < 12 ? "AM" : "PM" };
}

export function formatTime(ms) {
  const t = timeParts(ms);
  return t.ampm ? `${t.main} ${t.ampm}` : t.main;
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const LONG_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];
export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
];
export const LONG_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];

export function dayTabLabel(offset) {
  if (offset === -1) return "Yesterday";
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  const d = new Date(dayStart(offset) + 12 * HOUR);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}`;
}

export function longDay(offset) {
  const d = new Date(dayStart(offset) + 12 * HOUR);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function fullDate(ms) {
  const d = new Date(ms);
  return `${LONG_WEEKDAYS[d.getDay()]} ${d.getDate()} ${LONG_MONTHS[d.getMonth()]}`;
}

// ---- team colours (Android teamColor + bandColor) ---------------------------

export function rgbOf(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function lin(v) {
  const x = v / 255;
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

export function luminance(rgb) {
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

// The team's colour: its main one, unless that's light and the other darker.
export function teamColor(team) {
  const main = rgbOf(team?.color);
  const alt = rgbOf(team?.altColor);
  if (main && alt && luminance(main) > 0.62 && luminance(alt) < 0.62) return alt;
  return main || alt || [0x3a, 0x41, 0x50];
}

// Mixed toward ink so white text reads on it: light colours more, dark ones barely.
export function bandColor(rgb) {
  const l = luminance(rgb);
  const t = l > 0.5 ? 0.5 : l > 0.25 ? 0.25 : 0.08;
  const ink = [11, 12, 16];
  return rgb.map((v, i) => Math.round(v + (ink[i] - v) * t));
}

export function bandStyle(team) {
  const c = bandColor(teamColor(team)).join(",");
  const g = `rgba(${c},0.92) 0%, rgba(${c},0.28) 70%, rgba(${c},0.05) 100%`;
  return `background:-webkit-linear-gradient(left, ${g});background:linear-gradient(to right, ${g})`;
}

// ---- pictures -----------------------------------------------------------------

// ESPN logos at the size they're shown (Android asks the same image server).
export function logoUrl(url, size) {
  const text = String(url || "");
  const m = /^https?:\/\/a\d?\.espncdn\.com(\/i\/(?:teamlogos|leaguelogos)\/[^?#]+)/i.exec(text);
  return m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${size}&h=${size}` : text;
}

export function teamLogo(team, size, className) {
  const abbr = String(team?.abbr || team?.name || "?").slice(0, 4);
  const c = bandColor(teamColor(team))
    .map((v) => Math.round(v * 0.62))
    .join(",");
  const fallback = `<span class="sports-logo-disc" style="background:rgb(${c})"${team?.logo ? " hidden" : ""}>${escapeHtml(abbr)}</span>`;
  return `<span class="${className}">${team?.logo ? `<img src="${escapeAttribute(logoUrl(team.logo, size * 2))}" alt="" onerror="this.nextElementSibling.hidden=false;this.style.display='none'">` : ""}${fallback}</span>`;
}

// White marks for leagues that often have no event (so no logo) in the feed, as on Android
// (SportsMatchMarks.kt).
const LEAGUE_MARKS = {
  "mma/ufc": "https://a.espncdn.com/i/teamlogos/leagues/500/ufc.png",
  "mma/pfl": "https://a.espncdn.com/i/teamlogos/leagues/500/pfl.png"
};

export function leagueMark(ev, className) {
  const league = leagueOf(ev.leagueId);
  if (ev.leagueLogo) {
    return `<span class="${className}"><img src="${escapeAttribute(logoUrl(ev.leagueLogo, 80))}" alt="" onerror="this.style.visibility='hidden'"></span>`;
  }
  if (LEAGUE_MARKS[ev.leagueId]) {
    return `<span class="${className} is-white-mark"><img src="${LEAGUE_MARKS[ev.leagueId]}" alt="" onerror="this.style.visibility='hidden'"></span>`;
  }
  const color = escapeAttribute(league?.color || "#2a2f3a");
  return `<span class="${className}"><span class="sports-league-text" style="background:${color}">${escapeHtml(league?.short || "")}</span></span>`;
}

export function channelLogo(channel) {
  if (channel?.logo) {
    return `<img src="${escapeAttribute(channel.logo)}" alt="" onerror="this.style.visibility='hidden'">`;
  }
  const words = String(channel?.name || "")
    .replace(/^[A-Z]{2,3}\s*[:|-]\s*/, "")
    .split(/\s+/)
    // A word that starts with an emoji or a sign has no first letter to show.
    .filter((w) => /^[0-9A-Za-z\u00c0-\u02af\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]/.test(w));
  return `<span class="sports-logo-initials">${escapeHtml(
    words
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase()
  )}</span>`;
}

export function sportIcon(sport) {
  return SPORTS[sport]?.icon || "🏅";
}

export function showsScore(ev, hideScores) {
  return (
    !hideScores &&
    (ev.state === "LIVE" || ev.state === "POST") &&
    Boolean(ev.away?.score) &&
    Boolean(ev.home?.score)
  );
}

// The badge for a game's state: LIVE, FINAL, postponed or its start time.
export function stateBadge(ev) {
  if (ev.state === "LIVE") return `<span class="sports-badge is-live">${icon("dot")}LIVE</span>`;
  if (ev.state === "POST") return `<span class="sports-badge is-final">FINAL</span>`;
  if (ev.state === "OFF")
    return `<span class="sports-badge is-off">${escapeHtml((ev.status || "Postponed").toUpperCase())}</span>`;
  return `<span class="sports-badge">${escapeHtml(ev.hasTime ? formatTime(ev.startMs) : "ALL DAY")}</span>`;
}

export function untilLabel(ms, now) {
  const mins = Math.round((ms - now) / MINUTE);
  if (mins <= 0) return "";
  if (mins < 60) return `In ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `In ${h}h ${m}m` : `In ${h}h`;
}

export function statusColumn(ev, hideScores, now) {
  let clock = "";
  if (ev.state === "LIVE") clock = hideScores ? "" : ev.status || "";
  else if (ev.state === "POST")
    clock = ev.status && ev.status !== "Final" && ev.status !== "FT" ? ev.status : "";
  else if (ev.state === "PRE")
    clock =
      (ev.hasTime && ev.startMs - now < 6 * HOUR ? untilLabel(ev.startMs, now) : "") ||
      ev.note ||
      "";
  const situation = ev.state === "LIVE" && !hideScores && ev.situation ? ev.situation : "";
  const progress =
    ev.state === "LIVE" && ev.progress != null
      ? `<span class="sports-progress"><span style="width:${Math.round(ev.progress * 100)}%"></span></span>`
      : "";
  return `
    <span class="sports-status-col">
      ${stateBadge(ev)}
      ${clock ? `<span class="sports-status-clock">${escapeHtml(clock)}</span>` : ""}
      ${situation ? `<span class="sports-status-situation">${escapeHtml(situation)}</span>` : ""}
      ${progress}
    </span>`;
}

export function teamBand(ev, side, showScore, dim, big) {
  const rank = side.collegeRank ? `<span class="sports-rank">${side.collegeRank}</span>` : "";
  const extra = big
    ? [side.record, side.home ? "Home" : "Away"].filter(Boolean).join(" · ")
    : side.record || "";
  return `
    <span class="sports-band${dim ? " is-dim" : ""}" style="${bandStyle(side.team)}">
      ${teamLogo(side.team, big ? 88 : 60, "sports-band-logo")}
      <span class="sports-band-text">
        <span class="sports-band-name">${rank}${escapeHtml(side.team.name)}</span>
        ${extra ? `<span class="sports-band-extra">${escapeHtml(extra)}</span>` : ""}
      </span>
      ${showScore ? `<span class="sports-band-score">${escapeHtml(side.score)}</span>` : ""}
    </span>`;
}

export function eventBand(ev, big) {
  const league = leagueOf(ev.leagueId);
  const c = league?.color ? rgbOf(league.color) : null;
  const style = c ? bandStyle({ color: league.color }) : "";
  const sub = ev.subtitle || ev.note || "";
  return `
    <span class="sports-band sports-band-event${big ? " is-big" : ""}"${style ? ` style="${style}"` : ""}>
      <span class="sports-band-emoji">${sportIcon(league?.sport)}</span>
      <span class="sports-band-text">
        <span class="sports-band-name">${escapeHtml(ev.title)}</span>
        ${sub ? `<span class="sports-band-extra">${escapeHtml(sub)}</span>` : ""}
      </span>
    </span>`;
}

export function bands(ev, hideScores, big) {
  const sides = orderedSides(ev);
  if (sides.length !== 2) return eventBand(ev, big);
  const score = showsScore(ev, hideScores);
  const lead = score ? Math.max(Number(sides[0].score) || 0, Number(sides[1].score) || 0) : 0;
  const tied = score && sides[0].score === sides[1].score;
  return sides
    .map((side) =>
      teamBand(ev, side, score, score && !tied && (Number(side.score) || 0) < lead, big)
    )
    .join("");
}

export function scoreboard(ev, hideScores, now, big) {
  return `
    <div class="sports-scoreboard${big ? " is-big" : ""}${orderedSides(ev).length === 2 ? "" : " is-event"}">
      <span class="sports-scoreboard-bands">${bands(ev, hideScores, true)}</span>
      ${statusColumn(ev, hideScores, now)}
    </div>`;
}

// What a channel's guide says about the game (Android guideLine).
export function guideLine(ev, match, now) {
  if (ev.state === "POST") return null;
  const p = match.program;
  const list = LiveTvGuide.programmesFor(match.channel);
  const current = Array.isArray(list)
    ? list.find((item) => item.start <= now && item.end > now) || null
    : null;
  if (p && p.start <= now && p.end > now) return { kind: "now", text: p.title };
  if (p) {
    const later = `Shows it at ${formatTime(p.start)}`;
    return { kind: "later", text: current ? `${later} · On now: ${current.title}` : later };
  }
  if (current) return { kind: "other", text: `Something else on now · ${current.title}` };
  if (Array.isArray(list)) return { kind: "none", text: "Not in this channel's guide" };
  return { kind: "none", text: "No guide info" };
}

// MuiCardStyles: cache the palette, not artwork/DOM, across score updates.
const matchBackgrounds = new Map();
function matchBackground(ev, choice) {
  const sides = orderedSides(ev);
  const base = rgbOf(leagueOf(ev.leagueId)?.color) || [57, 64, 78];
  const a = sides.length === 2 ? teamColor(sides[0].team) : base;
  const b = sides.length === 2 ? teamColor(sides[1].team) : base.map((v) => Math.round(v * 0.65));
  const key = [matchCardStyle(choice), a.join(","), b.join(",")].join(":");
  if (matchBackgrounds.has(key)) return matchBackgrounds.get(key);
  const art = matchCardArt(a, b, choice);
  const solid = (c) => `rgb(${c.join(",")})`;
  let result;
  if (art.halves) {
    const half = (colors, angle) =>
      `linear-gradient(${angle}deg,${solid(colors[0])},${solid(colors[1])} 52%,${solid(colors[2])})`;
    result = {
      style: "",
      split: `<span class="sports-art-split" style="background:${half(art.halves[0], 210)}"></span><span class="sports-art-split is-right" style="background:${half(art.halves[1], 150)}"></span>`
    };
  } else {
    const [x, y] = art.bloomSize;
    const bloom = (c, cx, cy) =>
      `radial-gradient(ellipse ${x}% ${y}% at ${cx}% ${cy}%,${[0, 0.2, 0.4, 0.6, 0.8, 1].map((s) => `rgba(${c.join(",")},${Math.round(0.348 * Math.pow(1 - s * s, 2) * 1000) / 1000}) ${s * 100}%`).join(",")})`;
    const bridge = art.stops.map((color, i) => `${solid(color)} ${(i * 100) / 14}%`).join(",");
    result = {
      style: `background:${solid(art.stops[7])};background:${bloom(art.blooms[0], 17.66, 47.82)},${bloom(art.blooms[1], 82.34, 60.18)},linear-gradient(108deg,${bridge})`,
      split: ""
    };
  }
  if (matchBackgrounds.size >= 256) matchBackgrounds.delete(matchBackgrounds.keys().next().value);
  matchBackgrounds.set(key, result);
  return result;
}

export function shortSportsChannel(name) {
  if (!name) return "";
  return (
    name
      .split(" | ")[0]
      .trim()
      .replace(/^[A-Z]{2,3}\s*\((.+)\)\s*$/, "$1")
      .replace(/^(?:[A-Z]{2,3}|VIP)\s*[:|]\s*/, "")
      .replace(/\s+(?:SD|HD|FHD|UHD|4K|HEVC|H265|50FPS|60FPS)$/i, "")
      .trim() || name.trim()
  );
}

export function matchCard({
  ev,
  now = Date.now(),
  hide,
  channel,
  more,
  choice,
  reminded,
  playing,
  zone,
  pos,
  extra = "",
  focused = false
}) {
  const art = matchBackground(ev, choice);
  const sides = orderedSides(ev);
  const start = leagueOf(ev.leagueId)?.sport === "FIGHTING" ? ufcHasRealTime(ev) : ev.hasTime;
  const status = matchBadge(ev, sides, { playing, hide, start });
  const d = new Date(ev.startMs);
  const date =
    dayStart(0, ev.startMs) !== dayStart(0, now)
      ? `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
      : "";
  const caption =
    sides.length === 2
      ? `${sides[0].team.name} ${homeFirst(leagueOf(ev.leagueId)?.sport) ? "vs" : "at"} ${sides[1].team.name}`
      : ev.title;
  return `<button type="button" class="sports-match-card ${extra} focusable${focused ? " focused" : ""}" data-zone="${zone}" data-pos="${escapeAttribute(pos)}" data-match-id="${escapeAttribute(ev.id)}" aria-label="${escapeAttribute(caption)}">
    <span class="sports-match-art" style="${art.style}">${art.split}
      ${ev.poster ? `<img class="sports-match-poster" src="${escapeAttribute(ev.poster)}" alt="" onload="this.className += ' is-ready'" onerror="this.parentNode.removeChild(this)"><span class="sports-match-shade"></span>` : ""}
      ${leagueMark(ev, "sports-match-league")}
      <span class="sports-match-drawn">${sides.length === 2 && leagueOf(ev.leagueId)?.sport !== "TENNIS" ? sides.map((side, i) => teamLogo(side.team, 97, `sports-match-crest is-${i}`)).join("") : `<span class="sports-match-title">${escapeHtml(ev.title)}${ev.subtitle ? `<span>${escapeHtml(ev.subtitle)}</span>` : ""}</span>`}</span>
      <span class="sports-match-status${playing ? " is-playing" : ev.state === "LIVE" ? " is-live" : ""}"${status ? "" : " hidden"}>${escapeHtml(status)}</span>
      ${reminded ? `<span class="sports-match-reminder">${icon("bell")}</span>` : ""}
    </span>
    <span class="sports-match-caption mui-strong">${escapeHtml(caption)}</span>
    <span class="sports-match-meta">${date ? `<span class="sports-match-date">${escapeHtml(date)}</span>` : ""}${channel ? `<span class="sports-match-channel">${escapeHtml(shortSportsChannel(channel))}</span>` : ""}${more > 0 ? `<span class="sports-match-more">+${escapeHtml(more)}</span>` : ""}</span>
  </button>`;
}

export function matchBadge(ev, sides, { playing, hide, start }) {
  if (playing) return "PLAYING";
  if (ev.state === "LIVE") return "LIVE";
  if (
    ev.state === "POST" &&
    !hide &&
    sides.length === 2 &&
    sides.every((s) => s.score != null && s.score !== "")
  )
    return `${sides[0].score} – ${sides[1].score}`;
  return start ? formatTime(ev.startMs) : "";
}

// Only these strings depend on the ticking score. Keep the focused button and artwork alive.
export function patchMatchCard(node, html) {
  const next = document.createElement("div");
  next.innerHTML = html;
  for (const selector of [".sports-match-status", ".sports-match-meta"]) {
    const old = node.querySelector(selector),
      value = next.querySelector(selector);
    if (old && value) {
      if (old.hidden !== value.hidden) old.hidden = value.hidden;
      if (old.className !== value.className) old.className = value.className;
      if (old.innerHTML !== value.innerHTML) old.innerHTML = value.innerHTML;
    }
  }
}

// MuiMySports.SpotlightTable, also used underneath the hub's score band.
export function spotlightTable(host, ev) {
  const league = leagueOf(ev.leagueId);
  if (!league || host.settings().hideScores || !hasStandingsFeed(league)) return "";
  const entry = tableSnapshot(league);
  if (!entry.until && !spotlightRequests.has(league.id)) {
    spotlightRequests.add(league.id);
    void loadStandings(league).then(({ table }) => {
      spotlightRequests.delete(league.id);
      if (table && !host.isLeaving()) host.refreshPanel();
    });
  }
  const table = entry.table;
  if (!table?.groups.length) return "";
  const teams = orderedSides(ev).map((side) => side.team);
  const isGame = (row) =>
    teams.some(
      (t) =>
        String(t.id) === String(row.id) ||
        [row.name, row.shortName].some(
          (name) => name && name.toLowerCase() === String(t.name).toLowerCase()
        )
    );
  const group = table.groups.find((g) => g.rows.some(isGame)) || table.groups[0];
  const at = group.rows.findIndex(isGame);
  const start = clamp(at - 1, 0, Math.max(0, group.rows.length - 5));
  const keys = (table.columns || []).map((col) => col.key);
  const key = ["streak", "points", ...keys.slice().reverse()].find((k) =>
    group.rows.some((row) => row.values?.[k] != null && row.values[k] !== "")
  );
  const follows = SportsFollows.get();
  return `<section class="sports-spot-table mui-card"><div class="sports-spot-table-title mui-strong">${escapeHtml(table.groups.length > 1 ? group.name : league.name)} table</div>${group.rows
    .slice(start, start + 5)
    .map((row) => {
      const marked = isGame(row) || followsTeam(follows, ev.leagueId, row.id);
      return `<div class="sports-spot-table-row${marked ? " is-game" : ""}"><span>${escapeHtml(row.pos)}</span><span class="mui-ellipsis${marked ? " mui-strong" : ""}">${escapeHtml(row.shortName || row.name)}</span><span class="mui-strong">${escapeHtml(row.values?.[key] ?? "")}</span></div>`;
    })
    .join("")}</section>`;
}
const spotlightRequests = new Set();

// Modern panel band (104 dp) and game-sheet header (130 dp).
export function modernScoreBand(ev, hide, now, sheet = false) {
  const sides = orderedSides(ev);
  const two = sides.length === 2 && leagueOf(ev.leagueId)?.sport !== "TENNIS";
  const colors = two
    ? sides.map(({ team }) => bandColor(teamColor(team)).join(","))
    : [bandColor(teamColor({ color: leagueOf(ev.leagueId)?.color })).join(","), "36,36,36"];
  const status =
    ev.state === "LIVE"
      ? ["LIVE", !hide && ev.status].filter(Boolean).join(" · ")
      : ev.state === "POST"
        ? hide
          ? "Over"
          : "Final"
        : ev.hasTime
          ? sheet
            ? `${fullDate(ev.startMs)} · ${formatTime(ev.startMs)}`
            : ev.startMs - now < 24 * HOUR
              ? untilLabel(ev.startMs, now)
              : fullDate(ev.startMs)
          : ev.note || "";
  const main = !two
    ? ev.title
    : showsScore(ev, hide) && sides.every((s) => s.score != null && s.score !== "")
      ? `${sides[0].score} – ${sides[1].score}`
      : !sheet && ev.state === "PRE" && ev.hasTime
        ? formatTime(ev.startMs)
        : "vs";
  const crest = (side) =>
    `<span class="sports-modern-score-team" title="${escapeAttribute(side.team.name)}">${teamLogo(side.team, sheet ? 128 : 90, "sports-modern-score-logo")}${sheet ? `<span>${escapeHtml(side.team.abbr || side.team.name)}</span>` : ""}</span>`;
  return `<div class="sports-modern-score${sheet ? " is-sheet" : ""}" style="background:linear-gradient(105deg,rgb(${colors[0]}),#242424 49%,rgb(${colors[1]}))">${two ? crest(sides[0]) : ""}<div class="sports-modern-score-center"><span class="sports-modern-score-state${ev.state === "LIVE" ? " mui-tag is-live" : ""}">${escapeHtml(status)}</span><span class="sports-modern-score-value${two ? "" : " is-event"}">${escapeHtml(main || "")}</span><span class="sports-modern-score-league mui-strong">${escapeHtml(leagueOf(ev.leagueId)?.name || "")}</span></div>${two ? crest(sides[1]) : ""}</div>`;
}

export function latestScoring(host, ev) {
  if (host.settings().hideScores || ev.state !== "LIVE") return "";
  ensureGameData(ev, () => {
    if (!host.isLeaving()) host.refreshPanel();
  });
  const plays = gameData(ev)?.plays;
  const last = plays?.[plays.length - 1];
  return last ? [last.teamAbbr, last.text, last.clock].filter(Boolean).join(" · ") : "";
}
