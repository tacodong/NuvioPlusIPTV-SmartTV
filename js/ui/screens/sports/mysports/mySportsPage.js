// Sports (Nuvio + IPTV): My Sports, as the Android app has it
// (SportsMyTeams.kt MyTeamsRows, SportsScreen.kt): the next big game on a
// card at the top (◀ ▶ go through your next few), the highlighted game's
// channels beside it, then "Live & Upcoming" and a row per team, league and
// name you follow. Up and down between rows, left and right through a row.
// OK opens the game's page; holding OK watches it. The top bar gets a round
// button per sport you follow (My Sports for that sport only) and the pencil
// (Follow Teams & Leagues); the gear opens the Sports settings.

import { registerSports } from "../sportsExtensions.js";
import { escapeAttribute, escapeHtml } from "../../home/homeUtils.js";
import { clamp, guideLine } from "../sportsParts.js";
import { SPORTS, sportsOrder } from "../../../../livetv/sports/sportsCatalog.js";
import { SportsRepository } from "../../../../livetv/sports/sportsRepository.js";
import { SportsFollows } from "../../../../livetv/sports/sportsFollows.js";
import { SportsMyFeed } from "../../../../livetv/sports/sportsTeams.js";
import { buildMySports } from "../../../../livetv/sports/sportsRows.js";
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
  gameName,
  heroCard,
  keepHost,
  knownEvents,
  liveHost,
  openGame,
  rowCard,
  rowHeader,
  shownPageId,
  watchGame,
  whenLabel
} from "./mySportsParts.js";
import {
  closeEditor,
  editorBack,
  editorClick,
  editorFocus,
  editorKey,
  openEditor,
  renderEditor
} from "./mySportsEditor.js";

const ZONE = `page:${MY_SPORTS}`;
const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const HOLD_MS = 500;
const PREVIEW_DELAY_MS = 450;
// A card and the space after it (444 + 24 px).
const CARD_STEP = 468;

// What the next opening of the page asks for (a sport button, the pencil, Settings).
const pending = { sport: null, editor: false };

// ---- the page's data -------------------------------------------------------------

function pageData(host, state) {
  const follows = SportsFollows.get();
  const now = host.now();
  const page = buildMySports({ events: knownEvents(host), follows, now, sport: state.sport });
  state.page = page;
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
  return at >= 0 ? at : clamp(row.startIndex, 0, row.events.length - 1);
}

function focusedEvent(state) {
  const row = currentRow(state);
  if (row) return row.events[colOf(row, state)] || null;
  const heroes = state.page?.heroes || [];
  return heroes[clamp(state.heroIndex, 0, Math.max(0, heroes.length - 1))] || null;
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
  const hero = heroes[heroAt];
  const focusedHero = state.focus === "hero";
  const preview =
    !focusedHero && state.previewId
      ? knownEvents(host).find((ev) => ev.id === state.previewId)
      : null;
  const shown = preview || hero;
  if (!hero || !shown) {
    let text = "Nothing coming up yet.";
    if (followsEmpty(follows)) text = "Follow teams and leagues to see their games here.";
    else if (state.sport) text = `Nothing coming up in ${SPORTS[state.sport]?.label || ""} yet.`;
    const loading = SportsMyFeed.isLoading() || SportsRepository.isLoading();
    return `
      <div class="mysports-empty">
        <span class="mysports-empty-text">${escapeHtml(loading && !followsEmpty(follows) ? "Getting your teams' games…" : text)}</span>
        <button type="button" class="sports-pill sports-action focusable${focusedHero ? " focused" : ""}" data-zone="${ZONE}" data-pos="hero"><span class="sports-pill-label">✎  Follow Teams &amp; Leagues</span></button>
      </div>`;
  }
  const matches = host.matches();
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
  return `${card}<div class="mysports-side">${renderSide(host, shown, hide)}</div>`;
}

// Beside the big card: the game it shows, and your channels for it.
function renderSide(host, ev, hide) {
  const now = host.now();
  const ms = host.matches().get(ev.id) || [];
  let line;
  if (!SportsRepository.source()) line = "No playlist yet: add one in Live TV to watch games here";
  else if (!ms.length && ev.state === "POST") line = "Finished";
  else if (!ms.length) line = "Not found on your channels yet  ·  OK: game page";
  else if (ms.length === 1) line = `On ${ms[0].channel.name}  ·  Hold OK to watch it`;
  else line = `On ${ms.length} of your channels  ·  Hold OK to watch it`;
  const rows =
    ev.state === "POST"
      ? []
      : host
          .channelGroups(ev)
          .slice(0, 4)
          .map((group) => {
            const m = group[0];
            const g = guideLine(ev, m, now);
            return `
            <div class="sports-side-channel">
              <span class="sports-side-channel-text">
                <span class="sports-side-channel-name">${escapeHtml(m.channel.name)}</span>
                ${g ? `<span class="sports-guide is-${g.kind}"><span class="sports-guide-dot"></span>${escapeHtml(g.text)}</span>` : ""}
              </span>
              ${m.quality?.label ? `<span class="sports-side-quality">${escapeHtml(m.quality.label)}</span>` : ""}
            </div>`;
          });
  return `
    <div class="mysports-side-title">${escapeHtml([gameName(ev), whenLabel(ev, now, hide)].join("  ·  "))}</div>
    <div class="sports-side-line">${escapeHtml(line)}</div>
    ${rows.length ? `<div class="sports-side-label">ON YOUR CHANNELS</div>${rows.join("")}` : ""}`;
}

