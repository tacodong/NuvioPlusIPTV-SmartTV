// Sports (Nuvio + IPTV): Follow Teams & Leagues (Android SportsPicker.kt and
// TeamPickerSearch.kt), drawn in My Sports' place: everything you follow in
// a bar at the top (OK takes one off), sports down the left, a sport's
// leagues across the top, the league's teams below. OK follows or unfollows.
// The search box finds leagues and teams in every league. Arrange My Sports
// (the order of the rows) is a dialog.

import { escapeAttribute, escapeHtml } from "../../home/homeUtils.js";
import { clamp, teamLogo } from "../sportsParts.js";
import { LEAGUES } from "../../../../livetv/sports/sportsLeagues.js";
import {
  SPORTS,
  isShown,
  leagueOf,
  orderedLeagues,
  sportsOrder
} from "../../../../livetv/sports/sportsCatalog.js";
import { SportsFollows } from "../../../../livetv/sports/sportsFollows.js";
import {
  SportsMyFeed,
  matchLeagues,
  searchTeams,
  teamsOf
} from "../../../../livetv/sports/sportsTeams.js";
import {
  followsTeam,
  moveRow,
  removeTeam,
  removeWord,
  rowKeys,
  setPins,
  teamKey,
  togglePin,
  toggleTeam
} from "../../../../livetv/sports/sportsFollowsModel.js";
import { MY_SPORTS } from "./mySportsParts.js";

const ZONE = `page:${MY_SPORTS}`;
const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const GRID_COLUMNS = 4;
const TILE_STEP = 128;
const SPORT_STEP = 86;
const SEARCH_DELAY_MS = 350;
const HEAD = ["back", "search", "arrange", "done"];

// ---- what the editor shows ------------------------------------------------------

function sportsList(settings) {
  const withLeagues = new Set(LEAGUES.map((l) => l.sport));
  return sportsOrder(settings).filter((s) => withLeagues.has(s));
}

function leaguesOf(settings, sport) {
  return orderedLeagues(settings)
    .filter((l) => l.sport === sport)
    .sort((a, b) => (isShown(b, settings) ? 1 : 0) - (isShown(a, settings) ? 1 : 0));
}

function searching(ed) {
  return String(ed.query || "").trim().length >= 2;
}

function followEntries(f) {
  const out = [];
  f.teams.forEach((t) =>
    out.push({
      key: `t:${teamKey(t)}`,
      label: t.name,
      team: t,
      remove: (x) => removeTeam(x, teamKey(t))
    })
  );
  f.pins.forEach((id) =>
    out.push({
      key: `l:${id}`,
      label: leagueOf(id)?.name || id,
      league: id,
      remove: (x) => togglePin(x, id)
    })
  );
  f.words.forEach((w) =>
    out.push({ key: `w:${w}`, label: `\u201c${w}\u201d`, remove: (x) => removeWord(x, w) })
  );
  return out;
}

function currentLeague(ed, settings) {
  const leagues = leaguesOf(settings, ed.sport);
  return leagues.find((l) => l.id === ed.leagueId) || leagues[0] || null;
}

// The buttons under the leagues: the whole sport, the league.
function leagueButtons(ed, settings, f) {
  const league = currentLeague(ed, settings);
  if (!league) return [];
  const out = [];
  const inSport = leaguesOf(settings, ed.sport);
  if (inSport.length > 1) {
    const name = SPORTS[ed.sport]?.label || "this sport";
    const k = inSport.filter((l) => f.pins.indexOf(l.id) !== -1).length;
    let label;
    if (k === inSport.length) label = `★  Following all ${inSport.length} ${name} leagues`;
    else if (k === 0) label = `☆  Follow all ${inSport.length} ${name} leagues`;
    else label = `◐  Following ${k} of ${inSport.length} ${name}: follow the rest`;
    out.push({
      label,
      selected: k === inSport.length,
      press: () =>
        SportsFollows.update((x) =>
          setPins(
            x,
            inSport.map((l) => l.id),
            k !== inSport.length
          )
        )
    });
  }
  const followed = f.pins.indexOf(league.id) !== -1;
  out.push({
    label: followed ? `★  Following ${league.name}` : `☆  Follow ${league.name}`,
    selected: followed,
    press: () => SportsFollows.update((x) => togglePin(x, league.id))
  });
  return out;
}

