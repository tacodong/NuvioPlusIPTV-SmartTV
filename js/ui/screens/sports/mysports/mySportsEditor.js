import { countryFlagArtwork } from "../../../components/countryFlags.js";
import { pageIcon } from "./sportsPageIcons.js";
// Modern Follow page (MuiFollowPage.kt / MuiLeagueList.kt).
import { escapeHtml, escapeAttribute } from "../../home/homeUtils.js";
import { clamp, leagueMark, teamLogo } from "../sportsParts.js";
import {
  SPORTS,
  isShown,
  leagueOf,
  moveLeague,
  orderedLeagues,
  regionOf,
  sportsOrder
} from "../../../../livetv/sports/sportsCatalog.js";
import { leagueOrigin, teamLeaguesBySport } from "../../../../livetv/sports/sportsCurated.js";
import { SportsFollows } from "../../../../livetv/sports/sportsFollows.js";
import { SportsMyFeed, teamsOf } from "../../../../livetv/sports/sportsTeams.js";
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

const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const FOL = "following";
const mine = (f, id) =>
  f.pins.indexOf(id) >= 0 || f.leagues.indexOf(id) >= 0 || f.teams.some((t) => t.leagueId === id);
const every = (f, id) => f.pins.indexOf(id) >= 0 || f.leagues.indexOf(id) >= 0;
const isWomen = (l) => Boolean(l.women || l.womens);
function originFor(l) {
  return l.id === "football/cfl"
    ? { flag: "ca", label: "Canada" }
    : l.id === "football/ufl"
      ? { flag: "us", label: "United States" }
      : leagueOrigin(l);
}

function flag(l) {
  const origin = originFor(l);
  const { flag: code, label } = origin;
  if (!label) return '<span class="sports-follow-flag is-empty" aria-hidden="true"></span>';
  const drawn = code === "gb-eng" ? "eng" : code === "gb-sct" ? "sco" : "";
  const art = drawn ? "" : countryFlagArtwork(code);
  return `<span class="sports-follow-flag flag-${drawn}${!drawn && !art && code ? " is-code" : ""}" title="${escapeAttribute(label)}">${drawn ? "" : art ? `<svg width="42" height="42" viewBox="0 0 42 42" aria-hidden="true">${art}</svg>` : code ? escapeHtml(code.toUpperCase()) : pageIcon("globe")}</span>`;
}

const star = '<span class="sports-follow-star" aria-hidden="true">★</span>';

function crest(league, logos) {
  return leagueMark(
    { leagueId: league?.id, leagueLogo: logos.get(league?.id) },
    "sports-follow-crest"
  );
}

function following(f, logos, suggested) {
  return [
    [
      "TEAMS",
      f.teams.map((t) => ({
        label: t.name,
        logo: teamLogo(t, 60, "sports-follow-crest"),
        press: () => SportsFollows.update((p) => removeTeam(p, teamKey(t)))
      }))
    ],
    [
      "LEAGUES",
      Array.from(new Set(f.pins.concat(f.leagues))).map((id) => ({
        label: leagueOf(id)?.name || id,
        logo: crest(leagueOf(id), logos),
        press: () => SportsFollows.update((p) => setPins(p, [id], false))
      }))
    ],
    [
      "NAMES",
      f.words.map((w) => ({ label: w, press: () => SportsFollows.update((p) => removeWord(p, w)) }))
    ],
    [
      "SUGGESTED FROM YOUR LEAGUES",
      suggested
        .filter((t) => !followsTeam(f, t.leagueId, t.id))
        .map((t) => ({
          label: t.name,
          logo: teamLogo(t, 60, "sports-follow-crest"),
          suggested: true,
          press: () => SportsFollows.update((p) => toggleTeam(p, t))
        }))
    ]
  ].filter(([, cards]) => cards.length);
}

