// Sports (Nuvio + IPTV): My Sports, as the Android app has it
// (SportsMyTeams.kt MyTeamsRows, SportsScreen.kt): the next big game on a
// card at the top (◀ ▶ go through your next few), the highlighted game's
// channels beside it, then "Live & Upcoming" and a row per team, league and
// name you follow. Up and down between rows, left and right through a row.
// OK opens the game's page; holding OK watches it. The top bar gets a round
// button per sport you follow (My Sports for that sport only) and the pencil
// (Follow Teams & Leagues); the gear opens the Sports settings.

import { registerSports } from "../sportsExtensions.js";
import { escapeHtml } from "../../home/homeUtils.js";
import { clamp, icon, latestScoring, patchMatchCard, spotlightTable } from "../sportsParts.js";
import { SportsRepository } from "../../../../livetv/sports/sportsRepository.js";
import { SportsFollows } from "../../../../livetv/sports/sportsFollows.js";
import { SportsMyFeed } from "../../../../livetv/sports/sportsTeams.js";
import {
  createSportsRowSnapshot,
  rowStartAt,
  lastResultBefore
} from "../../../../livetv/sports/sportsRows.js";
import { followsEmpty, reminderFor } from "../../../../livetv/sports/sportsFollowsModel.js";
import {
  ICON_STAR,
  MY_SPORTS,
  channelOf,
  heroCard,
  keepHost,
  knownEvents,
  liveHost,
  openGame,
  resultLabel,
  rowCard,
  rowHeader,
  watchGame
} from "./mySportsParts.js";
import {
  closeEditor,
  editorBack,
  editorClick,
  editorFocus,
  editorKey,
  editorKeyUp,
  openEditor,
  renderEditor
} from "./mySportsEditor.js";

const ZONE = `page:${MY_SPORTS}`;
const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const HOLD_MS = 500;
const PREVIEW_DELAY_MS = 450;
const ROW_WINDOW = 6;
const buildMySports = createSportsRowSnapshot();

// What the next opening of the page asks for (a sport button, the pencil, Settings).
const pending = { sport: null, editor: false };

// ---- the page's data -------------------------------------------------------------

function pageData(host, state) {
  const follows = SportsFollows.get();
  const now = host.now();
  const page = buildMySports({ events: knownEvents(host), follows, now, sport: state.sport });
  if (!state.cols) state.cols = {};
  state.page = page;
  state.now = now;
  state.follows = follows;
  return page;
}

function rowsWithGames(state) {
  const rows = (state.page?.rows || []).filter((row) => row.events.length);
  const followed = rows.filter((row) => row.kind !== "UPCOMING");
  return followed.length ? followed : rows;
}

function currentRow(state) {
  if (state.focus === "hero") return null;
  return rowsWithGames(state).find((row) => row.key === state.focus) || null;
}

function colOf(row, state) {
  const id = state.cols[row.key];
  const at = id ? row.events.findIndex((ev) => ev.id === id) : -1;
  return at >= 0 ? at : rowStartAt(row, state.now);
}

function focusedEvent(state) {
  const row = currentRow(state);
  if (row) return row.events[colOf(row, state)] || null;
  return state.page?.heroes[0] || rowsWithGames(state)[0]?.events[0] || null;
}

// The highlight on something that's there (rows come and go as games load).
function settleFocus(state) {
  const rows = rowsWithGames(state);
  if (state.focus === "followMore" || ["full", "game", "stop"].includes(state.focus)) return;
  if (!rows.some((row) => row.key === state.focus)) state.focus = rows[0]?.key || "hero";
}

// ---- drawing ------------------------------------------------------------------------

