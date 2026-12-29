import { pageIcon } from "../mysports/sportsPageIcons.js";
// Sports (Nuvio + IPTV): Sports while you watch full screen, ported from
// Android's LiveTvPlayerScreen.kt Sports parts:
//   - the score on the info bar and the game card in the corner while the
//     player's controls are up (SportsScoreTag / SportsCornerCard);
//   - the game strip over the video (SportsGameStrip): Sports' rows of games
//     on now or soon, OK plays one, Hold OK shows its other streams, "Add
//     pane" opens Multiview;
//   - the game panel (LiveGamePanel), the goal pop-up when the game you watch
//     scores (GoalPopup) and the pinned scores in the corner (SportsPins).
//
// The shared player calls in through five one-line hooks marked
// "// Live TV (fork)" (mount, cleanup, key down/up, Back, controls shown).
//
// Keys while a Sports channel plays (Android has play-bar buttons for these;
// the web player's bar is upstream's, so they're keys and strip buttons):
//   Down (controls hidden)  the game strip        Red     the game panel
//   Green                   the game strip        Yellow  pin / unpin the score
//   Blue                    Multiview             OK on a goal pop-up: game panel

import { Router } from "../../../navigation/routerState.js";
import { PlayerController } from "../../../../core/player/playerController.js";
import { Platform } from "../../../../platform/index.js";
import { escapeHtml } from "../../home/homeUtils.js";
import { SportsRepository } from "../../../../livetv/sports/sportsRepository.js";
import { SportsMyFeed } from "../../../../livetv/sports/sportsTeams.js";
import {
  SportsLive,
  goalHeading,
  goalPopupAllowed,
  liveGamesByChannel,
  pinsToDrop,
  scoreSnapshot,
  scoringSide
} from "../../../../livetv/sports/sportsLive.js";
import {
  SportsWatchLaunch,
  channelById,
  channelIdFromParams,
  playbackParamsFor,
  rememberWorkingChannel,
  resolveMatch,
  watchGames,
  watchRows
} from "../../../../livetv/sports/sportsWatch.js";
import {
  chip,
  cornerCard,
  gameCard,
  goalPopup,
  keyDot,
  pinStrip,
  scoreTag,
  streamCard
} from "./sportsOverlayParts.js";
import { GamePanel } from "./sportsGamePanel.js";
import { openSportsMultiview } from "./sportsMultiviewRoute.js";

