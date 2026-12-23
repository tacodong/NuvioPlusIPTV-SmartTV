// Sports (Nuvio + IPTV): Multiview, ported from Android's MultiviewScreen.kt,
// MultiviewDesign.kt and MultiviewPicker.kt (the Sports-started Multiview):
// up to four panes in Android's eight layouts, the floating top bar, the
// side panel with Sports' games (and the playlist's channels), the layout
// picker, Hold OK for one pane full screen, and the sound on the
// highlighted pane.
//
// Several decoded pictures aren't guaranteed on a TV web app (see
// sportsMultiviewPlayers.js). When this TV shows one, the highlighted pane
// plays and the others are live scoreboards, and Multiview says so.
//
// Keys (Android): arrows between panes (Up from the top row: the bar, Down
// from the bottom row: the panel); OK: the panel for that pane (a failed game
// stream tries the next one); Hold OK: that pane full screen (Left/Right:
// the next pane); Back: panel, then full screen, then the overlays, then out.

import { Router } from "../../../navigation/routerState.js";
import { ScreenUtils } from "../../../navigation/screen.js";
import { escapeAttribute, escapeHtml } from "../../home/homeUtils.js";
import { LiveTvGuide } from "../../../../livetv/data/liveTvGuide.js";
import { SportsRepository } from "../../../../livetv/sports/sportsRepository.js";
import { SportsLive, liveGamesByChannel } from "../../../../livetv/sports/sportsLive.js";
import {
  FILTER_ALL,
  SportsWatchLaunch,
  channelById,
  playbackParamsFor,
  rememberWorkingChannel,
  resolveMatch,
  watchFilters,
  watchGames,
  watchRows
} from "../../../../livetv/sports/sportsWatch.js";
import {
  LAYOUT_CHOICES,
  LAYOUTS,
  OVERLAY_MS,
  backAction,
  layoutFor,
  layoutTitle,
  nextFullPane,
  nextPane,
  paneCount,
  paneRects
} from "../../../../livetv/sports/sportsMultiviewLayout.js";
import { MultiviewPanes } from "../../../../livetv/sports/sportsMultiviewPlayers.js";
import { LocalStore } from "../../../../core/storage/localStore.js";
import { channelLogo, formatTime, statusColumn, bands } from "../sportsParts.js";
import { chip, gameCard, stripStatus } from "./sportsOverlayParts.js";