function model(host, ed) {
  const settings = host.settings(),
    f = SportsFollows.get(),
    list = ed.tab === "leagues";
  const ordered = list ? orderedLeagues(settings) : [];
  const groups = list
    ? sportsOrder(settings).map((sport) => {
        const leagues = ordered.filter((l) => l.sport === sport);
        return [sport, leagues.filter((l) => !isWomen(l)).concat(leagues.filter(isWomen))];
      })
    : teamLeaguesBySport(settings, f);
  const all = [].concat(...groups.map(([, leagues]) => leagues));
  const rail = (list ? [] : [FOL]).concat(groups.map(([sport]) => sport));
  const sport = rail[ed.rail] || rail[0];
  const leagues = groups.find(([key]) => key === sport)?.[1] || [];
  if (!leagues.some((l) => l.id === ed.league)) ed.league = leagues[0]?.id;
  const league = leagues.find((l) => l.id === ed.league);
  const selectedIndex = leagues.indexOf(league);
  if (!leagues[ed.leagueIndex] || ed.zone !== "league") ed.leagueIndex = selectedIndex;
  const logos = new Map();
  host.events().forEach((ev) => {
    if (ev.leagueLogo && !logos.has(ev.leagueId)) logos.set(ev.leagueId, ev.leagueLogo);
  });
  const sections = sport === FOL ? following(f, logos, ed.suggested || []) : [];
  const teams =
    sport === FOL
      ? [].concat(...sections.map(([, cards]) => cards))
      : ed.loaded === ed.league
        ? ed.teams
        : [];
  const result = {
    settings,
    f,
    list,
    all,
    rail,
    sport,
    leagues,
    league,
    selectedIndex,
    teams,
    sections,
    logos
  };
  ed.model = result;
  return result;
}

function visibleSettings(host, leagues, on, f) {
  const settings = host.settings(),
    region = regionOf(settings);
  const hidden = new Set(settings.hiddenLeagues || []);
  leagues.forEach((l) => {
    if (mine(f, l.id)) return;
    const regional = l.regions.indexOf(region) >= 0;
    hidden.delete(l.id);
    hidden.delete(`+${l.id}`);
    if (regional !== on) hidden.add(regional ? l.id : `+${l.id}`);
  });
  host.repo.updateSettings({ hiddenLeagues: Array.from(hidden) });
}

function action(zone, index, cls, content, selected) {
  return `<button type="button" tabindex="-1" class="focusable mui-focusable ${cls}${selected ? " is-selected" : ""}" data-zone="page:mySports" data-pos="${zone}:${index}">${content}</button>`;
}

function railHtml(ed, m) {
  return m.rail
    .map((s, i) => {
      const leagues = m.all.filter((l) => l.sport === s);
      const n =
        s === FOL
          ? m.f.teams.length + new Set(m.f.pins.concat(m.f.leagues)).size + m.f.words.length
          : m.f.teams.filter((t) => leagueOf(t.leagueId)?.sport === s).length +
            new Set(m.f.pins.concat(m.f.leagues).filter((id) => leagueOf(id)?.sport === s)).size;
      const total = m.list
        ? `${leagues.filter((l) => mine(m.f, l.id) || isShown(l, m.settings)).length}/${leagues.length}`
        : n || "";
      return action(
        "rail",
        i,
        "sports-follow-rail-row",
        `<i>${s === FOL ? star : `<span class="sports-follow-sport-icon">${SPORTS[s]?.icon || ""}</span>`}</i><span class="mui-ellipsis${i === ed.rail ? " mui-strong" : ""}">${s === FOL ? "Following" : escapeHtml(SPORTS[s]?.label || s)}</span><small>${total}</small>`,
        i === ed.rail
      );
    })
    .join("");
}

function teamCard(t, i, m) {
  const picked = m.sport === FOL ? !t.suggested : followsTeam(m.f, t.leagueId, t.id);
  return action(
    "row",
    i,
    `sports-follow-team${picked ? " is-followed" : ""}`,
    `${m.sport === FOL ? t.logo || "" : teamLogo(t, 60, "sports-follow-crest")}<span class="sports-follow-team-label">${escapeHtml(t.label || t.name)}</span><i>${picked ? star : pageIcon("add")}</i>`
  );
}

