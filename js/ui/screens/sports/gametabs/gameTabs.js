import { pageIcon } from "../mysports/sportsPageIcons.js";
// Sports (Nuvio + IPTV): the game page's tabs (Android gameExtrasTabs in
// SportsGameExtras.kt, the Overview box in SportsScreen.kt). Overview, then
// every panel ESPN has something for, in the Android order:
//   before the game  Form (or Head to Head), Table, Match Info
//   once it's on     Stats, Events, Line-ups, Top Players, Table, Win Chance,
//                    Match Info, Form / Head to Head
//   Hide Scores      Match Info only.
// A panel that holds more than fits can be highlighted (Down from its tab, or
// OK on Overview) and Up/Down scroll it 144 px; Top Players' players can be
// highlighted one by one and OK shows who they are.
//
// The Table tab (id "table", order 50 for the Android order) is the Tables
// feature's: it isn't registered here.

import { registerSports } from "../sportsExtensions.js";
import { escapeHtml } from "../../home/homeUtils.js";
import { ensureGameData, gameData, hasOdds } from "../../../../livetv/sports/sportsGameData.js";
import { bandColor, teamColor, teamLogo } from "../sportsParts.js";
import {
  chanceHtml,
  formHtml,
  infoHtml,
  overviewHtml,
  panelContext,
  playerPhoto,
  topPlayersHtml
} from "./gamePanels.js";

const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const STEP = 144;

// ---- the box that scrolls ----------------------------------------------------------

function parts() {
  if (typeof document === "undefined") return null;
  const root = document.querySelector(".sports-tab-body");
  const box = root?.querySelector(".sgt-scroll");
  const inner = box?.querySelector(".sgt-scroll-inner");
  return box && inner ? { root, box, inner } : null;
}

function maxScroll(p) {
  const sheet = p.root.closest(".sports-game-sheet");
  return sheet
    ? Math.max(0, sheet.scrollHeight - sheet.clientHeight - 36)
    : Math.max(0, p.inner.offsetHeight - p.box.clientHeight);
}

function setOffset(state, value) {
  const p = parts();
  if (!p) return;
  const sheet = p.root.closest(".sports-game-sheet");
  state.offset = Math.max(0, Math.min(maxScroll(p), value));
  if (sheet) sheet.scrollTop = state.offset + 36;
}

function overflows() {
  const p = parts();
  return Boolean(p && maxScroll(p) > 1);
}

// ---- Top Players: the highlight moves from player to player ---------------------------

function itemEls() {
  const p = parts();
  return p ? Array.prototype.slice.call(p.inner.querySelectorAll(".sgt-item")) : [];
}

function nearest(list, col) {
  return list.reduce(
    (best, el) =>
      !best || Math.abs(Number(el.dataset.col) - col) < Math.abs(Number(best.dataset.col) - col)
        ? el
        : best,
    null
  );
}

function keepInView(state, el, first) {
  const p = parts();
  if (!p || !el) return;
  if (first) {
    setOffset(state, 0);
    return;
  }
  const sheet = p.root.closest(".sports-game-sheet");
  if (!sheet) return;
  const box = sheet.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  const scale = box.height / sheet.clientHeight || 1;
  if (rect.bottom + 15 > box.bottom)
    setOffset(state, sheet.scrollTop - 36 + (rect.bottom - box.bottom) / scale + 15);
  else if (rect.top < box.top + 15)
    setOffset(state, sheet.scrollTop - 36 + (rect.top - box.top) / scale - 15);
}

function moveItem(host, state, code) {
  const els = itemEls();
  const cur = els[state.pos] || els[0];
  if (!cur) return false;
  const row = Number(cur.dataset.row);
  const col = Number(cur.dataset.col);
  let next = null;
  if (code === KEY.UP || code === KEY.DOWN) {
    const rows = els
      .map((el) => Number(el.dataset.row))
      .filter((r) => (code === KEY.UP ? r < row : r > row));
    if (!rows.length) {
      if (code === KEY.DOWN) {
        // The last players: show the rest of the panel under them.
        setOffset(state, 1e6);
        return true;
      }
      return false;
    }
    const target = code === KEY.UP ? Math.max.apply(null, rows) : Math.min.apply(null, rows);
    next = nearest(
      els.filter((el) => Number(el.dataset.row) === target),
      col
    );
  } else {
    const want = code === KEY.LEFT ? col - 1 : col + 1;
    next = els.find((el) => Number(el.dataset.row) === row && Number(el.dataset.col) === want);
    if (!next) return false;
  }
  state.pos = els.indexOf(next);
  host.mark(next);
  const firstRow = Math.min.apply(
    null,
    els.map((el) => Number(el.dataset.row))
  );
  keepInView(state, next, Number(next.dataset.row) === firstRow);
  return true;
}