// The teams in the grid right now.
function gridTeams(ed) {
  if (searching(ed)) return ed.results || [];
  return ed.teams || [];
}

// ---- loading ------------------------------------------------------------------------

function loadTeams(host, state) {
  const ed = state.editor;
  const league = currentLeague(ed, host.settings());
  if (!league || ed.teamsFor === league.id) return;
  ed.teamsFor = league.id;
  ed.teams = null;
  if (league.kind === "EVENT") {
    ed.teams = [];
    return;
  }
  void teamsOf(league).then((teams) => {
    if (state.editor !== ed || ed.teamsFor !== league.id) return;
    ed.teams = teams;
    refreshRight(host, state);
  });
}

function runSearch(host, state) {
  const ed = state.editor;
  const token = (ed.searchToken || 0) + 1;
  ed.searchToken = token;
  ed.results = null;
  ed.leagueResults = matchLeagues(host.settings(), ed.query);
  if (!searching(ed)) {
    refreshRight(host, state);
    return;
  }
  const query = ed.query;
  refreshRight(host, state);
  void searchTeams(
    host.settings(),
    query,
    (list) => {
      if (state.editor !== ed || ed.searchToken !== token) return;
      ed.results = list;
      refreshRight(host, state);
    },
    () => state.editor !== ed || ed.searchToken !== token || host.isLeaving()
  ).then(() => {
    if (state.editor === ed && ed.searchToken === token && !ed.results) {
      ed.results = [];
      refreshRight(host, state);
    }
  });
}

// ---- drawing ---------------------------------------------------------------------------

function focusedClass(ed, zone, index) {
  return ed.zone === zone && ed.index[zone] === index ? " focused" : "";
}

function pos(zone, index) {
  return `${zone}:${index}`;
}

function renderHead(ed) {
  return `
    <div class="mysports-editor-head">
      <button type="button" class="sports-pill sports-action focusable${focusedClass(ed, "head", 0)}" data-zone="${ZONE}" data-pos="${pos("head", 0)}"><span class="sports-pill-label">‹  Sports</span></button>
      <span class="mysports-editor-title">
        <span class="mysports-editor-name">Follow Teams &amp; Leagues</span>
        <span class="mysports-editor-sub">Teams: their games, reminders and scoring alerts. Leagues: their schedule on My Sports.</span>
      </span>
      <span class="mysports-search focusable${focusedClass(ed, "head", 1)}" data-zone="${ZONE}" data-pos="${pos("head", 1)}">
        <input class="mysports-search-input" type="text" value="${escapeAttribute(ed.query || "")}" placeholder="Search teams and leagues" autocomplete="off" spellcheck="false">
      </span>
      <button type="button" class="sports-pill sports-action focusable${focusedClass(ed, "head", 2)}" data-zone="${ZONE}" data-pos="${pos("head", 2)}"><span class="sports-pill-label">↕  Arrange</span></button>
      <button type="button" class="sports-pill sports-action is-selected focusable${focusedClass(ed, "head", 3)}" data-zone="${ZONE}" data-pos="${pos("head", 3)}"><span class="sports-pill-label">✓  Done</span></button>
    </div>`;
}

function renderFollowing(ed, f) {
  const entries = followEntries(f);
  const pills = entries.map((e, i) => {
    let badge = "";
    if (e.team) {
      badge = teamLogo(
        {
          id: e.team.teamId,
          name: e.team.name,
          abbr: e.team.abbr,
          color: e.team.color,
          logo: e.team.logo
        },
        22,
        "mysports-follow-logo"
      );
    }
    const focused = focusedClass(ed, "follow", i);
    return `<span class="mysports-follow-pill focusable${focused}" data-zone="${ZONE}" data-pos="${pos("follow", i)}">${badge}<span>${escapeHtml(e.label)}${focused ? "  ✕" : ""}</span></span>`;
  });
  return `
    <div class="mysports-following">
      <span class="mysports-following-label">FOLLOWING · ${entries.length}</span>
      ${
        entries.length
          ? `<span class="mysports-following-viewport"><span class="mysports-following-row" style="-webkit-transform:translateX(${-(ed.followLeft || 0)}px);transform:translateX(${-(ed.followLeft || 0)}px)">${pills.join("")}</span></span>`
          : `<span class="mysports-following-none">Nothing yet: pick a team below.</span>`
      }
    </div>
    <div class="mysports-following-hint">${entries.length ? "OK on one to stop following it" : ""}</div>`;
}