function renderTop(host, state) {
  const settings = host.settings();
  const hide = Boolean(settings.hideScores);
  const follows = state.follows;
  const now = host.now();
  const hero = state.page.heroes[0] || rowsWithGames(state)[0]?.events[0];
  const preview = state.previewId
    ? knownEvents(host).find((ev) => ev.id === state.previewId)
    : null;
  const playing = host.playing();
  const onAir = playing && knownEvents(host).find((ev) => ev.id === playing.eventId);
  const shown = preview || hero;
  if (playing || host.returningVideo()) {
    const action = (id, label) =>
      `<button type="button" class="sports-pill focusable" data-zone="${ZONE}" data-pos="${id}">${label}</button>`;
    return `${host.videoSlot()}<div class="mysports-now-playing"><div class="mysports-now-label mui-strong">NOW PLAYING</div><div class="mysports-hero-title mui-strong mui-ellipsis">${escapeHtml(onAir?.title || playing?.channel?.name || "")}</div><div class="mysports-now-actions">${action("full", "Full screen")}${onAir ? action("game", "Game page") : ""}${action("stop", "Stop")}</div></div>`;
  }
  if (!shown) {
    const empty = followsEmpty(follows);
    const loading = SportsMyFeed.isLoading() || SportsRepository.isLoading();
    return `<div class="mysports-empty"><span class="mysports-empty-text mui-strong">${empty ? "Follow teams and leagues to build My Sports" : loading ? "Loading scores…" : "Nothing coming up yet."}</span>${empty ? "<span>Their games, results and tables show up here.</span>" : ""}<button type="button" class="sports-pill sports-action focusable" data-zone="${ZONE}" data-pos="hero">Follow</button></div>`;
  }
  const matches = host.matches();
  const card = heroCard({
    ev: shown,
    now,
    hideScores: hide,
    channel: channelOf(shown, matches),
    more: (matches.get(shown.id)?.length || 0) - 1,
    scoring: latestScoring(host, shown)
  });
  const table = spotlightTable(host, shown);
  return `${card}${table ? `<div class="mysports-side">${table}</div>` : ""}`;
}

function renderRows() {
  return `<div class="mysports-rows-viewport"><div class="mysports-rows"></div></div>`;
}

function rowHtml(host, state, row, ev, i) {
  const matches = host.matches().get(ev.id) || [];
  return rowCard({
    ev,
    now: state.now,
    pos: `${row.key}|${i}`,
    focused: false,
    hideScores: Boolean(host.settings().hideScores),
    channel: matches[0]?.channel?.name,
    more: Math.max(0, matches.length - 1),
    choice: host.settings().cardStyle,
    playing: host.playing()?.eventId === ev.id,
    reminded: Boolean(reminderFor(state.follows, ev.id)),
    zone: ZONE
  });
}

function render(host, state) {
  keepHost(host);
  if (state.editor) return renderEditor(host, state);
  pageData(host, state);
  settleFocus(state);
  return `
    <div class="mysports">
      <div class="mysports-top">${renderTop(host, state)}</div>
      ${renderRows(host, state)}
      <button class="sports-pill focusable mysports-follow-more" data-zone="${ZONE}" data-pos="followMore"${state.focus === "followMore" ? "" : " hidden"}>Follow more</button>
    </div>`;
}

// ---- the highlight -----------------------------------------------------------------

function targetOf(state, root) {
  if (!root) return null;
  if (["hero", "followMore", "full", "game", "stop"].includes(state.focus))
    return root.querySelector(`[data-pos="${state.focus}"]`);
  const row = currentRow(state);
  if (!row) return null;
  return root.querySelector(`[data-pos="${row.key.replace(/"/g, '\\"')}|${colOf(row, state)}"]`);
}

// The highlighted row's heading near the top, its card at the row's left edge.
function placeRows(host, state, root, update = false) {
  const container = root?.querySelector(".mysports-rows");
  if (!container) return;
  const rows = rowsWithGames(state);
  const start =
    state.focus === "followMore"
      ? rows.length - 1
      : Math.max(
          0,
          rows.findIndex((row) => row.key === state.focus)
        );
  const wanted = rows.slice(
    Math.min(start, Math.max(0, rows.length - 2)),
    Math.min(start, Math.max(0, rows.length - 2)) + 2
  );
  wanted.forEach((row, i) => {
    const before = container.children[i];
    let block = Array.prototype.find.call(
      container.children,
      (node) => node.dataset.row === row.key
    );
    if (!block) {
      block = document.createElement("section");
      block.className = "mysports-row";
      block.dataset.row = row.key;
      block.innerHTML = `${rowHeader(row)}<div class="mysports-row-viewport"><div class="mysports-row-cards"></div></div>`;
    }
    if (before !== block) container.insertBefore(block, before || null);
    const hide = Boolean(host.settings().hideScores);
    const last = lastResultBefore(row, rowStartAt(row, state.now));
    const title = block.querySelector(".mysports-row-head");
    if (title) {
      let pill = title.querySelector(".mysports-last-result");
      if (last && resultLabel(last, hide)) {
        if (!pill) {
          pill = document.createElement("span");
          pill.className = "mysports-last-result";
          title.appendChild(pill);
        }
        const label = resultLabel(last, hide);
        if (pill.dataset.label !== label) {
          pill.dataset.label = label;
          pill.innerHTML = `${icon("previous")}${escapeHtml(label)}`;
        }
      } else if (pill) pill.remove();
    }
    const slot = block.querySelector(".mysports-row-cards");
    const col = colOf(row, state);
    if (!update && slot.dataset.col === String(col)) return;
    slot.dataset.col = String(col);
    const existing = {};
    Array.prototype.forEach.call(slot.children, (node) => {
      existing[node.dataset.pos] = node;
    });
    const shown = row.events.slice(col, col + ROW_WINDOW);
    shown.forEach((ev, j) => {
      const pos = `${row.key}|${col + j}`;
      let node = existing[pos];
      if (!node) {
        const tmp = document.createElement("div");
        tmp.innerHTML = rowHtml(host, state, row, ev, col + j);
        node = tmp.firstElementChild;
      } else if (update) patchMatchCard(node, rowHtml(host, state, row, ev, col + j));
      const at = slot.children[j];
      if (at !== node) slot.insertBefore(node, at || null);
    });
    while (slot.children.length > shown.length) slot.removeChild(slot.lastElementChild);
    block.classList.toggle("has-earlier", col > 0);
  });
  while (container.children.length > wanted.length)
    container.removeChild(container.lastElementChild);
}

