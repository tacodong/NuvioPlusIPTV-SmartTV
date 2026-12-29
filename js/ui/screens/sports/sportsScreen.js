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
import { sportIcon } from "./mysports/sportsPageIcons.js";
import { openMySports } from "./mysports/mySportsPage.js";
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
import {
  bandColor,
  matchCard,
  patchMatchCard,
  spotlightTable,
  clamp,
  dayTabLabel,
  formatTime,
  fullDate,
  guideLine,
  icon,
  leagueMark,
  modernScoreBand,
  showsScore,
  teamColor,
  teamLogo
} from "./sportsParts.js";
import { LiveTvGuide } from "../../../livetv/data/liveTvGuide.js";
import { LiveTvSetupSync } from "../../../livetv/sync/liveTvSetupSyncService.js";
import { SportsExtensions, ask } from "./sportsExtensions.js";
import {
  SportsVideoWindow as video,
  SPORTS_VIDEO_RECTS as VIDEO_SLOTS
} from "../../../livetv/sports/sportsVideoWindow.js";
import { isLockedParams, unlockParams } from "../livetv/liveTvLockGate.js";
import "./sportsExtensionList.js";
import { gameGlyph, gameHeading } from "./gametabs/gameHeader.js";
import { orderCustomized } from "../../../livetv/sports/sportsChannelSort.js";
import { channelWindow, feedRow } from "./channels/gameChannelRows.js";
import { autoplayChannel, cancelAutoplay, openChannelOptions } from "./channels/sportsChannels.js";
import { gameAutoplay, gameAutoplayChecks } from "./mysports/mySportsSettings.js";
import {
  ufcPageData,
  ufcCardTitle,
  footballMenu,
  countryBlocks,
  leagueOrigin,
  UFC_LEAGUE_ID,
  ufcHasRealTime
} from "../../../livetv/sports/sportsCurated.js";
import { SportsMyFeed } from "../../../livetv/sports/sportsTeams.js";
import { LiveTvSources } from "../../../livetv/data/liveTvSources.js";
import {
  playbackParamsFor,
  resolveMatch,
  rememberWorkingChannel,
  SportsWatchLaunch
} from "../../../livetv/sports/sportsWatch.js";
import { hasStandingsFeed } from "../../../livetv/sports/sportsStandings.js";
import { latestScoring } from "./sportsParts.js";
import { SportsFollows } from "../../../livetv/sports/sportsFollows.js";
import { highlightTile, shelfClips } from "./replays/sportsReplaysExtension.js";
import { playReplay } from "./replays/sportsReplayPlayer.js";
import {
  followsEmpty,
  moveRow as moveFollowRow,
  reminderFor
} from "../../../livetv/sports/sportsFollowsModel.js";

const MY_SPORTS_PAGE = "mySports";
import { groupCopies } from "../../../livetv/sports/sportsMatcher.js";
import {
  SPORTS,
  homeFirst,
  allLeagues,
  isShown,
  leagueOf,
  orderedSides,
  orderedLeagues,
  regionOf
} from "../../../livetv/sports/sportsCatalog.js";
import { buildSportsPage } from "../../../livetv/sports/sportsPage.js";
import {
  DAYS_AHEAD,
  DAYS_BACK,
  SportsRepository,
  dayStart
} from "../../../livetv/sports/sportsRepository.js";

const ROUTE = "sports";
const CLOCK_MS = 30000;
const LIVE_REFRESH_MS = 60000;
const RENDER_DELAY_MS = 180;
const GUIDE_CHECK_DELAY_MS = 450;
// Android: OK held for the long-press time watches the game.
const HOLD_MS = 500;
// The focused row's centre sits this far down the list (measured on Android).
const HUB_ROW_HEIGHT = 358;
const HUB_WINDOW = 4;
const UFC_WINDOW = 10; // the posters are narrower than the game cards

// Every league, a sport at a time (the Edit League List order).
const SPORT_KEYS = Object.keys(SPORTS);
// Asked each time: leagues from schedules arrive after the start.
function leaguesBySport() {
  return allLeagues()
    .map((league, index) => ({ league, index }))
    .sort(
      (a, b) =>
        SPORT_KEYS.indexOf(a.league.sport) - SPORT_KEYS.indexOf(b.league.sport) || a.index - b.index
    )
    .map((entry) => entry.league);
}
const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };

// The remote's Play/Pause keys (webOS 415/19, Tizen 10252, keyboards 179).
function mediaKey(event) {
  const key = String(event?.key || "");
  const code = Number(event?.originalKeyCode || event?.keyCode || 0);
  if (key === "MediaPlayPause" || code === 179 || code === 10252) return "toggle";
  if (key === "MediaPlay" || code === 415) return "play";
  if (key === "MediaPause" || code === 19) return "pause";
  return "";
}

// Where you were, kept across a trip to the player.
const memory = {
  view: "",
  day: 0,
  sport: null,
  league: null,
  eventId: "",
  gameZone: "",
  channelIndex: 0,
  pageId: "",
  gameFrom: null,
  tabId: "overview"
};
// Edit League List (Android LeaguesPicker), as a dialog.
const LEAGUE_DIALOG = {
  league: true,
  render: () => SportsScreen.renderLeagueDialog(),
  onKey: (_host, code) => SportsScreen.onDialogKey(code),
  onClick: (_host, el) => SportsScreen.toggleLeague(Number(el.dataset.pos || 0)),
  onClose: () => SportsScreen.leaguesChanged()
};
// Each page's own state, kept while the app runs.
const pageStates = {};
const NOTICE_MS = 3000;