function renderSports(ed, settings, f) {
  const sports = sportsList(settings);
  const top = Math.max(0, (ed.index.sport - 5) * SPORT_STEP);
  const rows = sports.map((s, i) => {
    const count =
      f.teams.filter((t) => leagueOf(t.leagueId)?.sport === s).length +
      f.pins.filter((id) => leagueOf(id)?.sport === s).length;
    const selected = s === ed.sport && !searching(ed);
    return `
      <div class="mysports-sport focusable${selected ? " is-selected" : ""}${focusedClass(ed, "sport", i)}" data-zone="${ZONE}" data-pos="${pos("sport", i)}">
        <span class="mysports-sport-icon">${SPORTS[s]?.icon || "🏅"}</span>
        <span class="mysports-sport-name">${escapeHtml(SPORTS[s]?.label || s)}</span>
        ${count ? `<span class="mysports-sport-count">${count}</span>` : ""}
      </div>`;
  });
  return `<div class="mysports-sports"><div class="mysports-sports-list" style="-webkit-transform:translateY(${-top}px);transform:translateY(${-top}px)">${rows.join("")}</div></div>`;
}

function leagueCard(l, zone, i, ed, settings, f, selected) {
  const followed = f.pins.indexOf(l.id) !== -1;
  const teamsFollowed = f.teams.filter((t) => t.leagueId === l.id).length;
  const sub =
    [
      teamsFollowed > 0 ? `${teamsFollowed} followed` : null,
      !isShown(l, settings) ? "Not on your Hub by default" : null
    ]
      .filter(Boolean)
      .join(" · ") || (l.kind === "EVENT" ? "Events" : "Teams");
  return `
    <div class="mysports-league focusable${selected ? " is-selected" : ""}${focusedClass(ed, zone, i)}" data-zone="${ZONE}" data-pos="${pos(zone, i)}">
      <span class="mysports-league-name">${escapeHtml(l.name)}${followed ? " ★" : ""}</span>
      <span class="mysports-league-sub">${escapeHtml(sub)}</span>
    </div>`;
}

function renderTeams(ed, f, showLeague) {
  const teams = gridTeams(ed);
  const row = Math.floor((ed.index.team || 0) / GRID_COLUMNS);
  const top = ed.zone === "team" ? Math.max(0, (row - 1) * TILE_STEP) : 0;
  const tiles = teams.map((t, i) => {
    const followed = followsTeam(f, t.leagueId, t.id);
    const focused = focusedClass(ed, "team", i);
    const sub = showLeague
      ? leagueOf(t.leagueId)?.name || ""
      : t.fullName && t.fullName !== t.name
        ? t.fullName
        : t.location || "";
    return `
      <div class="mysports-team focusable${followed ? " is-followed" : ""}${focused}" data-zone="${ZONE}" data-pos="${pos("team", i)}">
        ${teamLogo(t, 56, "mysports-team-logo")}
        <span class="mysports-team-text">
          <span class="mysports-team-name">${escapeHtml(t.name)}</span>
          <span class="mysports-team-sub">${escapeHtml(focused ? (followed ? "FOLLOWING · OK TO UNFOLLOW" : "OK TO FOLLOW") : sub)}</span>
        </span>
        ${followed ? `<span class="mysports-team-star">★</span>` : ""}
      </div>`;
  });
  return `<div class="mysports-teams"><div class="mysports-teams-grid" style="-webkit-transform:translateY(${-top}px);transform:translateY(${-top}px)">${tiles.join("")}</div></div>`;
}