function refresh(host, state, root) {
  if (state.editor || !root?.querySelector(".mysports")) return false;
  const previous = JSON.stringify(
    rowsWithGames(state).map((row) => [row.key, row.events.map((ev) => ev.id)])
  );
  pageData(host, state);
  if (
    JSON.stringify(rowsWithGames(state).map((row) => [row.key, row.events.map((ev) => ev.id)])) !==
    previous
  )
    return false;
  placeRows(host, state, root, true);
  refreshTop(host, state, root);
  return true;
}

function refreshTop(host, state, root) {
  const top = root?.querySelector(".mysports-top");
  if (!top) return;
  const html = renderTop(host, state);
  if (top.dataset.html === html) return;
  if (top.querySelector(".sports-video-slot") && host.playing()) return;
  top.innerHTML = html;
  top.dataset.html = html;
}

function focus(host, state, root) {
  keepHost(host);
  if (state.editor) {
    editorFocus(host, state, root);
    return;
  }
  placeRows(host, state, root);
  const follow = root?.querySelector(".mysports-follow-more");
  if (follow) follow.hidden = state.focus !== "followMore";
  const target = targetOf(state, root) || root?.querySelector(".focusable:not([hidden])");
  if (target) host.mark(target);
}

// Moving within the page: only the highlight, the rows and (after a pause) the big card change.
function moved(host, state) {
  const root = document.querySelector(".sports-page-body");
  if (!root) {
    host.render();
    return;
  }
  focus(host, state, root);
  clearTimeout(state.previewTimer);
  const ev = currentRow(state) ? focusedEvent(state) : null;
  const wanted = ev ? ev.id : null;
  state.previewTimer = setTimeout(() => {
    if (host.isLeaving() || state.editor || host.pageId() !== MY_SPORTS) return;
    state.previewId = wanted;
    refreshTop(host, state, root);
  }, PREVIEW_DELAY_MS);
}

// ---- keys ----------------------------------------------------------------------------

function moveRow(host, state, delta) {
  const rows = rowsWithGames(state);
  const at = rows.findIndex((row) => row.key === state.focus);
  if (state.focus === "followMore") {
    if (delta < 0) state.focus = rows[rows.length - 1]?.key || "hero";
  } else if (at + delta < 0) {
    if (at === 0 && host.playing()) state.focus = "full";
    else return host.toTopBar();
  } else state.focus = rows[at + delta]?.key || "followMore";
  moved(host, state);
  return true;
}

function moveCol(host, state, delta) {
  const playing = host.playing();
  const actions = [
    "full",
    ...(playing && knownEvents(host).some((e) => e.id === playing.eventId) ? ["game"] : []),
    "stop"
  ];
  const index = actions.indexOf(state.focus);
  if (index >= 0) {
    const next = actions[clamp(index + delta, 0, actions.length - 1)];
    if (next !== state.focus) {
      state.focus = next;
      moved(host, state);
    }
    return true;
  }
  const row = currentRow(state);
  if (!row) return true;
  const previous = colOf(row, state);
  const col = clamp(previous + delta, 0, row.events.length - 1);
  if (col !== previous) {
    state.cols[row.key] = row.events[col].id;
    moved(host, state);
  }
  return true;
}

