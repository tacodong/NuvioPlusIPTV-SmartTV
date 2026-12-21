// Sports (Nuvio + IPTV): the Sports hub. The page follows the Android app's
// All Events page (SportsScreen.kt): the top bar, the day tabs, the sport row
// (and a sport's leagues), the day's games in sections (LIVE NOW, COMING UP,
// THIS WEEK, FINISHED), and beside them the highlighted game with the channels
// found for it in your playlist. Lists are TiviMate-clean: flat blocks.
//
// Keys, as on Android: OK on a game opens its channels (the game page's
// "Your channels"), holding OK watches the best one. Back: channels -> the
// game, the page -> its button in the top bar, the top bar -> the side menu.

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
import { SPORTS, homeFirst, leagueOf, orderedSides } from "../../../livetv/sports/sportsCatalog.js";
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
const CLOCK_MS = 30000;
const LIVE_REFRESH_MS = 60000;
const RENDER_DELAY_MS = 180;
const GUIDE_CHECK_DELAY_MS = 450;
// Android: holding OK on a game watches it.
const HOLD_MS = 550;
const MAX_CHANNEL_ROWS = 12;
const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };

// Where you were, kept across a trip to the player.
const memory = { day: 0, sport: null, league: null, eventId: "", zone: "", channelIndex: 0 };

const USE_12_HOUR = (() => {
  try {
    return /am|pm/i.test(new Date(2020, 0, 1, 13, 0).toLocaleTimeString());
  } catch (_) {
    return false;
  }
})();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function pad2(value) {
  return value < 10 ? `0${value}` : String(value);
}

function formatTime(ms) {
  const d = new Date(ms);
  const h = d.getHours();
  if (!USE_12_HOUR) return `${pad2(h)}:${pad2(d.getMinutes())}`;
  return `${h % 12 || 12}:${pad2(d.getMinutes())} ${h < 12 ? "AM" : "PM"}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayTabLabel(offset) {
  if (offset === -1) return "Yesterday";
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  const d = new Date(dayStart(offset) + 12 * 60 * MINUTE);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}`;
}