function renderRightInner(host, state) {
  const ed = state.editor;
  const settings = host.settings();
  const f = SportsFollows.get();
  if (searching(ed)) {
    const q = ed.query.trim();
    const leagues = ed.leagueResults || [];
    const parts = [];
    if (leagues.length) {
      const left = Math.max(0, (ed.zone === "result" ? ed.index.result : 0) * 356);
      parts.push(
        `<div class="mysports-editor-note">${leagues.length} ${leagues.length === 1 ? "league" : "leagues"} match \u201c${escapeHtml(q)}\u201d</div>`,
        `<div class="mysports-leagues"><div class="mysports-leagues-row" style="-webkit-transform:translateX(${-left}px);transform:translateX(${-left}px)">${leagues
          .map((l, i) => leagueCard(l, "result", i, ed, settings, f, false))
          .join("")}</div></div>`
      );
    }
    const results = ed.results;
    parts.push(
      `<div class="mysports-editor-note">${results == null ? "Searching teams…" : `${results.length} teams match \u201c${escapeHtml(q)}\u201d`}</div>`
    );
    if (results && !results.length && !leagues.length) {
      parts.push(
        `<div class="mysports-editor-text">\u201c${escapeHtml(q)}\u201d isn't in the leagues we list yet.</div>`
      );
    } else parts.push(renderTeams(ed, f, true));
    return parts.join("");
  }
  const leagues = leaguesOf(settings, ed.sport);
  const league = currentLeague(ed, settings);
  const at = Math.max(
    0,
    leagues.findIndex((l) => l.id === league?.id)
  );
  const left = Math.max(0, (ed.zone === "league" ? ed.index.league : at) * 356);
  const cards = leagues.map((l, i) =>
    leagueCard(l, "league", i, ed, settings, f, l.id === league?.id)
  );
  const buttons = leagueButtons(ed, settings, f).map(
    (b, i) =>
      `<button type="button" class="sports-pill sports-action focusable${b.selected ? " is-selected" : ""}${focusedClass(ed, "lbtn", i)}" data-zone="${ZONE}" data-pos="${pos("lbtn", i)}"><span class="sports-pill-label">${escapeHtml(b.label)}</span></button>`
  );
  let below;
  if (!league) below = "";
  else if (league.kind === "EVENT")
    below = `<div class="mysports-editor-text">${escapeHtml(league.name)} is listed by event (each race, card or tournament). Follow it to see every one on My Sports.</div>`;
  else if (ed.teams == null) below = `<div class="mysports-editor-text">Getting the teams…</div>`;
  else if (!ed.teams.length)
    below = `<div class="mysports-editor-text">Couldn't get this league's teams. Try again in a little while.</div>`;
  else {
    const note = league.national
      ? `<div class="mysports-editor-note">${escapeHtml(
          league.women
            ? "Countries: follow one to see all its games, from friendlies and the Nations League to the Euros and the World Cup."
            : league.sport === "RUGBY"
              ? "Countries: follow one to see all its games, from the Six Nations and the Nations Championship to the World Cup."
              : "Countries: follow one to see all its games, from qualifiers and the Nations League to friendlies, the World Cup and the Euros."
        )}</div>`
      : "";
    below = note + renderTeams(ed, f, false);
  }
  return `
    <div class="mysports-leagues"><div class="mysports-leagues-row" style="-webkit-transform:translateX(${-left}px);transform:translateX(${-left}px)">${cards.join("")}</div></div>
    <div class="mysports-league-buttons">${buttons.join("")}</div>
    ${below}`;
}

export function renderEditor(host, state) {
  const ed = state.editor;
  const settings = host.settings();
  const f = SportsFollows.get();
  return `
    <div class="mysports-editor">
      ${renderHead(ed)}
      ${renderFollowing(ed, f)}
      <div class="mysports-editor-body">
        ${renderSports(ed, settings, f)}
        <div class="mysports-editor-right">${renderRightInner(host, state)}</div>
      </div>
    </div>`;
}

// The right side again, leaving the search box alone (it may have the keyboard).
function refreshRight(host, state) {
  if (host.isLeaving() || !state.editor) return;
  const right = document.querySelector(".sports-page-body .mysports-editor-right");
  if (!right) return;
  right.innerHTML = renderRightInner(host, state);
  if (!searchHasKeys()) editorFocus(host, state, document.querySelector(".sports-page-body"));
}