function renderRows(host, state) {
  const settings = host.settings();
  const hide = Boolean(settings.hideScores);
  const now = host.now();
  const matches = host.matches();
  const blocks = state.page.rows.map((row) => {
    if (!row.events.length) {
      return `
        <div class="mysports-row" data-row="${escapeAttribute(row.key)}">
          ${rowHeader(row)}
          <div class="mysports-row-none">No games found for ${escapeHtml(row.title)} yet. They show here as soon as the schedule has them.</div>
        </div>`;
    }
    const col = colOf(row, state);
    const focusedRow = state.focus === row.key;
    const cards = row.events.map((ev, i) =>
      rowCard({
        ev,
        pos: `${row.key}|${i}`,
        focused: focusedRow && i === col,
        follows: state.follows,
        now,
        hideScores: hide,
        channel: channelOf(ev, matches),
        zone: ZONE
      })
    );
    const shift = col * CARD_STEP;
    return `
      <div class="mysports-row" data-row="${escapeAttribute(row.key)}">
        ${rowHeader(row)}
        <div class="mysports-row-viewport"><div class="mysports-row-cards" style="-webkit-transform:translateX(${-shift}px);transform:translateX(${-shift}px)">${cards.join("")}</div></div>
      </div>`;
  });
  const top = state.rowTop || 0;
  return `<div class="mysports-rows-viewport"><div class="mysports-rows" style="-webkit-transform:translateY(${-top}px);transform:translateY(${-top}px)">${blocks.join("")}</div></div>`;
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
      <div class="mysports-hint">OK: game info  ·  Hold OK: watch it  ·  ◀ ▶ through a row</div>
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
function placeRows(state, root) {
  const rows = root?.querySelector(".mysports-rows");
  if (!rows) return;
  let top = 0;
  const row = currentRow(state);
  if (row) {
    const block = rows.querySelector(`[data-row="${row.key.replace(/"/g, '\\"')}"]`);
    if (block) top = block.offsetTop;
    const cards = block?.querySelector(".mysports-row-cards");
    if (cards) {
      const shift = colOf(row, state) * CARD_STEP;
      cards.style.webkitTransform = `translateX(${-shift}px)`;
      cards.style.transform = `translateX(${-shift}px)`;
    }
  }
  if (top !== state.rowTop) {
    state.rowTop = top;
    rows.style.webkitTransform = `translateY(${-top}px)`;
    rows.style.transform = `translateY(${-top}px)`;
  }
}

function focus(host, state, root) {
  keepHost(host);
  if (state.editor) {
    editorFocus(host, state, root);
    return;
  }
  const target = targetOf(state, root) || root?.querySelector(".focusable");
  if (target) host.mark(target);
  placeRows(state, root);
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
  if (wanted === state.previewId) return;
  state.previewTimer = setTimeout(() => {
    if (host.isLeaving() || state.editor) return;
    state.previewId = wanted;
    const top = document.querySelector(".sports-page-body .mysports-top");
    if (!top) return;
    top.innerHTML = renderTop(host, state);
    const again = targetOf(state, document.querySelector(".sports-page-body"));
    if (again) host.mark(again);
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
    // Round and round: past the last game back to the first.
    state.heroIndex = (((state.heroIndex + delta) % count) + count) % count;
    const top = document.querySelector(".sports-page-body .mysports-top");
    if (top) {
      top.innerHTML = renderTop(host, state);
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
  return heroes[clamp(state.heroIndex, 0, Math.max(0, heroes.length - 1))] || null;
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

// The screen tells a page about OK coming up (onKeyUp); for a screen that
// doesn't yet, the key's own release does it.
const hold = { state: null, host: null };
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("keyup", (event) => {
    if (Number(event?.keyCode) !== KEY.ENTER || !hold.state) return;
    const { state, host } = hold;
    setTimeout(() => {
      if (state.holdTimer && !host.isLeaving()) pressEnd(host, state);
    }, 0);
  });
}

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
  if (code !== KEY.ENTER || state.editor) return false;
  return pressEnd(host, state);
}

function onBack(host, state) {
  if (state.editor) {
    if (!editorBack(host, state)) closeEditor(host, state);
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
    pending.editor = false;
    openEditor(host, state, { quiet: true });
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