function rightHtml(ed, m) {
  if (m.list) {
    const start = Math.max(0, Math.min(ed.row - 3, m.leagues.length - 13));
    const count = m.leagues.filter((l) => mine(m.f, l.id) || isShown(l, m.settings)).length;
    return `<div class="sports-follow-toolbar"><div><div class="mui-strong">${escapeHtml(SPORTS[m.sport]?.label || m.sport || "")}</div><small>${count} of ${m.leagues.length} on</small></div>${action("tools", 0, "mui-pill", "Turn all on")}${action("tools", 1, "mui-pill", "Turn all off")}</div><div class="sports-follow-list">${m.leagues
      .slice(start, start + 13)
      .map((l, j) => {
        const isMine = mine(m.f, l.id),
          on = isMine || isShown(l, m.settings);
        return action(
          "row",
          start + j,
          `sports-follow-list-row${on ? " is-on" : ""}`,
          `<i class="sports-follow-league-disc">${crest(l, m.logos)}</i><span class="sports-follow-list-label">${escapeHtml(l.name)}${isMine ? "<small>Following</small>" : ""}</span><i aria-label="${on ? "On" : "Off"}" class="sports-follow-switch${on ? " is-on" : ""}"></i>`
        );
      })
      .join("")}</div>`;
  }
  const start = Math.max(0, Math.floor(ed.row / 4) - 3) * 4;
  if (m.sport === FOL) {
    let offset = 0;
    const parts = m.sections
      .map(([label, cards], i) => {
        const first = offset;
        offset += cards.length;
        const begin = Math.max(0, Math.floor((start - first) / 4)) * 4;
        const end = Math.min(cards.length, start + 32 - first);
        if (begin >= end) return "";
        const hint =
          i === 0 && label !== "SUGGESTED FROM YOUR LEAGUES"
            ? "<small>OK stops following</small>"
            : "";
        return `<div class="sports-follow-section">${label}${label === "SUGGESTED FROM YOUR LEAGUES" ? "" : ` · ${cards.length}`}${hint}</div><div class="sports-follow-grid">${cards
          .slice(begin, end)
          .map((t, j) => teamCard(t, first + begin + j, m))
          .join("")}</div>`;
      })
      .join("");
    return `<div class="sports-follow-list">${parts || `<small>You don't follow anything yet. Pick a sport on the left, then a league and its teams.</small>`}</div>`;
  }
  const first = Math.max(0, Math.min(ed.leagueIndex - 2, m.leagues.length - 8));
  const isEvery = m.league && every(m.f, m.league.id);
  const top = m.league
    ? `<div class="sports-follow-pills">${m.leagues
        .slice(first, first + 8)
        .map((l, i) => {
          const picked = l.id === ed.league;
          return action(
            "league",
            first + i,
            `mui-pill has-label${picked ? " mui-strong" : ""}`,
            `${flag(l)}${escapeHtml(l.name)}`,
            picked
          );
        })
        .join(
          ""
        )}</div><div class="sports-follow-toolbar"><div class="mui-strong">${escapeHtml(m.league.name)}</div>${action("tools", 0, "mui-pill", isEvery ? "Following every game" : "Follow every game", isEvery)}</div>`
    : "";
  const grid = m.teams
    .slice(start, start + 32)
    .map((t, i) => teamCard(t, start + i, m))
    .join("");
  return `${top}<div class="sports-follow-list"><div class="sports-follow-grid">${grid || `<small>${ed.loaded !== ed.league ? "Loading teams…" : "No teams to pick here. Follow every game instead."}</small>`}</div></div>`;
}

export function renderEditor(host, state) {
  const ed = state.editor,
    m = model(host, ed);
  return `<div class="sports-follow"><div class="sports-follow-head"><div><div class="sports-follow-title mui-strong">${m.list ? "Edit League List" : "Pick Your Teams"}</div><small>${m.list ? "Leagues that are on show up in Sports. Hold OK to move one." : "Followed teams and leagues fill My Sports and the Calendar."}</small></div>${action("head", 0, `mui-pill has-label${m.list ? "" : " mui-strong"}`, `${pageIcon("star")}<span>Pick Your Teams</span>`, !m.list)}${action("head", 1, `mui-pill has-label${m.list ? " mui-strong" : ""}`, `${pageIcon("check")}<span>Edit League List</span>`, m.list)}${action("head", 2, "mui-round", pageIcon("close"))}</div><div class="sports-follow-content"><div class="sports-follow-rail">${railHtml(ed, m)}</div><div class="sports-follow-right">${rightHtml(ed, m)}</div></div></div>`;
}