// ---- who a player is (Android PlayerProfile, from ESPN's own details) ---------------

const PLAYER_DIALOG = {
  render(host, state) {
    const { pick, ev } = state.args || {};
    if (!pick) return "";
    const side = [ev?.away, ev?.home].find((s) => s?.team?.id === pick.teamId) || null;
    const team = side?.team || null;
    const c = team ? bandColor(teamColor(team)) : [0x3a, 0x41, 0x50];
    const g = `rgba(${c.join(",")},0.95) 0%, rgba(${c.join(",")},0.3) 75%, rgba(0,0,0,0) 100%`;
    const facts = [pick.position, pick.jersey ? `#${pick.jersey}` : null]
      .filter(Boolean)
      .join(" · ");
    return `
      <div class="sgt-dlg">
        ${
          team
            ? `<div class="sgt-dlg-head" style="background:-webkit-linear-gradient(left, ${g});background:linear-gradient(to right, ${g})">${teamLogo(team, 68, "sgt-dlg-logo")}<span class="sgt-dlg-team">${escapeHtml(team.fullName || team.name)}</span></div>`
            : ""
        }
        <div class="sgt-dlg-who">
          ${playerPhoto(pick.photo, pick.name, c, 128, false, 6)}
          <span class="sgt-dlg-text">
            <span class="sgt-dlg-name">${escapeHtml(pick.name)}</span>
            ${facts ? `<span class="sgt-dlg-facts">${escapeHtml(facts)}</span>` : ""}
          </span>
        </div>
        ${
          pick.thisGame
            ? `<div class="sgt-title">THIS GAME</div><div class="sgt-dlg-game">${escapeHtml(pick.thisGame)}</div>`
            : ""
        }
        <button type="button" class="sports-pill sports-action focusable sgt-dlg-back" data-zone="dialog" data-pos="0"><span class="sports-pill-label">${pageIcon("left")} Back</span></button>
      </div>`;
  },
  // Sized to what it shows (the dialog box is tall by default).
  className: "sgt-dialog",
  focus(host, state, root) {
    const back = root?.querySelector('[data-zone="dialog"][data-pos="0"]');
    if (back) host.mark(back);
  },
  onKey(host, code) {
    if (code === KEY.ENTER) host.closeDialog();
    return true;
  },
  onClick(host) {
    host.closeDialog();
  }
};

function openPlayer(ev, host, state) {
  const pick = state.picks?.[state.pos];
  if (pick) host.openDialog(PLAYER_DIALOG, { pick, ev });
}

// ---- one tab ----------------------------------------------------------------------

// The data, asked for when the game page shows a game (kept briefly).
function dataFor(ev, host) {
  ensureGameData(ev, (done) => {
    if (host.isLeaving()) return;
    const open = host.gameEvent();
    if (open && open.id === done.id) host.scheduleRender();
  });
  return gameData(ev);
}

function reset(ev, state) {
  if (state.evId === ev.id) return;
  state.evId = ev.id;
  state.offset = 0;
  state.pos = 0;
  state.lineups = false;
}

