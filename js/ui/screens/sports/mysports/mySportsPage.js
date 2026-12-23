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
import { clamp, icon, patchMatchCard, spotlightTable } from "../sportsParts.js";
import { SPORTS, sportsOrder } from "../../../../livetv/sports/sportsCatalog.js";
import { SportsRepository } from "../../../../livetv/sports/sportsRepository.js";
import { SportsFollows } from "../../../../livetv/sports/sportsFollows.js";
import { SportsMyFeed } from "../../../../livetv/sports/sportsTeams.js";
import {
  createSportsRowSnapshot,
  rowStartAt,
  lastResultBefore
} from "../../../../livetv/sports/sportsRows.js";
import {
  followedSports,
  followsEmpty,
  reminderFor
} from "../../../../livetv/sports/sportsFollowsModel.js";
import {
  ICON_EDIT,
  ICON_STAR,
  MY_SPORTS,
  channelOf,
  heroCard,
  keepHost,
  knownEvents,
  liveHost,
  openGame,
  rowCard,
  rowHeader,
  shownPageId,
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
const PREVIEW_DELAY_MS = 150;
const ROW_WINDOW = 5;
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
  return (state.page?.rows || []).filter((row) => row.events.length);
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
  const heroes = state.page?.heroes || [];
  return (
    heroes[clamp(state.heroIndex, 0, Math.max(0, heroes.length - 1))] ||
    rowsWithGames(state)[0]?.events[0] ||
    null
  );
}

// The highlight on something that's there (rows come and go as games load).
function settleFocus(state) {
  const rows = rowsWithGames(state);
  if (state.focus !== "hero" && !rows.some((row) => row.key === state.focus)) {
    state.focus = "hero";
  }
}

// ---- drawing ------------------------------------------------------------------------

function renderTop(host, state) {
  const settings = host.settings();
  const hide = Boolean(settings.hideScores);
  const follows = state.follows;
  const now = host.now();
  const heroes = state.page.heroes;
  const heroAt = clamp(state.heroIndex, 0, Math.max(0, heroes.length - 1));
  const hero = heroes[heroAt] || rowsWithGames(state)[0]?.events[0];
  const focusedHero = state.focus === "hero";
  const preview =
    !focusedHero && state.previewId
      ? knownEvents(host).find((ev) => ev.id === state.previewId)
      : null;
  const playing = host.playing();
  const onAir = playing && knownEvents(host).find((ev) => ev.id === playing.eventId);
  const shown = onAir || preview || hero;
  const slot = playing || host.returningVideo() ? host.videoSlot() : "";
  if (!shown && !slot) {
    let text = "Nothing coming up yet.";
    if (followsEmpty(follows)) text = "Follow teams and leagues to see their games here.";
    else if (state.sport) text = `Nothing coming up in ${SPORTS[state.sport]?.label || ""} yet.`;
    const loading = SportsMyFeed.isLoading() || SportsRepository.isLoading();
    return `
      <div class="mysports-empty">
        <span class="mysports-empty-text">${escapeHtml(loading && !followsEmpty(follows) ? "Getting your teams' games…" : text)}</span>
        <button type="button" class="sports-pill sports-action focusable${focusedHero ? " focused" : ""}" data-zone="${ZONE}" data-pos="hero">${icon("edit")}<span class="sports-pill-label">Follow Teams &amp; Leagues</span></button>
      </div>`;
  }
  const matches = host.matches();
  if (!shown)
    return `${slot}<div class="mysports-empty"><button class="sports-pill focusable" data-zone="${ZONE}" data-pos="hero">${escapeHtml(playing?.channel?.name || "Now playing")}</button></div>`;
  const card = heroCard({
    ev: shown,
    index: preview ? 0 : heroAt,
    count: preview ? 1 : heroes.length,
    follows,
    now,
    hideScores: hide,
    channel: channelOf(shown, matches),
    reminded: Boolean(reminderFor(follows, shown.id)),
    focused: focusedHero,
    zone: ZONE
  });
  const table = !slot ? spotlightTable(host, shown) : "";
  return `${slot}${card}${table ? `<div class="mysports-side">${table}</div>` : ""}`;
}