const KEY = { OK: 13, OK2: 23, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const COLOR = { RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406 };
const TICK_MS = 15000;
const LIVE_REFRESH_MS = 60000;
const GOAL_MS = 8000;
const HOLD_MS = 500;
const NOTICE_MS = 3500;
const CARD_W = 510; // 250dp card + 5dp gap, x2
const STRIP_W = 1776;

// Kept across a channel switch (the player remounts for each channel).
const keep = { stripFor: "", selection: null, row: "" };
let colourKeysRegistered = false;

function registerColourKeys() {
  if (colourKeysRegistered || !Platform.isTizen()) return;
  colourKeysRegistered = true;
  const input = globalThis.tizen?.tvinputdevice;
  ["ColorF0Red", "ColorF1Green", "ColorF2Yellow", "ColorF3Blue"].forEach((name) => {
    try {
      input?.registerKey?.(name);
    } catch (_) {
      // Older firmware: the colour keys simply don't arrive.
    }
  });
}

function isOk(code) {
  return code === KEY.OK || code === KEY.OK2;
}

function swallow(event) {
  event?.preventDefault?.();
  event?.stopPropagation?.();
  event?.stopImmediatePropagation?.();
}

export function attachSportsOverlay(screen) {
  const params = screen.params || {};
  const channelId = channelIdFromParams(params);
  const fromSports = params.returnRoute === "sports" || params.sportsWatch === true;
  if (!channelId && !SportsLive.pins.length) return null;
  return new PlayerSportsOverlay(screen, channelId, fromSports);
}

class PlayerSportsOverlay {
  constructor(screen, channelId, fromSports) {
    this.screen = screen;
    this.channelId = channelId;
    this.fromSports = fromSports;
    this.channel = channelById(channelId);
    this.strip = null;
    this.panelOpen = false;
    this.panel = new GamePanel({
      repo: SportsRepository,
      matches: () => SportsRepository.matches(),
      render: () => this.render(),
      notice: (text) => this.notice(text),
      event: () => this.gameHere,
      isOpen: () => this.panelOpen,
      openGamePage: (ev) => this.openGamePage(ev)
    });
    this.goal = null;
    this.lastScores = null;
    this.pinSeen = {};
    this.root = document.createElement("div");
    this.root.className = "sports-ov-root";
    screen.container?.appendChild(this.root);
    registerColourKeys();
    const event = (screen.params || {}).sportsEventId;
    if (event && channelId) SportsLive.pick(channelId, event);
    this.unsubscribe = [
      SportsRepository.subscribe(() => this.render()),
      SportsLive.subscribe(() => this.render())
    ];
    // The player has no key-up handler: OK's release (play vs Hold OK) is heard here.
    this.keyUp = (event) => this.onKeyUp(event);
    document.addEventListener("keyup", this.keyUp, true);
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    // The Sports page's own refresh stops when it closes: keep the scores moving.
    this.liveTimer = setInterval(() => void SportsRepository.refreshLive(), LIVE_REFRESH_MS);
    if (channelId) {
      if (fromSports && !SportsRepository.events().length) void SportsRepository.load();
    }
    // Back from Multiview, or a channel picked in the strip: the strip stays open.
    const handoff = SportsWatchLaunch.takeSingle(channelId);
    if (handoff) keep.selection = { channelId, eventId: handoff.eventId };
    if (channelId && (handoff || keep.stripFor === channelId)) this.openStrip();
    keep.stripFor = "";
    this.tick();
  }

  // ---- data ------------------------------------------------------------------

  settings() {
    return SportsRepository.settings();
  }

  live() {
    return liveGamesByChannel(
      SportsRepository.events(),
      SportsRepository.matches(),
      SportsLive.picked
    );
  }

  // Every game by id. A game pinned from My Sports can be in the follow feed
  // only; the Sports page's copy wins, as it honours Score Delay.
  pinnableGames() {
    const byId = new Map(SportsMyFeed.events().map((ev) => [ev.id, ev]));
    SportsRepository.events().forEach((ev) => byId.set(ev.id, ev));
    return byId;
  }

  sportsOn() {
    return this.settings().showInSidebar !== false;
  }

  tick() {
    const now = Date.now();
    const settings = this.settings();
    const live = this.live();
    const card = this.channelId ? live.cards.get(this.channelId) || null : null;
    this.cardHere = card;
    this.gameHere = card && card.away && card.home && this.sportsOn() ? card : null;
    SportsLive.watching = this.gameHere?.id || null;
    // The goal pop-up: the game being watched scores (its score went up since we last saw it).
    const g = this.gameHere;
    const eventId =
      g?.id || (SportsLive.picked?.channelId === this.channelId ? SportsLive.picked.eventId : null);
    const clock = PlayerController.getCurrentTimeSeconds();
    if (
      this.channelId &&
      eventId &&
      PlayerController.isPlaying &&
      clock > (this.playbackClock || 0)
    ) {
      rememberWorkingChannel(eventId, this.channelId);
    }
    this.playbackClock = clock;
    if (g) {
      const side = scoringSide(this.lastScores, g);
      this.lastScores = { eventId: g.id, scores: scoreSnapshot(g) };
      if (side && goalPopupAllowed(g, settings) && !this.panelOpen && !this.strip) {
        this.goal = { ev: g, team: side.team };
        clearTimeout(this.goalTimer);
        this.goalTimer = setTimeout(() => {
          this.goal = null;
          this.render();
        }, GOAL_MS);
      }
    } else this.lastScores = null;
    if (SportsLive.pins.length) {
      const byId = this.pinnableGames();
      SportsLive.dropPins(pinsToDrop(SportsLive.pins, byId, now, this.pinSeen));
    }
    this.render();
  }

  // ---- drawing ---------------------------------------------------------------

  render() {
    if (!this.root) return;
    const settings = this.settings();
    const now = Date.now();
    const controls = Boolean(this.screen.controlsVisible);
    const live = this.live();
    const card = this.channelId ? live.cards.get(this.channelId) : null;
    if (card !== this.cardHere) {
      this.cardHere = card || null;
      this.gameHere = card && card.away && card.home && this.sportsOn() ? card : null;
    }
    SportsLive.watching = this.gameHere?.id || null;
    const parts = [];
    const covered = this.panelOpen || Boolean(this.strip);
    // Pinned scores: top left while nothing else covers the corner.
    if (
      SportsLive.pins.length &&
      !controls &&
      !covered &&
      this.sportsOn() &&
      settings.pinnedScores !== false &&
      !settings.hideScores
    ) {
      const byId = this.pinnableGames();
      const pins = SportsLive.pins
        .map((id) => (byId.get(id) ? pinStrip(byId.get(id)) : ""))
        .join("");
      if (pins) parts.push(`<div class="sports-ov-pins">${pins}</div>`);
    }
    // The game card in the corner while the controls are up.
    if (
      controls &&
      !covered &&
      card &&
      this.sportsOn() &&
      settings.scoreOnInfoBar !== false &&
      settings.cornerCard !== false
    ) {
      parts.push(
        `<div class="sports-ov-cornerwrap">${cornerCard(card, settings.hideScores, now, this.keyHint())}</div>`
      );
    } else if (controls && !covered && this.fromSports && this.sportsOn()) {
      parts.push(
        `<div class="sports-ov-cornerwrap"><div class="sports-ov-hint">${this.keyHint()}</div></div>`
      );
    }
    if (this.goal && !covered)
      parts.push(
        goalPopup(this.goal.ev, this.goal.team, goalHeading(this.goal.ev, this.goal.team))
      );
    if (this.strip) parts.push(this.renderStrip(settings));
    let scroll = 0;
    if (this.panelOpen && this.gameHere) {
      scroll = this.root.querySelector(".sports-ov-panel-body")?.scrollTop || 0;
      parts.push(this.panel.render(this.gameHere, settings, this.channel?.name || ""));
    }
    if (this.noticeText)
      parts.push(`<div class="sports-ov-notice">${escapeHtml(this.noticeText)}</div>`);
    this.root.innerHTML = parts.join("");
    const body = this.root.querySelector(".sports-ov-panel-body");
    if (body && scroll) body.scrollTop = scroll;
    this.renderScoreTag(controls, live, settings);
  }

  keyHint() {
    const bits = [];
    if (this.fromSports) bits.push(`${pageIcon("down")} ${keyDot("green")} Games`);
    if (this.gameHere && !this.settings().hideScores) bits.push(`${keyDot("red")} Game`);
    if (this.pinnable()) bits.push(`${keyDot("yellow")} Pin score`);
    if (this.channelId) bits.push(`${keyDot("blue")} Multiview`);
    return bits.join(" · ");
  }

  // The score next to the channel's name on the info bar.
  renderScoreTag(controls, live, settings) {
    const meta = this.screen.container?.querySelector(".player-meta");
    if (!meta) return;
    let node = meta.querySelector(".sports-ov-scoretag-host");
    const ev = this.channelId ? live.scores.get(this.channelId) : null;
    const show =
      controls &&
      ev &&
      this.sportsOn() &&
      settings.scoreOnInfoBar !== false &&
      !settings.hideScores;
    const html = show ? scoreTag(ev) : "";
    if (!html) {
      node?.parentNode?.removeChild(node);
      return;
    }
    if (!node) {
      node = document.createElement("div");
      node.className = "sports-ov-scoretag-host";
      const title = meta.querySelector(".player-title");
      if (title?.nextSibling) meta.insertBefore(node, title.nextSibling);
      else meta.appendChild(node);
    }
    if (node.innerHTML !== html) node.innerHTML = html;
  }

  notice(text) {
    clearTimeout(this.noticeTimer);
    this.noticeText = String(text || "");
    this.render();
    this.noticeTimer = setTimeout(() => {
      this.noticeText = "";
      this.render();
    }, NOTICE_MS);
  }

  // ---- the strip -------------------------------------------------------------

  rows() {
    const settings = this.settings();
    return watchRows(SportsRepository.events(), SportsRepository.matches(), settings, Date.now());
  }

  /** The game playing here: the one picked for this channel, else the one on it. */
  targetGameId() {
    const s = this.strip;
    if (s?.chosen) return s.chosen;
    if (keep.selection?.channelId === this.channelId) return keep.selection.eventId;
    if (SportsLive.picked?.channelId === this.channelId) return SportsLive.picked.eventId;
    const games = watchGames(
      SportsRepository.events(),
      SportsRepository.matches(),
      this.settings(),
      Date.now()
    );
    const on = games.find((g) => g.channels.some((m) => m.channel.id === this.channelId));
    return on?.event.id || null;
  }

  openStrip() {
    if (!this.sportsOn()) return;
    this.closeOthers();
    const rows = this.rows();
    const target = this.targetGameId();
    let rowIndex = rows.findIndex((r) => r.games.some((g) => g.event.id === target));
    if (rowIndex < 0) rowIndex = rows.findIndex((r) => r.key === keep.row);
    if (rowIndex < 0) rowIndex = rows.findIndex((r) => r.games.some((g) => g.channels.length));
    rowIndex = Math.max(0, rowIndex);
    const games = rows[rowIndex]?.games || [];
    let index = games.findIndex((g) => g.event.id === target);
    if (index < 0) index = games.findIndex((g) => g.channels.length);
    this.strip = {
      mode: "games",
      zone: games.length ? "cards" : "controls",
      control: "close",
      rowKey: rows[rowIndex]?.key || "",
      positions: { [rows[rowIndex]?.key || ""]: Math.max(0, index) },
      offsets: {},
      streamGame: null,
      streamIndex: 0,
      chosen: null
    };
    this.screen.setControlsVisible?.(false);
    this.render();
  }

  closeStrip() {
    if (this.strip) keep.row = this.strip.rowKey;
    this.strip = null;
    this.render();
  }

  closeOthers() {
    this.goal = null;
    this.panelOpen = false;
    this.strip = null;
  }

  stripControls() {
    const controls = [
      { id: "add", label: "Add pane" },
      { id: "remove", label: "Remove pane", disabled: true },
      { id: "pane0", label: "P1", selected: true }
    ];
    // Android's play bar has Game and Pin; the web player's bar doesn't, so here.
    if (this.gameHere && !this.settings().hideScores) controls.push({ id: "game", label: "Game" });
    if (this.pinnable())
      controls.push({
        id: "pin",
        label: SportsLive.pins.indexOf(this.gameHere.id) !== -1 ? "Unpin" : "Pin"
      });
    controls.push({ id: "close", label: "Close" });
    return controls;
  }

  stripState(rows) {
    const s = this.strip;
    let rowIndex = rows.findIndex((r) => r.key === s.rowKey);
    if (rowIndex < 0) rowIndex = 0;
    const row = rows[rowIndex] || null;
    if (row) s.rowKey = row.key;
    const games = row?.games || [];
    const index = Math.max(0, Math.min(games.length - 1, s.positions[s.rowKey] || 0));
    return { rowIndex, row, games, index };
  }

  renderStrip(settings) {
    const s = this.strip;
    const rows = this.rows();
    const { rowIndex, row, games, index } = this.stripState(rows);
    if (s.zone === "cards" && s.mode === "games" && !games.length) s.zone = "controls";
    const controls = this.stripControls();
    if (!controls.some((c) => c.id === s.control)) s.control = "close";
    const target = this.targetGameId();
    let head;
    if (s.mode === "streams") {
      head = `<div class="sports-ov-strip-title"><span class="sports-ov-dim">${escapeHtml(
        s.streamGame?.event.title || "Streams"
      )}</span><b>Other streams</b></div>`;
    } else {
      head = `<div class="sports-ov-strip-title"><span class="sports-ov-dim">${escapeHtml(
        row ? `Sports · ${rowIndex + 1}/${rows.length}` : "Sports"
      )}</span><b>${escapeHtml(row?.title || "Live games")}</b></div>`;
    }
    const buttons = controls
      .map((c, i) => {
        const before =
          c.id === "pane0"
            ? `<span class="sports-ov-dim sports-ov-strip-panelabel">Pane</span>`
            : c.id === "close"
              ? `<span class="sports-ov-flex"></span>`
              : "";
        return (
          before +
          chip(c.label, {
            selected: c.selected,
            disabled: c.disabled,
            focused: s.zone === "controls" && s.control === c.id,
            zone: "strip-controls",
            pos: i
          })
        );
      })
      .join("");
    let body;
    let hint;
    if (s.mode === "streams") {
      const game = s.streamGame;
      const streams = game?.channels || [];
      if (!streams.length) {
        body = `<div class="sports-ov-empty"><b>No streams available</b><span class="sports-ov-dim">${escapeHtml(
          game
            ? `No matched streams remain for ${game.event.title}.`
            : "Choose a game for this pane first."
        )}</span></div>`;
      } else {
        const at = Math.max(0, Math.min(streams.length - 1, s.streamIndex));
        body = this.cardsRow(
          "streams",
          streams.map((m, i) =>
            streamCard(game, m, {
              playing: m.channel.id === this.channelId,
              best: i === 0,
              focused: s.zone === "cards" && i === at,
              zone: "strip-streams",
              pos: i
            })
          ),
          at
        );
      }
      hint = "OK: play this stream in this view · Back: back to games";
    } else if (!games.length) {
      body = `<div class="sports-ov-empty"><b>No live games available</b><span class="sports-ov-dim">Your Sports games appear here when they are live or about to start.</span></div>`;
      hint = "Back: close";
    } else {
      body = this.cardsRow(
        s.rowKey,
        games.map((game, i) =>
          gameCard(game, {
            selected: game.event.id === target,
            paneChannelIds: [this.channelId],
            focusedPane: 0,
            hideScores: settings.hideScores,
            focused: s.zone === "cards" && i === index,
            zone: "strip-games",
            pos: i
          })
        ),
        index
      );
      const others = (games[index]?.channels.length || 0) - 1;
      const hold =
        others === 1
          ? " · Hold OK: 1 other stream"
          : others > 1
            ? ` · Hold OK: ${others} other streams`
            : "";
      hint = `OK: play in this view${hold} · Up / Down: Sports rows · Back: close`;
    }
    return `
      <div class="sports-ov-strip">
        <div class="sports-ov-strip-head">${head}${buttons}</div>
        <div class="sports-ov-strip-body">${body}</div>
        <div class="sports-ov-strip-hint">${escapeHtml(hint)}</div>
      </div>`;
  }

  // A row of cards that scrolls only as far as it must to show the highlight.
  cardsRow(key, cards, index) {
    const s = this.strip;
    let offset = s.offsets[key] || 0;
    const left = index * CARD_W;
    if (left < offset) offset = left;
    if (left + CARD_W - 20 > offset + STRIP_W) offset = left + CARD_W - 20 - STRIP_W;
    s.offsets[key] = Math.max(0, offset);
    return `<div class="sports-ov-cards" style="-webkit-transform:translateX(-${s.offsets[key]}px);transform:translateX(-${s.offsets[key]}px)">${cards.join("")}</div>`;
  }

  stripKey(code, event) {
    const s = this.strip;
    const rows = this.rows();
    const { rowIndex, games, index } = this.stripState(rows);
    if (s.zone === "controls") {
      const controls = this.stripControls();
      let at = controls.findIndex((c) => c.id === s.control);
      if (at < 0) at = controls.length - 1;
      if (code === KEY.LEFT || code === KEY.RIGHT) {
        at = Math.max(0, Math.min(controls.length - 1, at + (code === KEY.LEFT ? -1 : 1)));
        s.control = controls[at].id;
      } else if (code === KEY.DOWN) {
        if (s.mode === "streams" ? s.streamGame?.channels.length : games.length) s.zone = "cards";
      } else if (isOk(code) && !event?.repeat) this.pressControl(controls[at]);
      this.render();
      return;
    }
    if (s.mode === "streams") {
      const streams = s.streamGame?.channels || [];
      if (code === KEY.LEFT || code === KEY.RIGHT)
        s.streamIndex = Math.max(
          0,
          Math.min(streams.length - 1, s.streamIndex + (code === KEY.LEFT ? -1 : 1))
        );
      else if (code === KEY.UP) s.zone = "controls";
      else if (isOk(code) && !event?.repeat) {
        const m = streams[s.streamIndex];
        if (m) this.playGame(s.streamGame, m.channel.id);
      }
      this.render();
      return;
    }
    if (code === KEY.LEFT || code === KEY.RIGHT) {
      s.positions[s.rowKey] = Math.max(
        0,
        Math.min(games.length - 1, index + (code === KEY.LEFT ? -1 : 1))
      );
    } else if (code === KEY.UP) {
      if (rowIndex > 0) s.rowKey = rows[rowIndex - 1].key;
      else s.zone = "controls";
    } else if (code === KEY.DOWN) {
      if (rowIndex < rows.length - 1) s.rowKey = rows[rowIndex + 1].key;
    } else if (isOk(code)) {
      if (event?.repeat) return;
      // OK plays on release; held, it shows the game's other streams.
      const game = games[index];
      this.okDown = true;
      clearTimeout(this.holdTimer);
      this.holdTimer = setTimeout(() => {
        this.okDown = false;
        this.holdGame(game);
      }, HOLD_MS);
      return;
    }
    this.render();
  }

  stripOkUp() {
    if (!this.okDown) return;
    this.okDown = false;
    clearTimeout(this.holdTimer);
    const s = this.strip;
    if (!s || s.mode !== "games" || s.zone !== "cards") return;
    const { games, index } = this.stripState(this.rows());
    const game = games[index];
    if (!game) return;
    if (!game.channels.length) {
      this.notice("No matched channel for this game. Choose a broadcast on the Sports page first.");
      return;
    }
    if (!this.playGame(game))
      this.notice(
        "No available stream for this game right now. Choose another game or check its broadcasts on the Sports page."
      );
  }

  holdGame(game) {
    if (!this.strip || !game) return;
    if (game.channels.length) {
      this.strip.chosen = game.event.id;
      this.strip.mode = "streams";
      this.strip.streamGame = game;
      const at = game.channels.findIndex((m) => m.channel.id === this.channelId);
      this.strip.streamIndex = Math.max(0, at);
      this.strip.zone = "cards";
    } else this.notice("No other streams for this game right now.");
    this.render();
  }

  pressControl(c) {
    if (!c || c.disabled) return;
    if (c.id === "close") this.closeStrip();
    else if (c.id === "add") this.openMultiview(2);
    else if (c.id === "game") this.openPanel();
    else if (c.id === "pin") this.togglePin();
    else if (c.id === "pane0" && this.strip) {
      this.strip.mode = "games";
      this.strip.zone = "cards";
    }
  }

  /** OK on a game or stream: it plays here right away (the strip stays open). */
  playGame(game, channelId) {
    const match = resolveMatch(game.channels, channelId, game.event.id);
    if (!match) return false;
    if (match.channel.id === this.channelId) {
      SportsLive.pick(this.channelId, game.event.id);
      keep.selection = { channelId: this.channelId, eventId: game.event.id };
      if (this.strip) {
        this.strip.chosen = game.event.id;
        this.strip.mode = "games";
      }
      this.render();
      return true;
    }
    const params = playbackParamsFor(match.channel, game.event.id);
    if (!params) return false;
    if (this.screen.params?.returnRoute) params.returnRoute = this.screen.params.returnRoute;
    if (this.screen.params?.returnRouteParams)
      params.returnRouteParams = this.screen.params.returnRouteParams;
    keep.stripFor = match.channel.id;
    keep.selection = { channelId: match.channel.id, eventId: game.event.id };
    keep.row = this.strip?.rowKey || keep.row;
    // The same route again: the player swaps channel without a new Back step.
    void Router.navigate("player", params, { replaceHistory: true });
    return true;
  }

  // ---- panel, pins, Multiview ------------------------------------------------

  openPanel(tab) {
    if (!this.gameHere || this.settings().hideScores) {
      this.notice("No game info for this channel.");
      return;
    }
    this.restorePanelControls = Boolean(this.screen.controlsVisible);
    this.closeOthers();
    this.panel.open(tab);
    this.panelOpen = true;
    this.screen.setControlsVisible?.(false);
    this.render();
  }

  pinnable() {
    const s = this.settings();
    return Boolean(
      this.gameHere && this.gameHere.state === "LIVE" && s.pinnedScores !== false && !s.hideScores
    );
  }

  togglePin() {
    if (!this.pinnable()) {
      this.notice("No live score to pin on this channel.");
      return;
    }
    const pinned = SportsLive.togglePin(this.gameHere.id);
    this.notice(pinned ? "Score pinned to the corner" : "Score unpinned");
  }

  openMultiview(panes) {
    if (!this.channelId) {
      this.notice("Multiview works with Live TV channels.");
      return;
    }
    const eventId =
      (keep.selection?.channelId === this.channelId && keep.selection.eventId) ||
      this.gameHere?.id ||
      this.targetGameId();
    SportsWatchLaunch.request(panes, this.channelId, eventId);
    openSportsMultiview({ fromPlayer: true, returnRoute: this.screen.params?.returnRoute || "" });
  }

  openGamePage(ev) {
    if (!ev) return;
    this.panelOpen = false;
    SportsWatchLaunch.openGame(ev.id);
    if (this.screen.params?.returnRoute === "sports") void Router.back();
    else void Router.navigate("sports", { openEventId: ev.id });
  }

  // ---- hooks -----------------------------------------------------------------

  onKeyDown(event) {
    const code = Number(event?.keyCode || 0);
    if (this.panelOpen) {
      swallow(event);
      if (!this.gameHere) {
        this.panelOpen = false;
        this.render();
        return true;
      }
      if (this.panel.onKey(code, this.root) === "render") this.render();
      return true;
    }
    if (this.strip) {
      swallow(event);
      this.stripKey(code, event);
      return true;
    }
    const s = this.screen;
    if (this.goal && !s.controlsVisible) {
      this.goal = null;
      clearTimeout(this.goalTimer);
      if (isOk(code)) {
        swallow(event);
        this.openPanel();
        return true;
      }
      this.render();
    }
    if (code === COLOR.RED) {
      swallow(event);
      this.openPanel();
      return true;
    }
    if (code === COLOR.GREEN && this.channelId) {
      swallow(event);
      this.openStrip();
      return true;
    }
    if (code === COLOR.YELLOW && this.channelId) {
      swallow(event);
      this.togglePin();
      return true;
    }
    if (code === COLOR.BLUE && this.channelId) {
      swallow(event);
      this.openMultiview(2);
      return true;
    }
    const quiet =
      !s.controlsVisible &&
      !s.streamInfoVisible &&
      !s.subtitleSyncPanelVisible &&
      !s.chaptersPanelVisible &&
      !s.pauseOverlayVisible &&
      !s.isPostPlayVisible?.();
    if (code === KEY.DOWN && quiet && this.fromSports && this.channelId && this.sportsOn()) {
      swallow(event);
      this.openStrip();
      return true;
    }
    return false;
  }

  onKeyUp(event) {
    const code = Number(event?.keyCode || 0);
    if (isOk(code) && this.strip) this.stripOkUp();
    return false;
  }

  /** Back: the strip's streams, then the strip, then the panel. */
  onBack() {
    if (this.strip) {
      if (this.strip.mode === "streams") {
        this.strip.mode = "games";
        this.strip.zone = "cards";
        this.render();
      } else this.closeStrip();
      return true;
    }
    if (this.panelOpen) {
      this.panelOpen = false;
      if (this.restorePanelControls) this.screen.setControlsVisible?.(true);
      this.restorePanelControls = false;
      this.render();
      return true;
    }
    if (this.goal) {
      this.goal = null;
      this.render();
    }
    return false;
  }

  onControls() {
    this.render();
  }

  detach() {
    clearInterval(this.tickTimer);
    clearInterval(this.liveTimer);
    clearTimeout(this.goalTimer);
    clearTimeout(this.holdTimer);
    clearTimeout(this.noticeTimer);
    this.unsubscribe.forEach((off) => off());
    document.removeEventListener("keyup", this.keyUp, true);
    this.root?.parentNode?.removeChild(this.root);
    const tag = this.screen.container?.querySelector(".sports-ov-scoretag-host");
    tag?.parentNode?.removeChild(tag);
    if (SportsLive.watching === this.gameHere?.id) SportsLive.watching = null;
    this.root = null;
  }
}