function inView(target, viewport) {
  if (!viewport) return;
  if (target.offsetTop - 5 < viewport.scrollTop) viewport.scrollTop = target.offsetTop - 5;
  if (target.offsetTop + target.offsetHeight + 5 > viewport.scrollTop + viewport.clientHeight)
    viewport.scrollTop = target.offsetTop + target.offsetHeight + 5 - viewport.clientHeight;
  if (target.offsetLeft - 5 < viewport.scrollLeft) viewport.scrollLeft = target.offsetLeft - 5;
  if (target.offsetLeft + target.offsetWidth + 5 > viewport.scrollLeft + viewport.clientWidth)
    viewport.scrollLeft = target.offsetLeft + target.offsetWidth + 5 - viewport.clientWidth;
}

export function editorFocus(host, state, root) {
  const ed = state.editor;
  const editor =
    root?.querySelector(".sports-follow") ||
    (root?.classList.contains("sports-follow") ? root : null);
  if (!ed || !editor) return;
  ed.root = editor;
  const target =
    editor.querySelector(
      `[data-pos="${ed.zone}:${ed[ed.zone === "league" ? "leagueIndex" : ed.zone]}"]`
    ) ||
    editor.querySelector(`[data-pos="rail:${ed.rail}"]`) ||
    editor.querySelector('[data-pos="head:0"]');
  if (!target) return;
  host.mark(target);
  inView(target, target.closest(".sports-follow-rail, .sports-follow-list, .sports-follow-pills"));
}

function redraw(host, state, rail = false, right = true) {
  const ed = state.editor;
  const root = ed?.root;
  if (!root?.isConnected || host.isLeaving()) return;
  const m = model(host, ed);
  if (rail) root.querySelector(".sports-follow-rail").innerHTML = railHtml(ed, m);
  if (right) root.querySelector(".sports-follow-right").innerHTML = rightHtml(ed, m);
  editorFocus(host, state, root);
}

function load(host, state) {
  const ed = state.editor;
  clearTimeout(ed.loadTimer);
  const m = ed.model || model(host, ed);
  const league = m.league;
  if (m.list) return;
  if (m.sport === FOL) {
    if (ed.suggested) return;
    const ids = Array.from(new Set(m.f.teams.map((t) => t.leagueId).concat(m.f.pins, m.f.leagues)))
      .map(leagueOf)
      .filter((l) => l?.kind === "TEAMS")
      .slice(0, 3);
    if (!ids.length) return;
    ed.loadTimer = setTimeout(async () => {
      const out = [];
      for (const id of ids) {
        const teams = await teamsOf(id).catch(() => []);
        teams
          .filter((t) => !followsTeam(SportsFollows.get(), t.leagueId, t.id))
          .slice(0, 4)
          .forEach((t) => {
            if (!out.some((o) => o.id === t.id)) out.push(t);
          });
        if (out.length >= 8) break;
      }
      ed.suggested = out.slice(0, 8);
      if (state.editor === ed && ed.model.sport === FOL) redraw(host, state);
    }, 400);
    return;
  }
  if (!league || ed.loaded === league.id) return;
  ed.loadTimer = setTimeout(() => {
    void teamsOf(league)
      .catch(() => [])
      .then((teams) => {
        if (state.editor !== ed || ed.league !== league.id || ed.tab !== "teams") return;
        ed.loaded = league.id;
        ed.teams = teams;
        redraw(host, state);
      });
  }, 300);
}

const MOVE_DIALOG = {
  className: "mui-drawer sports-parity-drawer",
  render(host, d) {
    return `<div class="sports-parity-title mui-strong">${escapeHtml(d.args.name)}</div><div class="sports-parity-sub">Order in Sports</div><div>${["Move up", "Move down", "Done"].map((label, i) => `<button type="button" class="sports-parity-row mui-focusable focusable" data-zone="dialog" data-pos="${i}">${label}</button>`).join("")}</div>`;
  },
  focus(host, d, root) {
    d.root = root;
    host.mark(root?.querySelector(`[data-pos="${d.index}"]`));
  },
  onKey(host, code, d) {
    if (code === KEY.UP || code === KEY.DOWN) {
      d.index = clamp(d.index + (code === KEY.UP ? -1 : 1), 0, 2);
      this.focus(host, d, d.root);
    }
    if (code === KEY.ENTER) this.press(host, d);
    return true;
  },
  onClick(host, el, d) {
    d.index = Number(el.dataset.pos);
    this.press(host, d);
  },
  press(host, d) {
    if (d.index === 2) {
      host.closeDialog();
      return;
    }
    const m = model(host, d.args.state.editor);
    const at = m.leagues.findIndex((l) => l.id === d.args.id);
    const by = d.index === 0 ? -1 : 1;
    const to = at + by;
    if (at < 0 || !m.leagues[to] || isWomen(m.leagues[at]) !== isWomen(m.leagues[to])) return;
    host.repo.updateSettings({
      leagueOrder: moveLeague(m.leagues[at], by, m.leagues, m.settings).leagueOrder
    });
    d.args.state.editor.row = to;
    host.render();
  }
};