function renderRows() {
  return `<div class="mysports-rows-viewport"><div class="mysports-rows"></div></div>`;
}

function rowHtml(host, state, row, ev, i) {
  const matches = host.matches().get(ev.id) || [];
  return rowCard({
    ev,
    pos: `${row.key}|${i}`,
    focused: false,
    hideScores: Boolean(host.settings().hideScores),
    channel: channelOf(ev, host.matches()),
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
      <div class="mysports-hint">OK: game info  ·  Hold OK: watch it</div>
    </div>`;
}

// ---- the highlight -----------------------------------------------------------------

function targetOf(state, root) {
  if (!root) return null;
  if (state.focus === "hero") return root.querySelector('[data-pos="hero"]');
  const row = currentRow(state);
  if (!row) return null;
  return root.querySelector(`[data-pos="${row.key.replace(/"/g, '\\"')}|${colOf(row, state)}"]`);
}

// The highlighted row's heading near the top, its card at the row's left edge.
function placeRows(host, state, root) {
  const container = root?.querySelector(".mysports-rows");
  if (!container) return;
  const rows = rowsWithGames(state);
  const start = Math.max(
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
      block.innerHTML = `${rowHeader(row)}<span class="mysports-earlier">${icon("previous")}</span><div class="mysports-row-viewport"><div class="mysports-row-cards"></div></div>`;
    }
    if (before !== block) container.insertBefore(block, before || null);
    const hide = Boolean(host.settings().hideScores);
    const last = lastResultBefore(row, rowStartAt(row, state.now));
    const title = block.querySelector(".mysports-row-head");
    if (title) {
      let pill = title.querySelector(".mysports-last-result");
      if (last && !hide) {
        if (!pill) {
          pill = document.createElement("span");
          pill.className = "mysports-last-result";
          title.appendChild(pill);
        }
        pill.innerHTML = `${icon("previous")}${escapeHtml(`${last.away.team.abbr} ${last.away.score ?? "–"} – ${last.home.score ?? "–"} ${last.home.team.abbr}`)}`;
      } else if (pill) pill.remove();
    }
    const slot = block.querySelector(".mysports-row-cards");
    const col = colOf(row, state);
    const existing = {};
    Array.prototype.forEach.call(slot.children, (node) => {
      existing[node.dataset.pos] = node;
    });
    const shown = row.events.slice(col, col + ROW_WINDOW);
    shown.forEach((ev, j) => {
      const pos = `${row.key}|${col + j}`;
      let node = existing[pos];
      const html = rowHtml(host, state, row, ev, col + j);
      if (!node) {
        const tmp = document.createElement("div");
        tmp.innerHTML = html;
        node = tmp.firstElementChild;
      } else patchMatchCard(node, html);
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
  placeRows(host, state, root);
  refreshTop(host, state, root);
  return true;
}

function refreshTop(host, state, root) {
  const top = root?.querySelector(".mysports-top");
  if (!top) return;
  const html = renderTop(host, state);
  if (top.dataset.html === html) return;
  const next = document.createElement("div");
  next.innerHTML = html;
  const card = top.querySelector(".mysports-hero");
  const newCard = next.querySelector(".mysports-hero");
  if (
    card &&
    newCard &&
    Boolean(top.querySelector(".sports-video-slot")) ===
      Boolean(next.querySelector(".sports-video-slot"))
  ) {
    card.innerHTML = newCard.innerHTML;
    const side = top.querySelector(".mysports-side");
    const newSide = next.querySelector(".mysports-side");
    if (side && newSide) side.innerHTML = newSide.innerHTML;
    else if (side) side.remove();
    else if (newSide) top.appendChild(newSide);
  } else {
    const active = top.contains(document.activeElement);
    top.innerHTML = html;
    if (active) {
      const target = targetOf(state, root);
      if (target) host.mark(target);
    }
  }
  top.dataset.html = html;
}

function focus(host, state, root) {
  keepHost(host);
  if (state.editor) {
    editorFocus(host, state, root);
    return;
  }
  placeRows(host, state, root);
  const target = targetOf(state, root) || root?.querySelector(".focusable");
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
  const ev = state.focus === "hero" ? null : focusedEvent(state);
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
  if (state.focus === "hero") {
    if (delta < 0) return host.toTopBar();
    if (!rows.length) return true;
    state.focus = rows[0].key;
    moved(host, state);
    return true;
  }
  const at = rows.findIndex((row) => row.key === state.focus);
  const next = at + delta;
  if (next < 0) {
    state.focus = "hero";
    state.previewId = null;
    moved(host, state);
    return true;
  }
  if (next >= rows.length) return true;
  state.focus = rows[next].key;
  moved(host, state);
  return true;
}

function moveCol(host, state, delta) {
  if (state.focus === "hero") {
    const count = state.page?.heroes.length || 0;
    if (count < 2) return true;
    state.heroIndex = clamp(state.heroIndex + delta, 0, count - 1);
    const top = document.querySelector(".sports-page-body .mysports-top");
    if (top) {
      refreshTop(host, state, document.querySelector(".sports-page-body"));
      focus(host, state, document.querySelector(".sports-page-body"));
    } else host.render();
    return true;
  }
  const row = currentRow(state);
  if (!row) return true;
  const col = clamp(colOf(row, state) + delta, 0, row.events.length - 1);
  state.cols[row.key] = row.events[col].id;
  moved(host, state);
  return true;
}

// OK on the highlight: a short press opens, a held one watches (Android combinedClickable).
function pressStart(host, state, event) {
  if (event?.repeat) return true;
  clearTimeout(state.holdTimer);
  const ev = state.focus === "hero" ? focusedHero(state) : focusedEvent(state);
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

function focusedHero(state) {
  const heroes = state.page?.heroes || [];
  if (state.previewId) return null;
  return (
    heroes[clamp(state.heroIndex, 0, Math.max(0, heroes.length - 1))] ||
    rowsWithGames(state)[0]?.events[0] ||
    null
  );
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
  if (pos === "hero") {
    state.focus = "hero";
    const ev = focusedHero(state);
    if (ev) openGame(host, ev);
    else openEditor(host, state);
    return;
  }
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
  state.heroIndex = 0;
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
let myState = null;

registerSports("pages", {
  id: MY_SPORTS,
  label: "My Sports",
  icon: ICON_STAR,
  order: 10,
  zone: ZONE,
  enter: (host, state) => {
    myState = state;
    enter(host, state);
  },
  render: (host, state) => {
    myState = state;
    return render(host, state);
  },
  focus,
  refresh,
  onKey,
  onKeyUp,
  onBack,
  onClick
});

// The sports you follow (two or more) as round buttons, then the pencil on My Sports.
registerSports("topButtons", {
  id: "mySportsButtons",
  order: 10,
  buttons(host) {
    keepHost(host);
    const follows = SportsFollows.get();
    const onPage = shownPageId() === MY_SPORTS;
    const sports = followedSports(follows, sportsOrder(host.settings()));
    const out = [];
    if (sports.length > 1) {
      sports.forEach((sport) =>
        out.push({
          key: `sport:${sport}`,
          label: SPORTS[sport]?.label || sport,
          emoji: SPORTS[sport]?.icon || "🏅",
          selected: onPage && myState?.sport === sport,
          press: () => openMySports(host, { sport })
        })
      );
    }
    if (onPage) {
      out.push({
        key: "follow",
        label: "Follow Teams & Leagues",
        icon: ICON_EDIT,
        press: () => openMySports(host, { sport: myState?.sport || null, editor: true })
      });
    }
    return out;
  }
});

// Follows or feeds changed: draw again if Sports is on screen.
SportsFollows.subscribe(() => liveHost()?.scheduleRender());
SportsMyFeed.subscribe(() => liveHost()?.scheduleRender());