function makeTab(def) {
  const zone = `tab:${def.id}`;
  return {
    id: def.id,
    order: def.order,
    label: (ev, host) => def.label(ev, gameData(ev)?.extras, host),
    available(ev, host) {
      const data = dataFor(ev, host);
      if (def.id === "info") return true;
      if (def.id === "overview") {
        if (host.settings().hideScores) return Boolean(ev.about);
        const x = data?.extras;
        return Boolean(
          ev.about ||
          data?.standings?.length ||
          data?.plays?.length ||
          Object.keys(data?.periods || {}).some((id) => data.periods[id]?.length) ||
          x?.moments?.length ||
          x?.incidents?.length ||
          x?.lineups?.length ||
          x?.stats?.length
        );
      }
      const x = data?.extras;
      if (!x) return false;
      return def.available(ev, x, host.settings().hideScores ? true : false, data);
    },
    render(ev, host, state) {
      reset(ev, state);
      const data = gameData(ev);
      const ctx = panelContext(ev, host);
      const picks = [];
      state.picks = picks;
      const inside = def.render(ev, data, ctx, picks, host, state);
      if (def.id === "overview") {
        return `
          <div class="sgt-wrap">
            <div class="sgt-scroll is-overview"><div class="sgt-scroll-inner">${inside}</div></div>
          </div>`;
      }
      return `
        <div class="sgt-wrap">
          <div class="sgt-box sgt-panel-${def.id} focusable" data-zone="${zone}" data-pos="box">
            <div class="sgt-scroll"><div class="sgt-scroll-inner">${inside}</div></div>
          </div>
        </div>`;
    },
    focusable(ev, host, state) {
      const can =
        (state.picks && state.picks.length > 0) ||
        Boolean(parts()?.root.querySelector(".sports-lineups-toggle")) ||
        overflows();
      if (can) state.pos = 0;
      return can;
    },
    focus(ev, host, state, root) {
      if (state.picks && state.picks.length) {
        const els = itemEls();
        const el = els[state.pos] || els[0];
        if (el) {
          host.mark(el);
          return;
        }
      }
      const target =
        root?.querySelector(".sports-lineups-toggle") ||
        root?.querySelector(def.id === "overview" ? ".sgt-card-details" : ".sgt-box");
      if (target) host.mark(target);
      if (state.offset) setOffset(state, state.offset);
    },
    onKey(ev, host, code, state) {
      if (state.picks && state.picks.length) {
        if (code === KEY.ENTER) {
          openPlayer(ev, host, state);
          return true;
        }
        return moveItem(host, state, code);
      }
      const p = parts();
      if (!p) return false;
      const offset = state.offset || 0;
      if (code === KEY.ENTER && p.root.querySelector(".sports-lineups-toggle")) {
        state.lineups = !state.lineups;
        host.render();
        return true;
      }
      if (code === KEY.DOWN) {
        if (offset < maxScroll(p)) setOffset(state, offset + STEP);
        return true;
      }
      if (code === KEY.UP) {
        if (offset <= 0) return false;
        setOffset(state, offset - STEP);
        return true;
      }
      return false;
    },
    onOk: def.onOk,
    onClick(ev, host, el, state) {
      const pos = Number(el?.dataset?.pos);
      if (el?.classList?.contains("sgt-item") && Number.isFinite(pos)) {
        state.pos = pos;
        host.mark(el);
        openPlayer(ev, host, state);
      } else if (el?.classList.contains("sports-lineups-toggle")) {
        state.lineups = !state.lineups;
        host.render();
      } else if (el) host.mark(el);
    }
  };
}

const TABS = [
  {
    id: "overview",
    order: 0,
    label: () => "Overview",
    render: (ev, data, ctx, picks, host, state) => overviewHtml(ev, data, ctx, false, state)
  },
  {
    id: "form",
    order: 20,
    label: () => "Form",
    available: (ev, x, hide) => !hide && (x.form.length || x.meetings.length),
    render: (ev, data) => formHtml(data.extras)
  },
  {
    id: "info",
    order: 55,
    label: () => "Info",
    available: () => true,
    render: (ev, data, ctx) => infoHtml(ev, data?.extras || {}, ctx, false)
  },
  {
    id: "leaders",
    order: 60,
    label: () => "Top Players",
    available: (ev, x, hide) => !hide && x.performers.length > 0,
    render: (ev, data, ctx, picks) => topPlayersHtml(ev, data.extras, ctx, picks)
  },
  {
    id: "chance",
    order: 70,
    label: () => "Win Chance",
    available: (ev, x, hide) => !hide && (x.winHistory.length >= 2 || hasOdds(x)),
    render: (ev, data, ctx) => chanceHtml(ev, data.extras, ctx)
  }
];

TABS.forEach((def) => registerSports("gameTabs", makeTab(def)));