function press(host, state) {
  const ed = state.editor,
    m = model(host, ed);
  if (ed.zone === "head") {
    if (ed.head === 2) {
      closeEditor(host, state);
      return;
    }
    const tab = ed.head === 1 ? "leagues" : "teams";
    if (ed.tab !== tab) {
      ed.tab = tab;
      ed.rail = ed.row = ed.tools = 0;
      ed.league = null;
      host.render();
      load(host, state);
    }
    return;
  }
  if (ed.zone === "league") {
    const id = m.leagues[ed.leagueIndex]?.id;
    if (id && id !== ed.league) {
      ed.league = id;
      ed.row = 0;
      redraw(host, state);
      load(host, state);
    }
    return;
  }
  if (ed.zone === "rail") return;
  if (ed.zone === "tools") {
    if (m.list) visibleSettings(host, m.leagues, ed.tools === 0, m.f);
    else if (m.league)
      SportsFollows.update((f) =>
        every(f, m.league.id) ? setPins(f, [m.league.id], false) : togglePin(f, m.league.id)
      );
  } else if (ed.zone === "row") {
    if (m.list) {
      const l = m.leagues[ed.row];
      if (l) visibleSettings(host, [l], !isShown(l, m.settings), m.f);
    } else if (m.sport === FOL) m.teams[ed.row]?.press();
    else if (m.teams[ed.row]) SportsFollows.update((f) => toggleTeam(f, m.teams[ed.row]));
  }
  ed.row = clamp(
    ed.row,
    0,
    Math.max(0, (m.list ? m.leagues.length : model(host, ed).teams.length) - 1)
  );
  redraw(host, state, true);
}

export function followingGridRows(sectionLengths) {
  let offset = 0;
  const rows = [];
  sectionLengths.forEach((size) => {
    for (let i = 0; i < size; i += 4) rows.push([offset + i, Math.min(4, size - i)]);
    offset += size;
  });
  return rows;
}