function searchHasKeys() {
  const active = typeof document !== "undefined" ? document.activeElement : null;
  return Boolean(active && active.classList && active.classList.contains("mysports-search-input"));
}

// ---- the highlight ----------------------------------------------------------------------

function zoneSize(host, state, zone) {
  const ed = state.editor;
  const settings = host.settings();
  const f = SportsFollows.get();
  if (zone === "head") return HEAD.length;
  if (zone === "follow") return followEntries(f).length;
  if (zone === "sport") return sportsList(settings).length;
  if (zone === "league") return searching(ed) ? 0 : leaguesOf(settings, ed.sport).length;
  if (zone === "result") return searching(ed) ? (ed.leagueResults || []).length : 0;
  if (zone === "lbtn") return searching(ed) ? 0 : leagueButtons(ed, settings, f).length;
  if (zone === "team") return gridTeams(ed).length;
  return 0;
}

export function editorFocus(host, state, root) {
  const ed = state.editor;
  if (!root || !ed) return;
  // A redraw while typing: the box gets the keys back.
  if (ed.typing && !searchHasKeys()) focusSearch();
  if (searchHasKeys()) return;
  const size = zoneSize(host, state, ed.zone);
  if (!size) {
    ed.zone = "sport";
    ed.index.sport = clamp(ed.index.sport, 0, Math.max(0, sportsList(host.settings()).length - 1));
  } else ed.index[ed.zone] = clamp(ed.index[ed.zone] || 0, 0, size - 1);
  const target = root.querySelector(`[data-pos="${pos(ed.zone, ed.index[ed.zone])}"]`);
  if (target) host.mark(target);
  // The Following bar keeps its highlighted pill in view.
  if (ed.zone === "follow" && target) {
    const row = root.querySelector(".mysports-following-row");
    const viewport = root.querySelector(".mysports-following-viewport");
    if (row && viewport) {
      let left = ed.followLeft || 0;
      if (target.offsetLeft - left < 0) left = target.offsetLeft;
      else if (target.offsetLeft + target.offsetWidth - left > viewport.clientWidth)
        left = target.offsetLeft + target.offsetWidth - viewport.clientWidth;
      if (left !== ed.followLeft) {
        ed.followLeft = left;
        row.style.webkitTransform = `translateX(${-left}px)`;
        row.style.transform = `translateX(${-left}px)`;
      }
    }
  }
}

function go(host, state, zone, index) {
  const ed = state.editor;
  ed.zone = zone;
  if (index != null) ed.index[zone] = index;
  host.render();
}

// Up from the sports, the leagues or the search results: the Following bar, else the top row.
function upToTop(host, state) {
  const f = SportsFollows.get();
  go(host, state, followEntries(f).length ? "follow" : "head");
  return true;
}

function setSport(host, state, index) {
  const ed = state.editor;
  const sports = sportsList(host.settings());
  const sport = sports[index];
  if (!sport || sport === ed.sport) return;
  ed.sport = sport;
  ed.leagueId = leaguesOf(host.settings(), sport)[0]?.id || null;
  ed.index.league = 0;
  ed.index.team = 0;
  ed.index.lbtn = 0;
  loadTeams(host, state);
}

function setLeague(host, state, index) {
  const ed = state.editor;
  const league = leaguesOf(host.settings(), ed.sport)[index];
  if (!league || league.id === ed.leagueId) return;
  ed.leagueId = league.id;
  ed.index.team = 0;
  loadTeams(host, state);
}

