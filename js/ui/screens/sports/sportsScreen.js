// Sports (Nuvio + IPTV): the Sports hub, laid out as the Android app's
// (SportsScreen.kt, SportsDesign.kt; measurements in
// task-data/.../android-sports-ui.md). Two pages:
//  - All Events: the top bar, the day tabs, the sport chips (and a sport's
//    leagues), "Showing N leagues / Edit League List", then the day's games
//    (LIVE NOW / FINISHED cards with team colours, COMING UP rows). Beside
//    them, Android's panel for when the video window isn't in use: the
//    highlighted game's scoreboard and the channels it's on.
//  - The game page (OK on a game): the day's games strip, the scoreboard,
//    the overview, and YOUR CHANNELS.
//
// Keys, as on Android: OK on a game opens its page, holding OK watches it.
// Back: the page -> the All Events button -> the side menu; the game page ->
// the game's row.

import { Router } from "../../navigation/routerState.js";
import { ScreenUtils } from "../../navigation/screen.js";
import { LayoutPreferences } from "../../../data/local/layoutPreferences.js";
import { focusWithoutScroll } from "../../navigation/focusWithoutScroll.js";
import { requestAppExit } from "../../navigation/appExit.js";
import { allowDpadRepeat, resetDpadRepeat } from "../../navigation/dpadRepeatThrottle.js";
import {
  activateLegacySidebarAction,
  bindRootSidebarEvents,
  getRootSidebarNodes,
  getRootSidebarSelectedNode,
  getSidebarProfileState,
  isRootSidebarNode,
  isSelectedSidebarAction,
  renderRootSidebar,
  setLegacySidebarExpanded,
  setModernSidebarExpanded,
  setModernSidebarPillIconOnly
} from "../../components/sidebarNavigation.js";
import { escapeAttribute, escapeHtml } from "../home/homeUtils.js";
import { LiveTvGuide } from "../../../livetv/data/liveTvGuide.js";
import { groupCopies } from "../../../livetv/sports/sportsMatcher.js";
import { LEAGUES } from "../../../livetv/sports/sportsLeagues.js";
import {
  SPORTS,
  homeFirst,
  isShown,
  leagueOf,
  orderedSides,
  regionOf
} from "../../../livetv/sports/sportsCatalog.js";
import {
  buildSportsPage,
  finishedLabel,
  upcomingLabel
} from "../../../livetv/sports/sportsPage.js";
import {
  DAYS_AHEAD,
  DAYS_BACK,
  SportsRepository,
  dayStart
} from "../../../livetv/sports/sportsRepository.js";

const ROUTE = "sports";
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const CLOCK_MS = 30000;
const LIVE_REFRESH_MS = 60000;
const RENDER_DELAY_MS = 180;
const GUIDE_CHECK_DELAY_MS = 450;
// Android: OK held for the long-press time watches the game.
const HOLD_MS = 500;
const MAX_CHANNEL_CARDS = 12;
const MAX_STRIP = 30;
// The focused row's centre sits this far down the list (measured on Android).
const LIST_FOCUS_Y = 312;
// Every league, a sport at a time (the Edit League List order).
const SPORT_KEYS = Object.keys(SPORTS);
const LEAGUES_BY_SPORT = LEAGUES.map((league, index) => ({ league, index }))
  .sort(
    (a, b) =>
      SPORT_KEYS.indexOf(a.league.sport) - SPORT_KEYS.indexOf(b.league.sport) || a.index - b.index
  )
  .map((entry) => entry.league);
const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };

// Where you were, kept across a trip to the player.
const memory = {
  view: "",
  day: 0,
  sport: null,
  league: null,
  eventId: "",
  gameZone: "",
  channelIndex: 0
};

const USE_12_HOUR = (() => {
  try {
    return /am|pm/i.test(new Date(2020, 0, 1, 13, 0).toLocaleTimeString());
  } catch (_) {
    return false;
  }
})();

const ICONS = {
  event:
    "M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z",
  eye: "M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z",
  eyeOff:
    "M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"
};

function icon(name) {
  return `<svg class="sports-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function pad2(value) {
  return value < 10 ? `0${value}` : String(value);
}

function timeParts(ms) {
  const d = new Date(ms);
  const h = d.getHours();
  if (!USE_12_HOUR) return { main: `${pad2(h)}:${pad2(d.getMinutes())}`, ampm: "" };
  return { main: `${h % 12 || 12}:${pad2(d.getMinutes())}`, ampm: h < 12 ? "AM" : "PM" };
}

function formatTime(ms) {
  const t = timeParts(ms);
  return t.ampm ? `${t.main} ${t.ampm}` : t.main;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = [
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

function dayTabLabel(offset) {
  if (offset === -1) return "Yesterday";
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  const d = new Date(dayStart(offset) + 12 * HOUR);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}`;
}