export function editorKey(host, code, state, event) {
  const ed = state.editor,
    m = ed.model || model(host, ed);
  if (code === KEY.ENTER) {
    if (event?.repeat || ed.hold) return true;
    if (ed.zone === "row" && m.list && m.leagues[ed.row]) {
      const l = m.leagues[ed.row];
      ed.hold = setTimeout(() => {
        ed.hold = null;
        if (host.isLeaving()) return;
        if (state.editor === ed && ed.zone === "row" && m.leagues[ed.row]?.id === l.id)
          host.openDialog(MOVE_DIALOG, { index: 0, name: l.name, id: l.id, state });
      }, 500);
    } else press(host, state);
    return true;
  }
  if ([KEY.LEFT, KEY.RIGHT, KEY.UP, KEY.DOWN].indexOf(code) < 0) return true;
  clearTimeout(ed.hold);
  ed.hold = null;
  const right = code === KEY.RIGHT,
    left = code === KEY.LEFT,
    up = code === KEY.UP;
  let redrawRail = false,
    redrawRight = false;
  const nextArea = m.list ? "tools" : m.sport === FOL ? "row" : "league";
  const count = m.list ? m.leagues.length : m.teams.length;
  if (ed.zone === "head") {
    if (left || right) ed.head = clamp(ed.head + (right ? 1 : -1), 0, 2);
    else if (!up) ed.zone = "rail";
  } else if (ed.zone === "rail") {
    if (right && (m.league || count)) ed.zone = nextArea;
    else if (up && ed.rail === 0) {
      ed.zone = "head";
      ed.head = m.list ? 1 : 0;
    } else if (!left && !right) {
      const next = clamp(ed.rail + (up ? -1 : 1), 0, m.rail.length - 1);
      if (next !== ed.rail) {
        ed.rail = next;
        ed.league = null;
        ed.row = ed.tools = 0;
        redrawRail = redrawRight = true;
      }
    }
  } else if (ed.zone === "league") {
    const at = ed.leagueIndex;
    if (left && at <= 0) ed.zone = "rail";
    else if (up) ed.zone = "head";
    else if (!left && !right) ed.zone = "tools";
    else ed.leagueIndex = clamp(at + (right ? 1 : -1), 0, m.leagues.length - 1);
  } else if (ed.zone === "tools") {
    if (left && ed.tools === 0) ed.zone = "rail";
    else if (left || right) ed.tools = clamp(ed.tools + (right ? 1 : -1), 0, m.list ? 1 : 0);
    else if (up) ed.zone = m.list ? "head" : "league";
    else if (count) ed.zone = "row";
  } else if (ed.zone === "row") {
    const rows =
      m.sport === FOL ? followingGridRows(m.sections.map(([, cards]) => cards.length)) : null;
    const columns = m.list ? 1 : 4;
    const at = rows
      ? rows.findIndex(([first, length]) => ed.row >= first && ed.row < first + length)
      : -1;
    const col = at >= 0 ? ed.row - rows[at][0] : ed.row % columns;
    if (left && col === 0) ed.zone = "rail";
    else if (up && (at >= 0 ? at === 0 : ed.row < columns))
      ed.zone = m.sport === FOL ? "head" : "tools";
    else if (!left && !right) {
      if (at >= 0) {
        const other = rows[at + (up ? -1 : 1)];
        if (other) ed.row = other[0] + Math.min(col, other[1] - 1);
      } else {
        const next = ed.row + (up ? -columns : columns);
        if (next >= 0 && next < count) ed.row = next;
      }
    } else if (columns !== 1 && (!right || col < (at >= 0 ? rows[at][1] : columns) - 1))
      ed.row = clamp(ed.row + (right ? 1 : -1), 0, count - 1);
  }
  if (ed.zone === "row" || ed.zone === "league") {
    const index = ed.zone === "row" ? ed.row : ed.leagueIndex;
    redrawRight = redrawRight || !ed.root?.querySelector(`[data-pos="${ed.zone}:${index}"]`);
  }
  if (redrawRail || redrawRight) redraw(host, state, redrawRail, redrawRight);
  else editorFocus(host, state, ed.root);
  if (redrawRail) load(host, state);
  return true;
}

export function editorKeyUp(host, code, state) {
  const ed = state.editor;
  if (!ed || code !== KEY.ENTER || !ed.hold) return false;
  clearTimeout(ed.hold);
  ed.hold = null;
  press(host, state);
  return true;
}

export function editorClick(host, el, state) {
  const ed = state.editor;
  const [zone, raw] = String(el.dataset.pos || "").split(":");
  if (["head", "rail", "league", "tools", "row"].indexOf(zone) < 0) return;
  const index = Number(raw) || 0;
  ed.zone = zone;
  if (zone === "league") {
    ed.leagueIndex = index;
    press(host, state);
  } else {
    ed[zone] = index;
    if (zone === "rail") {
      ed.league = null;
      ed.row = 0;
      redraw(host, state, true);
      load(host, state);
      return;
    }
    press(host, state);
  }
}

export function openEditor(host, state, { quiet = false, tab } = {}) {
  const ed = {
    tab: tab === "leagues" ? "leagues" : "teams",
    zone: "rail",
    head: 0,
    rail: 0,
    row: 0,
    tools: 0,
    teams: []
  };
  if (ed.tab === "leagues") {
    ed.zone = "head";
    ed.head = 1;
  }
  state.editor = ed;
  if (!quiet) host.render();
  load(host, state);
}

export function closeEditor(host, state) {
  clearTimeout(state.editor?.hold);
  clearTimeout(state.editor?.loadTimer);
  state.editor = null;
  state.focus = "hero";
  void SportsMyFeed.load(SportsFollows.get());
  host.render();
}
export function editorBack() {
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
        <button type="button" class="sports-pill sports-action mysports-arrange-btn focusable${state.index === i * 2 ? " focused" : ""}" data-zone="dialog" data-pos="${i * 2}"><span class="sports-pill-label">${pageIcon("up")}</span></button>
        <button type="button" class="sports-pill sports-action mysports-arrange-btn focusable${state.index === i * 2 + 1 ? " focused" : ""}" data-zone="dialog" data-pos="${i * 2 + 1}"><span class="sports-pill-label">${pageIcon("down")}</span></button>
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