function pressFocused(host, state) {
  const ed = state.editor;
  const i = ed.index[ed.zone] || 0;
  const f = SportsFollows.get();
  if (ed.zone === "head") {
    const what = HEAD[i];
    if (what === "back" || what === "done") closeEditor(host, state);
    else if (what === "arrange") openArrange(host);
    else if (what === "search") focusSearch();
    return true;
  }
  if (ed.zone === "follow") {
    const entry = followEntries(f)[i];
    if (entry) SportsFollows.update((x) => entry.remove(x));
    host.render();
    return true;
  }
  if (ed.zone === "sport") {
    ed.query = "";
    setSport(host, state, i);
    go(host, state, "league", 0);
    return true;
  }
  if (ed.zone === "league") {
    setLeague(host, state, i);
    go(host, state, "lbtn", 0);
    return true;
  }
  if (ed.zone === "result") {
    const league = (ed.leagueResults || [])[i];
    if (!league) return true;
    ed.query = "";
    ed.sport = league.sport;
    ed.leagueId = league.id;
    ed.teamsFor = null;
    loadTeams(host, state);
    const at = leaguesOf(host.settings(), league.sport).findIndex((l) => l.id === league.id);
    ed.index.sport = Math.max(0, sportsList(host.settings()).indexOf(league.sport));
    go(host, state, "league", Math.max(0, at));
    return true;
  }
  if (ed.zone === "lbtn") {
    const button = leagueButtons(ed, host.settings(), f)[i];
    if (button) button.press();
    host.render();
    return true;
  }
  if (ed.zone === "team") {
    const team = gridTeams(ed)[i];
    if (team) SportsFollows.update((x) => toggleTeam(x, team));
    host.render();
    return true;
  }
  return true;
}

function focusSearch() {
  if (editorState.state?.editor) editorState.state.editor.typing = true;
  const input = document.querySelector(".sports-page-body .mysports-search-input");
  if (!input) return;
  input.focus();
  try {
    input.setSelectionRange(input.value.length, input.value.length);
  } catch (_) {
    // Some TVs don't place a caret.
  }
}

function leaveSearch(host, state) {
  const input = document.querySelector(".sports-page-body .mysports-search-input");
  state.editor.typing = false;
  if (input) {
    state.editor.query = input.value;
    input.blur();
  }
}

export function editorKey(host, code, state, event) {
  const ed = state.editor;
  if (searchHasKeys()) {
    // Typing: Up/Down/OK leave the box (the search has run as you typed).
    if (code === KEY.ENTER || code === KEY.UP || code === KEY.DOWN) {
      leaveSearch(host, state);
      ed.zone =
        code === KEY.DOWN
          ? followEntries(SportsFollows.get()).length
            ? "follow"
            : "sport"
          : "head";
      host.render();
      return true;
    }
    return false;
  }
  const i = ed.index[ed.zone] || 0;
  const size = zoneSize(host, state, ed.zone);
  const search = searching(ed);
  const f = SportsFollows.get();
  const hasFollows = followEntries(f).length > 0;
  if (code === KEY.ENTER) {
    if (event?.repeat) return true;
    return pressFocused(host, state);
  }
  switch (ed.zone) {
    case "head":
      if (code === KEY.LEFT || code === KEY.RIGHT) {
        go(host, state, "head", clamp(i + (code === KEY.LEFT ? -1 : 1), 0, HEAD.length - 1));
        return true;
      }
      if (code === KEY.DOWN) {
        go(host, state, hasFollows ? "follow" : "sport");
        return true;
      }
      return host.toTopBar();
    case "follow":
      if (code === KEY.LEFT || code === KEY.RIGHT) {
        go(host, state, "follow", clamp(i + (code === KEY.LEFT ? -1 : 1), 0, size - 1));
        return true;
      }
      if (code === KEY.UP) {
        go(host, state, "head");
        return true;
      }
      go(host, state, "sport");
      return true;
    case "sport":
      if (code === KEY.UP || code === KEY.DOWN) {
        const next = i + (code === KEY.UP ? -1 : 1);
        if (next < 0) return upToTop(host, state);
        if (next >= size) return true;
        ed.index.sport = next;
        if (!search) setSport(host, state, next);
        host.render();
        return true;
      }
      if (code === KEY.RIGHT) {
        if (search) {
          go(host, state, zoneSize(host, state, "result") ? "result" : "team", 0);
        } else {
          const at = Math.max(
            0,
            leaguesOf(host.settings(), ed.sport).findIndex((l) => l.id === ed.leagueId)
          );
          go(host, state, "league", at);
        }
        return true;
      }
      return true;
    case "league":
    case "result":
      if (code === KEY.LEFT || code === KEY.RIGHT) {
        const next = i + (code === KEY.LEFT ? -1 : 1);
        if (next < 0) {
          go(host, state, "sport");
          return true;
        }
        if (next >= size) return true;
        ed.index[ed.zone] = next;
        if (ed.zone === "league") setLeague(host, state, next);
        host.render();
        return true;
      }
      if (code === KEY.UP) return upToTop(host, state);
      if (code === KEY.DOWN) {
        if (ed.zone === "league")
          go(host, state, zoneSize(host, state, "lbtn") ? "lbtn" : "team", 0);
        else if (zoneSize(host, state, "team")) go(host, state, "team", 0);
        return true;
      }
      return true;
    case "lbtn":
      if (code === KEY.LEFT || code === KEY.RIGHT) {
        const next = i + (code === KEY.LEFT ? -1 : 1);
        if (next < 0) go(host, state, "sport");
        else go(host, state, "lbtn", clamp(next, 0, size - 1));
        return true;
      }
      if (code === KEY.UP) {
        go(host, state, "league");
        return true;
      }
      if (code === KEY.DOWN && zoneSize(host, state, "team")) go(host, state, "team", 0);
      return true;
    case "team": {
      const col = i % GRID_COLUMNS;
      if (code === KEY.LEFT) {
        if (col === 0) go(host, state, "sport");
        else go(host, state, "team", i - 1);
        return true;
      }
      if (code === KEY.RIGHT) {
        if (i + 1 < size && col < GRID_COLUMNS - 1) go(host, state, "team", i + 1);
        return true;
      }
      if (code === KEY.UP) {
        if (i >= GRID_COLUMNS) go(host, state, "team", i - GRID_COLUMNS);
        else if (search) {
          if (zoneSize(host, state, "result")) go(host, state, "result", 0);
          else upToTop(host, state);
        } else go(host, state, zoneSize(host, state, "lbtn") ? "lbtn" : "league");
        return true;
      }
      if (code === KEY.DOWN) {
        const next = Math.min(size - 1, i + GRID_COLUMNS);
        if (Math.floor(next / GRID_COLUMNS) > Math.floor(i / GRID_COLUMNS))
          go(host, state, "team", next);
        return true;
      }
      return true;
    }
    default:
      return false;
  }
}