function pressControl(host, state, pos) {
  if (pos === "full") host.fullScreenVideo();
  else if (pos === "stop") {
    state.focus = rowsWithGames(state)[0]?.key || "hero";
    host.stopVideo();
  } else if (pos === "game")
    openGame(
      host,
      knownEvents(host).find((e) => e.id === host.playing()?.eventId)
    );
  else if (pos === "hero" || pos === "followMore") openEditor(host, state);
  else return false;
  return true;
}

// OK on the highlight: a short press opens, a held one watches (Android combinedClickable).
function pressStart(host, state, event) {
  if (event?.repeat) return true;
  clearTimeout(state.holdTimer);
  if (pressControl(host, state, state.focus)) return true;
  const ev = focusedEvent(state);
  if (!ev) {
    // The empty card's button.
    openEditor(host, state);
    return true;
  }
  state.okEvent = ev;
  hold.state = state;
  hold.host = host;
  state.holdTimer = setTimeout(() => {
    state.holdTimer = null;
    state.okEvent = null;
    watchGame(host, ev);
  }, HOLD_MS);
  return true;
}

function pressEnd(host, state) {
  if (!state.holdTimer) return false;
  clearTimeout(state.holdTimer);
  state.holdTimer = null;
  const ev = state.okEvent;
  state.okEvent = null;
  if (ev) openGame(host, ev);
  return true;
}

const hold = { state: null, host: null };

function onKey(host, code, state, event) {
  keepHost(host);
  if (state.editor) return editorKey(host, code, state, event);
  if (code === KEY.UP) return moveRow(host, state, -1);
  if (code === KEY.DOWN) return moveRow(host, state, 1);
  if (code === KEY.LEFT) return moveCol(host, state, -1);
  if (code === KEY.RIGHT) return moveCol(host, state, 1);
  if (code === KEY.ENTER) return pressStart(host, state, event);
  return false;
}

function onKeyUp(host, code, state) {
  if (state.editor) return editorKeyUp(host, code, state);
  if (code !== KEY.ENTER || state.editor) return false;
  return pressEnd(host, state);
}

function onBack(host, state) {
  if (state.editor) {
    if (!editorBack(host, state)) closeEditor(host, state);
    return true;
  }
  const row = currentRow(state);
  const start = row ? rowStartAt(row, host.now()) : 0;
  if (row && colOf(row, state) !== start) {
    state.cols[row.key] = row.events[start]?.id;
    moved(host, state);
    return true;
  }
  return false;
}

function onClick(host, el, state) {
  keepHost(host);
  if (state.editor) {
    editorClick(host, el, state);
    return;
  }
  const pos = String(el.dataset.pos || "");
  if (pressControl(host, state, pos)) return;
  const bar = pos.lastIndexOf("|");
  const key = pos.slice(0, bar);
  const row = rowsWithGames(state).find((r) => r.key === key);
  const ev = row?.events[Number(pos.slice(bar + 1))];
  if (!ev) return;
  state.focus = key;
  state.cols[key] = ev.id;
  openGame(host, ev);
}

function enter(host, state) {
  keepHost(host);
  if (!state.cols) state.cols = {};
  state.sport = pending.sport;
  pending.sport = null;
  state.focus = "hero";
  state.previewId = null;
  state.rowTop = 0;
  if (pending.editor) {
    const tab = pending.editor;
    pending.editor = false;
    openEditor(host, state, { quiet: true, tab });
  } else state.editor = null;
  void SportsMyFeed.load(SportsFollows.get());
}

/** Opens My Sports (with [sport], that sport only; [editor]: on Follow Teams & Leagues). */
export function openMySports(host, { sport = null, editor = false } = {}) {
  pending.sport = sport;
  pending.editor = editor;
  host.openPage(MY_SPORTS);
}

// My Sports' own state, for the top bar's buttons (the screen keeps it by page id).

registerSports("pages", {
  id: MY_SPORTS,
  label: "My Sports",
  icon: ICON_STAR,
  order: 10,
  zone: ZONE,
  enter,
  render,
  focus,
  refresh,
  onKey,
  onKeyUp,
  onBack,
  onClick
});

registerSports("topButtons", {
  id: "follow",
  order: 20,
  buttons: (host) => [
    {
      key: "follow",
      label: "Follow",
      icon: ICON_STAR,
      press: () => openMySports(host, { editor: true })
    }
  ]
});

// Follows or feeds changed: draw again if Sports is on screen.
SportsFollows.subscribe(() => liveHost()?.scheduleRender());
SportsMyFeed.subscribe(() => liveHost()?.scheduleRender());