const ROUTE = "sportsMultiview";
const LAYOUT_KEY = "nuvioIptv.sportsMultiviewLayout.v1";
const KEY = { OK: 13, OK2: 23, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const W = 1920;
const H = 1080;
const OUTER = 12; // 6dp around the grid
const GAP = 8; // 4dp around each pane
const HOLD_MS = 500;
const TICK_MS = 15000;
const PANEL_ROWS = 6;
const CHANNEL_ROWS = 11;

function isOk(code) {
  return code === KEY.OK || code === KEY.OK2;
}

function dirOf(code) {
  return code === KEY.LEFT
    ? "left"
    : code === KEY.RIGHT
      ? "right"
      : code === KEY.UP
        ? "up"
        : code === KEY.DOWN
          ? "down"
          : "";
}

function swallow(event) {
  event?.preventDefault?.();
  event?.stopPropagation?.();
}

function layoutIcon(layout) {
  return `<span class="sports-mv-layouticon">${(LAYOUTS[layout] || [])
    .map(
      (b) =>
        `<span style="left:${b[0] * 100}%;top:${b[1] * 100}%;width:${(b[2] - b[0]) * 100}%;height:${(b[3] - b[1]) * 100}%"></span>`
    )
    .join("")}</span>`;
}

export const SportsMultiviewScreen = {
  container: null,

  async mount(params = {}) {
    this.container = document.getElementById(ROUTE);
    ScreenUtils.show(this.container);
    this.destroyed = false;
    this.params = params || {};
    const request = SportsWatchLaunch.take();
    const saved = LocalStore.get(LAYOUT_KEY, null);
    this.layout =
      params.fromPlayer || request.channelId
        ? layoutFor(request.panes)
        : LAYOUTS[saved]
          ? saved
          : "TWO";
    this.channels = [null, null, null, null];
    this.events = {};
    this.focused = 0;
    this.full = null;
    this.zone = "panes"; // panes | bar | picker | layout
    this.barIndex = 2;
    this.overlaysShown = true;
    this.picker = null;
    this.layoutPicker = null;
    this.container.innerHTML = `<div class="sports-mv"><div class="sports-mv-videos"></div><div class="sports-mv-ui"></div></div>`;
    this.videoLayer = this.container.querySelector(".sports-mv-videos");
    this.ui = this.container.querySelector(".sports-mv-ui");
    this.panes = new MultiviewPanes({
      host: this.videoLayer,
      onChange: () => {
        this.channels.forEach((channel, id) => {
          if (channel && this.events[id] && this.panes?.status(id) === "playing")
            rememberWorkingChannel(this.events[id], channel.id);
        });
        this.scheduleRender();
      }
    });
    this.unsubscribe = [
      SportsRepository.subscribe(() => this.scheduleRender()),
      SportsLive.subscribe(() => this.scheduleRender()),
      LiveTvGuide.subscribe(() => this.scheduleRender())
    ];
    this.tickTimer = setInterval(() => {
      void SportsRepository.refreshLive();
      this.render();
    }, TICK_MS);
    if (!SportsRepository.events().length) void SportsRepository.load();
    if (!SportsRepository.playlist()) await SportsRepository.loadPlaylist().catch(() => null);
    if (this.destroyed) return;
    // Opened while watching: that channel (and its game) starts in P1, and the
    // panel opens on the next pane, on the games.
    let edited = 0;
    const first = channelById(request.channelId);
    if (first) {
      this.assign(0, first, request.eventId);
      edited = paneCount(this.layout) > 1 ? 1 : 0;
    }
    this.openPicker(edited);
    this.wake();
    this.render();
  },

  cleanup() {
    this.destroyed = true;
    clearInterval(this.tickTimer);
    clearTimeout(this.renderTimer);
    clearTimeout(this.overlayTimer);
    clearTimeout(this.holdTimer);
    (this.unsubscribe || []).forEach((off) => off());
    this.unsubscribe = [];
    this.panes?.release();
    this.panes = null;
    ScreenUtils.hide(this.container);
  },

  // ---- panes -----------------------------------------------------------------

  count() {
    return paneCount(this.layout);
  },

  rects() {
    const grid = paneRects(this.layout, W - OUTER * 2, H - OUTER * 2, GAP / 2).map((r) => ({
      ...r,
      x: r.x + OUTER,
      y: r.y + OUTER
    }));
    if (this.full == null) return grid;
    return grid.map((r) =>
      r.id === this.full ? { id: r.id, x: 0, y: 0, width: W, height: H } : r
    );
  },

  syncVideo() {
    const rects = this.rects();
    rects.forEach((r) => this.panes.setRect(r.id, r, this.full != null && this.full !== r.id));
    this.panes.setAudible(this.focused);
  },

  assign(id, channel, eventId) {
    this.channels[id] = channel || null;
    if (eventId) this.events[id] = eventId;
    else delete this.events[id];
    const rect = this.rects().find((r) => r.id === id);
    this.panes.assign(id, channel, rect);
    this.panes.setAudible(this.focused);
    if (eventId && channel) SportsLive.pick(channel.id, eventId);
  },

  setLayout(layout) {
    const before = this.count();
    this.layout = layout;
    LocalStore.set(LAYOUT_KEY, layout);
    this.full = null;
    for (let id = this.count(); id < before; id += 1) this.assign(id, null);
    this.focused = Math.min(this.focused, this.count() - 1);
    this.syncVideo();
  },

  hasVideo(id) {
    return Boolean(this.channels[id]);
  },

  matches() {
    return SportsRepository.matches();
  },

  games() {
    return watchGames(
      SportsRepository.events(),
      this.matches(),
      SportsRepository.settings(),
      Date.now()
    );
  },

  /** The game in this pane: the one picked for it, else the live game on its channel. */
  gameIn(id) {
    const channel = this.channels[id];
    if (!channel) return null;
    const events = SportsRepository.events();
    const picked = this.events[id];
    if (picked) {
      const ev = events.find((e) => e.id === picked);
      if (ev) return ev;
    }
    return (
      liveGamesByChannel(events, this.matches(), SportsLive.picked).cards.get(channel.id) || null
    );
  },

  /** The game playing in a pane and its streams after the current one. */
  nextStreams(id) {
    const channel = this.channels[id];
    const games = this.games();
    const eventId =
      this.events[id] ||
      games.find((g) => g.channels.some((m) => m.channel.id === channel?.id))?.event.id;
    const game = games.find((g) => g.event.id === eventId);
    if (!game) return null;
    const at = game.channels.findIndex((m) => m.channel.id === channel?.id);
    return { game, rest: game.channels.slice(at + 1) };
  },

  playGame(paneId, game, channelId) {
    const match = resolveMatch(game.channels, channelId, game.event.id);
    if (!match) return false;
    this.assign(paneId, match.channel, game.event.id);
    this.focusPane(paneId);
    return true;
  },

  focusPane(id) {
    this.focused = Math.max(0, Math.min(this.count() - 1, id));
    this.panes.setAudible(this.focused);
  },

  paneClick(id) {
    // A failed game stream tries the game's next stream; otherwise OK opens the panel.
    if (this.panes.status(id) === "error") {
      const next = this.nextStreams(id);
      const m = next?.rest[0];
      if (m && this.playGame(id, next.game, m.channel.id)) return;
    }
    this.focusPane(id);
    this.openPicker(id);
  },

  toggleFull(id) {
    if (this.full != null) this.full = null;
    else if (this.hasVideo(id)) this.full = id;
    else {
      this.notice("Nothing to show full screen in this pane.");
      return;
    }
    this.wake();
    this.syncVideo();
  },

  // ---- overlays ----------------------------------------------------------------

  wake() {
    this.overlaysShown = true;
    clearTimeout(this.overlayTimer);
    if (this.zone === "panes")
      this.overlayTimer = setTimeout(() => {
        if (this.zone !== "panes") return;
        this.overlaysShown = false;
        this.render();
      }, OVERLAY_MS);
  },

  notice(text) {
    this.noticeText = String(text || "");
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.noticeText = "";
      this.render();
    }, 3500);
    this.render();
  },

  scheduleRender() {
    if (this.renderTimer) return;
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      this.render();
    }, 120);
  },

  // ---- drawing -------------------------------------------------------------------

  render() {
    if (this.destroyed || !this.ui) return;
    const settings = SportsRepository.settings();
    const parts = [];
    this.rects().forEach((r) => {
      if (this.full != null && this.full !== r.id) return;
      parts.push(this.renderPane(r, settings));
    });
    parts.push(this.renderBar());
    if (this.panes.mode === "one" && this.count() > 1 && this.full == null && this.overlaysShown)
      parts.push(
        `<div class="sports-mv-banner">This TV shows one live picture at a time: the highlighted pane plays, the others show live scores.</div>`
      );
    if (this.picker) parts.push(this.renderPicker(settings));
    if (this.layoutPicker) parts.push(this.renderLayoutPicker());
    if (this.noticeText)
      parts.push(`<div class="sports-ov-notice">${escapeHtml(this.noticeText)}</div>`);
    this.ui.innerHTML = parts.join("");
  },

  renderPane(r, settings) {
    const id = r.id;
    const channel = this.channels[id];
    const status = this.panes.status(id);
    const focused = this.zone === "panes" && this.focused === id;
    const full = this.full === id;
    const shown = this.overlaysShown || status === "starting" || status === "error";
    const audible = this.focused === id && channel;
    const style = `left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px`;
    const cls = [
      "sports-mv-pane",
      channel ? "" : "is-empty",
      focused && !full && this.overlaysShown ? "focused" : "",
      full ? "is-full" : "",
      shown ? "" : "is-quiet",
      status === "tile" ? "is-tile" : ""
    ]
      .filter(Boolean)
      .join(" ");
    let center = "";
    if (!channel) {
      center = `<div class="sports-mv-center"><span class="sports-mv-plus">+</span><b class="mui-strong">Add a channel</b><span class="sports-ov-dim">OK to pick a game</span></div>`;
    } else if (status === "tile") {
      center = this.renderTile(id, settings);
    } else if (status === "error") {
      const next = this.nextStreams(id)?.rest || null;
      const hint = !next
        ? "OK to replace or retry this pane"
        : next.length === 0
          ? "OK: pick another game"
          : next.length === 1
            ? `OK: try another stream · Next: ${next[0].channel.name}`
            : `OK: try another stream · Next: ${next[0].channel.name} · ${next.length - 1} more`;
      center = `<div class="sports-mv-center"><b class="mui-strong">Stream unavailable</b><span>${escapeHtml(hint)}</span></div>`;
    } else if (status === "starting") {
      center = `<div class="sports-mv-center"><b class="mui-strong">Loading…</b></div>`;
    }
    const show = channel ? this.nowOn(channel) : null;
    const hint = full ? "Back: all panes" : channel ? "Hold OK: full screen" : "";
    const label =
      channel && shown
        ? `<div class="sports-mv-label"><span class="sports-ov-tag">P${id + 1}</span><span class="sports-mv-label-logo">${channelLogo(channel)}</span><span class="sports-mv-label-text"><b>${escapeHtml(channel.name)}</b>${show ? `<span>${escapeHtml(show)}</span>` : ""}${focused && hint ? `<span>${escapeHtml(hint)}</span>` : ""}</span></div>`
        : "";
    const empty = !channel ? `<span class="sports-mv-pnum">P${id + 1}</span>` : "";
    const sound = audible
      ? shown
        ? `<span class="sports-mv-sound">🔊 Sound</span>`
        : `<span class="sports-mv-sound is-faint">🔊</span>`
      : "";
    return `<div class="${cls}" style="${style}" data-pane="${id}">${empty}${center}${label}${full ? "" : sound}</div>`;
  },

  // One live picture: the other panes are Brian-style live scoreboards.
  renderTile(id, settings) {
    const ev = this.gameIn(id);
    const channel = this.channels[id];
    if (!ev)
      return `<div class="sports-mv-center"><b>${escapeHtml(channel.name)}</b><span class="sports-ov-dim">Highlight this pane to watch it</span></div>`;
    return `
      <div class="sports-mv-tile">
        <div class="sports-scoreboard${ev.away && ev.home ? "" : " is-event"}">
          <span class="sports-scoreboard-bands">${bands(ev, settings.hideScores, false)}</span>
          ${statusColumn(ev, settings.hideScores, Date.now())}
        </div>
        <div class="sports-mv-tile-foot"><span class="sports-ov-dim">${escapeHtml(stripStatus(ev, settings.hideScores))} · ${escapeHtml(channel.name)}</span><span class="sports-ov-dim">Highlight this pane to watch it</span></div>
      </div>`;
  },

  nowOn(channel) {
    const list = LiveTvGuide.programmesFor(channel);
    if (!Array.isArray(list)) return "";
    const now = Date.now();
    const p = list.find((item) => item.start <= now && item.end > now);
    return p ? `${p.title} · ${formatTime(p.start)} – ${formatTime(p.end)}` : "";
  },

  barItems() {
    return [
      { id: "layout", label: layoutTitle(this.layout) },
      { id: "streams", label: "Streams" },
      {
        id: "full",
        label: this.full != null ? "All panes" : "Full screen",
        disabled: this.full == null && !this.hasVideo(this.focused)
      },
      { id: "exit", label: "Exit" }
    ];
  },

  renderBar() {
    if (!this.overlaysShown && this.zone !== "bar") return "";
    const items = this.barItems();
    const html = items
      .map((item, i) => {
        const focused = this.zone === "bar" && this.barIndex === i;
        if (item.id === "layout")
          return `<span class="sports-ov-chip sports-mv-layoutbtn${focused ? " focused" : ""}">${layoutIcon(this.layout)}${escapeHtml(item.label)}</span><span class="sports-mv-divider"></span>`;
        return chip(item.label, { focused, disabled: item.disabled, zone: "mv-bar", pos: i });
      })
      .join("");
    const sound = this.channels[this.focused] ? `Sound: P${this.focused + 1}` : "";
    const pictures = this.panes.mode === "one" && this.count() > 1 ? " · 1 live picture" : "";
    return `
      <div class="sports-mv-bar">
        <div class="sports-mv-bar-title"><span>MULTIVIEW</span></div>
        ${html}
        <span class="sports-mv-divider"></span>
        <span class="sports-ov-dim">${escapeHtml(sound + pictures)}</span>
      </div>`;
  },

  // ---- the side panel (Android MultiviewChannelPicker) ---------------------------

  openPicker(pane) {
    const id = Math.max(0, Math.min(this.count() - 1, pane));
    this.picker = {
      returnZone: this.zone,
      pane: id,
      sports: true,
      zone: "list", // tabs | actions | filters | list
      tabIndex: 1,
      actionIndex: 0,
      filter: (this.picker && this.picker.filter) || FILTER_ALL,
      filterIndex: 0,
      cursor: -1,
      streamsGame: null,
      streamIndex: 0,
      optionsGame: null,
      optionIndex: 0,
      group: null,
      groupIndex: 0,
      channelIndex: 0
    };
    this.zone = "picker";
    this.overlaysShown = true;
    clearTimeout(this.overlayTimer);
  },

  closePicker() {
    const returnZone = this.picker?.returnZone;
    this.picker = null;
    this.zone = returnZone === "bar" ? "bar" : "panes";
    this.wake();
  },

  pickerItems(settings) {
    const p = this.picker;
    const rows = watchRows(
      SportsRepository.events(),
      this.matches(),
      settings,
      Date.now(),
      p.filter
    );
    const items = [];
    rows.forEach((row) => {
      items.push({ title: row.title });
      row.games.forEach((game) => items.push({ game, rowKey: row.key }));
    });
    return items;
  },

  pickerActions() {
    const p = this.picker;
    const actions = [];
    if (this.channels[p.pane] || this.panes.status(p.pane) === "error")
      actions.push({ id: "clear", label: "Clear" });
    if (this.panes.status(p.pane) === "error") actions.push({ id: "retry", label: "Retry" });
    return actions;
  },

  groups() {
    const list = SportsRepository.sportsChannels().channels;
    const out = [];
    const at = new Map();
    list.forEach((c) => {
      const g = c.group || "Other";
      if (!at.has(g)) {
        at.set(g, out.length);
        out.push({ name: g, channels: [] });
      }
      out[at.get(g)].channels.push(c);
    });
    return out;
  },

  renderPicker(settings) {
    const p = this.picker;
    const rect = this.rects().find((r) => r.id === p.pane);
    const dockRight = rect ? rect.x + rect.width / 2 <= W / 2 : true;
    const title = p.optionsGame
      ? p.optionsGame.event.title
      : p.sports
        ? p.streamsGame
          ? "Other streams"
          : "Games"
        : "Channels";
    const hint = p.optionsGame
      ? "OK: choose · Back: games"
      : p.sports && p.streamsGame
        ? `OK: play this stream in P${p.pane + 1} · Back: games`
        : p.sports
          ? `OK: play in P${p.pane + 1} · Hold OK: more options · Back: close`
          : `OK: open or play in P${p.pane + 1} · Left: groups · Back: close`;
    const tabs = `<div class="sports-mv-tabs">${chip("Channels", {
      selected: !p.sports,
      focused: p.zone === "tabs" && p.tabIndex === 0
    })}${chip("Sports", { icon: "⚽", selected: p.sports, focused: p.zone === "tabs" && p.tabIndex === 1 })}</div>`;
    const actions = this.pickerActions();
    const actionRow = actions.length
      ? `<div class="sports-mv-actions">${actions
          .map((a, i) => chip(a.label, { focused: p.zone === "actions" && p.actionIndex === i }))
          .join("")}</div>`
      : "";
    let filters = "";
    let list;
    if (p.sports && !p.streamsGame && !p.optionsGame) {
      const fl = watchFilters(this.games(), settings);
      p.filterIndex = Math.max(
        0,
        fl.findIndex((f) => f.key === p.filter)
      );
      this.filterList = fl;
      filters = `<div class="sports-mv-filters"><div class="sports-mv-filters-in" style="-webkit-transform:translateX(-${Math.max(0, p.filterIndex - 1) * 142}px)">${fl
        .map((f, i) =>
          chip(`${f.icon ? `${f.icon}  ` : ""}${f.label}`, {
            selected: f.key === p.filter,
            focused: p.zone === "filters" && p.filterIndex === i
          })
        )
        .join("")}</div></div>`;
    }
    if (p.optionsGame) {
      list = [
        ["Change stream", "Pick another broadcast of this game"],
        ["View in Sports hub", "Open the game's page"]
      ]
        .map(
          (o, i) =>
            `<div class="sports-mv-option${p.zone === "list" && p.optionIndex === i ? " focused" : ""}"><b>${o[0]}</b><span class="sports-ov-dim">${o[1]}</span></div>`
        )
        .join("");
    } else if (p.sports && p.streamsGame) {
      const streams = p.streamsGame.channels;
      list = streams.length
        ? streams
            .map((m, i) => {
              const playing = m.channel.id === this.channels[p.pane]?.id;
              return `<div class="sports-mv-row${p.zone === "list" && p.streamIndex === i ? " focused" : ""}${playing ? " is-chosen" : ""}"><span class="sports-mv-optlogo">${channelLogo(m.channel)}</span><span class="sports-mv-opttext"><b>${escapeHtml(m.channel.name)}</b><span class="sports-ov-dim">${escapeHtml(m.how || "")}</span></span>${playing ? `<span class="sports-ov-tag is-pane">PLAYING</span>` : i === 0 ? `<span class="sports-ov-tag">BEST MATCH</span>` : ""}</div>`;
            })
            .join("")
        : `<div class="sports-ov-empty"><span class="sports-ov-dim">No streams available for this game.</span></div>`;
    } else if (p.sports) {
      list = this.renderGameList(settings);
    } else {
      list = this.renderChannelList();
    }
    return `
      <div class="sports-mv-scrim"></div>
      <div class="sports-mv-picker${dockRight ? " is-right" : ""}">
        <div class="sports-mv-picker-head"><span class="sports-ov-dim">Pane ${p.pane + 1}</span><b>${escapeHtml(title)}</b></div>
        ${tabs}${actionRow}${filters}
        <div class="sports-mv-list">${list}</div>
        <div class="sports-mv-picker-hint">${escapeHtml(hint)}</div>
      </div>`;
  },

  renderGameList(settings) {
    const p = this.picker;
    const items = this.pickerItems(settings);
    const gameAt = [];
    items.forEach((item, i) => item.game && gameAt.push(i));
    this.gameAt = gameAt;
    this.items = items;
    if (!gameAt.length) {
      const loading = SportsRepository.isLoading();
      return `<div class="sports-ov-empty"><b>${loading ? "Loading games…" : "No live games available"}</b><span class="sports-ov-dim">${
        loading
          ? "Fetching today's games and finding their channels. The first time can take a moment."
          : "Your Sports games appear here when they are live or about to start."
      }</span></div>`;
    }
    if (p.cursor < 0) {
      // Start on the pane's game, else the first with a channel.
      const current = this.events[p.pane];
      let at = gameAt.findIndex((i) => items[i].game.event.id === current);
      if (at < 0) at = gameAt.findIndex((i) => items[i].game.channels.length);
      p.cursor = Math.max(0, at);
    }
    p.cursor = Math.min(p.cursor, gameAt.length - 1);
    const focusedItem = gameAt[p.cursor];
    const from = Math.max(0, focusedItem - 1);
    const paneIds = this.channels.slice(0, this.count()).map((c) => c?.id || null);
    return items
      .slice(from, from + PANEL_ROWS + 2)
      .map((item, k) => {
        const i = from + k;
        if (!item.game) return `<div class="sports-mv-section">${escapeHtml(item.title)}</div>`;
        return gameCard(item.game, {
          selected: item.game.event.id === this.events[p.pane],
          paneChannelIds: paneIds,
          focusedPane: p.pane,
          hideScores: settings.hideScores,
          focused: p.zone === "list" && i === focusedItem,
          wide: true,
          pos: i
        });
      })
      .join("");
  },

  renderChannelList() {
    const p = this.picker;
    const groups = this.groups();
    if (!groups.length)
      return `<div class="sports-ov-empty"><span class="sports-ov-dim">No playlist channels loaded.</span></div>`;
    if (p.group == null) {
      p.groupIndex = Math.min(p.groupIndex, groups.length - 1);
      const from = Math.max(0, Math.min(p.groupIndex - 3, groups.length - CHANNEL_ROWS));
      return groups
        .slice(from, from + CHANNEL_ROWS)
        .map((g, k) => {
          const i = from + k;
          return `<div class="sports-mv-row${p.zone === "list" && i === p.groupIndex ? " focused" : ""}"><b>${escapeHtml(g.name)}</b><span class="sports-ov-dim">${g.channels.length}</span></div>`;
        })
        .join("");
    }
    const group = groups.find((g) => g.name === p.group);
    const list = group?.channels || [];
    p.channelIndex = Math.min(p.channelIndex, Math.max(0, list.length - 1));
    const from = Math.max(0, Math.min(p.channelIndex - 3, list.length - CHANNEL_ROWS));
    return (
      `<div class="sports-mv-section">${escapeHtml(p.group)}</div>` +
      list
        .slice(from, from + CHANNEL_ROWS)
        .map((c, k) => {
          const i = from + k;
          const playing = this.channels[p.pane]?.id === c.id;
          return `<div class="sports-mv-row${p.zone === "list" && i === p.channelIndex ? " focused" : ""}${playing ? " is-chosen" : ""}"><span class="sports-mv-optlogo">${channelLogo(c)}</span><b>${escapeHtml(c.name)}</b>${playing ? `<span class="sports-ov-tag is-pane">P${p.pane + 1}</span>` : ""}</div>`;
        })
        .join("")
    );
  },

  pickerKey(code, event) {
    const p = this.picker;
    const actions = this.pickerActions();
    const filtersShown = p.sports && !p.streamsGame && !p.optionsGame;
    const below = (from) => {
      const order = ["tabs", "actions", "filters", "list"].filter(
        (z) =>
          z === "tabs" ||
          z === "list" ||
          (z === "actions" && actions.length) ||
          (z === "filters" && filtersShown)
      );
      return order[Math.min(order.length - 1, order.indexOf(from) + 1)];
    };
    const above = (from) => {
      const order = ["tabs", "actions", "filters", "list"].filter(
        (z) =>
          z === "tabs" ||
          z === "list" ||
          (z === "actions" && actions.length) ||
          (z === "filters" && filtersShown)
      );
      return order[Math.max(0, order.indexOf(from) - 1)];
    };
    if (p.zone === "tabs") {
      if (code === KEY.LEFT || code === KEY.RIGHT) p.tabIndex = code === KEY.LEFT ? 0 : 1;
      else if (code === KEY.DOWN) p.zone = below("tabs");
      else if (isOk(code)) {
        p.sports = p.tabIndex === 1;
        p.streamsGame = p.optionsGame = null;
      }
      return;
    }
    if (p.zone === "actions") {
      if (code === KEY.LEFT || code === KEY.RIGHT)
        p.actionIndex = Math.max(
          0,
          Math.min(actions.length - 1, p.actionIndex + (code === KEY.LEFT ? -1 : 1))
        );
      else if (code === KEY.UP) p.zone = "tabs";
      else if (code === KEY.DOWN) p.zone = below("actions");
      else if (isOk(code)) {
        const a = actions[p.actionIndex];
        if (a?.id === "clear") this.assign(p.pane, null);
        if (a?.id === "retry") this.panes.retry(p.pane);
        p.zone = "list";
      }
      return;
    }
    if (p.zone === "filters") {
      const fl = this.filterList || [];
      if (code === KEY.LEFT || code === KEY.RIGHT) {
        p.filterIndex = Math.max(
          0,
          Math.min(fl.length - 1, p.filterIndex + (code === KEY.LEFT ? -1 : 1))
        );
        p.filter = fl[p.filterIndex]?.key || FILTER_ALL;
        p.cursor = -1;
      } else if (code === KEY.UP) p.zone = above("filters");
      else if (code === KEY.DOWN) p.zone = "list";
      return;
    }
    // The list.
    if (p.optionsGame) {
      if (code === KEY.DOWN) p.optionIndex = Math.min(1, p.optionIndex + 1);
      else if (code === KEY.UP) {
        if (p.optionIndex > 0) p.optionIndex -= 1;
        else p.zone = above("list");
      } else if (code === KEY.LEFT) p.optionsGame = null;
      else if (isOk(code) && !event?.repeat) {
        const g = p.optionsGame;
        p.optionsGame = null;
        if (p.optionIndex === 0) {
          p.streamsGame = g;
          p.streamIndex = Math.max(
            0,
            g.channels.findIndex((m) => m.channel.id === this.channels[p.pane]?.id)
          );
        } else this.openGamePage(g.event.id);
      }
      return;
    }
    if (p.sports && p.streamsGame) {
      const streams = p.streamsGame.channels;
      if (code === KEY.DOWN) p.streamIndex = Math.min(streams.length - 1, p.streamIndex + 1);
      else if (code === KEY.UP) {
        if (p.streamIndex > 0) p.streamIndex -= 1;
        else p.zone = above("list");
      } else if (code === KEY.LEFT) p.streamsGame = null;
      else if (isOk(code) && !event?.repeat) {
        const m = streams[p.streamIndex];
        if (m && this.playGame(p.pane, p.streamsGame, m.channel.id)) this.closePicker();
      }
      return;
    }
    if (p.sports) {
      const gameAt = this.gameAt || [];
      if (code === KEY.DOWN) p.cursor = Math.min(gameAt.length - 1, p.cursor + 1);
      else if (code === KEY.UP) {
        if (p.cursor > 0) p.cursor -= 1;
        else p.zone = above("list");
      } else if (code === KEY.LEFT && !event?.repeat) {
        if (p.cursor > 0) p.cursor = 0;
        else p.zone = above("list");
      } else if (isOk(code) && !event?.repeat) {
        // A quick press plays the game; held, more options (released in onKeyUp).
        const game = this.items?.[gameAt[p.cursor]]?.game;
        this.okDown = { game };
        clearTimeout(this.holdTimer);
        this.holdTimer = setTimeout(() => {
          this.okDown = null;
          if (this.picker && game) {
            this.picker.optionsGame = game;
            this.picker.optionIndex = 0;
            this.render();
          }
        }, HOLD_MS);
      }
      return;
    }
    // Channels: groups, then a group's channels.
    const groups = this.groups();
    if (p.group == null) {
      if (code === KEY.DOWN) p.groupIndex = Math.min(groups.length - 1, p.groupIndex + 1);
      else if (code === KEY.UP) {
        if (p.groupIndex > 0) p.groupIndex -= 1;
        else p.zone = above("list");
      } else if ((isOk(code) || code === KEY.RIGHT) && groups[p.groupIndex]) {
        p.group = groups[p.groupIndex].name;
        p.channelIndex = 0;
      }
      return;
    }
    const list = groups.find((g) => g.name === p.group)?.channels || [];
    if (code === KEY.DOWN) p.channelIndex = Math.min(list.length - 1, p.channelIndex + 1);
    else if (code === KEY.UP) {
      if (p.channelIndex > 0) p.channelIndex -= 1;
      else p.zone = above("list");
    } else if (code === KEY.LEFT) p.group = null;
    else if (isOk(code) && !event?.repeat && list[p.channelIndex]) {
      this.assign(p.pane, list[p.channelIndex]);
      this.focusPane(p.pane);
      this.closePicker();
    }
  },

  pickerOkUp() {
    if (!this.okDown) return;
    const { game } = this.okDown;
    this.okDown = null;
    clearTimeout(this.holdTimer);
    if (!game || !this.picker) return;
    if (!game.channels.length) {
      this.notice("No matched channel for this game. Choose a broadcast on the Sports page first.");
      return;
    }
    if (this.playGame(this.picker.pane, game)) this.closePicker();
    else this.notice("No available stream for this game right now.");
  },

  openGamePage(eventId) {
    // Android saves Multiview to come back to; on the web Back from the game page returns to Sports.
    SportsWatchLaunch.openGame(eventId);
    void Router.navigate("sports", { openEventId: eventId }, { dropCurrentRoute: true });
  },

  // ---- the layout picker -----------------------------------------------------------

  renderLayoutPicker() {
    const lp = this.layoutPicker;
    const rows = LAYOUT_CHOICES.map(
      (c, i) =>
        `<div class="sports-mv-row${lp.index === i ? " focused" : ""}${c.id === this.layout ? " is-chosen" : ""}">${layoutIcon(c.id)}<span class="sports-mv-opttext"><b>${escapeHtml(c.title)}</b><span class="sports-ov-dim">${escapeHtml(c.detail)}</span></span></div>`
    );
    // Not on Android: whether to try a live picture in every pane on this TV.
    const many = this.panes.mode === "many";
    const support = this.panes.support.max > 1;
    rows.push(
      `<div class="sports-mv-row${lp.index === LAYOUT_CHOICES.length ? " focused" : ""}"><span class="sports-mv-opttext"><b>Live pictures: ${many ? "every pane" : "one pane"}</b><span class="sports-ov-dim">${escapeHtml(
        support
          ? many
            ? "OK: one live picture, the others show scores"
            : "OK: try a live picture in every pane"
          : "This TV plays one picture at a time"
      )}</span></span></div>`
    );
    return `
      <div class="sports-mv-scrim"></div>
      <div class="sports-mv-picker sports-mv-layouts">
        <div class="sports-mv-picker-head"><span class="sports-ov-dim">MULTIVIEW</span><b>Layout</b></div>
        <div class="sports-mv-list">${rows.join("")}</div>
        <div class="sports-mv-picker-hint">OK: apply · Back: close</div>
      </div>`;
  },

  layoutKey(code) {
    const lp = this.layoutPicker;
    const last = LAYOUT_CHOICES.length;
    if (code === KEY.DOWN) lp.index = Math.min(last, lp.index + 1);
    else if (code === KEY.UP) lp.index = Math.max(0, lp.index - 1);
    else if (isOk(code)) {
      if (lp.index === last) {
        this.panes.setMode(this.panes.mode === "many" ? "one" : "many", "chosen in Multiview");
        this.syncVideo();
      } else {
        this.setLayout(LAYOUT_CHOICES[lp.index].id);
        this.layoutPicker = null;
        this.zone = "panes";
        this.wake();
      }
    }
  },

  // ---- keys ------------------------------------------------------------------------

  onKeyDown(event) {
    const code = Number(event?.keyCode || 0);
    if (!dirOf(code) && !isOk(code)) return;
    swallow(event);
    if (this.zone === "picker" && this.picker) {
      this.pickerKey(code, event);
      this.render();
      return;
    }
    if (this.zone === "layout" && this.layoutPicker) {
      this.layoutKey(code);
      this.render();
      return;
    }
    if (this.zone === "bar") {
      const items = this.barItems();
      if (code === KEY.LEFT || code === KEY.RIGHT)
        this.barIndex = Math.max(
          0,
          Math.min(items.length - 1, this.barIndex + (code === KEY.LEFT ? -1 : 1))
        );
      else if (code === KEY.DOWN) {
        this.zone = "panes";
        this.wake();
      } else if (isOk(code) && !event?.repeat) this.pressBar(items[this.barIndex]);
      this.render();
      return;
    }
    // Panes. With the overlays hidden, the first arrow only brings them back.
    const dir = dirOf(code);
    if (!this.overlaysShown && dir && !(this.full != null && (dir === "left" || dir === "right"))) {
      this.wake();
      this.render();
      return;
    }
    this.wake();
    if (isOk(code)) {
      if (event?.repeat) return;
      const id = this.full != null ? this.full : this.focused;
      this.paneOk = { id, held: false };
      clearTimeout(this.holdTimer);
      this.holdTimer = setTimeout(() => {
        if (!this.paneOk) return;
        this.paneOk.held = true;
        if (this.full != null || this.hasVideo(id)) this.toggleFull(id);
        this.render();
      }, HOLD_MS);
      return;
    }
    if (this.full != null) {
      if (dir === "up") this.toBar();
      else if (dir === "down") {
        this.focusPane(this.full);
        this.openPicker(this.full);
      } else {
        const filled = [];
        for (let i = 0; i < this.count(); i += 1) if (this.hasVideo(i)) filled.push(i);
        const next = nextFullPane(filled, this.full, dir === "right");
        if (next !== this.full) {
          this.full = next;
          this.focusPane(next);
          this.syncVideo();
        }
      }
      this.render();
      return;
    }
    const next = nextPane(this.layout, this.focused, dir);
    if (next === this.focused && dir === "up") this.toBar();
    else if (next === this.focused && dir === "down") this.openPicker(this.focused);
    else this.focusPane(next);
    this.render();
  },

  onKeyUp(event) {
    const code = Number(event?.keyCode || 0);
    if (!isOk(code)) return;
    if (this.zone === "picker") {
      this.pickerOkUp();
      this.render();
      return;
    }
    const ok = this.paneOk;
    this.paneOk = null;
    clearTimeout(this.holdTimer);
    if (ok && !ok.held && this.zone === "panes") {
      this.paneClick(ok.id);
      this.render();
    }
  },

  toBar() {
    this.zone = "bar";
    this.barIndex = 1;
    this.overlaysShown = true;
    clearTimeout(this.overlayTimer);
  },

  pressBar(item) {
    if (!item || item.disabled) return;
    if (item.id === "layout") {
      this.layoutPicker = {
        index: Math.max(
          0,
          LAYOUT_CHOICES.findIndex((c) => c.id === this.layout)
        )
      };
      this.zone = "layout";
    } else if (item.id === "streams") this.openPicker(this.focused);
    else if (item.id === "full") {
      this.zone = "panes";
      this.toggleFull(this.focused);
    } else if (item.id === "exit") this.leave();
  },

  consumeBackRequest() {
    if (this.zone === "layout") {
      this.layoutPicker = null;
      this.zone = "bar";
      this.wake();
      this.render();
      return true;
    }
    if (this.zone === "bar") {
      this.zone = "panes";
      this.overlaysShown = false;
      this.render();
      return true;
    }
    const action = backAction(Boolean(this.picker), this.overlaysShown, this.full != null);
    if (action === "closePicker") this.closePicker();
    else if (action === "allPanes") {
      this.full = null;
      this.syncVideo();
      this.wake();
    } else if (action === "hideOverlays") {
      clearTimeout(this.overlayTimer);
      this.overlaysShown = false;
    } else {
      this.leave();
      return true;
    }
    this.render();
    return true;
  },

  /** Out of Multiview: keep the pane with sound in full screen. */
  leave() {
    const channel = this.channels[this.focused];
    if (channel) {
      const eventId = this.events[this.focused] || this.gameIn(this.focused)?.id || null;
      const params = playbackParamsFor(channel, eventId);
      if (params) {
        if (this.params.returnRoute) params.returnRoute = this.params.returnRoute;
        SportsWatchLaunch.returnToSingle(channel.id, eventId);
        this.panes?.release();
        void Router.navigate("player", params, { dropCurrentRoute: true });
        return;
      }
    }
    void Router.back();
  },

  onPointerActivate() {},

  captureRouteState() {
    return null;
  },

  escapeAttribute
};