export function editorClick(host, el, state) {
  const ed = state.editor;
  const [zone, raw] = String(el.dataset.pos || "").split(":");
  if (!zone) return;
  ed.zone = zone;
  ed.index[zone] = Number(raw) || 0;
  if (zone === "head" && HEAD[ed.index.head] === "search") {
    host.render();
    focusSearch();
    return;
  }
  if (zone === "sport") ed.query = "";
  pressFocused(host, state);
}

// Typing in the search box: search as you type (Android waits 350 ms).
if (typeof document !== "undefined" && document.addEventListener) {
  document.addEventListener("input", (event) => {
    const input = event?.target;
    if (!input?.classList?.contains("mysports-search-input")) return;
    const state = editorState.state;
    const host = editorState.host;
    if (!state?.editor || !host || host.isLeaving()) return;
    const ed = state.editor;
    ed.query = input.value;
    clearTimeout(ed.searchTimer);
    ed.searchTimer = setTimeout(() => {
      if (state.editor === ed) runSearch(host, state);
    }, SEARCH_DELAY_MS);
  });
}

const editorState = { state: null, host: null };

export function openEditor(host, state, { quiet = false } = {}) {
  const settings = host.settings();
  const sports = sportsList(settings);
  const sport = sports[0] || "FOOTBALL";
  state.editor = {
    zone: "sport",
    index: { head: 0, follow: 0, sport: 0, league: 0, result: 0, lbtn: 0, team: 0 },
    sport,
    leagueId: leaguesOf(settings, sport)[0]?.id || null,
    query: "",
    teams: null,
    teamsFor: null,
    results: null,
    leagueResults: [],
    followLeft: 0
  };
  editorState.state = state;
  editorState.host = host;
  loadTeams(host, state);
  if (!quiet) host.render();
}

export function closeEditor(host, state) {
  if (searchHasKeys()) leaveSearch(host, state);
  state.editor = null;
  state.focus = "hero";
  void SportsMyFeed.load(SportsFollows.get());
  host.render();
}

/** Back while typing: just leave the search box. */
export function editorBack(host, state) {
  if (searchHasKeys()) {
    leaveSearch(host, state);
    state.editor.zone = "head";
    host.render();
    return true;
  }
  return false;
}