export const SportsScreen = {
  container: null,

  async mount(params = {}, context = {}) {
    this.container = document.getElementById("sports");
    ScreenUtils.show(this.container);
    this.destroyed = false;
    this.layoutPrefs = LayoutPreferences.get();
    this.sidebarExpanded = false;
    this.pillIconOnly = false;
    this.settings = SportsRepository.settings();
    this.lastScoresAt = 0;
    const back = Boolean(memory.view && (memory.eventId || memory.view === "page"));
    this.day = back ? memory.day : 0;
    this.sport = back ? memory.sport : null;
    this.league = back ? memory.league : null;
    this.focusedId = back ? memory.eventId : "";
    this.view = back ? memory.view : "hub";
    this.gameId = this.view === "game" ? memory.eventId : "";
    this.openedEvent = back ? memory.openedEvent : null;
    this.pageId = back ? memory.pageId : "";
    this.gameFrom = back ? memory.gameFrom : null;
    this.pageFrom = back ? memory.pageFrom || null : null;
    this.tabId = back ? memory.tabId || "channels" : "channels";
    if (this.view === "game") this.zone = memory.gameZone || "channels";
    else if (this.view === "page") this.zone = "page";
    else this.zone = back ? "list" : "days";
    this.browseLeagues = false;
    this.directoryReturn = false;
    this.ufcDetail = null;
    this.panelId = "";
    this.host = this.makeHost();
    this.dialog = null;
    this.tabIndex = 0;
    this.actionIndex = 0;
    this.leftZone = "";
    this.channelIndex = back ? memory.channelIndex : 0;
    this.topIndex = 0;
    this.dayIndex = this.day + DAYS_BACK;
    this.sportIndex = 0;
    this.leagueIndex = 0;
    this.listIndex = 1;
    this.listTop = 0;
    this.hubCols = {};
    this.stripIndex = 0;
    this.watchIndex = 0;
    this.dialogIndex = 0;
    this.dialogTop = 0;
    this.firstFocusDone = back;
    // Until you move, the highlight stays on the first game while more
    // leagues arrive (Android focuses the first row once the day is in).
    this.pinFirst = !back;
    this.playlistState = "";
    memory.view = "";
    // The last known picture stays until the new one is in, so the menu doesn't jump.
    getSidebarProfileState({ cacheOnly: true })
      .then((profile) => {
        if (!profile || this.destroyed || Router.getCurrent() !== ROUTE) return;
        const changed = JSON.stringify(profile) !== JSON.stringify(this.sidebarProfile);
        this.sidebarProfile = profile;
        if (changed) this.render();
      })
      .catch(() => {});
    if (!this.clickBound) {
      this.clickBound = (event) => this.handleClick(event);
      this.container.addEventListener("click", this.clickBound);
    }
    // Back from full screen: what played in the window plays there again.
    this.returnParams =
      params?.sportsVideoReturn || context?.previousRoute !== "player"
        ? params
        : { ...params, sportsVideoReturn: video.returnToken() };
    // "Open full game page" from the player's game panel or Multiview: that
    // game, once it's loaded.
    this.openOnLoad = SportsWatchLaunch.takeOpenGame() || params?.openEventId || "";
    // Android opens on My Sports once you follow something.
    if (!back && !this.openOnLoad && !followsEmpty(SportsFollows.get())) {
      const mine = SportsExtensions.pages.find((page) => page.id === MY_SPORTS_PAGE);
      if (mine) {
        this.view = "page";
        this.pageId = mine.id;
        this.zone = "page";
        this.pinFirst = false;
        this.firstFocusDone = true;
      }
    }
    this.playingEventId = back ? memory.playingEventId || "" : "";
    this.pendingWatch = null;
    video.attach();
    this.videoUnsubscribe = video.subscribe(() => {
      if (video.state === "playing")
        rememberWorkingChannel(this.playingEventId, video.current()?.id);
      this.scheduleRender();
    });
    this.ufcUnsubscribe = SportsMyFeed.subscribe(() => {
      if (this.league === UFC_LEAGUE_ID) this.scheduleRender(true);
    });
    this.repoUnsubscribe = SportsRepository.subscribe(() => this.scheduleRender(true));
    this.guideUnsubscribe = LiveTvGuide.subscribe(() => this.scheduleRender(true));
    this.clockTimer = setInterval(() => this.scheduleRender(true), CLOCK_MS);
    this.liveTimer = setInterval(() => void SportsRepository.refreshLive(), LIVE_REFRESH_MS);
    this.render();
    void SportsRepository.load();
    this.ensureDay();
    void this.loadPlaylist();
  },

  cleanup() {
    this.stopAutoplay();
    this.ufcUnsubscribe?.();
    this.destroyed = true;
    resetDpadRepeat(this);
    clearTimeout(this.renderTimer);
    clearTimeout(this.guideTimer);
    clearTimeout(this.panelTimer);
    clearTimeout(this.directoryHold);
    clearTimeout(this.holdTimer);
    clearTimeout(this.noticeTimer);
    clearInterval(this.clockTimer);
    clearInterval(this.liveTimer);
    this.renderTimer = null;
    this.guideTimer = null;
    this.holdTimer = null;
    this.repoUnsubscribe?.();
    this.guideUnsubscribe?.();
    this.videoUnsubscribe?.();
    this.videoUnsubscribe = null;
    video.stop();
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
    memory.gameZone = this.view === "game" && this.zone !== "dialog" ? this.zone : "tabs";
    memory.openedEvent = this.openedEvent;
    memory.channelIndex = this.channelIndex;
    memory.pageId = this.pageId;
    memory.gameFrom = this.gameFrom;
    memory.pageFrom = this.pageFrom;
    memory.tabId = this.tabId;
    memory.playingEventId = this.playingEventId;
  },

  // ---- data -------------------------------------------------------------

  async loadPlaylist() {
    // Live TV (fork): a TV with no playlist yet may get one from Setup Sync.
    const synced = LiveTvSetupSync.syncOnOpen();
    if (!LiveTvSources.forSports().length && synced) await synced;
    if (this.destroyed) return;
    if (!LiveTvSources.forSports().length) {
      this.playlistState = "none";
      this.scheduleRender();
      return;
    }
    if (SportsRepository.sportsChannels().channels.length) {
      this.playlistState = "ready";
      this.render();
      this.restoreVideo();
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
    this.restoreVideo();
  },

  // ---- the video window (Android VideoSlot) ----------------------------------

  // Games play in a window beside the list (setting videoWindow, on unless
  // turned off), once there's a playlist.
  windowInUse() {
    return this.settings.videoWindow !== false && this.playlistState === "ready";
  },

  // Back from full screen: the same channel carries on in the window.
  restoreVideo() {
    if (this.destroyed || !this.windowInUse() || !this.returnParams?.sportsVideoReturn) return;
    const rect = this.slotRect();
    if (!rect) return;
    const params = this.returnParams;
    this.returnParams = null;
    video.restore(params, rect);
  },

  // Where the window's slot is, in the app's 1920 x 1080 pixels.
  slotRect() {
    const slot = this.container?.querySelector(
      this.view === "game" ? ".sports-game-sheet .sports-video-slot" : ".sports-video-slot"
    );
    const app = document.getElementById("app");
    if (!slot || !app) return null;
    const r = slot.getBoundingClientRect();
    const a = app.getBoundingClientRect();
    if (!r.width || !a.width) return null;
    const scale = a.width / (app.offsetWidth || a.width);
    return {
      x: (r.left - a.left) / scale,
      y: (r.top - a.top) / scale,
      width: r.width / scale,
      height: r.height / scale
    };
  },

  // After each redraw: the picture follows its slot; no slot, no picture.
  placeVideo() {
    if (!video.current()) return;
    const rect = this.windowInUse() ? this.slotRect() : null;
    if (rect) video.move(rect);
    else {
      video.stop();
      this.playingEventId = "";
    }
  },

  playInWindow(channel, ev) {
    const rect = this.slotRect() || VIDEO_SLOTS[this.view === "game" ? "game" : "hub"];
    const params = SportsRepository.playbackParams(channel);
    if (!params) return false;
    if (isLockedParams(params)) {
      // What plays now goes on until the PIN is right.
      void unlockParams(params).then((open) => {
        if (open && !this.destroyed) this.playInWindow(channel, ev);
      });
      return true;
    }
    const previous = this.playingEventId;
    this.playingEventId = ev?.id || "";
    if (!video.play(channel, { rect, params })) {
      this.playingEventId = previous;
      return false;
    }
    this.render();
    return true;
  },

  // OK on the playing channel again: full screen (Android).
  fullScreen(channel) {
    this.rememberPosition();
    if (!video.goFullScreen(channel)) this.play(channel);
  },

  // Holding OK on a game when no channel has it yet: it starts once one does
  // (up to 10 minutes; Android).
  checkPendingWatch() {
    const want = this.pendingWatch;
    if (!want) return;
    if (Date.now() > want.until || !this.windowInUse()) {
      this.pendingWatch = null;
      return;
    }
    const ev = (this.allEvents || []).find((e) => e.id === want.id);
    const best = ev && this.bestMatch(ev);
    if (!best) return;
    this.pendingWatch = null;
    this.playInWindow(best.channel, ev);
  },

  videoSlotInner() {
    const state = video.state;
    if (video.current() && (state === "playing" || state === "paused"))
      return state === "paused" ? `<div class="sports-video-paused">${icon("pause")}</div>` : "";
    if (video.current() && state === "starting")
      return `<div class="sports-video-idle"><div class="sports-video-idle-title">Starting ${escapeHtml(video.current().name || "")}…</div></div>`;
    if (state === "error")
      return `<div class="sports-video-idle"><div class="sports-video-idle-title">Couldn't play this channel</div><div class="sports-video-idle-note">Try another of the game's channels.</div></div>`;
    return `
      <div class="sports-video-idle">
        <div class="sports-video-idle-icon">${icon("play")}</div>
        <div class="sports-video-idle-title">Pick a game to watch here</div>
        <div class="sports-video-idle-note">Hold OK on a game, or open it and pick a channel</div>
      </div>`;
  },

  // The hub's right side with the window (Android VideoSlot + NowPlayingPanel).
  renderVideoSide() {
    const playing = video.current();
    const ev =
      playing &&
      (this.allEvents || [])
        .concat(SportsMyFeed.events())
        .find((e) => e.id === this.playingEventId);
    let panel;
    if (playing && ev) {
      const others = this.gameGroups(ev)
        .map((group) => group[0].channel)
        .filter((c) => c.id !== playing.id)
        .slice(0, 2)
        .map((c) => c.name);
      const scoring = latestScoring(this.host, ev);
      panel = `
        ${modernScoreBand(ev, Boolean(this.settings.hideScores), this.now)}
        ${scoring ? `<div class="sports-card-box sports-watching"><div class="sports-watching-label">Latest scoring</div><div>${escapeHtml(scoring)}</div></div>` : ""}
        <div class="sports-card-box sports-watching">
          <div class="sports-watching-label">WATCHING ON</div>
          <div class="sports-watching-name">${escapeHtml(playing.name)}</div>
          ${others.length ? `<div class="sports-watching-also">Also on ${escapeHtml(others.join(", "))}</div>` : ""}
        </div>`;
    } else {
      const text = playing
        ? "Playing a channel that isn't showing a game from this page."
        : "Hold OK on a game to watch it here while you browse. OK opens the game info.";
      panel = `<div class="sports-card-box sports-now-playing">${escapeHtml(text)}</div>`;
    }
    return `<div class="sports-hub-now mui-strong">NOW PLAYING</div><div class="sports-hub-video-actions">${["Full screen", ...(ev ? ["Game page"] : []), "Stop"].map((label) => `<button class="sports-pill focusable" data-zone="videoSide" data-pos="${label === "Full screen" ? 0 : label === "Game page" ? 1 : 2}">${label}</button>`).join("")}</div>${panel}`;
  },

  // The game page's top left with the window: the picture and the teams small
  // beside it (Android GamePreviewHeader).
  activateVideoSide(index) {
    const channel = video.current();
    if (!channel) return;
    if (index === 0) this.fullScreen(channel);
    else if (index === 1)
      this.openGame(
        this.allEvents.concat(SportsMyFeed.events()).find((ev) => ev.id === this.playingEventId)
      );
    else {
      this.zone = "list";
      video.stop();
      this.render();
    }
  },

  renderGameVideo(ev) {
    const hide = Boolean(this.settings.hideScores);
    const sides = orderedSides(ev);
    const score = showsScore(ev, hide);
    const teams = sides
      .map(
        (side) => `
        <div class="sports-mini-team">
          ${teamLogo(side.team, 44, "sports-mini-logo")}
          <span class="sports-mini-text">
            <span class="sports-mini-name">${escapeHtml(side.team.abbr && side.team.abbr.length <= 5 ? side.team.abbr : side.team.name)}</span>
            ${side.record && !hide ? `<span class="sports-mini-record">${escapeHtml(side.record)}</span>` : ""}
          </span>
          ${score && side.score != null ? `<span class="sports-mini-score">${escapeHtml(side.score)}</span>` : ""}
        </div>`
      )
      .join("");
    let state;
    if (ev.state === "LIVE")
      state = `<div class="sports-mini-state is-live">${icon("dot")}${escapeHtml(hide ? "LIVE" : ev.status || "LIVE")}</div>`;
    else if (ev.state === "POST")
      state = `<div class="sports-mini-state">${escapeHtml(hide ? "Over" : "Final")}</div>`;
    else
      state = `<div class="sports-mini-state">${escapeHtml(ev.hasTime ? formatTime(ev.startMs) : ev.note || "")}</div>`;
    return `
      <div class="sports-game-top">
        <div class="sports-video-slot is-game">${this.videoSlotInner()}</div>
        <div class="sports-mini-teams">${sides.length ? teams : `<div class="sports-mini-name">${escapeHtml(ev.title)}</div>`}${state}</div>
      </div>`;
  },

  // The two teams' colours across the top of the game page (Android TeamColourWash).
  renderWash(ev) {
    const sides = orderedSides(ev);
    if (sides.length !== 2) return "";
    const a = bandColor(teamColor(sides[0].team)).join(",");
    const b = bandColor(teamColor(sides[1].team)).join(",");
    return `<div class="sports-wash" style="background:-webkit-linear-gradient(left, rgba(${a},0.78), rgba(${a},0.3) 38%, rgba(${b},0.3) 62%, rgba(${b},0.78));background:linear-gradient(90deg, rgba(${a},0.78), rgba(${a},0.3) 38%, rgba(${b},0.3) 62%, rgba(${b},0.78))"></div>`;
  },

  // Days further out are asked for when you open them.
  ensureDay() {
    if (!SportsRepository.dayLoaded(this.day)) void SportsRepository.loadDays([this.day]);
  },

  scheduleRender(patch = false) {
    if (this.destroyed) return;
    this.patchPending = this.renderTimer ? this.patchPending && patch : patch;
    if (this.renderTimer) return;
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      if (!this.destroyed && !(this.patchPending && this.patchScores())) this.render();
    }, RENDER_DELAY_MS);
  },

  structure() {
    return JSON.stringify([
      this.view,
      this.day,
      this.sport,
      this.league,
      this.browseLeagues,
      this.directoryExpanded,
      this.settings.hideScores,
      this.settings.cardStyle,
      this.sportChoices,
      this.leagueChoices,
      this.playlistState,
      this.view === "hub" ? this.sections.map((r) => [r.key, r.events.map((ev) => ev.id)]) : null,
      this.view === "game" ? [this.gameId, this.gameEvent()?.state] : null
    ]);
  },

  patchScores() {
    if (!this.container || this.openOnLoad || this.dialog || !this.renderedStructure) return false;
    this.computePage();
    if (this.structure() !== this.renderedStructure) return false;
    const clock = this.container.querySelector(".sports-clock");
    if (clock) clock.textContent = formatTime(this.now);
    const status = this.container.querySelector(".sports-status");
    if (status) status.textContent = this.statusText();
    if (this.view === "hub") {
      const list = this.container.querySelector(".sports-list");
      if (!list) return false;
      list.querySelectorAll("[data-match-id]").forEach((node) => {
        const ev = this.games[Number(node.dataset.pos) - 1];
        if (ev?.id === node.dataset.matchId)
          patchMatchCard(node, this.renderGameCard(ev, Number(node.dataset.pos)));
      });
      this.patchSide();
    } else if (this.view === "game") {
      const ev = this.gameEvent();
      if (!ev || this.gameSheetSignature(ev) !== this.sheetSignature || !this.patchSheetNotes())
        return false;
    } else {
      const page = this.currentPage();
      const root = this.container.querySelector(".sports-page-body");
      if (
        !page?.refresh ||
        !ask(() => page.refresh(this.host, this.pageState(page.id), root), false)
      )
        return false;
    }
    this.scheduleGuideCheck();
    if (this.pendingWatch) setTimeout(() => this.checkPendingWatch(), 0);
    return true;
  },

  computePage() {
    const now = Date.now();
    this.now = now;
    this.settings = SportsRepository.settings();
    this.matches = SportsRepository.matches(now);
    const events = SportsRepository.events();
    if (events !== this.allEvents && events.length) this.lastScoresAt = now;
    if (events !== this.allEvents || !this.leagueArt) {
      this.leagueArt = new Map();
      events.forEach((ev) => {
        if (ev.leagueLogo) this.leagueArt.set(ev.leagueId, ev.leagueLogo);
      });
    }
    this.allEvents = events;
    const ordered = orderedLeagues(this.settings);
    const visible = ordered.filter((l) => isShown(l, this.settings));
    const overrides =
      this.league && !visible.some((l) => l.id === this.league)
        ? {
            ...this.settings,
            hiddenLeagues: (this.settings.hiddenLeagues || [])
              .filter((id) => id !== this.league)
              .concat(`+${this.league}`)
          }
        : this.settings;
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
      settings: overrides,
      follows: SportsFollows.get(),
      now
    });
    const filtered = (events) =>
      events.filter((ev) => {
        const league = leagueOf(ev.leagueId);
        return (
          (!this.sport || league?.sport === this.sport) &&
          (!this.league || this.league === ev.leagueId) &&
          (this.sport !== "FIGHTING" ||
            (ev.startMs >= dayStart(this.day) && ev.startMs < dayStart(this.day + 1)))
        );
      });
    const { live, upcoming, weekLong, finished } = this.page.sections;
    const ufc = this.league === UFC_LEAGUE_ID;
    this.ufcData = ufc ? ufcPageData(this.allEvents.concat(SportsMyFeed.events())) : null;
    this.sections = [
      { key: "live", label: "Live matches", events: filtered(live) },
      { key: "week", label: "This week", events: filtered(weekLong) },
      {
        key: "up",
        label: "Upcoming events",
        events: filtered(upcoming).filter(
          (ev) =>
            ev.state !== "PRE" || !ev.hasTime || ev.startMs >= now - 3 * 3600000 || this.day < 0
        )
      },
      { key: "done", label: "Finished", events: filtered(finished) }
    ].filter((row) => row.events.length);
    if (ufc) {
      const { next, shown } = this.ufcData;
      this.sections = [];
      if (next) this.sections.push({ key: "ufc-next", label: "", events: [next] });
      if (shown.length) this.sections.push({ key: "ufc-events", label: "Events", events: shown });
    }
    this.games = [];
    this.sections.forEach((row) => {
      row.start = this.games.length + 1;
      this.games = this.games.concat(row.events);
    });
    // The list: the leagues bar, then the games. Keep the highlight on its game.
    const at = this.games.findIndex((ev) => ev.id === this.focusedId);
    if (this.pinFirst && this.view === "hub" && this.zone === "list" && this.games.length)
      this.listIndex = 1;
    else if (at >= 0) this.listIndex = at + 1;
    else this.listIndex = clamp(this.listIndex, 0, this.games.length);
    this.focusedId = this.games[this.listIndex - 1]?.id || "";
    this.sportChoices = [null].concat(this.page.allSports);
    const leagues = visible.filter((league) => league.sport === this.sport);
    this.leagueChoices = leagues.length ? [null].concat(leagues.map((league) => league.id)) : [];
  },

  focusedEvent() {
    return this.games?.[this.listIndex - 1] || null;
  },

  gameEvent() {
    if (!this.gameId) return null;
    const found = (this.allEvents || []).find((ev) => ev.id === this.gameId);
    if (found) return found;
    // A game a feature gave us that isn't in the day's lists (My Sports rows).
    return this.openedEvent?.id === this.gameId ? this.openedEvent : null;
  },

  channelGroups(ev) {
    return groupCopies(this.matches?.get(ev?.id) || []);
  },

  // ---- render -----------------------------------------------------------

  render() {
    if (!this.container || this.destroyed) return;
    this.computePage();
    if (this.view === "game" && !this.gameEvent()) this.view = "hub";
    if (this.view === "page" && !this.currentPage()) this.view = "hub";
    if (this.view === "page") {
      if (this.zone !== "top" && this.zone !== "dialog" && this.zone !== "sidebar")
        this.zone = "page";
    } else if (this.view === "hub") {
      if (this.openOnLoad) {
        const wanted = (this.allEvents || []).find((e) => e.id === this.openOnLoad);
        if (wanted) {
          this.openOnLoad = "";
          this.firstFocusDone = true;
          this.focusedId = wanted.id;
          this.openGame(wanted);
          return;
        }
      }
      if (!this.firstFocusDone && this.games.length) this.firstFocusDone = true;
      this.sportIndex = Math.max(0, this.sportChoices.indexOf(this.page.sport));
      if (this.zone !== "leagues") this.leagueIndex = 0;
      this.dayIndex = this.zone === "days" ? this.dayIndex : this.day + DAYS_BACK;
      if (this.zone === "leagues" && !this.leagueChoices.length) this.zone = "days";
    } else {
      if (this.wantColumn && this.zone !== "column" && this.gameColumn(this.gameEvent()))
        this.zone = "column";
      this.fixGameZone();
    }
    this.renderedStructure = this.structure();
    this.container.innerHTML = `
      <div class="home-shell home-screen-shell sports-shell mui-screen">
        ${renderRootSidebar({
          selectedRoute: ROUTE,
          profile: this.sidebarProfile,
          layout: this.layoutPrefs,
          expanded: Boolean(this.sidebarExpanded),
          pillIconOnly: Boolean(this.pillIconOnly)
        })}
        <main class="home-main sports-main">${this.renderView()}${this.renderDialog()}</main>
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
    if (this.stickyNotice) this.notice(this.stickyNotice, 0);
    this.restoreVideo();
    this.placeVideo();
    this.scheduleGuideCheck();
    if (this.pendingWatch) setTimeout(() => this.checkPendingWatch(), 0);
  },

  // ---- All Events ----------------------------------------------------------

  renderHub() {
    const isUfc = Boolean(this.ufcData);
    const special = isUfc || this.browseLeagues;
    const league = this.league && leagueOf(this.league);
    return `<div class="sports-page">
      ${this.renderTopBar()}
      ${league && !special ? `<div class="sports-modern-league-head">${leagueMark({ leagueId: league.id }, "sports-league-disc")}<div><div class="mui-strong">${escapeHtml(league.name)}</div><div>${escapeHtml(SPORTS[league.sport]?.label || "")}</div></div>${hasStandingsFeed(league) ? `<button class="sports-pill focusable" data-zone="leagueHead" data-pos="0">Table</button>` : ""}</div>` : ""}
      ${!special ? `<div class="sports-hub-days">${this.renderDays()}</div>` : ""}
      <div class="sports-body${special ? " is-wide" : ""}">
        <section class="sports-left">
          <div class="sports-list-viewport">${this.browseLeagues ? this.renderDirectory() : this.ufcDetail ? this.renderUfcDetail() : this.renderList()}</div>
        </section>
        ${!special ? `<aside class="sports-side">${this.renderSide()}</aside>` : ""}
      </div>
      ${special ? "" : `<div class="sports-hub-hint">OK: game info · Hold OK: watch it in the window · ◀ ▶ through a row</div>`}
    </div>`;
  },

  renderView() {
    if (this.view === "game") {
      const background =
        this.gameFrom?.view === "page" && this.pages().some((p) => p.id === this.pageId)
          ? this.renderPageView()
          : this.renderHub();
      return `<div class="sports-under-sheet" aria-hidden="true">${background}</div>${this.renderGamePage()}`;
    }
    if (this.view === "page") return this.renderPageView();
    return this.renderHub();
  },

  // ---- the screen's API for features (sportsExtensions.js) -------------------

  makeHost() {
    const screen = this;
    return {
      repo: SportsRepository,
      now: () => Date.now(),
      settings: () => SportsRepository.settings(),
      events: () => screen.allEvents || SportsRepository.events(),
      matches: () => screen.matches || new Map(),
      channelGroups: (ev) => screen.channelGroups(ev),
      day: () => screen.day,
      render: () => screen.render(),
      scheduleRender: () => screen.scheduleRender(),
      patchGame: () => screen.scheduleRender(true),
      mark: (el) => screen.markElement(el),
      openGame: (ev) => screen.openGame(ev),
      selectGame: (ev) => screen.selectGame(ev),
      play: (channel) => screen.play(channel),
      watchGame: (ev) => screen.watchGame(ev),
      openPage: (id) => screen.openPage(id),
      toTopBar: () => screen.toTopBar(),
      openDialog: (def, args) => screen.openDialog(def, args),
      closeDialog: () => screen.closeDialog(),
      notice: (text) => screen.notice(text),
      gameEvent: () => (screen.view === "game" ? screen.gameEvent() : null),
      // What the video window is playing: { channel, eventId } or null.
      playing: () =>
        video.current() ? { channel: video.current(), eventId: screen.playingEventId || "" } : null,
      isLeaving: () => Boolean(screen.destroyed),
      toMenu: () => {
        screen.focusSidebar();
        return true;
      },
      openLeague: (id) => {
        screen.view = "hub";
        screen.pageId = "";
        screen.sport = leagueOf(id)?.sport || null;
        screen.zone = "list";
        screen.pickLeague(id);
      },
      hasHighlights: (id) =>
        screen.view === "hub" && screen.sport && (!screen.league || screen.league === id),
      refreshPanel: () => screen.scheduleRender(true),
      videoSlot: () =>
        screen.windowInUse()
          ? `<div class="sports-video-slot">${screen.videoSlotInner()}</div>`
          : "",
      fullScreenVideo: () => screen.fullScreen(video.current()),
      stopVideo: () => {
        video.stop();
        screen.render();
      },
      returningVideo: () => Boolean(screen.returnParams?.sportsVideoReturn),
      videoAvailable: () => screen.windowInUse() && Boolean(screen.slotRect()),
      playHere: (channel) => {
        if (!channel || !screen.windowInUse() || !screen.slotRect()) return false;
        if (video.current()?.id === channel.id) {
          screen.fullScreen(channel);
          return true;
        }
        return screen.playInWindow(channel, screen.gameEvent());
      },
      // The page on show ("" on All Events and the game page).
      pageId: () => (screen.view === "page" ? screen.pageId : "")
    };
  },

  markElement(el) {
    if (!el || !this.container) return;
    this.container.querySelectorAll(".focusable.focused").forEach((node) => {
      if (node !== el) node.classList.remove("focused");
    });
    el.classList.add("focused");
    focusWithoutScroll(el);
  },

  clearNotice() {
    clearTimeout(this.noticeTimer);
    this.stickyNotice = "";
    const node = this.container?.querySelector(".sports-notice");
    if (node) node.parentNode.removeChild(node);
  },

  // ms 0: stays until clearNotice.
  notice(text, ms = NOTICE_MS) {
    clearTimeout(this.noticeTimer);
    const main = this.container?.querySelector(".sports-main");
    if (!main) return;
    let node = main.querySelector(".sports-notice");
    if (!node) {
      node = document.createElement("div");
      node.className = "sports-notice";
      main.appendChild(node);
    }
    node.textContent = String(text || "");
    // A redraw of the page drops the node; render puts a lasting one back.
    this.stickyNotice = ms ? "" : text;
    if (ms) this.noticeTimer = setTimeout(() => this.clearNotice(), ms);
  },

  // ---- pages (All Events, and the ones features add) -------------------------

  pages() {
    const all = [{ id: "allEvents", label: "All Events", order: 20, builtin: true }].concat(
      SportsExtensions.pages
    );
    return all.sort((a, b) => (a.order || 0) - (b.order || 0));
  },

  currentPage() {
    if (this.view !== "page") return null;
    return SportsExtensions.pages.find((page) => page.id === this.pageId) || null;
  },

  pageState(id) {
    if (!pageStates[id]) pageStates[id] = {};
    return pageStates[id];
  },

  // The page the top bar shows as picked.
  shownPageId() {
    if (this.view === "page") return this.pageId;
    if (this.view === "game" && this.gameFrom?.view === "page") return this.gameFrom.pageId;
    return "allEvents";
  },

  openPage(id) {
    this.pinFirst = false;
    // Opened from a game (its Table tab…): Back returns to that game.
    this.pageFrom =
      this.view === "game"
        ? {
            gameId: this.gameId,
            gameFrom: this.gameFrom,
            zone: this.zone,
            tabId: this.tabId,
            tabIndex: this.tabIndex
          }
        : null;
    if (this.view === "game") this.gameId = "";
    if (id === "allEvents") {
      this.view = "hub";
      this.pageId = "";
      this.pickSport(null, "top");
      return;
    }
    const page = SportsExtensions.pages.find((item) => item.id === id);
    if (!page) return;
    this.view = "page";
    this.pageId = id;
    this.zone = "page";
    ask(() => page.enter?.(this.host, this.pageState(id)));
    this.render();
  },

  renderPageView() {
    const page = this.currentPage() || this.pages().find((p) => p.id === this.pageId);
    const state = this.pageState(page.id);
    const editor = page.id === MY_SPORTS_PAGE && state.editor;
    return `
      <div class="sports-page${editor ? " is-follow-editor" : ""}">
        ${editor ? "" : this.renderTopBar()}
        <div class="sports-page-body">${ask(() => page.render(this.host, state), "")}</div>
      </div>
    `;
  },

  backToGame() {
    const from = this.pageFrom;
    this.pageFrom = null;
    const ev = (this.allEvents || []).find((e) => e.id === from.gameId);
    if (!ev) return this.toTopBar();
    this.view = "game";
    this.gameId = from.gameId;
    this.gameFrom = from.gameFrom;
    this.tabId = from.tabId;
    this.tabIndex = from.tabIndex;
    this.zone = from.zone;
    this.render();
    return true;
  },

  toTopBar() {
    const at = this.topItems().findIndex((item) =>
      this.view === "hub" && (this.sport || this.league)
        ? item.sport === (this.league === UFC_LEAGUE_ID ? "UFC" : this.sport)
        : item.kind === "page" && item.id === this.shownPageId()
    );
    if (
      this.view === "page" &&
      this.pageId === MY_SPORTS_PAGE &&
      this.pageState(this.pageId).editor
    )
      return true;
    this.topIndex = Math.max(0, at);
    this.setZone("top");
    return true;
  },

  // The top bar: the pages, the features' round buttons, Hide Scores.
  topItems() {
    const pages = this.pages().map((page) => ({ kind: "page", id: page.id, page }));
    const fixed = ["mySports", "allEvents", "leagueNetworks"]
      .map((id) => pages.find((p) => p.id === id))
      .filter(Boolean);
    const middle = Array.from(
      new Set(
        orderedLeagues(this.settings)
          .filter((l) => isShown(l, this.settings))
          .map((l) => l.sport)
      )
    ).map((sport) => ({ kind: "sport", sport }));
    middle.push({ kind: "sport", sport: "UFC" });
    const buttons = [];
    SportsExtensions.topButtons.forEach((def) =>
      ask(() => def.buttons(this.host), []).forEach((button) =>
        buttons.push({ kind: "button", button })
      )
    );
    const controls = [pages.find((p) => p.id === "tables"), { kind: "scores" }, ...buttons].filter(
      Boolean
    );
    pages.forEach((p) => {
      if (!fixed.includes(p) && !controls.includes(p)) controls.push(p);
    });
    return fixed.concat(middle, controls);
  },

  // ---- dialogs ----------------------------------------------------------------

  openDialog(def, args) {
    if (!def) return;
    this.dialog = {
      def,
      state: { args, index: 0 },
      returnZone: this.zone === "dialog" ? this.dialog?.returnZone : this.zone
    };
    this.zone = "dialog";
    this.render();
  },

  closeDialog() {
    const open = this.dialog;
    if (!open) return;
    this.dialog = null;
    this.zone = open.returnZone === "dialog" ? "list" : open.returnZone || "list";
    ask(() => open.def.onClose?.(this.host, open.state));
    this.render();
  },

  renderDialog() {
    if (!this.dialog) return "";
    const { def, state } = this.dialog;
    if (def.drawer)
      return `<div class="sports-dialog-scrim sports-menu-scrim"><div class="sports-dialog mui-drawer${def.drawer === "wide" ? " is-wide" : ""}">${ask(() => def.render(this.host, state), "")}</div></div>`;
    return `
      <div class="sports-dialog-scrim">
        <div class="sports-dialog${def.className ? ` ${escapeAttribute(def.className)}` : ""}">${ask(() => def.render(this.host, state), "")}</div>
      </div>`;
  },

  renderTopBar() {
    const hidden = Boolean(this.settings.hideScores);
    const shown = this.shownPageId();
    const fixed = [],
      middle = [],
      controls = [];
    this.topItems().forEach((item, pos) => {
      const { page, button, sport, kind } = item;
      const left = ["mySports", "allEvents", "leagueNetworks"].includes(page?.id);
      const pickedSport = this.league === UFC_LEAGUE_ID ? "UFC" : this.sport;
      const selected =
        kind === "sport"
          ? this.view !== "page" && sport === pickedSport
          : kind === "scores"
            ? hidden
            : kind === "page"
              ? shown === page.id && (!page.builtin || !pickedSport)
              : button.selected;
      const label = sport
        ? SPORTS[sport]?.label || sport
        : page?.label ||
          (kind === "scores"
            ? hidden
              ? "Show Scores"
              : "Hide Scores"
            : button.key === "settings"
              ? "Sports settings"
              : button.label);
      const path = page?.icon || button?.icon;
      const glyph = sport
        ? sportIcon(sport)
        : kind === "scores"
          ? icon(hidden ? "eyeOff" : "eye")
          : page?.builtin
            ? sportIcon("clock")
            : page?.id === "mySports"
              ? icon("star")
              : path
                ? `<svg class="sports-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${escapeAttribute(path)}"/></svg>`
                : icon("all");
      const group = left ? fixed : sport ? middle : controls;
      group.push(
        `<button type="button" class="sports-pill sports-top-item focusable${left ? " is-fixed" : ""}${sport ? " is-sport" : ""}${selected ? " is-selected" : ""}${this.zone === "top" && pos === this.topIndex ? " focused" : ""}" data-zone="top" data-pos="${pos}" aria-label="${escapeAttribute(label)}">${glyph}<span class="sports-pill-label">${escapeHtml(label)}</span></button>`
      );
    });
    return `<header class="sports-top mui-topbar">
      <div class="sports-top-fixed">${fixed.join("")}</div>
      <div class="sports-row sports-top-scroll" data-row="top"><div class="sports-row-inner">${middle.join("")}</div></div>
      <div class="sports-top-actions">${controls.join("")}</div>
      <div class="sports-status" role="status">${escapeHtml(this.statusText())}</div>
      <div class="sports-clock mui-topbar-clock">${escapeHtml(formatTime(this.now))}</div>
    </header>`;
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

  renderLeagueBar() {
    if (!this.leagueChoices.length || this.league) return "";
    const football = this.sport === "FOOTBALL";
    const featured = football
      ? footballMenu()
          .top.filter((league) => this.leagueChoices.includes(league.id))
          .slice(0, 7)
          .map((league) => league.id)
      : this.leagueChoices.slice(1);
    const action = `<button type="button" class="sports-pill sports-directory-button focusable" data-zone="leagues" data-pos="0">${football ? "See all" : "All leagues"}</button>`;
    const tiles = featured.map((id) => {
      const league = leagueOf(id);
      const logo = this.leagueArt.get(id);
      return `<button type="button" class="sports-league-chip focusable" aria-label="${escapeAttribute(league.name)}" data-zone="leagues" data-pos="${this.leagueChoices.indexOf(id)}" style="background:linear-gradient(110deg,${escapeAttribute(league.color || "#33425b")},var(--mui-card, #242424))">${leagueMark({ leagueId: id, leagueLogo: logo }, "sports-league-disc")}</button>`;
    });
    return `<section class="sports-hub-leagues${football ? " is-football" : ""}"><div class="sports-hub-leagues-head"><h2 class="sports-section-title mui-strong">Leagues</h2>${action}</div><div class="sports-row" data-row="leagues"><div class="sports-row-inner">${tiles.join("")}</div></div></section>`;
  },

  directoryGroups() {
    const leagues = allLeagues().filter((l) => l.sport === this.sport && !l.guideOnly);
    if (this.sport !== "FOOTBALL")
      return [
        ["Men's competitions", leagues.filter((l) => !l.women && !l.womens)],
        ["Women's competitions", leagues.filter((l) => l.women || l.womens)]
      ].filter(([, list]) => list.length);
    const { top, clubCups, nationalTournaments, domestic, women } = footballMenu(leagues);
    const groups = [
      ["Top leagues", top],
      ["Club cups", clubCups],
      ["National team tournaments", nationalTournaments],
      ...domestic,
      ["Women's football", women]
    ];
    if (this.directoryExpanded) {
      const seen = new Set(
        groups.reduce((list, [, rows]) => list.concat(rows.map((l) => l.id)), [])
      );
      for (const womenOnly of [false, true]) {
        for (const block of countryBlocks(
          leagues.filter((l) => Boolean(l.women || l.womens) === womenOnly && !seen.has(l.id))
        )) {
          groups.push([block.origin.label, block.leagues.concat(block.cups)]);
        }
      }
    }
    return groups.filter(([, list]) => list?.length);
  },

  renderDirectory() {
    this.directoryIds = [];
    const groups = this.directoryGroups().map(
      ([title, leagues]) =>
        `<section><h3 class="mui-strong">${escapeHtml(title)}</h3>${leagues
          .map((league) => {
            const i = this.directoryIds.push(league.id) - 1;
            return `<button class="sports-directory-row focusable" data-zone="directory" data-pos="${i}">${leagueOrigin(league).flag || sportIcon("globe")}<span>${escapeHtml(league.name)}</span><small>${escapeHtml(leagueOrigin(league).label)}</small></button>`;
          })
          .join("")}</section>`
    );
    if (this.sport === "FOOTBALL") this.directoryIds.push(null);
    return `<div class="sports-directory"><h2 class="mui-strong">All ${escapeHtml(SPORTS[this.sport]?.label || "")} leagues</h2><p>Hold OK on a league for its options</p>${groups.join("")}${this.sport === "FOOTBALL" ? `<button class="sports-directory-row focusable" data-zone="directory" data-pos="${this.directoryIds.length - 1}">${this.directoryExpanded ? "Show fewer competitions" : "Show all competitions"}</button>` : ""}</div>`;
  },

  renderHighlights() {
    this.highlightRows = [];
    if (!this.sport || (this.sport === "FOOTBALL" && !this.league) || this.ufcData) return "";
    if (this.settings.showHighlights === false) return "";
    const past = this.allEvents
      .filter(
        (ev) =>
          ev.state === "POST" &&
          (this.league ? ev.leagueId === this.league : leagueOf(ev.leagueId)?.sport === this.sport)
      )
      .sort((a, b) => b.startMs - a.startMs);
    this.highlightRows = shelfClips(past, this.host);
    return this.highlightRows.length
      ? `<section class="sports-highlights"><h2 class="sports-section-title mui-strong">Highlights &amp; recaps</h2><div class="sports-row" data-row="highlights"><div class="sports-row-inner">${this.highlightRows.map((row, i) => highlightTile(row, "highlights", i)).join("")}</div></div></section>`
      : "";
  },

  renderUfcClips() {
    this.highlightRows = shelfClips(this.ufcData.trailers, this.host);
    return this.highlightRows.length
      ? `<section class="sports-highlights"><h2 class="sports-section-title mui-strong">Trailers and highlights</h2><div class="sports-row" data-row="highlights"><div class="sports-row-inner">${this.highlightRows.map((row, i) => highlightTile(row, "highlights", i)).join("")}</div></div></section>`
      : "";
  },

  playHighlight(index) {
    const row = this.highlightRows[index];
    if (row) void playReplay(row, this.host, () => !this.destroyed && this.zone === "highlights");
  },

  showUfcEvent(ev) {
    if (!ev) return;
    this.ufcDetail = ev.id;
    this.ufcIndex = 0;
    this.zone = "ufcDetail";
    this.render();
  },

  renderUfcDetail() {
    const ev = this.ufcData.shown.find((event) => event.id === this.ufcDetail);
    if (!ev) return "";
    const finished = ev.state === "POST";
    const action = (label, press) => {
      const index = this.ufcActions.push(press) - 1;
      return `<button class="sports-pill focusable" data-zone="ufcDetail" data-pos="${index}">${escapeHtml(label)}</button>`;
    };
    this.ufcActions = [];
    const controls = finished
      ? ""
      : action("Watch", () => this.watchGame(ev)) +
        (ev.state === "PRE"
          ? action(reminderFor(SportsFollows.get(), ev.id) ? "Reminder on" : "Remind me", () => {
              SportsFollows.toggleReminder(ev, this.now);
              this.render();
            })
          : "");
    const matches = this.matches.get(ev.id) || [];
    const clips = finished ? shelfClips([ev], this.host) : [];
    const sources = finished
      ? clips
          .map((row) =>
            action(
              row.title,
              () =>
                void playReplay(row, this.host, () => !this.destroyed && this.ufcDetail === ev.id)
            )
          )
          .join("") || action("Game replays", () => this.openGame(ev))
      : matches
          .slice(0, 8)
          .map((m) => action(m.channel.name, () => this.watchChannel(m.channel, ev)))
          .join("");
    return `<section class="sports-ufc-detail">${this.ufcArt(ev)}<div><span class="sports-ufc-date">${escapeHtml(fullDate(ev.startMs))}${ufcHasRealTime(ev) ? ` · ${escapeHtml(formatTime(ev.startMs))}` : ""}</span><h2 class="mui-strong">${escapeHtml(ev.title)}</h2>${ev.about ? `<p>${escapeHtml(ev.about)}</p>` : ""}<div class="sports-ufc-actions">${controls}</div><h3 class="mui-strong">${finished ? "Replays and highlights" : "Where to watch"}</h3>${sources || "<p>None of your channels show this yet</p>"}</div></section>`;
  },

  renderList() {
    const leagues = this.renderLeagueBar();
    const highlights = this.ufcData ? this.renderUfcClips() : this.renderHighlights();
    let content = this.sections
      .map(
        (row, i) => `
      ${row.key === "ufc-events" ? highlights : ""}<section class="sports-card-row${row.key === "ufc-next" ? " is-ufc-next" : ""}" data-hub-row="${i}"><h2 class="sports-section-title mui-strong"${row.label ? "" : " hidden"}>${escapeHtml(row.label)}</h2><div class="sports-card-window"></div></section>`
      )
      .join("");
    if (!this.games.length) {
      const name = leagueOf(this.league)?.name || SPORTS[this.sport]?.label;
      const text = this.ufcData
        ? "No UFC events in the feed yet."
        : SportsRepository.isLoading() && !SportsRepository.dayLoaded(this.day)
          ? "Loading scores…"
          : SportsRepository.failedAll()
            ? "Couldn't reach the scores feed. Check the internet connection."
            : name
              ? `No ${name} matches`
              : "Nothing on for this day";
      content = `<div class="sports-empty${this.ufcData ? " is-ufc" : ""}"><div class="${this.ufcData ? "" : "mui-strong"}">${escapeHtml(text)}</div>${!this.ufcData ? `<span>${escapeHtml(fullDate(dayStart(this.day)))}</span>` : ""}</div>`;
    }
    return `<div class="sports-list">${this.sport === "FOOTBALL" ? leagues : ""}${content}${this.ufcData ? "" : highlights}${this.sport === "FOOTBALL" ? "" : leagues}</div>`;
  },

  hubRowIndex() {
    return this.sections.findIndex(
      (row) => this.listIndex >= row.start && this.listIndex < row.start + row.events.length
    );
  },

  placeHubRows() {
    const list = this.container.querySelector(".sports-list");
    const viewport = this.container.querySelector(".sports-list-viewport");
    if (!list || !viewport || this.ufcDetail || this.browseLeagues) return;
    const active = this.hubRowIndex();
    const blocks = list.querySelectorAll(".sports-card-row");
    const top =
      active === -1 && blocks.length
        ? Math.max(0, list.offsetHeight - viewport.clientHeight)
        : active < 1
          ? 0
          : Math.max(0, blocks[active].offsetTop - 8);
    if (this.listTop !== top || !list.style.transform) {
      this.listTop = top;
      list.style.webkitTransform = `translateY(${-top}px)`;
      list.style.transform = list.style.webkitTransform;
    }
    const count = Math.ceil(viewport.clientHeight / HUB_ROW_HEIGHT) + 1;
    this.sections.forEach((row, i) => {
      const slot = blocks[i]?.querySelector(".sports-card-window");
      if (!slot) return;
      const visible = i >= Math.max(0, active) && i < Math.max(0, active) + count;
      const col = i === active ? this.listIndex - row.start : this.hubCols[row.key] || 0;
      const from = clamp(col, 0, row.events.length - 1);
      slot.classList.toggle(
        "has-right",
        visible && row.events.length - from >= HUB_WINDOW && !this.ufcData
      );
      const key = visible ? String(from) : "";
      if (slot.dataset.window === key) return;
      slot.dataset.window = key;
      const keep = {};
      Array.prototype.forEach.call(slot.children, (el) => {
        keep[el.dataset.pos] = el;
      });
      const wanted = visible
        ? row.events.slice(from, from + (this.ufcData ? UFC_WINDOW : HUB_WINDOW))
        : [];
      wanted.forEach((ev, j) => {
        const index = row.start + from + j;
        let node = keep[index];
        if (!node) {
          const temp = document.createElement("div");
          temp.innerHTML = this.renderGameCard(ev, index);
          node = temp.firstElementChild;
        }
        const existing = slot.children[j];
        if (existing !== node) slot.insertBefore(node, existing || null);
      });
      while (slot.children.length > wanted.length) slot.removeChild(slot.lastElementChild);
    });
  },

  renderGameCard(ev, index) {
    const matches = this.matches.get(ev.id) || [];
    const row = this.sections.find(
      (entry) => index >= entry.start && index < entry.start + entry.events.length
    );
    if (row?.key === "ufc-next")
      return `<button type="button" class="sports-ufc-hero focusable" data-zone="list" data-pos="${index}">${this.ufcArt(ev)}<span><span class="sports-ufc-kicker">NEXT EVENT · ${escapeHtml(fullDate(ev.startMs))}${ufcHasRealTime(ev) ? ` ${escapeHtml(formatTime(ev.startMs))}` : ""}</span><span class="mui-strong sports-ufc-title">${escapeHtml(ev.title)}</span><span>${escapeHtml([ev.subtitle, ev.note].filter(Boolean).join(" · "))}</span><span class="sports-ufc-watch">${icon("play")} Watch</span></span></button>`;
    if (row?.key === "ufc-events") {
      // Android: the next card stands out in its week; the rest are plain posters.
      const today = dayStart(0) === dayStart(0, ev.startMs);
      const featured =
        ev.id === this.ufcData.next?.id && (today || ev.startMs - this.now < 7 * 24 * 3600000);
      const tag = featured ? (today ? "TODAY" : "NEXT") : ev.state === "POST" ? "REPLAY" : "";
      return `<button class="sports-ufc-poster focusable${featured ? " is-featured" : ""}" data-zone="list" data-pos="${index}">${this.ufcArt(ev, tag)}<span class="sports-ufc-name">${escapeHtml(ufcCardTitle(ev.title))}</span></button>`;
    }
    return matchCard({
      ev,
      now: this.now,
      hide: Boolean(this.settings.hideScores),
      channel: matches[0]?.channel?.name,
      more: Math.max(0, matches.length - 1),
      choice: this.settings.cardStyle,
      zone: "list",
      pos: index,
      playing: video.current() && ev.id === this.playingEventId
    });
  },

  ufcArt(ev, tag = "") {
    const uri = ev.poster || ev.eventLogo;
    return `<span class="sports-ufc-mark">UFC${uri ? `<img src="${escapeAttribute(uri)}" alt="" onerror="this.style.display='none'">` : ""}${tag ? `<span class="sports-ufc-tag">${tag}</span>` : ""}</span>`;
  },

  patchSide() {
    if (this.zone === "videoSide") return;
    const content = this.container.querySelector(".sports-side-content");
    if (content) {
      const html = this.renderSideContent();
      if (content.dataset.html !== html) {
        content.innerHTML = html;
        content.dataset.html = html;
      }
    }
  },

  renderSide() {
    return `${this.windowInUse() && (video.current() || this.returnParams?.sportsVideoReturn) ? `<div class="sports-video-slot">${this.videoSlotInner()}</div>` : ""}<div class="sports-side-content">${this.renderSideContent()}</div>`;
  },

  renderSideContent() {
    if (video.current() && this.windowInUse()) return this.renderVideoSide();
    const ev = this.panelId
      ? this.games.find((game) => game.id === this.panelId) || this.games[0]
      : this.games[0];
    if (!ev) return `<div class="sports-side-note">Move over a game to see it here.</div>`;
    const ms = this.matches?.get(ev.id) || [];
    const line =
      ms.length && ev.state !== "POST"
        ? `On ${ms.length} of your channels  ·  Hold OK to watch it here`
        : (ev.broadcasts || []).join(" · ");
    return `${modernScoreBand(ev, Boolean(this.settings.hideScores), this.now)}${line ? `<div class="sports-side-line">${escapeHtml(line)}</div>` : ""}${spotlightTable(this.host, ev) || this.renderSideChannels(ev, ms)}`;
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

  statusText() {
    if (this.lastScoresAt && Date.now() - this.lastScoresAt > 10 * 60000)
      return "Scores may be out of date";
    if (this.playlistState === "loading" || SportsRepository.isMatching?.())
      return "Finding channels for today's games…";
    return "";
  },

  // ---- Edit League List ------------------------------------------------------

  dialogLeagues() {
    const region = regionOf(this.settings);
    const inRegion = leaguesBySport().filter((l) => l.regions.indexOf(region) !== -1);
    const others = leaguesBySport().filter((l) => l.regions.indexOf(region) === -1);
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
          <span class="sports-dialog-check">${on ? icon("check") : ""}</span>
          <span class="sports-dialog-name">${escapeHtml(league.name)}</span>
        </div>`;
    });
    return `
      <div class="sports-dialog-title">Edit League List</div>
      <div class="sports-dialog-sub">OK turns a league on or off  ·  Back when you're done</div>
      <div class="sports-dialog-viewport"><div class="sports-dialog-list" style="-webkit-transform:translateY(${-this.dialogTop}px);transform:translateY(${-this.dialogTop}px)">${rows.join("")}</div></div>`;
  },

  openLeagueDialog() {
    this.pinFirst = false;
    this.dialogIndex = 0;
    this.dialogTop = 0;
    this.listIndex = 0;
    this.openDialog(LEAGUE_DIALOG);
  },

  // The leagues turned on are fetched for the days already open.
  leaguesChanged() {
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

  renderGamePage() {
    const ev = this.gameEvent();
    const hide = Boolean(this.settings.hideScores);
    this.strip = [];
    this.sheetSignature = this.gameSheetSignature(ev);
    const inWindow = Boolean(
      (video.current() || this.returnParams?.sportsVideoReturn) && this.windowInUse()
    );
    const { score, matchup, detail } = gameHeading(ev, hide, this.now, inWindow);
    const watch = inWindow
      ? `<div class="sports-sheet-video"><div class="sports-video-slot is-game">${this.videoSlotInner()}</div><span class="sports-sheet-video-name mui-ellipsis">${escapeHtml(video.current()?.name || "")}</span><span class="sports-sheet-video-hint">OK again on the channel for full screen</span></div>`
      : "";
    return `<div class="sports-page sports-game-page">
      <div class="mui-veil" data-close-sheet></div>
      <section class="sports-game-sheet" aria-label="Game page">
        <div class="sports-sheet-watch${inWindow ? " has-video" : ""}">${watch}<div class="sports-sheet-score">${score}</div></div>
        <div class="sports-sheet-copy"><div class="sports-sheet-title mui-strong">${escapeHtml(matchup)}</div>
          <div class="sports-sheet-detail mui-ellipsis"${detail ? "" : " hidden"}>${escapeHtml(detail)}</div></div>
        ${this.renderActions(ev)}
        ${this.renderTabs(ev)}
        <div class="sports-tab-body">${this.renderTabBody(ev)}</div>
      </section>
    </div>`;
  },

  sheetNotes() {
    if (this.lastScoresAt && Date.now() - this.lastScoresAt > 10 * 60000)
      return "Scores may be out of date";
    if (this.playlistState === "loading" || SportsRepository.isMatching?.())
      return "Finding channels…";
    const updated = SportsRepository.scoresUpdatedAt?.() || this.lastScoresAt;
    const minutes = updated > 0 ? Math.floor((this.now - updated) / 60000) : 0;
    return minutes > 10 ? `Scores updated ${minutes} min ago` : "";
  },

  gameSheetSignature(ev) {
    return JSON.stringify([
      this.gameTabs(ev).map((t) => t.id),
      this.actionButtons(ev).map((b) => b.label)
    ]);
  },

  patchSheetNotes() {
    const ev = this.gameEvent();
    const header = this.container.querySelector(".sports-sheet-score");
    const detail = this.container.querySelector(".sports-sheet-detail");
    if (!header || !ev) return false;
    const next = gameHeading(
      ev,
      Boolean(this.settings.hideScores),
      this.now,
      Boolean(header.parentNode.querySelector(".sports-sheet-video"))
    );
    if (header.sportsMarkup !== next.score) {
      header.innerHTML = next.score;
      header.sportsMarkup = next.score;
    }
    if (detail && detail.textContent !== next.detail) {
      detail.textContent = next.detail;
      detail.hidden = !next.detail;
    }
    this.patchChannelRows(ev);
    return true;
  },

  renderStrip(open) {
    const cards = this.strip.map((ev, index) => {
      const sides = orderedSides(ev);
      const league = leagueOf(ev.leagueId);
      let status;
      if (ev.state === "LIVE")
        status = `<span class="sports-strip-status is-live">${icon("dot")}${escapeHtml(this.settings.hideScores ? "LIVE" : ev.status || "LIVE")}</span>`;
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

  // The button row (Android SportsAction): what features add for this game.
  actionButtons(ev) {
    const buttons = [];
    SportsExtensions.gameActions.forEach((def) =>
      ask(() => def.buttons(ev, this.host), []).forEach((button) => buttons.push(button))
    );
    const order = [
      "remind",
      "autoSwitch",
      "record",
      "from-start",
      "alerts",
      "pin",
      "follow",
      "watch-live-channel",
      "multiview",
      "fixChannel"
    ];
    const rank = (key) => {
      const at = order.indexOf(String(key).split(":")[0]);
      return at < 0 ? order.length - 2 : at;
    };
    return buttons
      .map((b, i) => ({ b, i }))
      .sort((a, b) => rank(a.b.key) - rank(b.b.key) || a.i - b.i)
      .map(({ b }) => b);
  },

  renderActions(ev) {
    const buttons = this.actionButtons(ev);
    this.actions = buttons;
    if (!buttons.length) return "";
    const pills = buttons.map((b, index) => {
      const focused = this.zone === "actions" && index === this.actionIndex ? " focused" : "";
      const label = b.team
        ? `${b.selected ? "Following" : "Follow"} ${b.team.name}`
        : b.key === "remind" && b.selected
          ? "Reminder on"
          : String(b.label).replace(/^[^A-Za-z0-9]+/, "");
      const glyph = b.team
        ? icon(b.selected ? "star" : "starOutline")
        : {
            remind: icon("bell"),
            multiview: icon("all"),
            record: icon("dot"),
            autoSwitch: icon("next")
          }[b.key] ||
          gameGlyph(b.key) ||
          icon("play");
      return `<button type="button" class="sports-game-control sports-action focusable${b.selected ? " is-selected" : ""}${b.disabled ? " is-disabled" : ""}${b.key === "record" ? " is-record" : ""}${focused}" aria-label="${escapeAttribute(label)}" data-zone="actions" data-pos="${index}">${glyph}<span class="sports-game-action-label mui-strong">${escapeHtml(label)}</span></button>`;
    });
    return `<div class="sports-row sports-actions" data-row="actions"><div class="sports-row-inner">${pills.join("")}</div></div>`;
  },

  pressAction() {
    const button = this.actions?.[this.actionIndex];
    if (!button || button.disabled) return;
    ask(() => button.press());
    this.render();
  },

  // Overview, then the panels features add (Android gameExtrasTabs).
  // What takes YOUR CHANNELS' place (a finished game's replays), if anything.
  gameColumn(ev) {
    if (!ev) return null;
    return (
      SportsExtensions.gameColumns.find((def) => ask(() => def.available(ev, this.host), false)) ||
      null
    );
  },

  renderRight(ev) {
    const column = this.gameColumn(ev);
    if (!column) {
      return ev.state === "POST"
        ? `<div class="sports-watch-empty">No replays available.</div>`
        : this.renderWatchOn(ev);
    }
    return ask(() => column.render(ev, this.host), "");
  },

  focusColumn() {
    const ev = this.gameEvent();
    const column = this.gameColumn(ev);
    const root = this.container.querySelector(".sports-game-right");
    if (!column || !root) return false;
    return Boolean(
      ask(() => column.focus(ev, this.host, this.pageState(`column:${column.id}`), root), false)
    );
  },

  onColumnKey(code) {
    const ev = this.gameEvent();
    const column = this.gameColumn(ev);
    if (!column) {
      this.setZone("tabs");
      return true;
    }
    const handled = ask(
      () => column.onKey(ev, this.host, code, this.pageState(`column:${column.id}`)),
      false
    );
    if (handled) return true;
    if (code === KEY.LEFT) {
      if (!this.toLeftColumn()) this.focusSidebar();
      return true;
    }
    if (code === KEY.UP) {
      this.setZone("tabs");
      return true;
    }
    return true;
  },

  gameTabs(ev) {
    const finished = ev.state === "POST";
    const column = this.gameColumn(ev);
    const tabs = !finished
      ? [{ id: "channels", label: "Channels", primary: true }]
      : column
        ? [{ id: "replays", label: "Replays", primary: true }]
        : [];
    SportsExtensions.gameTabs.forEach((def) => {
      if (column?.replacesTab === def.id) return;
      if (!ask(() => def.available(ev, this.host), false)) return;
      tabs.push({ id: def.id, label: ask(() => def.label(ev, this.host), def.id), def });
    });
    if (!tabs.some((t) => t.id === "info")) tabs.push({ id: "info", label: "Info" });
    const order = [
      "channels",
      "replays",
      "highlights",
      "overview",
      "stats",
      "events",
      "lineups",
      "formBefore",
      "form",
      "table",
      "standings",
      "info",
      "players",
      "leaders",
      "chance"
    ];
    const rank = (id) => (order.indexOf(id) < 0 ? order.length : order.indexOf(id));
    tabs.sort((a, b) => rank(a.id) - rank(b.id));
    return tabs;
  },

  currentTab() {
    const ev = this.gameEvent();
    if (!ev) return null;
    const tab = this.gameTabs(ev).find((item) => item.id === this.tabId);
    return tab?.def || null;
  },

  renderTabs(ev) {
    const tabs = this.gameTabs(ev);
    this.tabs = tabs;
    if (!tabs.some((tab) => tab.id === this.tabId)) this.tabId = tabs[0].id;
    this.tabIndex = tabs.findIndex((tab) => tab.id === this.tabId);
    // No panels: no tab row (Android).
    if (!tabs.length) return "";
    const pills = tabs.map((tab, index) => {
      const focused = this.zone === "tabs" && index === this.tabIndex ? " focused" : "";
      return `<button type="button" class="sports-game-control sports-tab focusable${tab.id === this.tabId ? " is-selected" : ""}${focused}" data-zone="tabs" data-pos="${index}">${gameGlyph(tab.id)}<span>${escapeHtml(tab.label)}</span></button>`;
    });
    return `<div class="sports-row sports-tabs" data-row="tabs"><div class="sports-row-inner">${pills.join("")}</div></div>`;
  },

  renderTabBody(ev) {
    if (this.tabs?.[0]?.primary && this.tabs[0].id === this.tabId)
      return `<aside class="sports-game-right">${this.renderRight(ev)}</aside>`;
    const tab = this.currentTab();
    if (!tab) return this.renderOverview(ev);
    return ask(() => tab.render(ev, this.host, this.pageState(`tab:${tab.id}`)), "");
  },

  // Highlighting a tab shows it at once (Android).
  selectTab(index) {
    const tab = this.tabs?.[index];
    if (!tab) return;
    this.tabIndex = index;
    if (tab.id !== this.tabId) {
      this.tabId = tab.id;
      const body = this.container.querySelector(".sports-game-sheet .sports-tab-body");
      body.innerHTML = this.renderTabBody(this.gameEvent());
      const sheet = body.closest(".sports-game-sheet");
      sheet.scrollTop = Math.min(sheet.scrollHeight - sheet.clientHeight, 36);
      this.container
        .querySelectorAll(".sports-game-sheet .sports-tab")
        .forEach((node, i) => node.classList.toggle("is-selected", i === index));
      ScreenUtils.indexFocusables(body);
    }
    this.applyFocus();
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

  // Watch, Recheck and what features add (Sort channels, region…).
  watchButtons(ev) {
    const buttons = [];
    if (!ev) return buttons;
    if (ev.state !== "POST")
      buttons.push({
        key: "sort",
        label: "Sort · Recheck",
        press: () => openChannelOptions(this, ev)
      });
    return buttons;
  },

  bestMatch(ev) {
    return resolveMatch(
      this.gameGroups(ev).map((g) => g[0]),
      null,
      ev.id
    );
  },

  watchBest(ev) {
    const best = this.bestMatch(ev);
    if (best) this.watchChannel(best.channel, ev);
  },

  // A channel from the game page: into the window, OK again: full screen.
  watchChannel(channel, ev) {
    if (!this.windowInUse() || ev.state === "POST") {
      this.play(channel);
      return;
    }
    if (video.current()?.id === channel.id && video.state !== "error") this.fullScreen(channel);
    else this.playInWindow(channel, ev);
  },

  recheck(ev) {
    SportsRepository.checkGuide(ev);
    SportsExtensions.channelInfo.forEach((def) => {
      if (def.recheck) ask(() => def.recheck(ev, this.host));
    });
  },

  // The game's channels in the order features ask for (Android Sort channels).
  gameGroups(ev) {
    let groups = this.channelGroups(ev);
    SportsExtensions.channelInfo.forEach((def) => {
      if (def.sort) groups = ask(() => def.sort(groups, ev, this.host), groups) || groups;
    });
    return groups;
  },

  renderWatchOn(ev) {
    const groups = this.gameGroups(ev);
    this.visibleGameGroups = groups;
    return `<div class="sports-feed-head"><span class="sports-feed-count">${escapeHtml(this.channelCount(groups))}</span><button type="button" class="sports-game-control sports-sort-control focusable" data-zone="watch" data-pos="0">${gameGlyph("sort")}<span>Sort · Recheck</span></button></div>
      <div class="sports-feed-summary">${this.channelSummary(ev)}</div><div class="sports-feed-window">${this.renderChannelCards(ev, groups)}</div>`;
  },

  channelCount(groups) {
    return groups.length
      ? `${groups.length} ${groups.length === 1 ? "CHANNEL" : "CHANNELS"} · ${this.settings.bestChannelFirst === false || orderCustomized(this.settings) ? "YOUR ORDER" : "BEST FIRST"}`
      : "CHANNELS";
  },

  channelSummary(ev) {
    for (const def of SportsExtensions.channelInfo) {
      const summary = ask(() => def.summary?.(ev, this.host), null);
      if (summary)
        return `<div class="sports-check-summary tone-${escapeAttribute(summary.tone || "dim")}"><span class="sports-check-dot"></span>${escapeHtml(summary.text)}</div>`;
    }
    return "";
  },

  // What features say about a channel card (a stream check's result…).
  cardInfo(m, ev) {
    let line = null;
    let dim = false;
    SportsExtensions.channelInfo.forEach((def) => {
      if (!line && def.cardLine) line = ask(() => def.cardLine(m, ev, this.host), null);
      if (!dim && def.cardDim) dim = Boolean(ask(() => def.cardDim(m, ev, this.host), false));
    });
    return { line, dim };
  },

  renderChannelCards(ev, groups) {
    if (!groups.length) {
      let text;
      if (this.playlistState === "none")
        text = "No playlist yet. Add one in Live TV to watch games from here.";
      else if (this.playlistState === "loading" || SportsRepository.isMatching?.())
        text = "Looking through your channels…";
      else if (this.playlistState === "error")
        text = "Couldn't load your playlist. Open Live TV to check it.";
      else if (ev.state === "LIVE")
        text =
          "Not found in your channels yet. It's checked again every minute while this page is open. Know where it's on? Pick a channel and it's remembered.";
      else
        text =
          "Not in your channels' guides right now. Guides update during the day, so check back closer to the start. Know where it's on? Pick a channel and it's remembered.";
      return `<div class="sports-watch-empty">${escapeHtml(text)}</div>`;
    }
    const window = channelWindow(
      groups,
      this.channelIndex,
      (channel) =>
        channel.sourceName || SportsRepository.sourceFor(channel)?.name || channel.group || ""
    );
    const html = [`<div style="height:${window.before}px"></div>`];
    const playing = video.current()?.id;
    for (let index = window.start; index < window.end; index += 1) {
      const group = groups[index];
      const m = group[0];
      const source = window.sources[index];
      if (window.heading(index))
        html.push(`<div class="sports-feed-heading">${escapeHtml(source)}</div>`);
      const guide = guideLine(ev, m, this.now);
      const p = m.program;
      if (guide && p?.start <= this.now && p.end > this.now)
        guide.progress = Math.round(((this.now - p.start) * 100) / (p.end - p.start));
      if (guide && p?.end <= this.now)
        guide.text = guide.text.replace(
          /^Shows it at .*?(?= · On now:|$)/,
          "Its listing has ended"
        );
      html.push(
        feedRow(
          group,
          index,
          source,
          guide,
          this.cardInfo(m, ev),
          playing === m.channel.id,
          this.zone === "channels" && this.channelIndex === index
        )
      );
    }
    html.push(`<div style="height:${window.after}px"></div>`);
    return html.join("");
  },

  patchChannelRows(ev, groups = this.gameGroups(ev)) {
    const root = this.container.querySelector(".sports-game-sheet .sports-feed-window");
    if (!root) return;
    const priorId =
      this.channelFocusId || this.visibleGameGroups?.[this.channelIndex]?.[0]?.channel.id;
    const nextIndex =
      this.visibleGameGroups === groups || !priorId
        ? -1
        : groups.findIndex((g) => g[0].channel.id === priorId);
    this.channelIndex =
      nextIndex === -1 ? clamp(this.channelIndex, 0, Math.max(0, groups.length - 1)) : nextIndex;
    this.visibleGameGroups = groups;
    if (this.zone === "channels")
      this.channelFocusId = groups[this.channelIndex]?.[0]?.channel.id || "";
    const summary = this.container.querySelector(".sports-feed-summary");
    const summaryHtml = this.channelSummary(ev);
    if (summary.sportsMarkup !== summaryHtml) {
      summary.innerHTML = summaryHtml;
      summary.sportsMarkup = summaryHtml;
    }
    this.container.querySelector(".sports-feed-count").textContent = this.channelCount(groups);
    const html = this.renderChannelCards(ev, groups);
    if (html === root.sportsMarkup) return;
    root.sportsMarkup = html;
    const template = document.createElement("div");
    template.innerHTML = html;
    const sameWindow =
      root.childElementCount === template.childElementCount &&
      Array.prototype.every.call(root.children, (node, i) => {
        const next = template.children[i];
        return (
          node.classList.contains("sports-feed") === next.classList.contains("sports-feed") &&
          node.getAttribute("data-pos") === next.getAttribute("data-pos")
        );
      });
    if (sameWindow) {
      Array.prototype.forEach.call(root.children, (node, i) => {
        const next = template.children[i];
        if (node.className !== next.className) node.className = next.className;
        if (node.style.cssText !== next.style.cssText) node.style.cssText = next.style.cssText;
        if (node.innerHTML !== next.innerHTML) node.innerHTML = next.innerHTML;
      });
    } else {
      root.innerHTML = html;
      ScreenUtils.indexFocusables(root);
    }
    if (this.zone === "channels") {
      if (!groups.length) this.setZone("watch");
      else this.applyFocus();
    }
  },

  fixGameZone() {
    const ev = this.gameEvent();
    if (!ev) return;
    const groups = this.gameGroups(ev);
    const buttons = this.watchButtons(ev);
    const tabs = this.gameTabs(ev);
    if (!tabs.some((tab) => tab.id === this.tabId)) this.tabId = tabs[0].id;
    if (this.zone === "strip" || (this.zone === "actions" && !this.actionButtons(ev).length))
      this.zone = "tabs";
    if (this.zone === "tabbody" && !this.currentTab()) this.zone = "tabs";
    if (["column", "watch", "channels"].indexOf(this.zone) >= 0) {
      if (this.tabId !== tabs[0].id) this.zone = "tabs";
      else if (this.gameColumn(ev)) this.zone = "column";
      else if (!tabs[0].primary) this.zone = "tabs";
      else if (
        (this.zone === "channels" && !groups.length) ||
        (this.zone === "watch" && !buttons.length) ||
        this.zone === "column"
      )
        this.zone = buttons.length ? "watch" : groups.length ? "channels" : "tabs";
    }
    this.channelIndex = clamp(this.channelIndex, 0, Math.max(0, groups.length - 1));
    this.watchIndex = clamp(this.watchIndex, 0, Math.max(0, buttons.length - 1));
  },

  // OK on a game: its page, or with Game Autoplay a live one straight to a channel.
  selectGame(ev) {
    if (!ev || ev.state !== "LIVE" || gameAutoplay(this.settings) === "OFF") this.openGame(ev);
    else void this.autoplayGame(ev);
  },

  async autoplayGame(ev) {
    if (this.autoplaying) return;
    const run = { id: ev.id };
    this.autoplaying = run;
    const stopped = () => this.destroyed || this.autoplaying !== run;
    // Its stream would take the connection the checks need.
    if (gameAutoplay(this.settings) === "CHECK" && video.current()) video.stop();
    let channel = null;
    try {
      channel = await autoplayChannel(ev, this.host, {
        mode: gameAutoplay(this.settings),
        limit: gameAutoplayChecks(this.settings),
        mayPlay: (c) => {
          const params = SportsRepository.playbackParams(c);
          return Boolean(params) && !isLockedParams(params);
        },
        onStep: (text) => this.notice(text, 0),
        stopped
      });
    } catch (_) {
      channel = null;
    }
    if (stopped()) return;
    this.autoplaying = null;
    this.clearNotice();
    const params = channel ? playbackParamsFor(channel, ev.id) : null;
    if (params) {
      video.stop();
      this.rememberPosition();
      Router.navigate("player", params);
      return;
    }
    this.openGame(ev);
    this.notice("Choose a stream from the channels for this game.");
  },

  stopAutoplay() {
    if (!this.autoplaying) return false;
    this.autoplaying = null;
    cancelAutoplay();
    this.clearNotice();
    return true;
  },

  openGame(ev) {
    if (!ev) return;
    this.pinFirst = false;
    // Back from the game page returns here.
    if (this.view !== "game")
      this.gameFrom = { view: this.view, pageId: this.pageId, zone: this.zone };
    this.tabId = this.gameTabs(ev)[0].id;
    this.tabIndex = 0;
    this.actionIndex = 0;
    this.view = "game";
    this.gameId = ev.id;
    this.openedEvent = ev;
    this.channelIndex = 0;
    this.watchIndex = 0;
    this.computePage();
    // Android: focus on Watch, else the first channel; a finished game: its
    // first replay.
    // (It may still be loading: wantColumn moves there when it's in.)
    this.wantColumn = Boolean(this.gameColumn(ev));
    if (this.wantColumn) this.zone = "column";
    else if (ev.state === "POST") this.zone = this.actionButtons(ev).length ? "actions" : "tabs";
    else
      this.zone =
        ev.state === "PRE" && this.actionButtons(ev).length
          ? "actions"
          : this.gameGroups(ev).length
            ? "channels"
            : "tabs";
    this.channelFocusId = "";
    this.render();
    SportsRepository.checkGuide(ev);
  },

  closeGame() {
    const id = this.gameId;
    this.gameId = "";
    clearTimeout(this.channelHold);
    this.channelHold = null;
    this.visibleGameGroups = null;
    const from = this.gameFrom;
    this.gameFrom = null;
    if (from?.view === "page" && SportsExtensions.pages.some((p) => p.id === from.pageId)) {
      this.view = "page";
      this.pageId = from.pageId;
      this.zone = "page";
      this.render();
      return;
    }
    this.view = "hub";
    this.zone = "list";
    // Back on the game's row.
    this.focusedId = id;
    this.panelId = id;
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
      directory: this.directoryIndex,
      highlights: this.highlightIndex || 0,
      ufcDetail: this.ufcIndex || 0,
      videoSide: this.videoSideIndex || 0,
      leagueHead: 0,
      list: this.listIndex,
      dialog: this.dialog?.def === LEAGUE_DIALOG ? this.dialogIndex : this.dialog?.state.index || 0,
      strip: this.stripIndex,
      actions: this.actionIndex,
      tabs: this.tabIndex,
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
    if (this.zone !== "top" && this.view !== "game") this.placeTopStrip();
    // A feature's page or tab body puts the highlight where it wants it.
    if (this.view === "game" && this.placing) this.placeHubRows();
    if (this.zone === "page" || this.zone === "tabbody") {
      const root = this.container.querySelector(
        this.zone === "page" ? ".sports-page-body" : ".sports-tab-body"
      );
      if (this.zone === "page") {
        const page = this.currentPage();
        if (page) ask(() => page.focus?.(this.host, this.pageState(page.id), root));
      } else {
        const tab = this.currentTab();
        const ev = this.gameEvent();
        if (tab && ev) ask(() => tab.focus?.(ev, this.host, this.pageState(`tab:${tab.id}`), root));
      }
      if (!this.layoutPrefs?.modernSidebar) setLegacySidebarExpanded(this.container, false);
      return;
    }
    if (this.zone === "column") {
      if (!this.focusColumn()) {
        // Nothing there yet (replays still loading): the left side.
        const zones = this.leftZones(this.gameEvent());
        this.zone = zones[0] || "tabs";
        this.applyFocus();
        return;
      }
      if (!this.layoutPrefs?.modernSidebar) setLegacySidebarExpanded(this.container, false);
      return;
    }
    if (this.zone === "dialog" && this.dialog?.def.focus) {
      const root = this.container.querySelector(".sports-dialog");
      ask(() => this.dialog.def.focus(this.host, this.dialog.state, root));
      return;
    }
    if (this.view === "hub") this.placeHubRows();
    let target = this.focusTarget();
    if (!target && this.view === "hub" && this.zone !== "dialog") {
      if (this.zone !== "list" && this.games?.length) {
        this.zone = "list";
        this.listIndex = Math.max(this.listIndex, 1);
      } else if (this.leagueChoices.length && !this.league) {
        this.zone = "leagues";
        this.leagueIndex = 0;
      } else {
        this.zone = "top";
      }
      this.placeHubRows();
      target = this.focusTarget();
    }
    this.container.querySelectorAll(".focusable.focused").forEach((node) => {
      if (node !== target) node.classList.remove("focused");
    });
    if (!target) return;
    target.classList.add("focused");
    focusWithoutScroll(target);
    if (["directory", "leagues", "highlights", "ufcDetail"].includes(this.zone)) {
      const viewport = this.container.querySelector(".sports-list-viewport");
      const box = target.getBoundingClientRect(),
        bounds = viewport.getBoundingClientRect();
      if (box.bottom > bounds.bottom - 12) viewport.scrollTop += box.bottom - bounds.bottom + 12;
      else if (box.top < bounds.top + 8) viewport.scrollTop += box.top - bounds.top - 8;
    } else if (this.zone === "list" || this.zone === "days") {
      const viewport = this.container.querySelector(".sports-list-viewport");
      if (viewport) viewport.scrollTop = 0;
    }
    this.keepInView(target);
    this.placeTopStrip();
    if (!this.layoutPrefs?.modernSidebar) setLegacySidebarExpanded(this.container, false);
  },

  // Rows that scroll sideways: the picked day and filters stay in view.
  placeTopStrip() {
    const row = this.container.querySelector(".sports-top-scroll");
    if (!row) return;
    const strip = row.firstElementChild;
    const target =
      strip.querySelector(".focused") ||
      (this.placing ? strip.querySelector(".is-selected") : null);
    // Room for the last pill's focus ring too, as fitShift leaves it.
    const last = strip.lastElementChild;
    const max = last ? Math.max(0, last.offsetLeft + last.offsetWidth + 24 - row.clientWidth) : 0;
    const left = Math.min(max, Number(row.dataset.shift || 0));
    const shift = target ? Math.min(max, this.fitShift(row, target, left)) : left;
    this.shiftRow(row, shift);
    row.classList.toggle("has-left", shift > 0);
    row.classList.toggle("has-right", shift < max - 2);
  },

  placeRows() {
    if (!this.container) return;
    this.container.querySelectorAll(".sports-row").forEach((row) => {
      const kind = row.dataset.row;
      // The row you're in follows the highlight (the strip opens on its game).
      if (kind === this.zone && kind !== "strip") return;
      let index;
      if (kind === "days") {
        index = this.day + DAYS_BACK;
      } else if (kind === "sports") index = this.sportIndex;
      else if (kind === "leagues") index = this.leagueIndex;
      else if (kind === "strip") index = this.stripIndex;
      else return;
      const inner = row.firstElementChild;
      const items = inner ? inner.children : [];
      const target = items[index];
      if (!target) return;
      let shift = kind === "days" ? this.centerDate(row, target) : 0;
      if (kind === "strip" && index > 1) shift = items[index - 1].offsetLeft - 8;
      shift = this.fitShift(row, target, shift);
      this.shiftRow(row, shift);
    });
  },

  centerDate(row, target) {
    return clamp(
      target.offsetLeft + target.offsetWidth / 2 - row.clientWidth / 2,
      0,
      Math.max(0, row.firstElementChild.scrollWidth - row.clientWidth)
    );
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
    if (row.dataset.row === "days") {
      row.classList.toggle("has-left", shift > 2);
      row.classList.toggle("has-right", shift < inner.scrollWidth - row.clientWidth - 2);
    }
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
    const sheet = target.closest(".sports-game-sheet");
    if (sheet) {
      const top = target.getBoundingClientRect().top - sheet.getBoundingClientRect().top;
      const appScale = sheet.getBoundingClientRect().height / sheet.clientHeight || 1;
      const y = top / appScale;
      const padding = 22;
      if (
        this.zone === "channels" &&
        !sheet.querySelector(".sports-sheet-video") &&
        this.placing &&
        this.channelIndex === 0
      ) {
        sheet.scrollTop = Math.max(
          0,
          target.getBoundingClientRect().bottom / appScale -
            sheet.getBoundingClientRect().top / appScale -
            900
        );
      } else if (y < padding || y + target.offsetHeight + padding > sheet.clientHeight) {
        sheet.scrollTop +=
          y < padding ? y - padding : y + target.offsetHeight + padding - sheet.clientHeight;
      }
      if (sheet.querySelector(".sports-sheet-video") && !this.placing) this.placeVideo();
      if (this.zone === "channels") return;
    }
    const row = target.parentNode?.parentNode;
    if (!row || !row.classList?.contains("sports-row")) return;
    this.shiftRow(
      row,
      this.zone === "days"
        ? this.centerDate(row, target)
        : this.fitShift(row, target, Number(row.dataset.shift || 0))
    );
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
      this.zone = this.view === "page" ? "page" : this.games?.length ? "list" : "top";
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
    // A page opened before its games arrived has nothing picked yet.
    if (zone === "list" && this.listIndex < 1 && this.games.length) this.listIndex = 1;
    this.applyFocus();
  },

  zoneBelow(zone) {
    if (this.browseLeagues) return "directory";
    if (this.ufcDetail) return "ufcDetail";
    if (this.ufcData) return this.games.length ? "list" : "top";
    if (zone === "top") return "days";
    if (
      this.leagueChoices.length &&
      !this.league &&
      (this.sport === "FOOTBALL" || !this.games.length)
    )
      return "leagues";
    return this.games.length ? "list" : "days";
  },

  zoneAbove(zone) {
    if (this.ufcData || this.browseLeagues) return "top";
    if (zone === "list" && this.sport === "FOOTBALL" && this.leagueChoices.length && !this.league)
      return "leagues";
    return "days";
  },

  activateLeagueTile(index) {
    if (index === 0) {
      this.browseLeagues = true;
      this.directoryIndex = 0;
      this.directoryExpanded = false;
      this.zone = "directory";
      this.render();
    } else this.pickLeague(this.leagueChoices[index]);
  },

  activateDirectory() {
    const id = this.directoryIds[this.directoryIndex];
    if (id) {
      this.directoryReturn = true;
      this.pickLeague(id);
    } else {
      this.directoryExpanded = !this.directoryExpanded;
      this.render();
    }
  },

  onDirectoryKey(code, event) {
    if (code === KEY.UP || code === KEY.DOWN) {
      if (code === KEY.UP && this.directoryIndex === 0) return this.toTopBar();
      this.directoryIndex = clamp(
        this.directoryIndex + (code === KEY.UP ? -1 : 1),
        0,
        this.directoryIds.length - 1
      );
      this.applyFocus();
    } else if (code === KEY.ENTER && !event?.repeat && !this.directoryHold) {
      const id = this.directoryIds[this.directoryIndex];
      this.directoryHold = setTimeout(() => {
        this.directoryHold = null;
        if (id && this.zone === "directory") this.openLeagueOptions(id);
      }, HOLD_MS);
    }
    return true;
  },

  openLeagueOptions(id) {
    const league = leagueOf(id);
    const follows = SportsFollows.get();
    const pinned = follows.pins.includes(id) || follows.leagues.includes(id);
    const inherited = !pinned && SportsFollows.followsLeague(id);
    const actions = pinned
      ? [
          ["Move left", () => SportsFollows.update((f) => moveFollowRow(f, `l:${id}`, -1))],
          ["Move right", () => SportsFollows.update((f) => moveFollowRow(f, `l:${id}`, 1))]
        ]
      : [];
    if (!inherited)
      actions.push([
        `${pinned ? "Unpin" : "Pin"} ${league.name}`,
        () => SportsFollows.togglePin(id)
      ]);
    const select = (host, state, index) => {
      actions[index]?.[1]();
      host.closeDialog();
    };
    this.openDialog({
      render: () =>
        `<h2 class="mui-strong">Order in My Sports</h2>${inherited ? "<p>This league is in My Sports because you follow a team in it.</p>" : ""}${actions.map(([label], index) => `<button class="sports-pill focusable" data-zone="dialog" data-pos="${index}">${escapeHtml(label)}</button>`).join("")}<button class="sports-pill focusable" data-zone="dialog" data-pos="${actions.length}">Close</button>`,
      focus: (host, state, root) =>
        host.mark(root.querySelector(`[data-zone="dialog"][data-pos="${state.index}"]`)),
      onKey: (host, code, state) => {
        if (code === KEY.ENTER) select(host, state, state.index);
        else if ([KEY.LEFT, KEY.RIGHT, KEY.UP, KEY.DOWN].includes(code)) {
          state.index = clamp(
            state.index + (code === KEY.LEFT || code === KEY.UP ? -1 : 1),
            0,
            actions.length
          );
          this.applyFocus();
        }
        return true;
      },
      onClick: (host, node, state) => select(host, state, Number(node.dataset.pos))
    });
  },

  openLeagueTable() {
    const tab = SportsExtensions.gameTabs.find((def) => def.id === "table");
    if (tab?.onOk) tab.onOk(this.games[0] || { leagueId: this.league }, this.host);
    else this.openPage("tables");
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
    this.panelId = "";
    this.day = clamp(Number(offset) || 0, -DAYS_BACK, DAYS_AHEAD);
    this.focusedId = "";
    this.listIndex = 1;
    this.listTop = 0;
    this.hubCols = {};
    this.ensureDay();
    this.render();
  },

  // Picking a filter puts the highlight on its first game.
  pickSport(sport, zone = "days") {
    this.browseLeagues = false;
    this.directoryReturn = false;
    this.ufcDetail = null;
    this.sport = sport;
    this.league = null;
    this.focusedId = "";
    this.listIndex = 1;
    this.listTop = 0;
    this.hubCols = {};
    this.panelId = "";
    this.zone = this.league === UFC_LEAGUE_ID && zone === "days" ? "list" : zone;
    this.render();
  },

  pickLeague(id, zone = "days") {
    this.browseLeagues = false;
    this.ufcDetail = null;
    this.league = id;
    if (id === UFC_LEAGUE_ID) void SportsMyFeed.load({ teams: [], pins: [id] });
    this.focusedId = "";
    this.listIndex = 1;
    this.listTop = 0;
    this.hubCols = {};
    this.panelId = "";
    this.zone = this.league === UFC_LEAGUE_ID && zone === "days" ? "list" : zone;
    this.render();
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
    this.watchGame(this.focusedEvent());
  },

  watchGame(ev) {
    if (!ev) return;
    const best = this.bestMatch(ev);
    if (ev.state === "POST") {
      // Over: pick a channel on its page (Android).
      this.openGame(ev);
      return;
    }
    if (!this.windowInUse()) {
      if (best) this.play(best.channel);
      else this.openGame(ev);
      return;
    }
    if (best) {
      if (video.current()?.id === best.channel.id) this.fullScreen(best.channel);
      else this.playInWindow(best.channel, ev);
      return;
    }
    this.openGame(ev);
  },

  moveList(index) {
    if (index === this.listIndex) return;
    this.pinFirst = false;
    this.listIndex = index;
    this.focusedId = this.games[index - 1]?.id || "";
    const row = this.sections[this.hubRowIndex()];
    if (row) this.hubCols[row.key] = index - row.start;
    this.applyFocus();
    clearTimeout(this.panelTimer);
    this.panelTimer = setTimeout(() => {
      if (this.destroyed || this.view !== "hub") return;
      this.panelId = this.focusedId;
      this.patchSide();
    }, 450);
    this.scheduleGuideCheck();
  },

  async handleClick(event) {
    const target = event?.target?.closest?.("[data-zone]");
    if (this.view === "game" && !this.dialog && event.target?.hasAttribute("data-close-sheet")) {
      this.closeGame();
      return;
    }
    if (!target || !this.container?.contains(target) || target.closest(".sports-under-sheet"))
      return;
    this.pinFirst = false;
    const zone = target.dataset.zone;
    const index = Number(target.dataset.pos || 0);
    if (zone.indexOf("page:") === 0) {
      const page = this.currentPage();
      this.zone = "page";
      if (page) ask(() => page.onClick?.(this.host, target, this.pageState(page.id)));
      return;
    }
    if (zone.indexOf("tab:") === 0) {
      const tab = this.currentTab();
      const ev = this.gameEvent();
      this.zone = "tabbody";
      if (tab && ev)
        ask(() => tab.onClick?.(ev, this.host, target, this.pageState(`tab:${tab.id}`)));
      return;
    }
    if (zone === "actions") {
      this.zone = "actions";
      this.actionIndex = index;
      this.pressAction();
      return;
    }
    const column = this.view === "game" ? this.gameColumn(this.gameEvent()) : null;
    if (column && zone === column.zone) {
      this.zone = "column";
      const ev = this.gameEvent();
      ask(() => column.onClick?.(ev, this.host, target, this.pageState(`column:${column.id}`)));
      return;
    }
    if (zone === "tabs") {
      this.zone = "tabs";
      this.selectTab(index);
      return;
    }
    if (zone === "top") {
      this.topIndex = index;
      this.setZone("top");
      this.activateTop();
    } else if (zone === "days") {
      this.dayIndex = index;
      this.zone = "days";
      this.pickDay(index - DAYS_BACK);
    } else if (zone === "sports") {
      this.zone = "sports";
      this.pickSport(this.sportChoices[index] || null);
    } else if (zone === "leagues") {
      this.leagueIndex = index;
      this.activateLeagueTile(index);
    } else if (zone === "directory") {
      this.directoryIndex = index;
      this.activateDirectory();
    } else if (zone === "videoSide") {
      this.videoSideIndex = index;
      this.activateVideoSide(index);
    } else if (zone === "highlights") {
      this.highlightIndex = index;
      this.playHighlight(index);
    } else if (zone === "ufcDetail") {
      this.ufcIndex = index;
      this.ufcActions[index]?.();
    } else if (zone === "leagueHead") {
      this.openLeagueTable();
    } else if (zone === "list") {
      this.zone = "list";
      this.listIndex = index;
      if (index === 0) openMySports(this.host, { editor: "leagues" });
      else if (this.ufcData) this.showUfcEvent(this.games[index - 1]);
      else this.openGame(this.games[index - 1]);
    } else if (zone === "dialog") {
      this.zone = "dialog";
      const open = this.dialog;
      if (open) ask(() => open.def.onClick?.(this.host, target, open.state));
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
    const item = this.topItems()[this.topIndex];
    if (!item) return;
    if (item.kind === "scores") this.toggleScores();
    else if (item.kind === "button") ask(() => item.button.press());
    else if (item.kind === "sport") {
      this.view = "hub";
      this.pageId = "";
      this.sport = item.sport === "UFC" ? "FIGHTING" : item.sport;
      this.pickLeague(item.sport === "UFC" ? UFC_LEAGUE_ID : null, "top");
    }
    // A page (All Events: its first game).
    else this.openPage(item.id);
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
    const button = this.watchButtons(this.gameEvent())[this.watchIndex];
    if (!button || button.disabled) return;
    ask(() => button.press());
  },

  playChannel() {
    const ev = this.gameEvent();
    const group = (this.visibleGameGroups || this.gameGroups(ev))[this.channelIndex];
    if (group) {
      this.channelFocusId = group[0].channel.id;
      this.zone = "channels";
      this.watchChannel(group[0].channel, ev);
    }
  },

  // ---- keys -------------------------------------------------------------

  // Android's Back order: the league list -> the page; the game page -> the
  // game's row; the page -> the All Events button; the top bar -> the menu.
  consumeBackRequest() {
    if (this.stopAutoplay()) return true;
    clearTimeout(this.holdTimer);
    this.holdTimer = null;
    if (this.zone === "dialog") {
      this.closeDialog();
      return true;
    }
    if (this.zone === "sidebar") {
      Router.navigate("home");
      return true;
    }
    if (this.view === "game") {
      this.closeGame();
      return true;
    }
    if (this.ufcDetail && this.zone !== "top") {
      this.ufcDetail = null;
      this.zone = "list";
      this.render();
      return true;
    }
    if (this.zone === "top") {
      this.focusSidebar();
      return true;
    }
    if (this.view === "page") {
      const page = this.currentPage();
      if (page && ask(() => page.onBack?.(this.host, this.pageState(page.id)), false)) return true;
      if (this.pageFrom && this.zone !== "top") return this.backToGame();
      this.focusSidebar();
      return true;
    }
    if (this.zone === "list") {
      const row = this.sections[this.hubRowIndex()];
      if (row && this.listIndex !== row.start) {
        this.moveList(row.start);
        return true;
      }
    }
    if (this.browseLeagues) {
      this.browseLeagues = false;
      this.zone = "leagues";
      this.render();
      return true;
    }
    if (this.directoryReturn && this.league) {
      this.directoryReturn = false;
      this.league = null;
      this.browseLeagues = true;
      this.zone = "directory";
      this.render();
      return true;
    }
    if (this.sport || this.league) {
      if (this.league) this.pickLeague(null);
      else this.pickSport(null);
      return true;
    }
    this.focusSidebar();
    return true;
  },

  onKeyDown(event) {
    if (!this.container) return;
    const code = Number(event?.keyCode || 0);
    // Game Autoplay is looking for a channel: only Back does anything.
    if (this.autoplaying) return;

    // Typing in a feature's search box: the box gets its keys (only Up, Down
    // and OK move on from it; Back stays the app's).
    const typing = event?.target;
    if (
      typing &&
      (typing.tagName === "INPUT" || typing.tagName === "TEXTAREA") &&
      this.container.contains(typing) &&
      code !== KEY.UP &&
      code !== KEY.DOWN &&
      code !== KEY.ENTER
    )
      return;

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

    // Play/Pause: the window's picture (Android).
    const media = mediaKey(event);
    if (media && video.current() && this.zone !== "dialog") {
      event?.preventDefault?.();
      if (media === "toggle" ? video.state === "paused" : media === "play") video.resume();
      else video.pause();
      return;
    }

    if (
      [KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(code) &&
      !allowDpadRepeat(this, event, { horizontalMs: 120, verticalMs: 70 })
    ) {
      event?.preventDefault?.();
      return;
    }

    // Once you move, the game page stops waiting to move you to its replays.
    this.wantColumn = false;
    let handled = false;
    if (this.zone === "top") handled = this.onTopKey(code);
    else if (this.zone === "days") handled = this.onDaysKey(code);
    else if (this.zone === "sports" || this.zone === "leagues") handled = this.onChipKey(code);
    else if (this.zone === "videoSide") {
      if (code === KEY.ENTER && !event?.repeat) this.activateVideoSide(this.videoSideIndex);
      if (code === KEY.UP || code === KEY.DOWN || code === KEY.RIGHT || code === KEY.LEFT) {
        const buttons = Array.from(this.container.querySelectorAll('[data-zone="videoSide"]'));
        const i = buttons.findIndex((el) => Number(el.dataset.pos) === this.videoSideIndex);
        if (code === KEY.LEFT && i === 0) this.setZone("list");
        else {
          this.videoSideIndex = Number(
            buttons[
              clamp(i + (code === KEY.UP || code === KEY.LEFT ? -1 : 1), 0, buttons.length - 1)
            ]?.dataset.pos || 0
          );
          this.applyFocus();
        }
      }
      handled = true;
    } else if (this.zone === "directory") handled = this.onDirectoryKey(code, event);
    else if (this.zone === "highlights" || this.zone === "ufcDetail") {
      const highlights = this.zone === "highlights";
      const key = highlights ? "highlightIndex" : "ufcIndex";
      const count = highlights ? this.highlightRows.length : this.ufcActions.length;
      if (code === KEY.ENTER && !event?.repeat) {
        if (highlights) this.playHighlight(this[key] || 0);
        else this.ufcActions[this[key] || 0]?.();
      } else if ((!highlights && code === KEY.UP) || (highlights && code === KEY.LEFT)) {
        this[key] = Math.max(0, (this[key] || 0) - 1);
        this.applyFocus();
      } else if (
        (!highlights && code === KEY.DOWN) ||
        code === KEY.RIGHT ||
        (!highlights && code === KEY.LEFT)
      ) {
        this[key] = clamp(
          (this[key] || 0) + (code === KEY.LEFT ? -1 : 1),
          0,
          Math.max(0, count - 1)
        );
        this.applyFocus();
      } else if (highlights && code === KEY.UP) this.setZone(this.games.length ? "list" : "days");
      else if (highlights && code === KEY.DOWN && this.leagueChoices.length && !this.league)
        this.setZone("leagues");
      handled = true;
    } else if (this.zone === "leagueHead") {
      if (code === KEY.ENTER) this.openLeagueTable();
      if (code === KEY.UP) this.toTopBar();
      if (code === KEY.DOWN) this.setZone("days");
      handled = true;
    } else if (this.zone === "list") handled = this.onListKey(code, event);
    else if (this.zone === "dialog") handled = this.onAnyDialogKey(code);
    else if (this.zone === "page") handled = this.onPageKey(code, event);
    else if (this.zone === "strip") handled = this.onStripKey(code);
    else if (this.zone === "actions") handled = this.onActionsKey(code);
    else if (this.zone === "tabs") handled = this.onTabsKey(code);
    else if (this.zone === "tabbody") handled = this.onTabBodyKey(code);
    else if (this.zone === "column") handled = this.onColumnKey(code);
    else if (this.zone === "watch") handled = this.onWatchKey(code);
    else if (this.zone === "channels") handled = this.onChannelKey(code, event);
    if (handled) event?.preventDefault?.();
  },

  onKeyUp(event) {
    const code = Number(event?.keyCode || 0);
    if (this.zone === "page") {
      const page = this.currentPage();
      if (
        page?.onKeyUp &&
        ask(() => page.onKeyUp(this.host, code, this.pageState(page.id), event), false)
      ) {
        event?.preventDefault?.();
        return;
      }
    }
    if ([KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(code)) resetDpadRepeat(this);
    if (code === KEY.ENTER && this.channelHold) {
      clearTimeout(this.channelHold);
      this.channelHold = null;
      if (this.zone === "channels") this.playChannel();
      return;
    }
    if (code === KEY.ENTER && this.directoryHold) {
      clearTimeout(this.directoryHold);
      this.directoryHold = null;
      if (this.zone === "directory") this.activateDirectory();
    }
    if (code === KEY.ENTER && this.holdTimer) {
      // A short press: the game's page.
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
      if (this.zone === "list" && this.listIndex > 0) this.selectGame(this.focusedEvent());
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
      this.topIndex = Math.min(this.topItems().length - 1, this.topIndex + 1);
      this.applyFocus();
      return true;
    }
    if (code === KEY.DOWN) {
      if (this.view === "page") this.setZone("page");
      else this.setZone(this.zoneBelow("top"));
      return true;
    }
    if (code === KEY.ENTER) {
      this.activateTop();
      return true;
    }
    return code === KEY.UP;
  },

  onAnyDialogKey(code) {
    const open = this.dialog;
    if (!open) return false;
    ask(() => open.def.onKey?.(this.host, code, open.state), false);
    // A dialog keeps the keys to itself.
    return true;
  },

  onPageKey(code, event) {
    const page = this.currentPage();
    if (!page) return false;
    const handled = ask(() => page.onKey?.(this.host, code, this.pageState(page.id), event), false);
    if (handled) return true;
    if (code === KEY.UP) return this.toTopBar();
    // Android: nothing to the side is nothing (Left never opens the menu here).
    return code === KEY.LEFT || code === KEY.RIGHT || code === KEY.DOWN;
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
      if (this.league && hasStandingsFeed(leagueOf(this.league))) this.setZone("leagueHead");
      else this.toTopBar();
      return true;
    }
    if (code === KEY.DOWN) {
      this.setZone(this.zoneBelow("days"));
      return true;
    }
    return false;
  },

  onChipKey(code) {
    const items = Array.from(this.container.querySelectorAll('[data-zone="leagues"]'));
    const at = items.findIndex((node) => Number(node.dataset.pos) === this.leagueIndex);
    if (code === KEY.LEFT || code === KEY.RIGHT) {
      const next = items[clamp(at + (code === KEY.LEFT ? -1 : 1), 0, items.length - 1)];
      if (next) {
        this.leagueIndex = Number(next.dataset.pos);
        this.applyFocus();
      }
    } else if (code === KEY.ENTER) this.activateLeagueTile(this.leagueIndex);
    else if (code === KEY.UP) {
      if (this.games.length && this.sport !== "FOOTBALL") {
        this.zone = "list";
        this.moveList(this.sections[this.sections.length - 1].start);
        this.applyFocus();
      } else this.setZone("days");
    } else if (code === KEY.DOWN && this.sport === "FOOTBALL" && this.games.length)
      this.setZone("list");
    return true;
  },

  onListKey(code, event) {
    const at = this.hubRowIndex();
    const row = this.sections[at];
    if (code === KEY.UP || code === KEY.DOWN) {
      if (this.listIndex === 0 && this.sections.length) {
        if (code === KEY.UP) this.moveList(this.sections[this.sections.length - 1].start);
      } else if (code === KEY.UP && this.listIndex === 0) this.setZone(this.zoneAbove("list"));
      else {
        const next = this.sections[at + (code === KEY.UP ? -1 : 1)];
        if (next)
          this.moveList(next.start + clamp(this.hubCols[next.key] || 0, 0, next.events.length - 1));
        else if (code === KEY.UP) this.setZone(this.zoneAbove("list"));
        else if (this.highlightRows?.length) this.setZone("highlights");
        else if (this.sport !== "FOOTBALL" && this.leagueChoices.length && !this.league)
          this.setZone("leagues");
      }
      return true;
    }
    if (code === KEY.LEFT || code === KEY.RIGHT) {
      if (
        row &&
        code === KEY.RIGHT &&
        video.current() &&
        this.listIndex === row.start + row.events.length - 1
      ) {
        this.videoSideIndex = 0;
        this.setZone("videoSide");
      } else if (row)
        this.moveList(
          clamp(
            this.listIndex + (code === KEY.LEFT ? -1 : 1),
            row.start,
            row.start + row.events.length - 1
          )
        );
      return true;
    }
    if (code === KEY.ENTER) {
      if (this.ufcData) {
        if (!event?.repeat) this.showUfcEvent(this.focusedEvent());
        return true;
      }
      if (this.listIndex === 0) {
        openMySports(this.host, { editor: "leagues" });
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

  // The game page's two columns (Android: geometric moves between them).
  leftZones(ev) {
    const zones = [];
    if (this.actionButtons(ev).length) zones.push("actions");
    if (this.gameTabs(ev).length > 0) zones.push("tabs");
    return zones;
  },

  toLeftColumn() {
    const zones = this.leftZones(this.gameEvent());
    if (!zones.length) return false;
    this.setZone(zones.indexOf(this.leftZone) !== -1 ? this.leftZone : zones[0]);
    return true;
  },

  toRightColumn() {
    const ev = this.gameEvent();
    if (this.zone === "actions" || this.zone === "tabs" || this.zone === "tabbody")
      this.leftZone = this.zone === "tabbody" ? "tabs" : this.zone;
    if (this.gameColumn(ev)) {
      const from = this.zone;
      this.zone = "column";
      if (this.focusColumn()) return true;
      this.zone = from;
      return false;
    }
    if (ev.state !== "POST" && this.watchButtons(ev).length) this.setZone("watch");
    else if (ev.state !== "POST" && this.gameGroups(ev).length) {
      this.channelIndex = 0;
      this.setZone("channels");
    } else return false;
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
      if (!this.toLeftColumn()) this.toRightColumn();
      return true;
    }
    return code === KEY.UP;
  },

  onActionsKey(code) {
    const count = this.actions?.length || 0;
    if (code === KEY.LEFT) {
      if (this.actionIndex === 0) return true;
      else {
        this.actionIndex -= 1;
        this.applyFocus();
      }
      return true;
    }
    if (code === KEY.RIGHT) {
      if (this.actionIndex >= count - 1) return true;
      else {
        this.actionIndex += 1;
        this.applyFocus();
      }
      return true;
    }
    if (code === KEY.UP) {
      if (this.strip?.length) this.setZone("strip");
      return true;
    }
    if (code === KEY.DOWN) {
      if (this.gameTabs(this.gameEvent()).length > 0) this.setZone("tabs");
      return true;
    }
    if (code === KEY.ENTER) {
      this.pressAction();
      return true;
    }
    return false;
  },

  onTabsKey(code) {
    const count = this.tabs?.length || 0;
    if (code === KEY.LEFT) {
      if (this.tabIndex === 0) return true;
      else this.selectTab(this.tabIndex - 1);
      return true;
    }
    if (code === KEY.RIGHT) {
      if (this.tabIndex >= count - 1) return true;
      else this.selectTab(this.tabIndex + 1);
      return true;
    }
    if (code === KEY.UP) {
      if (this.actionButtons(this.gameEvent()).length) this.setZone("actions");
      else if (this.strip?.length) this.setZone("strip");
      return true;
    }
    const tab = this.currentTab();
    const ev = this.gameEvent();
    const state = tab ? this.pageState(`tab:${tab.id}`) : null;
    if (code === KEY.DOWN) {
      if (this.tabs?.[this.tabIndex]?.primary) {
        this.toRightColumn();
        return true;
      }
      if (tab && ask(() => tab.focusable?.(ev, this.host, state), false)) this.setZone("tabbody");
      return true;
    }
    if (code === KEY.ENTER) {
      if (this.tabs?.[this.tabIndex]?.primary) this.toRightColumn();
      else if (tab?.onOk) ask(() => tab.onOk(ev, this.host, state));
      else if (tab && ask(() => tab.focusable?.(ev, this.host, state), false))
        this.setZone("tabbody");
      return true;
    }
    return false;
  },

  onTabBodyKey(code) {
    const tab = this.currentTab();
    const ev = this.gameEvent();
    if (!tab || !ev) {
      this.setZone("tabs");
      return true;
    }
    const handled = ask(
      () => tab.onKey?.(ev, this.host, code, this.pageState(`tab:${tab.id}`)),
      false
    );
    if (handled) return true;
    if (code === KEY.UP) {
      this.setZone("tabs");
      return true;
    }
    if (code === KEY.RIGHT) {
      return true;
    }
    return true;
  },

  onWatchKey(code) {
    const ev = this.gameEvent();
    const count = this.watchButtons(ev).length;
    if (code === KEY.LEFT) {
      if (this.watchIndex === 0) return true;
      else {
        this.watchIndex -= 1;
        this.applyFocus();
      }
      return true;
    }
    if (code === KEY.RIGHT) {
      this.watchIndex = clamp(this.watchIndex + 1, 0, count - 1);
      this.applyFocus();
      return true;
    }
    if (code === KEY.DOWN) {
      if (this.gameGroups(ev).length) {
        this.channelIndex = 0;
        this.setZone("channels");
      }
      return true;
    }
    if (code === KEY.UP) {
      this.setZone("tabs");
      return true;
    }
    if (code === KEY.ENTER) {
      this.activateWatch();
      return true;
    }
    return false;
  },

  onChannelKey(code, event) {
    const ev = this.gameEvent();
    if (code === KEY.UP || code === KEY.DOWN) {
      clearTimeout(this.channelHold);
      this.channelHold = null;
      const groups = this.visibleGameGroups || this.gameGroups(ev);
      if (code === KEY.UP && this.channelIndex === 0) {
        if (this.watchButtons(ev).length) this.setZone("watch");
        else this.setZone("tabs");
      } else {
        this.channelIndex = clamp(
          this.channelIndex + (code === KEY.UP ? -1 : 1),
          0,
          Math.max(0, groups.length - 1)
        );
        this.channelFocusId = groups[this.channelIndex]?.[0]?.channel.id || "";
        if (!this.focusTarget()) this.patchChannelRows(ev, groups);
        else this.applyFocus();
      }
      return true;
    }
    if (code === KEY.ENTER) {
      const channel = (this.visibleGameGroups || this.gameGroups(ev))[this.channelIndex]?.[0]
        ?.channel;
      if (!event?.repeat && channel && !this.channelHold) {
        this.channelHold = setTimeout(() => {
          this.channelHold = null;
          if (!this.destroyed && this.zone === "channels" && this.gameId === ev.id)
            openChannelOptions(this, ev, channel);
        }, HOLD_MS);
      }
      return true;
    }
    return code === KEY.LEFT || code === KEY.RIGHT;
  }
};