function longDay(offset) {
  const d = new Date(dayStart(offset) + 12 * HOUR);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function fullDate(ms) {
  const d = new Date(ms);
  return `${LONG_WEEKDAYS[d.getDay()]} ${d.getDate()} ${LONG_MONTHS[d.getMonth()]}`;
}

// ---- team colours (Android teamColor + bandColor) ---------------------------

function rgbOf(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lin(v) {
  const x = v / 255;
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function luminance(rgb) {
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

// The team's colour: its main one, unless that's light and the other darker.
function teamColor(team) {
  const main = rgbOf(team?.color);
  const alt = rgbOf(team?.altColor);
  if (main && alt && luminance(main) > 0.62 && luminance(alt) < 0.62) return alt;
  return main || alt || [0x3a, 0x41, 0x50];
}

// Mixed toward ink so white text reads on it: light colours more, dark ones barely.
function bandColor(rgb) {
  const l = luminance(rgb);
  const t = l > 0.5 ? 0.5 : l > 0.25 ? 0.25 : 0.08;
  const ink = [11, 12, 16];
  return rgb.map((v, i) => Math.round(v + (ink[i] - v) * t));
}

function bandStyle(team) {
  const c = bandColor(teamColor(team)).join(",");
  const g = `rgba(${c},0.92) 0%, rgba(${c},0.28) 70%, rgba(${c},0.05) 100%`;
  return `background:-webkit-linear-gradient(left, ${g});background:linear-gradient(to right, ${g})`;
}

// ---- pictures -----------------------------------------------------------------

// ESPN logos at the size they're shown (Android asks the same image server).
function logoUrl(url, size) {
  const text = String(url || "");
  const m = /^https?:\/\/a\d?\.espncdn\.com(\/i\/(?:teamlogos|leaguelogos)\/[^?#]+)/i.exec(text);
  return m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${size}&h=${size}` : text;
}

function teamLogo(team, size, className) {
  if (team?.logo) {
    return `<span class="${className}"><img src="${escapeAttribute(logoUrl(team.logo, size * 2))}" alt="" onerror="this.style.visibility='hidden'"></span>`;
  }
  const abbr = String(team?.abbr || team?.name || "?").slice(0, 4);
  const c = teamColor(team).join(",");
  return `<span class="${className}"><span class="sports-logo-disc" style="background:rgb(${c})">${escapeHtml(abbr)}</span></span>`;
}

function leagueMark(ev, className) {
  const league = leagueOf(ev.leagueId);
  if (ev.leagueLogo) {
    return `<span class="${className}"><img src="${escapeAttribute(logoUrl(ev.leagueLogo, 80))}" alt="" onerror="this.style.visibility='hidden'"></span>`;
  }
  const color = escapeAttribute(league?.color || "#2a2f3a");
  return `<span class="${className}"><span class="sports-league-text" style="background:${color}">${escapeHtml(league?.short || "")}</span></span>`;
}

function channelLogo(channel) {
  if (channel?.logo) {
    return `<img src="${escapeAttribute(channel.logo)}" alt="" onerror="this.style.visibility='hidden'">`;
  }
  const words = String(channel?.name || "")
    .replace(/^[A-Z]{2,3}\s*[:|-]\s*/, "")
    .split(/\s+/)
    .filter(Boolean);
  return `<span class="sports-logo-initials">${escapeHtml(
    words
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase()
  )}</span>`;
}

function sportIcon(sport) {
  return SPORTS[sport]?.icon || "🏅";
}

function showsScore(ev, hideScores) {
  return (
    !hideScores &&
    (ev.state === "LIVE" || ev.state === "POST") &&
    Boolean(ev.away?.score) &&
    Boolean(ev.home?.score)
  );
}

// The badge for a game's state: LIVE, FINAL, postponed or its start time.
function stateBadge(ev) {
  if (ev.state === "LIVE") return `<span class="sports-badge is-live">● LIVE</span>`;
  if (ev.state === "POST") return `<span class="sports-badge is-final">FINAL</span>`;
  if (ev.state === "OFF")
    return `<span class="sports-badge is-off">${escapeHtml((ev.status || "Postponed").toUpperCase())}</span>`;
  return `<span class="sports-badge">${escapeHtml(ev.hasTime ? formatTime(ev.startMs) : "ALL DAY")}</span>`;
}

function untilLabel(ms, now) {
  const mins = Math.round((ms - now) / MINUTE);
  if (mins <= 0) return "";
  if (mins < 60) return `In ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `In ${h}h ${m}m` : `In ${h}h`;
}

function statusColumn(ev, hideScores, now) {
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

function teamBand(ev, side, showScore, dim, big) {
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

function eventBand(ev, big) {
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

function bands(ev, hideScores, big) {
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

function scoreboard(ev, hideScores, now, big) {
  return `
    <div class="sports-scoreboard${big ? " is-big" : ""}${orderedSides(ev).length === 2 ? "" : " is-event"}">
      <span class="sports-scoreboard-bands">${bands(ev, hideScores, true)}</span>
      ${statusColumn(ev, hideScores, now)}
    </div>`;
}

// What a channel's guide says about the game (Android guideLine).
function guideLine(ev, match, now) {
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

export const SportsScreen = {
  container: null,

  async mount(_params = {}, _context = {}) {
    this.container = document.getElementById("sports");
    ScreenUtils.show(this.container);
    this.destroyed = false;
    this.layoutPrefs = LayoutPreferences.get();
    this.sidebarExpanded = false;
    this.pillIconOnly = false;
    this.settings = SportsRepository.settings();
    const back = Boolean(memory.view && memory.eventId);
    this.day = back ? memory.day : 0;
    this.sport = back ? memory.sport : null;
    this.league = back ? memory.league : null;
    this.focusedId = back ? memory.eventId : "";
    this.view = back ? memory.view : "hub";
    this.gameId = this.view === "game" ? memory.eventId : "";
    this.zone = this.view === "game" ? memory.gameZone || "channels" : "list";
    this.channelIndex = back ? memory.channelIndex : 0;
    this.topIndex = 0;
    this.dayIndex = this.day + DAYS_BACK;
    this.sportIndex = 0;
    this.leagueIndex = 0;
    this.listIndex = 1;
    this.listTop = 0;
    this.stripIndex = 0;
    this.watchIndex = 0;
    this.dialogIndex = 0;
    this.dialogTop = 0;
    this.firstFocusDone = back;
    // Until you move, the highlight stays on the first game while more
    // leagues arrive (Android focuses the first row once the day is in).
    this.pinFirst = !back;
    this.playlistState = "";
    this.sidebarProfile = null;
    memory.view = "";
    getSidebarProfileState({ cacheOnly: true })
      .then((profile) => {
        if (profile && !this.destroyed && Router.getCurrent() === ROUTE)
          this.sidebarProfile = profile;
      })
      .catch(() => {});
    if (!this.clickBound) {
      this.clickBound = (event) => this.handleClick(event);
      this.container.addEventListener("click", this.clickBound);
    }
    this.repoUnsubscribe = SportsRepository.subscribe(() => this.scheduleRender());
    this.guideUnsubscribe = LiveTvGuide.subscribe(() => this.scheduleRender());
    this.clockTimer = setInterval(() => this.scheduleRender(), CLOCK_MS);
    this.liveTimer = setInterval(() => void SportsRepository.refreshLive(), LIVE_REFRESH_MS);
    this.render();
    void SportsRepository.load();
    this.ensureDay();
    void this.loadPlaylist();
  },

  cleanup() {
    this.destroyed = true;
    resetDpadRepeat(this);
    clearTimeout(this.renderTimer);
    clearTimeout(this.guideTimer);
    clearTimeout(this.holdTimer);
    clearInterval(this.clockTimer);
    clearInterval(this.liveTimer);
    this.renderTimer = null;
    this.guideTimer = null;
    this.holdTimer = null;
    this.repoUnsubscribe?.();
    this.guideUnsubscribe?.();
    this.repoUnsubscribe = null;
    this.guideUnsubscribe = null;
    if (this.container && this.clickBound)
      this.container.removeEventListener("click", this.clickBound);
    this.clickBound = null;
    ScreenUtils.hide(this.container);
  },

  // Kept for the way back from the player: the page and the game you were on.
  rememberPosition() {
    memory.view = this.view;
    memory.day = this.day;
    memory.sport = this.sport;
    memory.league = this.league;
    memory.eventId = this.view === "game" ? this.gameId : this.focusedId;
    memory.gameZone = this.zone === "watch" ? "watch" : "channels";
    memory.channelIndex = this.channelIndex;
  },

  // ---- data -------------------------------------------------------------

  async loadPlaylist() {
    if (!SportsRepository.source()) {
      this.playlistState = "none";
      this.scheduleRender();
      return;
    }
    if (SportsRepository.playlist()) {
      this.playlistState = "ready";
      await SportsRepository.loadPlaylist().catch(() => null);
      this.scheduleRender();
      return;
    }
    this.playlistState = "loading";
    this.scheduleRender();
    try {
      await SportsRepository.loadPlaylist();
      this.playlistState = "ready";
    } catch (_) {
      this.playlistState = "error";
    }
    this.scheduleRender();
  },

  // Days further out are asked for when you open them.
  ensureDay() {
    if (!SportsRepository.dayLoaded(this.day)) void SportsRepository.loadDays([this.day]);
  },

  scheduleRender() {
    if (this.destroyed || this.renderTimer) return;
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      if (!this.destroyed) this.render();
    }, RENDER_DELAY_MS);
  },

  computePage() {
    const now = Date.now();
    this.now = now;
    this.settings = SportsRepository.settings();
    this.matches = SportsRepository.matches(now);
    this.allEvents = SportsRepository.events();
    this.page = buildSportsPage({
      query: {
        day: this.day,
        dayStart: dayStart(this.day),
        dayEnd: dayStart(this.day + 1),
        sport: this.sport,
        league: this.league
      },
      events: this.allEvents,
      matches: this.matches,
      settings: this.settings,
      now,
      dayStartOf: (d) => dayStart(d)
    });
    const { live, upcoming, weekLong, finished } = this.page.sections;
    const upLabel =
      this.page.nextDay != null
        ? `NEXT MATCH DAY · ${longDay(this.page.nextDay).toUpperCase()}`
        : upcomingLabel(this.day);
    this.sections = [
      { key: "live", label: "LIVE NOW", live: true, cards: true, events: live },
      { key: "up", label: upLabel, cards: false, events: upcoming },
      { key: "week", label: "THIS WEEK", cards: true, events: weekLong },
      { key: "done", label: finishedLabel(this.day), cards: true, events: finished }
    ].filter((section) => section.events.length);
    this.games = [];
    this.sections.forEach((section) => section.events.forEach((ev) => this.games.push(ev)));
    // The list: the leagues bar, then the games. Keep the highlight on its game.
    const at = this.games.findIndex((ev) => ev.id === this.focusedId);
    if (this.pinFirst && this.view === "hub" && this.zone === "list" && this.games.length)
      this.listIndex = 1;
    else if (at >= 0) this.listIndex = at + 1;
    else this.listIndex = clamp(this.listIndex, 0, this.games.length);
    this.focusedId = this.games[this.listIndex - 1]?.id || "";
    this.sportChoices = [null].concat(this.page.allSports);
    this.leagueChoices =
      this.page.sportLeagues.length > 1
        ? [null].concat(this.page.sportLeagues.map((l) => l.id))
        : [];
  },

  focusedEvent() {
    return this.games?.[this.listIndex - 1] || null;
  },

  gameEvent() {
    if (!this.gameId) return null;
    return (this.allEvents || []).find((ev) => ev.id === this.gameId) || null;
  },

  channelGroups(ev) {
    return groupCopies(this.matches?.get(ev?.id) || []);
  },

  // ---- render -----------------------------------------------------------

  render() {
    if (!this.container || this.destroyed) return;
    this.computePage();
    if (this.view === "game" && !this.gameEvent()) this.view = "hub";
    if (this.view === "hub") {
      if (!this.firstFocusDone && this.games.length) {
        // Android opens on the first game (the first one on now).
        this.firstFocusDone = true;
        this.zone = "list";
        this.listIndex = 1;
        this.focusedId = this.games[0].id;
      }
      this.sportIndex = Math.max(0, this.sportChoices.indexOf(this.page.sport));
      if (this.leagueChoices.length)
        this.leagueIndex = Math.max(0, this.leagueChoices.indexOf(this.page.league));
      this.dayIndex = this.zone === "days" ? this.dayIndex : this.day + DAYS_BACK;
      if (this.zone === "leagues" && !this.leagueChoices.length) this.zone = "sports";
    } else {
      this.fixGameZone();
    }
    this.container.innerHTML = `
      <div class="home-shell home-screen-shell sports-shell">
        ${renderRootSidebar({
          selectedRoute: ROUTE,
          profile: this.sidebarProfile,
          layout: this.layoutPrefs,
          expanded: Boolean(this.sidebarExpanded),
          pillIconOnly: Boolean(this.pillIconOnly)
        })}
        <main class="home-main sports-main">${this.view === "game" ? this.renderGamePage() : this.renderHub()}</main>
      </div>
    `;
    ScreenUtils.indexFocusables(this.container);
    bindRootSidebarEvents(this.container, {
      currentRoute: ROUTE,
      onSelectedAction: () => this.focusMain(),
      onExpandSidebar: () => this.focusSidebar()
    });
    // A redraw puts rows and lists where they belong without sliding them
    // in from the start (they're new elements).
    this.placing = true;
    this.applyFocus();
    this.placeRows();
    this.placing = false;
    this.scheduleGuideCheck();
  },

  // ---- All Events ----------------------------------------------------------

  renderHub() {
    return `
      <div class="sports-page">
        ${this.renderTopBar()}
        <div class="sports-body">
          <section class="sports-left">
            ${this.renderDays()}
            ${this.renderSportBar()}
            ${this.renderLeagueBar()}
            <div class="sports-list-viewport">${this.renderList()}</div>
          </section>
          <aside class="sports-side">${this.renderSide()}</aside>
        </div>
        <div class="sports-hint">OK: game info  ·  Hold OK: watch it</div>
        ${this.renderStatus()}
        ${this.dialogOpen ? this.renderLeagueDialog() : ""}
      </div>
    `;
  },

  renderTopBar() {
    const live = this.page.liveCount;
    const hidden = Boolean(this.settings.hideScores);
    const label = hidden ? "Show Scores" : "Hide Scores";
    return `
      <header class="sports-top">
        <div class="sports-top-pages">
          <button type="button" class="sports-pill is-selected focusable" data-zone="top" data-pos="0">
            ${icon("event")}<span class="sports-pill-label">All Events</span>${live ? `<span class="sports-pill-badge">${live}</span>` : ""}
          </button>
        </div>
        <div class="sports-top-actions">
          <button type="button" class="sports-pill sports-round focusable${hidden ? " is-selected" : ""}" data-zone="top" data-pos="1">
            ${icon(hidden ? "eyeOff" : "eye")}<span class="sports-pill-label">${label}</span>
          </button>
        </div>
        <div class="sports-clock">${escapeHtml(formatTime(Date.now()))}</div>
      </header>
    `;
  },

  renderDays() {
    const tabs = [];
    for (let offset = -DAYS_BACK; offset <= DAYS_AHEAD; offset += 1) {
      const index = offset + DAYS_BACK;
      tabs.push(
        `<button type="button" class="sports-day focusable${offset === this.day ? " is-selected" : ""}" data-zone="days" data-pos="${index}">${escapeHtml(dayTabLabel(offset))}</button>`
      );
    }
    return `<div class="sports-row sports-days" data-row="days"><div class="sports-row-inner">${tabs.join("")}</div></div>`;
  },

  renderSportBar() {
    if (this.page.allSports.length < 1) return "";
    const chips = this.sportChoices.map((sport, index) => {
      const info = sport ? SPORTS[sport] : null;
      const selected = (sport || null) === (this.page.sport || null);
      return `<button type="button" class="sports-pill sports-chip focusable${selected ? " is-selected" : ""}" data-zone="sports" data-pos="${index}"><span class="sports-chip-icon">${info ? info.icon : "▦"}</span><span class="sports-pill-label">${escapeHtml(info ? info.label : "All")}</span></button>`;
    });
    return `<div class="sports-row sports-chips" data-row="sports"><div class="sports-row-inner">${chips.join("")}</div></div>`;
  },

  renderLeagueBar() {
    if (!this.leagueChoices.length) return "";
    const chips = this.leagueChoices.map((id, index) => {
      const label = id ? leagueOf(id)?.name || id : "All";
      const selected = (id || null) === (this.page.league || null);
      return `<button type="button" class="sports-pill sports-chip sports-league-chip focusable${selected ? " is-selected" : ""}" data-zone="leagues" data-pos="${index}"><span class="sports-pill-label">${escapeHtml(label)}</span></button>`;
    });
    return `<div class="sports-row sports-chips" data-row="leagues"><div class="sports-row-inner">${chips.join("")}</div></div>`;
  },

  renderList() {
    const shown = LEAGUES_BY_SPORT.filter((league) => isShown(league, this.settings)).length;
    const regionLeagues = LEAGUES_BY_SPORT.filter(
      (league) => league.regions.indexOf(regionOf(this.settings)) !== -1
    );
    const hidden = regionLeagues.filter((league) => !isShown(league, this.settings)).length;
    const bar = `
      <div class="sports-leagues-bar focusable${this.zone === "list" && this.listIndex === 0 ? " focused" : ""}" data-zone="list" data-pos="0">
        <span class="sports-leagues-count">Showing ${shown} leagues${hidden ? `  ·  ${hidden} hidden` : ""}</span>
        <span class="sports-leagues-edit">Edit League List  ›</span>
      </div>`;
    if (!this.games.length) {
      const loading = SportsRepository.isLoading() && !SportsRepository.dayLoaded(this.day);
      let text = "Nothing on this day.";
      if (loading) text = "Getting the day's games…";
      else if (SportsRepository.failedAll())
        text = "Couldn't reach ESPN for scores and times. Check the internet connection.";
      return `<div class="sports-list">${bar}<div class="sports-empty">${escapeHtml(text)}</div></div>`;
    }
    let index = 1;
    const hide = Boolean(this.settings.hideScores);
    const blocks = this.sections.map((section) => {
      const rows = section.events.map((ev) => {
        const html = section.cards
          ? this.renderGameCard(ev, index, hide)
          : this.renderGameRow(ev, index);
        index += 1;
        return html;
      });
      const count = section.events.length;
      return `
        <div class="sports-section${section.live ? " is-live" : ""}">
          <span class="sports-section-title">${section.live ? `<span class="sports-live-dot"></span>` : ""}${escapeHtml(section.label)}</span>
          <span class="sports-section-count">${count} ${count === 1 ? "game" : "games"}</span>
        </div>
        ${rows.join("")}
      `;
    });
    return `<div class="sports-list" style="-webkit-transform:translateY(${-this.listTop}px);transform:translateY(${-this.listTop}px)">${bar}${blocks.join("")}</div>`;
  },

  rowClasses(base, index) {
    const focused = this.zone === "list" && index === this.listIndex;
    return `${base} focusable${focused ? " focused" : ""}`;
  },

  // A COMING UP row (Android UpcomingRow).
  renderGameRow(ev, index) {
    const league = leagueOf(ev.leagueId);
    const sides = orderedSides(ev);
    const ms = this.matches?.get(ev.id) || [];
    const channel = ms[0]?.channel?.name || ev.broadcasts?.[0] || "";
    const t = ev.hasTime ? timeParts(ev.startMs) : { main: "All day", ampm: "" };
    let middle;
    if (sides.length === 2) {
      const team = (side) => `
        <span class="sports-row-team">
          ${teamLogo(side.team, 52, "sports-row-logo")}
          <span class="sports-row-team-text">
            <span class="sports-row-name">${side.collegeRank ? `<span class="sports-rank">${side.collegeRank}</span>` : ""}${escapeHtml(side.team.name)}</span>
            ${side.record && !this.settings.hideScores ? `<span class="sports-row-record">${escapeHtml(side.record)}</span>` : ""}
          </span>
        </span>`;
      middle = `${team(sides[0])}<span class="sports-row-at">${homeFirst(league?.sport) ? "v" : "@"}</span>${team(sides[1])}`;
    } else {
      middle = `<span class="sports-row-event"><span class="sports-row-emoji">${sportIcon(league?.sport)}</span><span class="sports-row-title">${escapeHtml(ev.title)}</span></span>`;
    }
    return `
      <div class="${this.rowClasses("sports-game-row", index)}" data-zone="list" data-pos="${index}">
        <span class="sports-row-time">${escapeHtml(t.main)}${t.ampm ? `<span class="sports-row-ampm"> ${t.ampm}</span>` : ""}</span>
        ${leagueMark(ev, "sports-row-league")}
        <span class="sports-row-divider"></span>
        <span class="sports-row-middle">${middle}</span>
        ${channel ? `<span class="sports-row-channel">${escapeHtml(channel)}</span>` : ""}
        <span class="sports-chevron">›</span>
      </div>`;
  },

  // A LIVE NOW / FINISHED / THIS WEEK card (Android GameCard).
  renderGameCard(ev, index, hide) {
    return `
      <div class="${this.rowClasses("sports-game-card", index)}" data-zone="list" data-pos="${index}">
        <span class="sports-card-league">${leagueMark(ev, "sports-card-league-mark")}</span>
        <span class="sports-card-bands">${bands(ev, hide, false)}</span>
        ${statusColumn(ev, hide, this.now)}
        <span class="sports-chevron">›</span>
      </div>`;
  },

  // The right side when there's no video window (Android HubIdlePanel): the
  // highlighted game's scoreboard and the channels it's on.
  renderSide() {
    const ev = this.focusedEvent() || this.games[0];
    if (!ev) {
      return `
        <div class="sports-card-box">
          <div class="sports-side-title">Pick a game to see it here</div>
          <div class="sports-side-note">OK on a game opens its page, with your channels for it.</div>
        </div>`;
    }
    const ms = this.matches?.get(ev.id) || [];
    let line;
    if (this.playlistState === "none")
      line = "No playlist yet: add one in Live TV to watch games here";
    else if (this.playlistState === "loading") line = "Looking through your channels…";
    else if (!ms.length && ev.state === "POST") line = "Finished";
    else if (!ms.length) line = "Not found on your channels yet  ·  OK: game page";
    else if (ms.length === 1) line = `On ${ms[0].channel.name}  ·  Hold OK to watch it`;
    else line = `On ${ms.length} of your channels  ·  Hold OK to watch it`;
    return `
      ${scoreboard(ev, Boolean(this.settings.hideScores), this.now, false)}
      <div class="sports-side-line">${escapeHtml(line)}</div>
      ${this.renderSideChannels(ev, ms)}
    `;
  },

  renderSideChannels(ev, ms) {
    if (!ms.length || ev.state === "POST") return "";
    const rows = groupCopies(ms)
      .slice(0, 5)
      .map((group) => {
        const m = group[0];
        const g = guideLine(ev, m, this.now);
        return `
          <div class="sports-side-channel">
            <span class="sports-side-channel-text">
              <span class="sports-side-channel-name">${escapeHtml(m.channel.name)}</span>
              ${g ? `<span class="sports-guide is-${g.kind}"><span class="sports-guide-dot"></span>${escapeHtml(g.text)}</span>` : ""}
            </span>
            ${m.quality?.label ? `<span class="sports-side-quality">${escapeHtml(m.quality.label)}</span>` : ""}
          </div>`;
      });
    return `<div class="sports-side-label">ON YOUR CHANNELS</div>${rows.join("")}`;
  },

  renderStatus() {
    let text = "";
    if (this.playlistState === "loading") text = "Finding channels for today's games…";
    else if (SportsRepository.isLoading()) text = "Updating games…";
    return text ? `<div class="sports-status">${escapeHtml(text)}</div>` : "";
  },

  // ---- Edit League List ------------------------------------------------------

  dialogLeagues() {
    const region = regionOf(this.settings);
    const inRegion = LEAGUES_BY_SPORT.filter((l) => l.regions.indexOf(region) !== -1);
    const others = LEAGUES_BY_SPORT.filter((l) => l.regions.indexOf(region) === -1);
    return inRegion.concat(others);
  },

  renderLeagueDialog() {
    const leagues = this.dialogLeagues();
    let lastSport = "";
    const rows = leagues.map((league, index) => {
      const on = isShown(league, this.settings);
      const heading =
        league.sport !== lastSport
          ? `<div class="sports-dialog-heading">${escapeHtml(SPORTS[league.sport]?.label || "")}</div>`
          : "";
      lastSport = league.sport;
      const focused = this.zone === "dialog" && index === this.dialogIndex;
      return `${heading}
        <div class="sports-dialog-row focusable${focused ? " focused" : ""}${on ? " is-on" : ""}" data-zone="dialog" data-pos="${index}">
          <span class="sports-dialog-check">${on ? "✓" : ""}</span>
          <span class="sports-dialog-name">${escapeHtml(league.name)}</span>
        </div>`;
    });
    return `
      <div class="sports-dialog-scrim">
        <div class="sports-dialog">
          <div class="sports-dialog-title">Edit League List</div>
          <div class="sports-dialog-sub">OK turns a league on or off  ·  Back when you're done</div>
          <div class="sports-dialog-viewport"><div class="sports-dialog-list" style="-webkit-transform:translateY(${-this.dialogTop}px);transform:translateY(${-this.dialogTop}px)">${rows.join("")}</div></div>
        </div>
      </div>`;
  },

  openLeagueDialog() {
    this.pinFirst = false;
    this.dialogOpen = true;
    this.dialogIndex = 0;
    this.dialogTop = 0;
    this.zone = "dialog";
    this.render();
  },

  closeLeagueDialog() {
    this.dialogOpen = false;
    this.zone = "list";
    this.listIndex = 0;
    this.render();
    // The leagues turned on are fetched for the days already open.
    void SportsRepository.loadDays([this.day, 0], { force: true });
  },

  toggleLeague(index) {
    const league = this.dialogLeagues()[index];
    if (!league) return;
    const inRegion = league.regions.indexOf(regionOf(this.settings)) !== -1;
    const key = inRegion ? league.id : `+${league.id}`;
    const hidden = (this.settings.hiddenLeagues || []).slice();
    const at = hidden.indexOf(key);
    if (at === -1) hidden.push(key);
    else hidden.splice(at, 1);
    this.settings = SportsRepository.updateSettings({ hiddenLeagues: hidden });
    this.dialogIndex = index;
    this.render();
  },

  // ---- the game page ---------------------------------------------------------

  // The day's games in this league (else this sport), by start time.
  stripGames(ev) {
    const from = dayStart(this.day);
    const to = dayStart(this.day + 1);
    const inDay = (e) => {
      const at = e.hasTime ? e.startMs : e.startMs;
      return at >= from && at < to;
    };
    const day = (this.allEvents || []).filter(inDay);
    let list = day.filter((e) => e.leagueId === ev.leagueId);
    if (list.length < 2) {
      const sport = leagueOf(ev.leagueId)?.sport;
      list = day.filter((e) => leagueOf(e.leagueId)?.sport === sport);
    }
    list.sort((a, b) => a.startMs - b.startMs);
    if (list.findIndex((e) => e.id === ev.id) === -1) list.unshift(ev);
    return list.length >= 2 ? list.slice(0, MAX_STRIP) : [];
  },

  renderGamePage() {
    const ev = this.gameEvent();
    const league = leagueOf(ev.leagueId);
    const hide = Boolean(this.settings.hideScores);
    this.strip = this.stripGames(ev);
    const crumbs = [league?.name, orderedSides(ev).length === 2 ? ev.subtitle : ""]
      .filter(Boolean)
      .join(" · ");
    return `
      <div class="sports-page sports-game-page">
        ${this.strip.length ? this.renderStrip(ev) : ""}
        <div class="sports-crumb"><span class="sports-crumb-back">‹  Sports</span><span class="sports-crumb-path">${escapeHtml(crumbs)}</span></div>
        <div class="sports-game-body">
          <section class="sports-game-left">
            ${scoreboard(ev, hide, this.now, true)}
            ${this.renderOverview(ev)}
          </section>
          <aside class="sports-game-right">${this.renderWatchOn(ev)}</aside>
        </div>
      </div>
    `;
  },

  renderStrip(open) {
    const cards = this.strip.map((ev, index) => {
      const sides = orderedSides(ev);
      const league = leagueOf(ev.leagueId);
      let status;
      if (ev.state === "LIVE")
        status = `<span class="sports-strip-status is-live">● ${escapeHtml(this.settings.hideScores ? "LIVE" : ev.status || "LIVE")}</span>`;
      else if (ev.state === "POST") status = `<span class="sports-strip-status">Final</span>`;
      else
        status = `<span class="sports-strip-status">${escapeHtml(ev.hasTime ? formatTime(ev.startMs) : "")}</span>`;
      let line;
      if (sides.length === 2) {
        const abbr = (side) =>
          escapeHtml(
            side.team.abbr && side.team.abbr.length <= 5 ? side.team.abbr : side.team.name
          );
        const score = showsScore(ev, this.settings.hideScores);
        const mid = score
          ? `<span class="sports-strip-score"> ${escapeHtml(sides[0].score)}–${escapeHtml(sides[1].score)} </span>`
          : `<span class="sports-strip-v">  ${homeFirst(league?.sport) ? "v" : "@"}  </span>`;
        line = `${teamLogo(sides[0].team, 30, "sports-strip-logo")}<span class="sports-strip-abbr">${abbr(sides[0])}</span>${mid}<span class="sports-strip-abbr">${abbr(sides[1])}</span>${teamLogo(sides[1].team, 30, "sports-strip-logo")}`;
      } else {
        line = `<span class="sports-strip-abbr">${escapeHtml(ev.title)}</span>`;
      }
      const focused = this.zone === "strip" && index === this.stripIndex;
      return `
        <div class="sports-strip-card focusable${ev.id === open.id ? " is-open" : ""}${focused ? " focused" : ""}" data-zone="strip" data-pos="${index}">
          <span class="sports-strip-top"><span class="sports-strip-league">${escapeHtml(league?.name || "")}</span>${status}</span>
          <span class="sports-strip-line">${line}</span>
        </div>`;
    });
    return `<div class="sports-row sports-strip" data-row="strip"><div class="sports-row-inner">${cards.join("")}</div></div>`;
  },

  renderOverview(ev) {
    let first;
    if (ev.state === "PRE")
      first = ev.hasTime
        ? `${fullDate(ev.startMs)} · ${formatTime(ev.startMs)}`
        : ev.note || fullDate(ev.startMs);
    else if (ev.state === "LIVE")
      first = this.settings.hideScores ? "On now" : `On now · ${ev.status || ""}`;
    else if (ev.state === "POST")
      first = this.settings.hideScores ? `Played ${fullDate(ev.startMs)}` : ev.status || "Final";
    else first = ev.status || "Postponed";
    const lines = [];
    if (ev.broadcasts?.length) lines.push(`On TV: ${ev.broadcasts.slice(0, 6).join(", ")}`);
    if (orderedSides(ev).length !== 2 && ev.subtitle) lines.push(ev.subtitle);
    if (ev.situation && ev.state === "LIVE" && !this.settings.hideScores) lines.push(ev.situation);
    return `
      <div class="sports-card-box sports-overview">
        <div class="sports-overview-title">${escapeHtml(first)}</div>
        ${lines.map((line) => `<div class="sports-overview-line">${escapeHtml(line)}</div>`).join("")}
      </div>`;
  },

  watchButtons(ev) {
    const buttons = [];
    if (ev.state !== "POST" && this.channelGroups(ev).length) buttons.push("watch");
    if (ev.state !== "POST" && this.playlistState === "ready") buttons.push("recheck");
    return buttons;
  },

  renderWatchOn(ev) {
    const buttons = this.watchButtons(ev);
    const pills = buttons
      .map((kind, index) => {
        const focused = this.zone === "watch" && index === this.watchIndex;
        const label = kind === "watch" ? "Watch" : "Recheck";
        return `<button type="button" class="sports-pill sports-action focusable${focused ? " focused" : ""}" data-zone="watch" data-pos="${index}"><span class="sports-pill-label">${label}</span></button>`;
      })
      .join("");
    return `
      <div class="sports-watch-head">
        <span class="sports-watch-title">YOUR CHANNELS</span>
        <span class="sports-watch-buttons">${pills}</span>
      </div>
      <div class="sports-channels-viewport">${this.renderChannelCards(ev)}</div>
    `;
  },

  renderChannelCards(ev) {
    const groups = this.channelGroups(ev).slice(0, MAX_CHANNEL_CARDS);
    if (!groups.length) {
      let text;
      if (this.playlistState === "none")
        text = "No playlist yet. Add one in Live TV to watch games from here.";
      else if (this.playlistState === "loading") text = "Looking through your channels…";
      else if (this.playlistState === "error")
        text = "Couldn't load your playlist. Open Live TV to check it.";
      else if (ev.state === "POST") text = "Finished.";
      else
        text =
          "Not in your channels' guides right now. Guides update during the day, so check back closer to the start.";
      return `<div class="sports-watch-empty">${escapeHtml(text)}</div>`;
    }
    const now = this.now;
    const cards = groups.map((group, index) => {
      const m = group[0];
      const g = guideLine(ev, m, now);
      let badge = "";
      if (m.score >= 80 && (!g || g.kind === "none"))
        badge = `<span class="sports-chip-badge is-sure">SHOWING IT</span>`;
      else if (m.score < 55) badge = `<span class="sports-chip-badge is-maybe">MAYBE</span>`;
      const guide =
        g && g.kind !== "none"
          ? `<span class="sports-guide is-${g.kind}"><span class="sports-guide-dot"></span>${escapeHtml(g.text)}</span>`
          : `<span class="sports-guide is-plain">${escapeHtml(focusedHow(m, index, this) || m.channel.group || (g ? g.text : ""))}</span>`;
      const copies = group.length > 1 ? ` · +${group.length - 1}` : "";
      const source = `${m.channel.group || ""}${copies}`;
      const p = m.program;
      const progress =
        p && p.start <= now && p.end > now
          ? `<span class="sports-channel-progress" style="width:${Math.round(((now - p.start) / (p.end - p.start)) * 100)}%"></span>`
          : "";
      const focused = this.zone === "channels" && index === this.channelIndex;
      return `
        <div class="sports-channel-card focusable${focused ? " focused" : ""}" data-zone="channels" data-pos="${index}">
          <span class="sports-channel-tile">${channelLogo(m.channel)}</span>
          <span class="sports-channel-text">
            <span class="sports-channel-name">${escapeHtml(m.channel.name)}${index === 0 && m.score >= 80 ? `<span class="sports-best">BEST</span>` : ""}</span>
            <span class="sports-channel-sub">${badge}${guide}</span>
          </span>
          <span class="sports-channel-right">
            ${m.quality?.label ? `<span class="sports-quality is-${escapeAttribute(m.quality.label.toLowerCase())}">${escapeHtml(m.quality.label)}</span>` : ""}
            ${source ? `<span class="sports-channel-source">${escapeHtml(source)}</span>` : ""}
          </span>
          ${progress}
        </div>`;
    });
    return `<div class="sports-channels">${cards.join("")}</div>`;
  },

  fixGameZone() {
    const ev = this.gameEvent();
    const groups = this.channelGroups(ev);
    const buttons = this.watchButtons(ev);
    if (this.zone === "channels" && !groups.length) this.zone = buttons.length ? "watch" : "strip";
    if (this.zone === "watch" && !buttons.length) this.zone = groups.length ? "channels" : "strip";
    if (this.zone === "strip" && !this.stripGames(ev).length) {
      if (groups.length) this.zone = "channels";
      else if (buttons.length) this.zone = "watch";
    }
    this.channelIndex = clamp(
      this.channelIndex,
      0,
      Math.max(0, Math.min(groups.length, MAX_CHANNEL_CARDS) - 1)
    );
    this.watchIndex = clamp(this.watchIndex, 0, Math.max(0, buttons.length - 1));
  },

  openGame(ev) {
    if (!ev) return;
    this.pinFirst = false;
    this.view = "game";
    this.gameId = ev.id;
    this.channelIndex = 0;
    this.watchIndex = 0;
    this.computePage();
    // Android: focus on Watch, else the first channel.
    this.zone = this.watchButtons(ev).length ? "watch" : "channels";
    const strip = this.stripGames(ev);
    this.stripIndex = Math.max(
      0,
      strip.findIndex((e) => e.id === ev.id)
    );
    this.render();
    SportsRepository.checkGuide(ev);
  },

  closeGame() {
    const id = this.gameId;
    this.view = "hub";
    this.gameId = "";
    this.zone = "list";
    // Back on the game's row.
    this.focusedId = id;
    this.render();
  },

  // ---- focus ------------------------------------------------------------

  focusTarget() {
    const main = this.container?.querySelector(".sports-main");
    if (!main) return null;
    const index = {
      top: this.topIndex,
      days: this.dayIndex,
      sports: this.sportIndex,
      leagues: this.leagueIndex,
      list: this.listIndex,
      dialog: this.dialogIndex,
      strip: this.stripIndex,
      watch: this.watchIndex,
      channels: this.channelIndex
    }[this.zone];
    return main.querySelector(`[data-zone="${this.zone}"][data-pos="${index}"]`);
  },

  applyFocus() {
    if (!this.container) return;
    if (this.zone === "sidebar") {
      this.focusSidebar();
      return;
    }
    let target = this.focusTarget();
    if (!target && this.view === "hub" && this.zone !== "dialog") {
      this.zone = "list";
      this.listIndex = this.games?.length ? clamp(this.listIndex, 1, this.games.length) : 0;
      target = this.focusTarget();
    }
    this.container.querySelectorAll(".focusable.focused").forEach((node) => {
      if (node !== target) node.classList.remove("focused");
    });
    if (!target) return;
    target.classList.add("focused");
    focusWithoutScroll(target);
    this.keepInView(target);
    if (!this.layoutPrefs?.modernSidebar) setLegacySidebarExpanded(this.container, false);
  },

  // Rows that scroll sideways: the picked day and filters stay in view.
  placeRows() {
    if (!this.container) return;
    this.container.querySelectorAll(".sports-row").forEach((row) => {
      const kind = row.dataset.row;
      // The row you're in follows the highlight (the strip opens on its game).
      if (kind === this.zone && kind !== "strip") return;
      let index;
      let anchor = 0;
      if (kind === "days") {
        index = this.day + DAYS_BACK;
        // Android opens the row on Yesterday.
        anchor = Math.min(index, DAYS_BACK - 1);
      } else if (kind === "sports") index = this.sportIndex;
      else if (kind === "leagues") index = this.leagueIndex;
      else if (kind === "strip") index = this.stripIndex;
      else return;
      const inner = row.firstElementChild;
      const items = inner ? inner.children : [];
      const target = items[index];
      if (!target) return;
      let shift = kind === "days" ? items[anchor]?.offsetLeft || 0 : 0;
      if (kind === "strip" && index > 1) shift = items[index - 1].offsetLeft - 8;
      shift = this.fitShift(row, target, shift);
      this.shiftRow(row, shift);
    });
  },

  fitShift(row, target, shift) {
    const width = row.clientWidth || 0;
    const left = target.offsetLeft;
    const right = left + target.offsetWidth;
    let next = shift;
    if (left - 8 < next) next = Math.max(0, left - 8);
    if (right + 24 > next + width) next = right + 24 - width;
    return Math.max(0, next);
  },

  shiftRow(row, shift) {
    const inner = row.firstElementChild;
    if (!inner || Number(row.dataset.shift || 0) === shift) return;
    row.dataset.shift = String(shift);
    this.moveTo(inner, `translateX(${-shift}px)`);
  },

  moveTo(node, transform) {
    if (this.placing) {
      node.style.webkitTransition = "none";
      node.style.transition = "none";
    }
    node.style.webkitTransform = transform;
    node.style.transform = transform;
    if (this.placing) {
      void node.offsetWidth;
      node.style.webkitTransition = "";
      node.style.transition = "";
    }
  },

  // The list moves under a still highlight (Android: the row's centre near 42%).
  keepInView(target) {
    if (this.zone === "list") {
      const list = this.container.querySelector(".sports-list");
      const viewport = this.container.querySelector(".sports-list-viewport");
      if (!list || !viewport) return;
      const max = Math.max(0, list.offsetHeight - viewport.clientHeight);
      const next =
        this.listIndex <= 1
          ? 0
          : clamp(target.offsetTop + target.offsetHeight / 2 - LIST_FOCUS_Y, 0, max);
      if (next !== this.listTop) {
        this.listTop = next;
        list.style.webkitTransform = `translateY(${-next}px)`;
        list.style.transform = `translateY(${-next}px)`;
      }
      return;
    }
    if (this.zone === "dialog") {
      const list = this.container.querySelector(".sports-dialog-list");
      const viewport = this.container.querySelector(".sports-dialog-viewport");
      if (!list || !viewport) return;
      const height = viewport.clientHeight || 600;
      let next = this.dialogTop;
      if (target.offsetTop - 80 < next) next = Math.max(0, target.offsetTop - 80);
      if (target.offsetTop + target.offsetHeight + 24 > next + height)
        next = target.offsetTop + target.offsetHeight + 24 - height;
      if (next !== this.dialogTop) {
        this.dialogTop = next;
        list.style.webkitTransform = `translateY(${-next}px)`;
        list.style.transform = `translateY(${-next}px)`;
      }
      return;
    }
    if (this.zone === "channels") {
      const list = this.container.querySelector(".sports-channels");
      const viewport = this.container.querySelector(".sports-channels-viewport");
      if (!list || !viewport) return;
      const height = viewport.clientHeight || 600;
      const top = Math.max(0, target.offsetTop + target.offsetHeight + 16 - height);
      this.moveTo(list, `translateY(${-top}px)`);
      return;
    }
    const row = target.parentNode?.parentNode;
    if (!row || !row.classList?.contains("sports-row")) return;
    this.shiftRow(row, this.fitShift(row, target, Number(row.dataset.shift || 0)));
  },

  focusSidebar() {
    this.zone = "sidebar";
    if (this.layoutPrefs?.modernSidebar && !this.sidebarExpanded) {
      this.sidebarExpanded = true;
      setModernSidebarExpanded(this.container, true);
    }
    const target =
      getRootSidebarSelectedNode(this.container, this.layoutPrefs) ||
      getRootSidebarNodes(this.container, this.layoutPrefs)[0] ||
      null;
    if (!target) return false;
    this.container.querySelectorAll(".focusable.focused").forEach((entry) => {
      if (entry !== target) entry.classList.remove("focused");
    });
    target.classList.add("focused");
    focusWithoutScroll(target);
    if (!this.layoutPrefs?.modernSidebar) setLegacySidebarExpanded(this.container, true);
    return true;
  },

  // Back from the side menu: the page's first game (or its top button).
  focusMain() {
    if (this.layoutPrefs?.modernSidebar && this.sidebarExpanded) {
      this.sidebarExpanded = false;
      setModernSidebarExpanded(this.container, false);
    }
    if (this.view === "game") {
      this.fixGameZone();
      if (this.zone === "sidebar") this.zone = "strip";
    } else {
      this.zone = this.games?.length ? "list" : "top";
      if (this.zone === "list") this.listIndex = Math.max(1, this.listIndex);
      this.topIndex = 0;
    }
    this.applyFocus();
  },

  onSidebarReselect() {
    if (this.view === "game") this.closeGame();
    this.focusMain();
  },

  setZone(zone) {
    this.zone = zone;
    if (zone === "days") this.dayIndex = this.day + DAYS_BACK;
    this.applyFocus();
  },

  zoneBelow(zone) {
    const order = ["top", "days", "sports", "leagues", "list"];
    for (let i = order.indexOf(zone) + 1; i < order.length; i += 1) {
      const next = order[i];
      if (next === "sports" && this.page.allSports.length < 1) continue;
      if (next === "leagues" && !this.leagueChoices.length) continue;
      return next;
    }
    return zone;
  },

  zoneAbove(zone) {
    const order = ["top", "days", "sports", "leagues", "list"];
    for (let i = order.indexOf(zone) - 1; i >= 0; i -= 1) {
      const next = order[i];
      if (next === "sports" && this.page.allSports.length < 1) continue;
      if (next === "leagues" && !this.leagueChoices.length) continue;
      return next;
    }
    return zone;
  },

  // ---- actions ----------------------------------------------------------

  // Xtream guides come a channel at a time: once the highlight settles on a
  // game, ask for the channels that might show it.
  scheduleGuideCheck() {
    clearTimeout(this.guideTimer);
    const ev = this.view === "game" ? this.gameEvent() : this.focusedEvent();
    if (!ev || ev.state === "POST") return;
    this.guideTimer = setTimeout(() => {
      this.guideTimer = null;
      if (!this.destroyed) SportsRepository.checkGuide(ev);
    }, GUIDE_CHECK_DELAY_MS);
  },

  pickDay(offset) {
    this.day = clamp(Number(offset) || 0, -DAYS_BACK, DAYS_AHEAD);
    this.focusedId = "";
    this.listIndex = 1;
    this.listTop = 0;
    this.league = null;
    this.ensureDay();
    this.render();
  },

  // Picking a filter puts the highlight on its first game.
  pickSport(sport) {
    this.sport = sport;
    this.league = null;
    this.focusedId = "";
    this.listIndex = 1;
    this.listTop = 0;
    this.render();
    if (this.games.length) this.setZone("list");
  },

  pickLeague(id) {
    this.league = id;
    this.focusedId = "";
    this.listIndex = 1;
    this.listTop = 0;
    this.render();
    if (this.games.length) this.setZone("list");
  },

  toggleScores() {
    SportsRepository.updateSettings({ hideScores: !this.settings.hideScores });
    this.render();
  },

  play(channel) {
    const params = channel ? SportsRepository.playbackParams(channel) : null;
    if (!params) return;
    this.rememberPosition();
    Router.navigate("player", params);
  },

  // Holding OK on a game: its best channel (Android, with the window off).
  quickWatch() {
    const ev = this.focusedEvent();
    const best = this.channelGroups(ev)[0]?.[0];
    if (best && ev.state !== "POST") this.play(best.channel);
    else this.openGame(ev);
  },

  moveList(delta) {
    this.pinFirst = false;
    const count = this.games.length;
    const next = clamp(this.listIndex + delta, 0, count);
    if (next === this.listIndex) return;
    this.listIndex = next;
    if (next > 0) this.focusedId = this.games[next - 1].id;
    // Only the panel changes with the highlight.
    const side = this.container.querySelector(".sports-side");
    if (side) side.innerHTML = this.renderSide();
    this.applyFocus();
    this.scheduleGuideCheck();
  },

  async handleClick(event) {
    const target = event?.target?.closest?.("[data-zone]");
    if (!target || !this.container?.contains(target)) return;
    this.pinFirst = false;
    const zone = target.dataset.zone;
    const index = Number(target.dataset.pos || 0);
    if (zone === "top") {
      this.topIndex = index;
      this.activateTop();
    } else if (zone === "days") {
      this.dayIndex = index;
      this.zone = "days";
      this.pickDay(index - DAYS_BACK);
    } else if (zone === "sports") {
      this.zone = "sports";
      this.pickSport(this.sportChoices[index] || null);
    } else if (zone === "leagues") {
      this.zone = "leagues";
      this.pickLeague(this.leagueChoices[index] || null);
    } else if (zone === "list") {
      this.zone = "list";
      this.listIndex = index;
      if (index === 0) this.openLeagueDialog();
      else this.openGame(this.games[index - 1]);
    } else if (zone === "dialog") {
      this.zone = "dialog";
      this.toggleLeague(index);
    } else if (zone === "strip") {
      this.stripIndex = index;
      this.zone = "strip";
      this.openStripGame();
    } else if (zone === "watch") {
      this.watchIndex = index;
      this.zone = "watch";
      this.activateWatch();
    } else if (zone === "channels") {
      this.channelIndex = index;
      this.playChannel();
    }
  },

  activateTop() {
    if (this.topIndex === 1) {
      this.toggleScores();
      return;
    }
    // All Events: its first game.
    this.pickSport(null);
  },

  openStripGame() {
    const ev = this.strip?.[this.stripIndex];
    if (!ev || ev.id === this.gameId) return;
    this.gameId = ev.id;
    this.channelIndex = 0;
    this.render();
    SportsRepository.checkGuide(ev);
  },

  activateWatch() {
    const ev = this.gameEvent();
    const kind = this.watchButtons(ev)[this.watchIndex];
    if (kind === "watch") {
      const best = this.channelGroups(ev)[0]?.[0];
      if (best) this.play(best.channel);
    } else if (kind === "recheck") {
      SportsRepository.checkGuide(ev);
    }
  },

  playChannel() {
    const group = this.channelGroups(this.gameEvent())[this.channelIndex];
    if (group) {
      this.zone = "channels";
      this.play(group[0].channel);
    }
  },

  // ---- keys -------------------------------------------------------------

  // Android's Back order: the league list -> the page; the game page -> the
  // game's row; the page -> the All Events button; the top bar -> the menu.
  consumeBackRequest() {
    clearTimeout(this.holdTimer);
    this.holdTimer = null;
    if (this.zone === "dialog") {
      this.closeLeagueDialog();
      return true;
    }
    if (this.zone === "sidebar") {
      requestAppExit();
      return true;
    }
    if (this.view === "game") {
      this.closeGame();
      return true;
    }
    if (this.zone === "top") {
      this.focusSidebar();
      return true;
    }
    this.listTop = 0;
    this.topIndex = 0;
    this.setZone("top");
    const list = this.container.querySelector(".sports-list");
    if (list) {
      list.style.webkitTransform = "translateY(0px)";
      list.style.transform = "translateY(0px)";
    }
    return true;
  },

  onKeyDown(event) {
    if (!this.container) return;
    const code = Number(event?.keyCode || 0);

    if (this.layoutPrefs?.modernSidebar && !this.sidebarExpanded) {
      if (code === KEY.DOWN) {
        this.pillIconOnly = true;
        setModernSidebarPillIconOnly(this.container, true);
      } else if (code === KEY.UP) {
        this.pillIconOnly = false;
        setModernSidebarPillIconOnly(this.container, false);
      }
    }

    if (this.zone === "sidebar") {
      const focused = this.container.querySelector(".focusable.focused");
      if (code === KEY.UP || code === KEY.DOWN) {
        event?.preventDefault?.();
        const nodes = getRootSidebarNodes(this.container, this.layoutPrefs).filter(
          (node) => node.isConnected
        );
        const index = nodes.indexOf(focused);
        const next = nodes[clamp(index + (code === KEY.UP ? -1 : 1), 0, nodes.length - 1)];
        if (next) {
          this.container
            .querySelectorAll(".focusable.focused")
            .forEach((node) => node.classList.remove("focused"));
          next.classList.add("focused");
          focusWithoutScroll(next);
        }
        return;
      }
      if (code === KEY.RIGHT) {
        event?.preventDefault?.();
        this.focusMain();
        return;
      }
      if (code === KEY.ENTER && focused && isRootSidebarNode(focused)) {
        event?.preventDefault?.();
        const action = String(focused.dataset.action || "");
        activateLegacySidebarAction(action, ROUTE);
        if (isSelectedSidebarAction(action, ROUTE)) this.focusMain();
      }
      return;
    }

    if (
      [KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(code) &&
      !allowDpadRepeat(this, event, { horizontalMs: 120, verticalMs: 70 })
    ) {
      event?.preventDefault?.();
      return;
    }

    let handled = false;
    if (this.zone === "top") handled = this.onTopKey(code);
    else if (this.zone === "days") handled = this.onDaysKey(code);
    else if (this.zone === "sports" || this.zone === "leagues") handled = this.onChipKey(code);
    else if (this.zone === "list") handled = this.onListKey(code, event);
    else if (this.zone === "dialog") handled = this.onDialogKey(code);
    else if (this.zone === "strip") handled = this.onStripKey(code);
    else if (this.zone === "watch") handled = this.onWatchKey(code);
    else if (this.zone === "channels") handled = this.onChannelKey(code);
    if (handled) event?.preventDefault?.();
  },

  onKeyUp(event) {
    const code = Number(event?.keyCode || 0);
    if ([KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(code)) resetDpadRepeat(this);
    if (code === KEY.ENTER && this.holdTimer) {
      // A short press: the game's page.
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
      if (this.zone === "list" && this.listIndex > 0) this.openGame(this.focusedEvent());
    }
  },

  onTopKey(code) {
    if (code === KEY.LEFT) {
      // Android: the first pill's Left is the way to the side menu.
      if (this.topIndex === 0) this.focusSidebar();
      else {
        this.topIndex -= 1;
        this.applyFocus();
      }
      return true;
    }
    if (code === KEY.RIGHT) {
      this.topIndex = Math.min(1, this.topIndex + 1);
      this.applyFocus();
      return true;
    }
    if (code === KEY.DOWN) {
      this.setZone(this.zoneBelow("top"));
      return true;
    }
    if (code === KEY.ENTER) {
      this.activateTop();
      return true;
    }
    return code === KEY.UP;
  },

  onDaysKey(code) {
    const last = DAYS_AHEAD + DAYS_BACK;
    if (code === KEY.LEFT || code === KEY.RIGHT) {
      this.dayIndex = clamp(this.dayIndex + (code === KEY.LEFT ? -1 : 1), 0, last);
      this.applyFocus();
      return true;
    }
    if (code === KEY.ENTER) {
      this.pickDay(this.dayIndex - DAYS_BACK);
      return true;
    }
    if (code === KEY.UP) {
      this.setZone("top");
      return true;
    }
    if (code === KEY.DOWN) {
      this.setZone(this.zoneBelow("days"));
      return true;
    }
    return false;
  },

  onChipKey(code) {
    const sports = this.zone === "sports";
    const count = sports ? this.sportChoices.length : this.leagueChoices.length;
    const key = sports ? "sportIndex" : "leagueIndex";
    if (code === KEY.LEFT || code === KEY.RIGHT) {
      this[key] = clamp(this[key] + (code === KEY.LEFT ? -1 : 1), 0, Math.max(0, count - 1));
      this.applyFocus();
      return true;
    }
    if (code === KEY.ENTER) {
      if (sports) this.pickSport(this.sportChoices[this.sportIndex] || null);
      else this.pickLeague(this.leagueChoices[this.leagueIndex] || null);
      return true;
    }
    if (code === KEY.UP) {
      this.setZone(this.zoneAbove(this.zone));
      return true;
    }
    if (code === KEY.DOWN) {
      this.setZone(this.zoneBelow(this.zone));
      return true;
    }
    return false;
  },

  onListKey(code, event) {
    if (code === KEY.UP) {
      if (this.listIndex === 0) this.setZone(this.zoneAbove("list"));
      else this.moveList(-1);
      return true;
    }
    if (code === KEY.DOWN) {
      this.moveList(1);
      return true;
    }
    // Android: neither side goes anywhere from the list.
    if (code === KEY.LEFT || code === KEY.RIGHT) return true;
    if (code === KEY.ENTER) {
      if (this.listIndex === 0) {
        this.openLeagueDialog();
        return true;
      }
      if (event?.repeat || this.holdTimer) return true;
      this.holdTimer = setTimeout(() => {
        this.holdTimer = null;
        if (!this.destroyed && this.zone === "list") this.quickWatch();
      }, HOLD_MS);
      return true;
    }
    return false;
  },

  onDialogKey(code) {
    const count = this.dialogLeagues().length;
    if (code === KEY.UP || code === KEY.DOWN) {
      this.dialogIndex = clamp(this.dialogIndex + (code === KEY.UP ? -1 : 1), 0, count - 1);
      this.applyFocus();
      return true;
    }
    if (code === KEY.ENTER) {
      this.toggleLeague(this.dialogIndex);
      return true;
    }
    return true;
  },

  onStripKey(code) {
    const count = this.strip?.length || 0;
    if (code === KEY.LEFT) {
      if (this.stripIndex === 0) this.focusSidebar();
      else {
        this.stripIndex -= 1;
        this.applyFocus();
      }
      return true;
    }
    if (code === KEY.RIGHT) {
      this.stripIndex = clamp(this.stripIndex + 1, 0, Math.max(0, count - 1));
      this.applyFocus();
      return true;
    }
    if (code === KEY.ENTER) {
      this.openStripGame();
      return true;
    }
    if (code === KEY.DOWN) {
      const ev = this.gameEvent();
      if (this.watchButtons(ev).length) this.setZone("watch");
      else if (this.channelGroups(ev).length) this.setZone("channels");
      return true;
    }
    return code === KEY.UP;
  },

  onWatchKey(code) {
    const ev = this.gameEvent();
    const count = this.watchButtons(ev).length;
    if (code === KEY.LEFT || code === KEY.RIGHT) {
      this.watchIndex = clamp(this.watchIndex + (code === KEY.LEFT ? -1 : 1), 0, count - 1);
      this.applyFocus();
      return true;
    }
    if (code === KEY.DOWN) {
      if (this.channelGroups(ev).length) {
        this.channelIndex = 0;
        this.setZone("channels");
      }
      return true;
    }
    if (code === KEY.UP) {
      if (this.strip?.length) this.setZone("strip");
      return true;
    }
    if (code === KEY.ENTER) {
      this.activateWatch();
      return true;
    }
    return false;
  },

  onChannelKey(code) {
    const groups = this.channelGroups(this.gameEvent()).slice(0, MAX_CHANNEL_CARDS);
    if (code === KEY.UP) {
      if (this.channelIndex === 0) {
        if (this.watchButtons(this.gameEvent()).length) this.setZone("watch");
        else if (this.strip?.length) this.setZone("strip");
      } else {
        this.channelIndex -= 1;
        this.applyFocus();
      }
      return true;
    }
    if (code === KEY.DOWN) {
      this.channelIndex = clamp(this.channelIndex + 1, 0, Math.max(0, groups.length - 1));
      this.applyFocus();
      return true;
    }
    if (code === KEY.ENTER) {
      this.playChannel();
      return true;
    }
    return code === KEY.LEFT || code === KEY.RIGHT;
  }
};

// The focused card's "how it was found", when its guide says nothing.
function focusedHow(match, index, screen) {
  if (screen.zone === "channels" && index === screen.channelIndex && match.score < 80)
    return `Guess: ${match.how}`;
  return "";
}