// ---- Arrange My Sports ------------------------------------------------------------------

function arrangeName(key, f) {
  if (key.indexOf("t:") === 0) return f.teams.find((t) => `t:${teamKey(t)}` === key)?.name || key;
  if (key.indexOf("l:") === 0) return leagueOf(key.slice(2))?.name || key.slice(2);
  return `\u201c${key.slice(2)}\u201d`;
}

// Focus: a row's ▲ (even) or ▼ (odd) button; past the rows: Done.
const ARRANGE_DIALOG = {
  render(host, state) {
    const f = SportsFollows.get();
    const keys = rowKeys(f);
    const done = keys.length * 2;
    state.index = clamp(state.index || 0, 0, done);
    const row = Math.floor(state.index / 2);
    const top = Math.max(0, (row - 6) * 72);
    const rows = keys.map(
      (k, i) => `
      <div class="mysports-arrange-row${row === i && state.index < done ? " is-on" : ""}">
        <span class="mysports-arrange-n">${i + 1}</span>
        <span class="mysports-arrange-name">${escapeHtml(arrangeName(k, f))}</span>
        <button type="button" class="sports-pill sports-action mysports-arrange-btn focusable${state.index === i * 2 ? " focused" : ""}" data-zone="dialog" data-pos="${i * 2}"><span class="sports-pill-label">▲</span></button>
        <button type="button" class="sports-pill sports-action mysports-arrange-btn focusable${state.index === i * 2 + 1 ? " focused" : ""}" data-zone="dialog" data-pos="${i * 2 + 1}"><span class="sports-pill-label">▼</span></button>
      </div>`
    );
    return `
      <div class="sports-dialog-title">Arrange My Sports</div>
      <div class="sports-dialog-sub">The order of the rows on My Sports. Live &amp; Upcoming always comes first.</div>
      <div class="sports-dialog-viewport">${
        keys.length
          ? `<div class="sports-dialog-list" style="-webkit-transform:translateY(${-top}px);transform:translateY(${-top}px)">${rows.join("")}</div>`
          : `<div class="mysports-dialog-text">Follow some teams or leagues first.</div>`
      }</div>
      <div class="mysports-dialog-foot"><button type="button" class="sports-pill sports-action focusable${state.index === done ? " focused" : ""}" data-zone="dialog" data-pos="${done}"><span class="sports-pill-label">Done</span></button></div>`;
  },
  onKey(host, code, state) {
    const keys = rowKeys(SportsFollows.get());
    const done = keys.length * 2;
    const i = state.index || 0;
    if (code === KEY.UP) state.index = i === done ? Math.max(0, done - 2) : Math.max(i % 2, i - 2);
    else if (code === KEY.DOWN) state.index = i + 2 >= done ? done : i + 2;
    else if (code === KEY.LEFT && i < done) state.index = i - (i % 2);
    else if (code === KEY.RIGHT && i < done) state.index = i - (i % 2) + 1;
    else if (code === KEY.ENTER) {
      ARRANGE_DIALOG.press(host, state);
      return true;
    } else return true;
    host.render();
    return true;
  },
  press(host, state) {
    const keys = rowKeys(SportsFollows.get());
    const done = keys.length * 2;
    const i = state.index || 0;
    if (i >= done) {
      host.closeDialog();
      return;
    }
    const row = Math.floor(i / 2);
    const by = i % 2 === 0 ? -1 : 1;
    if (row + by < 0 || row + by >= keys.length) return;
    SportsFollows.update((f) => moveRow(f, keys[row], by));
    // The highlight moves with the row.
    state.index = i + by * 2;
    host.render();
  },
  onClick(host, el, state) {
    state.index = Number(el.dataset.pos || 0);
    ARRANGE_DIALOG.press(host, state);
  },
  focus(host, state, root) {
    root?.classList?.add("mysports-dialog");
    const target = root?.querySelector(`[data-zone="dialog"][data-pos="${state.index || 0}"]`);
    if (target) host.mark(target);
  },
  onClose(host) {
    host.scheduleRender();
  }
};

export function openArrange(host) {
  host.openDialog(ARRANGE_DIALOG, {});
}