function longDay(offset) {
  const d = new Date(dayStart(offset) + 12 * 60 * MINUTE);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// ESPN logos at the size they're shown (Android asks the same image server).
function logoUrl(url, size) {
  const text = String(url || "");
  const m = /^https?:\/\/a\d?\.espncdn\.com(\/i\/(?:teamlogos|leaguelogos)\/[^?#]+)/i.exec(text);
  return m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${size}&h=${size}` : text;
}

function teamLogo(team, size, className) {
  if (team?.logo) {
    return `<img class="${className}" src="${escapeAttribute(logoUrl(team.logo, size * 2))}" alt="" onerror="this.style.visibility='hidden'">`;
  }
  const abbr = String(team?.abbr || team?.name || "?").slice(0, 3);
  const color = team?.color || "#2a2f3a";
  return `<span class="${className} sports-logo-text" style="background:${escapeAttribute(color)}">${escapeHtml(abbr)}</span>`;
}

function channelLogo(channel) {
  return channel?.logo
    ? `<img src="${escapeAttribute(channel.logo)}" alt="" onerror="this.style.visibility='hidden'">`
    : "";
}

function statusHtml(ev, hideScores) {
  if (ev.state === "LIVE") {
    const status = hideScores ? "" : ev.status || "";
    return `<span class="sports-live-tag">LIVE</span>${status ? `<span class="sports-status-text">${escapeHtml(status)}</span>` : ""}`;
  }
  if (ev.state === "POST")
    return `<span class="sports-status-text">${escapeHtml(hideScores ? "Ended" : ev.status || "Final")}</span>`;
  if (ev.state === "OFF")
    return `<span class="sports-status-text">${escapeHtml(ev.status || "Postponed")}</span>`;
  return `<span class="sports-time">${escapeHtml(ev.hasTime ? formatTime(ev.startMs) : "All day")}</span>`;
}

function showsScore(ev, hideScores) {
  return (
    !hideScores &&
    (ev.state === "LIVE" || ev.state === "POST") &&
    Boolean(ev.away?.score) &&
    Boolean(ev.home?.score)
  );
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
    const back = memory.zone && memory.eventId;
    this.day = back ? memory.day : 0;
    this.sport = back ? memory.sport : null;
    this.league = back ? memory.league : null;
    this.focusedId = back ? memory.eventId : "";
    this.zone = back ? memory.zone : "list";
    this.channelIndex = back ? memory.channelIndex : 0;
    this.topIndex = 0;
    this.dayIndex = this.day + DAYS_BACK;
    this.sportIndex = 0;
    this.leagueIndex = 0;
    this.listIndex = 0;
    this.listTop = 0;
    this.firstFocusDone = Boolean(back);
    this.playlistState = "";
    this.sidebarProfile = null;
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
    this.rememberPosition();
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

  rememberPosition() {
    memory.day = this.day;
    memory.sport = this.sport;
    memory.league = this.league;
    memory.eventId = this.focusedId;
    memory.zone = this.zone === "channels" || this.zone === "list" ? this.zone : "list";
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
    this.settings = SportsRepository.settings();
    this.matches = SportsRepository.matches(now);
    this.page = buildSportsPage({
      query: {
        day: this.day,
        dayStart: dayStart(this.day),
        dayEnd: dayStart(this.day + 1),
        sport: this.sport,
        league: this.league
      },
      events: SportsRepository.events(),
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
      { key: "live", label: "LIVE NOW", live: true, events: live },
      { key: "up", label: upLabel, events: upcoming },
      { key: "week", label: "THIS WEEK", events: weekLong },
      { key: "done", label: finishedLabel(this.day), events: finished }
    ].filter((section) => section.events.length);
    this.games = [];
    this.sections.forEach((section) => section.events.forEach((ev) => this.games.push(ev)));
    // Keep the highlight on the same game when the list changes under it.
    const at = this.games.findIndex((ev) => ev.id === this.focusedId);
    if (at >= 0) this.listIndex = at;
    else this.listIndex = clamp(this.listIndex, 0, Math.max(0, this.games.length - 1));
    this.focusedId = this.games[this.listIndex]?.id || "";
    this.sportChoices = [null].concat(this.page.allSports);
    this.leagueChoices =
      this.page.sportLeagues.length > 1
        ? [null].concat(this.page.sportLeagues.map((l) => l.id))
        : [];
  },

  focusedEvent() {
    return this.games?.[this.listIndex] || null;
  },

  channelGroups(ev) {
    return groupCopies(this.matches?.get(ev?.id) || []).slice(0, MAX_CHANNEL_ROWS);
  },

  // ---- render -----------------------------------------------------------

  render() {
    if (!this.container || this.destroyed) return;
    this.computePage();
    if (!this.firstFocusDone && this.games.length) {
      // Android opens on the first game (the first one on now).
      this.firstFocusDone = true;
      this.zone = "list";
    }
    this.sportIndex = Math.max(0, this.sportChoices.indexOf(this.page.sport));
    if (this.leagueChoices.length)
      this.leagueIndex = Math.max(0, this.leagueChoices.indexOf(this.page.league));
    this.dayIndex = this.zone === "days" ? this.dayIndex : this.day + DAYS_BACK;
    if (this.zone === "leagues" && !this.leagueChoices.length) this.zone = "sports";
    if (this.zone === "list" && !this.games.length) this.zone = "top";
    if (this.zone === "channels" && !this.channelGroups(this.focusedEvent()).length)
      this.zone = "list";
    this.container.innerHTML = `
      <div class="home-shell home-screen-shell sports-shell">
        ${renderRootSidebar({
          selectedRoute: ROUTE,
          profile: this.sidebarProfile,
          layout: this.layoutPrefs,
          expanded: Boolean(this.sidebarExpanded),
          pillIconOnly: Boolean(this.pillIconOnly)
        })}
        <main class="home-main sports-main">${this.renderPage()}</main>
      </div>
    `;
    ScreenUtils.indexFocusables(this.container);
    bindRootSidebarEvents(this.container, {
      currentRoute: ROUTE,
      onSelectedAction: () => this.focusMain(),
      onExpandSidebar: () => this.focusSidebar()
    });
    this.applyFocus();
    this.scheduleGuideCheck();
  },

  renderPage() {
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
          <aside class="sports-panel">${this.renderPanel()}</aside>
        </div>
        <div class="sports-hint">OK: channels  ·  Hold OK: watch it</div>
        ${this.renderStatus()}
      </div>
    `;
  },

  renderTopBar() {
    const live = this.page.liveCount;
    const scoresLabel = this.settings.hideScores ? "Scores hidden" : "Scores shown";
    return `
      <header class="sports-top">
        <div class="sports-top-pages">
          <button type="button" class="sports-pill is-selected focusable" data-zone="top" data-index="0">
            All Events${live ? `<span class="sports-pill-badge">${live}</span>` : ""}
          </button>
        </div>
        <div class="sports-top-actions">
          <button type="button" class="sports-pill focusable" data-zone="top" data-index="1">${scoresLabel}</button>
          <span class="sports-clock">${escapeHtml(formatTime(Date.now()))}</span>
        </div>
      </header>
    `;
  },

  renderDays() {
    const tabs = [];
    for (let offset = -DAYS_BACK; offset <= DAYS_AHEAD; offset += 1) {
      const index = offset + DAYS_BACK;
      tabs.push(
        `<button type="button" class="sports-day focusable${offset === this.day ? " is-selected" : ""}" data-zone="days" data-index="${index}">${escapeHtml(dayTabLabel(offset))}</button>`
      );
    }
    return `<div class="sports-days">${tabs.join("")}</div>`;
  },

  renderSportBar() {
    if (this.page.allSports.length < 1) return "";
    const chips = this.sportChoices.map((sport, index) => {
      const info = sport ? SPORTS[sport] : null;
      const label = info ? `${info.icon} ${info.label}` : "All";
      const selected = (sport || null) === (this.page.sport || null);
      return `<button type="button" class="sports-chip focusable${selected ? " is-selected" : ""}" data-zone="sports" data-index="${index}">${escapeHtml(label)}</button>`;
    });
    return `<div class="sports-chips">${chips.join("")}</div>`;
  },

  renderLeagueBar() {
    if (!this.leagueChoices.length) return "";
    const chips = this.leagueChoices.map((id, index) => {
      const label = id ? leagueOf(id)?.name || id : "All";
      const selected = (id || null) === (this.page.league || null);
      return `<button type="button" class="sports-chip focusable${selected ? " is-selected" : ""}" data-zone="leagues" data-index="${index}">${escapeHtml(label)}</button>`;
    });
    return `<div class="sports-chips sports-league-chips">${chips.join("")}</div>`;
  },

  renderList() {
    if (!this.games.length) {
      const loading = SportsRepository.isLoading() && !SportsRepository.dayLoaded(this.day);
      let text = "No games this day in the leagues shown.";
      if (loading) text = "Getting today's games…";
      else if (SportsRepository.failedAll())
        text = "Couldn't reach ESPN for scores and times. Check the internet connection.";
      else if (this.page.league)
        text = `No ${leagueOf(this.page.league)?.name || ""} games this day or in the week ahead.`;
      return `<div class="sports-empty">${escapeHtml(text)}</div>`;
    }
    let index = 0;
    const hide = Boolean(this.settings.hideScores);
    const blocks = this.sections.map((section) => {
      const rows = section.events.map((ev) => {
        const html = this.renderGameRow(ev, index, hide);
        index += 1;
        return html;
      });
      return `
        <div class="sports-section-label${section.live ? " is-live" : ""}">${escapeHtml(section.label)}<span class="sports-section-count">${section.events.length}</span></div>
        ${rows.join("")}
      `;
    });
    return `<div class="sports-list" style="-webkit-transform:translateY(${-this.listTop}px);transform:translateY(${-this.listTop}px)">${blocks.join("")}</div>`;
  },

  renderGameRow(ev, index, hideScores) {
    const league = leagueOf(ev.leagueId);
    const sides = orderedSides(ev);
    const score = showsScore(ev, hideScores);
    const ms = this.matches?.get(ev.id) || [];
    const channel = ms[0]?.channel?.name || ev.broadcasts?.[0] || "";
    let middle;
    if (sides.length === 2) {
      const lead = score
        ? Math.max(Number(sides[0].score) || 0, Number(sides[1].score) || 0)
        : null;
      const tied = score && sides[0].score === sides[1].score;
      middle = sides
        .map((side) => {
          const dim = score && !tied && (Number(side.score) || 0) < lead;
          const rank = side.collegeRank
            ? `<span class="sports-rank">${side.collegeRank}</span>`
            : "";
          return `
            <div class="sports-team${dim ? " is-dim" : ""}">
              ${teamLogo(side.team, 36, "sports-team-logo")}
              <span class="sports-team-name">${rank}${escapeHtml(side.team.name)}</span>
              ${score ? `<span class="sports-team-score">${escapeHtml(side.score)}</span>` : ""}
            </div>`;
        })
        .join("");
    } else {
      const icon = SPORTS[league?.sport || "OTHER"]?.icon || "";
      const note = ev.note || ev.subtitle || "";
      middle = `
        <div class="sports-event-title">${escapeHtml(icon)} ${escapeHtml(ev.title)}</div>
        ${note ? `<div class="sports-event-note">${escapeHtml(note)}</div>` : ""}`;
    }
    const current = index === this.listIndex;
    const focused = current && this.zone === "list";
    return `
      <div class="sports-game focusable${current ? " is-current" : ""}${focused ? " focused" : ""}${ev.state === "LIVE" ? " is-live" : ""}" data-zone="list" data-index="${index}">
        <div class="sports-game-status">${statusHtml(ev, hideScores)}</div>
        <div class="sports-game-main">${middle}</div>
        <div class="sports-game-side">
          <span class="sports-league-tag">${escapeHtml(league?.short || "")}</span>
          ${channel ? `<span class="sports-channel-tag${ms.length ? " is-mine" : ""}">${escapeHtml(channel)}</span>` : ""}
        </div>
      </div>`;
  },

  renderPanel() {
    const ev = this.focusedEvent();
    if (!ev) {
      return `<div class="sports-panel-empty">Pick a game to see its channels here.</div>`;
    }
    const league = leagueOf(ev.leagueId);
    const hide = Boolean(this.settings.hideScores);
    const sides = orderedSides(ev);
    const score = showsScore(ev, hide);
    const when = ev.hasTime
      ? `${ev.state === "PRE" ? "" : "Started "}${formatTime(ev.startMs)}`
      : ev.note || "";
    let board;
    if (sides.length === 2) {
      board = `
        <div class="sports-board">
          ${sides
            .map(
              (side) => `
            <div class="sports-board-team">
              ${teamLogo(side.team, 72, "sports-board-logo")}
              <div class="sports-board-name">${escapeHtml(side.team.fullName || side.team.name)}</div>
              ${side.record ? `<div class="sports-board-record">${escapeHtml(side.record)}</div>` : ""}
            </div>
            ${side === sides[0] ? `<div class="sports-board-middle">${score ? `<span class="sports-board-score">${escapeHtml(sides[0].score)} – ${escapeHtml(sides[1].score)}</span>` : `<span class="sports-board-vs">${homeFirst(league?.sport) ? "v" : "@"}</span>`}<span class="sports-board-status">${statusHtml(ev, hide)}</span></div>` : ""}`
            )
            .join("")}
        </div>`;
    } else {
      board = `
        <div class="sports-board sports-board-event">
          <div class="sports-board-title">${escapeHtml(ev.title)}</div>
          ${ev.subtitle ? `<div class="sports-board-sub">${escapeHtml(ev.subtitle)}</div>` : ""}
          <div class="sports-board-status">${statusHtml(ev, hide)}</div>
        </div>`;
    }
    const meta = [league?.name, when, ev.situation && !hide ? ev.situation : ""]
      .filter(Boolean)
      .join("  ·  ");
    const networks = ev.broadcasts?.length ? `TV: ${ev.broadcasts.slice(0, 4).join(", ")}` : "";
    return `
      <div class="sports-panel-head">
        <div class="sports-panel-meta">${escapeHtml(meta)}</div>
        ${board}
        ${networks ? `<div class="sports-panel-networks">${escapeHtml(networks)}</div>` : ""}
      </div>
      <div class="sports-panel-label">YOUR CHANNELS</div>
      ${this.renderChannels(ev)}
    `;
  },

  renderChannels(ev) {
    const groups = this.channelGroups(ev);
    if (!groups.length) {
      let text;
      if (this.playlistState === "none")
        text =
          "No playlist yet: add one in Live TV to watch games from here. Scores and times still show.";
      else if (this.playlistState === "loading") text = "Loading your channels…";
      else if (this.playlistState === "error")
        text = "Couldn't load your playlist. Open Live TV to check it.";
      else if (ev.state === "POST") text = "Finished.";
      else if (ev.state === "LIVE")
        text =
          "Not found in your channels yet. It's checked again every minute while this page is open.";
      else
        text =
          "Not in your channels' guides right now. Guides update during the day, so check back closer to the start.";
      return `<div class="sports-panel-note">${escapeHtml(text)}</div>`;
    }
    const now = Date.now();
    const rows = groups.map((group, index) => {
      const m = group[0];
      const p = m.program;
      const onNow = p && p.start <= now && p.end > now;
      const sure = m.score >= 80;
      const what = p ? `${onNow ? "Now: " : `${formatTime(p.start)}: `}${p.title}` : m.how;
      const copies =
        group.length > 1 ? `<span class="sports-copies">+${group.length - 1}</span>` : "";
      const focused = this.zone === "channels" && index === this.channelIndex;
      return `
        <div class="sports-channel focusable${focused ? " focused" : ""}" data-zone="channels" data-index="${index}">
          <span class="sports-channel-logo">${channelLogo(m.channel)}</span>
          <span class="sports-channel-text">
            <span class="sports-channel-name">${escapeHtml(m.channel.name)}${copies}</span>
            <span class="sports-channel-why${sure ? " is-sure" : ""}">${escapeHtml(what || "")}</span>
          </span>
          ${m.quality?.label ? `<span class="sports-quality">${escapeHtml(m.quality.label)}</span>` : ""}
        </div>`;
    });
    return `<div class="sports-channels">${rows.join("")}</div>`;
  },

  renderStatus() {
    const busy = SportsRepository.isLoading() || this.playlistState === "loading";
    if (!busy) return "";
    const text = this.playlistState === "loading" ? "Loading your channels…" : "Updating games…";
    return `<div class="sports-status">${escapeHtml(text)}</div>`;
  },

  // ---- focus ------------------------------------------------------------

  focusTarget() {
    const main = this.container?.querySelector(".sports-main");
    if (!main) return null;
    const index =
      this.zone === "top"
        ? this.topIndex
        : this.zone === "days"
          ? this.dayIndex
          : this.zone === "sports"
            ? this.sportIndex
            : this.zone === "leagues"
              ? this.leagueIndex
              : this.zone === "channels"
                ? this.channelIndex
                : this.listIndex;
    return main.querySelector(`[data-zone="${this.zone}"][data-index="${index}"]`);
  },

  applyFocus() {
    if (!this.container) return;
    if (this.zone === "sidebar") {
      this.focusSidebar();
      return;
    }
    let target = this.focusTarget();
    if (!target) {
      this.zone = this.games?.length ? "list" : "top";
      if (this.zone === "top") this.topIndex = 0;
      target = this.focusTarget();
    }
    this.container.querySelectorAll(".focusable.focused").forEach((node) => {
      if (node !== target) node.classList.remove("focused");
    });
    this.container.querySelectorAll(".sports-game.is-current").forEach((node) => {
      if (node !== target) node.classList.remove("is-current");
    });
    if (!target) return;
    target.classList.add("focused");
    if (this.zone === "list") target.classList.add("is-current");
    focusWithoutScroll(target);
    this.keepInView(target);
    if (!this.layoutPrefs?.modernSidebar) setLegacySidebarExpanded(this.container, false);
  },

  // The list and the chip rows move under a still highlight.
  keepInView(target) {
    if (this.zone === "list") {
      const viewport = this.container.querySelector(".sports-list-viewport");
      const list = this.container.querySelector(".sports-list");
      if (!viewport || !list) return;
      const height = viewport.clientHeight || 600;
      const top = target.offsetTop;
      const bottom = top + target.offsetHeight;
      // Room for the section label above the first row of a section.
      const margin = 64;
      let next = this.listTop;
      if (top - margin < next) next = Math.max(0, top - margin);
      if (bottom + 24 > next + height) next = bottom + 24 - height;
      if (this.listIndex === 0) next = 0;
      if (next !== this.listTop) {
        this.listTop = next;
        const value = `translateY(${-next}px)`;
        list.style.webkitTransform = value;
        list.style.transform = value;
      }
      return;
    }
    const row = target.parentNode;
    if (!row || !(this.zone === "days" || this.zone === "sports" || this.zone === "leagues"))
      return;
    const width = row.clientWidth || 0;
    const left = target.offsetLeft;
    const right = left + target.offsetWidth;
    const current = Number(row.dataset.shift || 0);
    let shift = current;
    if (left - 24 < shift) shift = Math.max(0, left - 24);
    if (right + 24 > shift + width) shift = right + 24 - width;
    if (shift !== current) {
      row.dataset.shift = String(shift);
      Array.from(row.children).forEach((child) => {
        child.style.webkitTransform = `translateX(${-shift}px)`;
        child.style.transform = `translateX(${-shift}px)`;
      });
    }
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

  // Back from the side menu: the page's own button in the top bar.
  focusMain() {
    if (this.layoutPrefs?.modernSidebar && this.sidebarExpanded) {
      this.sidebarExpanded = false;
      setModernSidebarExpanded(this.container, false);
    }
    this.zone = this.games?.length ? "list" : "top";
    this.topIndex = 0;
    this.applyFocus();
  },

  onSidebarReselect() {
    this.focusMain();
  },

  setZone(zone) {
    this.zone = zone;
    if (zone === "channels")
      this.channelIndex = clamp(
        this.channelIndex,
        0,
        Math.max(0, this.channelGroups(this.focusedEvent()).length - 1)
      );
    if (zone === "days") this.dayIndex = this.day + DAYS_BACK;
    this.applyFocus();
  },

  // Down from the bars above the list: the next row that's there.
  zoneBelow(zone) {
    const order = ["top", "days", "sports", "leagues", "list"];
    for (let i = order.indexOf(zone) + 1; i < order.length; i += 1) {
      const next = order[i];
      if (next === "sports" && this.page.allSports.length < 1) continue;
      if (next === "leagues" && !this.leagueChoices.length) continue;
      if (next === "list" && !this.games.length) continue;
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
    const ev = this.focusedEvent();
    if (!ev || ev.state === "POST") return;
    this.guideTimer = setTimeout(() => {
      this.guideTimer = null;
      if (!this.destroyed) SportsRepository.checkGuide(ev);
    }, GUIDE_CHECK_DELAY_MS);
  },

  pickDay(offset) {
    this.day = clamp(Number(offset) || 0, -DAYS_BACK, DAYS_AHEAD);
    this.focusedId = "";
    this.listIndex = 0;
    this.listTop = 0;
    this.league = null;
    this.ensureDay();
    this.render();
  },

  pickSport(sport) {
    this.sport = sport;
    this.league = null;
    this.focusedId = "";
    this.listIndex = 0;
    this.listTop = 0;
    this.render();
    // Picking a filter puts the highlight on its first game.
    if (this.games.length) this.setZone("list");
  },

  pickLeague(id) {
    this.league = id;
    this.focusedId = "";
    this.listIndex = 0;
    this.listTop = 0;
    this.render();
    if (this.games.length) this.setZone("list");
  },

  toggleScores() {
    SportsRepository.updateSettings({ hideScores: !this.settings.hideScores });
    this.render();
  },

  openChannels() {
    const ev = this.focusedEvent();
    if (!ev) return;
    if (this.channelGroups(ev).length) {
      this.channelIndex = 0;
      this.setZone("channels");
      return;
    }
    SportsRepository.checkGuide(ev);
  },

  play(channel) {
    const params = channel ? SportsRepository.playbackParams(channel) : null;
    if (!params) return;
    this.rememberPosition();
    Router.navigate("player", params);
  },

  // Holding OK on a game: its best channel.
  quickWatch() {
    const best = this.channelGroups(this.focusedEvent())[0]?.[0];
    if (best) this.play(best.channel);
    else this.openChannels();
  },

  moveList(delta) {
    if (!this.games.length) return;
    const next = clamp(this.listIndex + delta, 0, this.games.length - 1);
    if (next === this.listIndex) return;
    this.listIndex = next;
    this.focusedId = this.games[next].id;
    this.channelIndex = 0;
    // Only the panel changes with the highlight.
    const panel = this.container.querySelector(".sports-panel");
    if (panel) panel.innerHTML = this.renderPanel();
    this.applyFocus();
    this.scheduleGuideCheck();
  },

  async handleClick(event) {
    const target = event?.target?.closest?.("[data-zone]");
    if (!target || !this.container?.contains(target)) return;
    const zone = target.dataset.zone;
    const index = Number(target.dataset.index || 0);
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
      if (index === this.listIndex && this.zone === "list") {
        this.openChannels();
        return;
      }
      this.zone = "list";
      this.moveList(index - this.listIndex);
    } else if (zone === "channels") {
      const group = this.channelGroups(this.focusedEvent())[index];
      if (group) this.play(group[0].channel);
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

  // ---- keys -------------------------------------------------------------

  // Android's Back order: a game's channels -> the game; anywhere on the page
  // -> the page's button in the top bar; the top bar -> the side menu.
  consumeBackRequest() {
    clearTimeout(this.holdTimer);
    this.holdTimer = null;
    if (this.zone === "channels") {
      this.setZone("list");
      return true;
    }
    if (this.zone === "sidebar") {
      requestAppExit();
      return true;
    }
    if (this.zone === "top") {
      this.focusSidebar();
      return true;
    }
    this.topIndex = 0;
    this.setZone("top");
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
    else if (this.zone === "channels") handled = this.onChannelKey(code);
    if (handled) event?.preventDefault?.();
  },

  onKeyUp(event) {
    const code = Number(event?.keyCode || 0);
    if ([KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(code)) resetDpadRepeat(this);
    if (code === KEY.ENTER && this.holdTimer) {
      // A short press: the game's channels.
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
      if (this.zone === "list") this.openChannels();
    }
  },

  onTopKey(code) {
    if (code === KEY.LEFT) {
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
      if (code === KEY.LEFT && this.dayIndex === 0) {
        this.focusSidebar();
        return true;
      }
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
      if (code === KEY.LEFT && this[key] === 0) {
        this.focusSidebar();
        return true;
      }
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
    if (code === KEY.RIGHT) {
      if (this.channelGroups(this.focusedEvent()).length) {
        this.channelIndex = 0;
        this.setZone("channels");
      }
      return true;
    }
    if (code === KEY.LEFT) {
      // Android: Left from the page's edge goes up to the top bar.
      this.topIndex = 0;
      this.setZone("top");
      return true;
    }
    if (code === KEY.ENTER) {
      if (event?.repeat || this.holdTimer) return true;
      this.holdTimer = setTimeout(() => {
        this.holdTimer = null;
        if (!this.destroyed && this.zone === "list") this.quickWatch();
      }, HOLD_MS);
      return true;
    }
    return false;
  },

  onChannelKey(code) {
    const groups = this.channelGroups(this.focusedEvent());
    if (code === KEY.UP || code === KEY.DOWN) {
      this.channelIndex = clamp(
        this.channelIndex + (code === KEY.UP ? -1 : 1),
        0,
        Math.max(0, groups.length - 1)
      );
      this.applyFocus();
      return true;
    }
    if (code === KEY.LEFT) {
      this.setZone("list");
      return true;
    }
    if (code === KEY.ENTER) {
      const group = groups[this.channelIndex];
      if (group) this.play(group[0].channel);
      return true;
    }
    return code === KEY.RIGHT;
  }
};
