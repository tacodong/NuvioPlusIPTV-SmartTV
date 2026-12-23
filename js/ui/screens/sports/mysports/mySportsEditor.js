// Modern Follow page (MuiFollowPage.kt / MuiLeagueList.kt).
import { escapeHtml, escapeAttribute } from "../../home/homeUtils.js";
import { clamp, teamLogo } from "../sportsParts.js";
import {
  SPORTS,
  isShown,
  leagueOf,
  orderedLeagues,
  regionOf,
  sportsOrder
} from "../../../../livetv/sports/sportsCatalog.js";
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
const TOP =
  "eng.1 esp.1 ita.1 ger.1 fra.1 uefa.champions uefa.europa uefa.europa.conf alg.1 caf.nations usa.1"
    .split(" ")
    .map((id) => `soccer/${id}`);
const COUNTRY_PRIORITY = "eng esp ita ger fra por ned usa alg bra arg sco tur bel mex ksa".split(
  " "
);
const COUNTRIES = {
  eng: ["England", ""],
  sco: ["Scotland", ""],
  esp: ["Spain", "🇪🇸"],
  ita: ["Italy", "🇮🇹"],
  ger: ["Germany", "🇩🇪"],
  fra: ["France", "🇫🇷"],
  ned: ["Netherlands", "🇳🇱"],
  por: ["Portugal", "🇵🇹"],
  bel: ["Belgium", "🇧🇪"],
  tur: ["Türkiye", "🇹🇷"],
  gre: ["Greece", "🇬🇷"],
  aut: ["Austria", "🇦🇹"],
  den: ["Denmark", "🇩🇰"],
  swe: ["Sweden", "🇸🇪"],
  nor: ["Norway", "🇳🇴"],
  rus: ["Russia", "🇷🇺"],
  ksa: ["Saudi Arabia", "🇸🇦"],
  bra: ["Brazil", "🇧🇷"],
  arg: ["Argentina", "🇦🇷"],
  col: ["Colombia", "🇨🇴"],
  chi: ["Chile", "🇨🇱"],
  per: ["Peru", "🇵🇪"],
  par: ["Paraguay", "🇵🇾"],
  uru: ["Uruguay", "🇺🇾"],
  ecu: ["Ecuador", "🇪🇨"],
  bol: ["Bolivia", "🇧🇴"],
  ven: ["Venezuela", "🇻🇪"],
  mex: ["Mexico", "🇲🇽"],
  gua: ["Guatemala", "🇬🇹"],
  hon: ["Honduras", "🇭🇳"],
  crc: ["Costa Rica", "🇨🇷"],
  slv: ["El Salvador", "🇸🇻"],
  usa: ["United States", "🇺🇸"],
  jpn: ["Japan", "🇯🇵"],
  chn: ["China", "🇨🇳"],
  ind: ["India", "🇮🇳"],
  aus: ["Australia", "🇦🇺"],
  can: ["Canada", "🇨🇦"],
  rsa: ["South Africa", "🇿🇦"],
  alg: ["Algeria", "🇩🇿"],
  mar: ["Morocco", "🇲🇦"],
  uefa: ["Europe", "🇪🇺"],
  conmebol: ["South America"],
  concacaf: ["North and Central America"],
  caf: ["Africa"],
  afc: ["Asia"]
};
const CUP =
  /\b(cup|copa|coupe|pokal|coppa|taca|taça|trophy|shield|supercopa|super cup|supercup|reina|charity)\b/i;
const FOL = "following";
const rank = (list, id) => {
  const n = list.indexOf(id);
  return n < 0 ? 9999 : n;
};
const mine = (f, id) =>
  f.pins.indexOf(id) >= 0 || f.leagues.indexOf(id) >= 0 || f.teams.some((t) => t.leagueId === id);
const every = (f, id) => f.pins.indexOf(id) >= 0 || f.leagues.indexOf(id) >= 0;
const country = (l) =>
  l.id.indexOf("soccer/") === 0
    ? l.id.slice(7).split(".")[0]
    : /(^|\/)(nfl|nba|wnba|mlb|nhl|mls|college|womens-college|mens-college|ncaa|xfl|usfl)/i.test(
          l.id
        )
      ? "usa"
      : "";
const place = (l) => COUNTRIES[country(l)] || [l.sport === "FOOTBALL" ? "International" : ""];
function flag(l) {
  const [name, symbol] = place(l);
  if (!name) return "";
  const code = country(l);
  return `<span class="sports-follow-flag flag-${escapeAttribute(code)}" title="${escapeAttribute(name)}">${code === "eng" || code === "sco" ? "" : symbol || "🌐"}</span>`;
}

function catalog(settings, f, list, sport) {
  const all = orderedLeagues(settings).filter(
    (l) => l.sport === sport && (list || (!l.guideOnly && l.kind !== "EVENT"))
  );
  const custom = settings.leagueOrder || [];
  return all
    .map((l, i) => ({ l, i }))
    .sort((a, b) => {
      const x = a.l,
        y = b.l;
      const enabled = (l) => mine(f, l.id) || isShown(l, settings);
      return (
        Number(Boolean(x.women)) - Number(Boolean(y.women)) ||
        rank(custom, x.id) - rank(custom, y.id) ||
        (list ? 0 : Number(enabled(y)) - Number(enabled(x))) ||
        rank(TOP, x.id) - rank(TOP, y.id) ||
        (sport === "FOOTBALL"
          ? rank(COUNTRY_PRIORITY, country(x)) - rank(COUNTRY_PRIORITY, country(y)) ||
            place(x)[0].localeCompare(place(y)[0]) ||
            Number(CUP.test(x.name)) - Number(CUP.test(y.name))
          : 0) ||
        a.i - b.i
      );
    })
    .map((x) => x.l);
}

function following(f) {
  const teams = f.teams.map((t) => ({
    label: t.name,
    logo: teamLogo(t, 47),
    press: () => SportsFollows.update((p) => removeTeam(p, teamKey(t)))
  }));
  const leagues = Array.from(new Set(f.pins.concat(f.leagues))).map((id) => ({
    label: leagueOf(id)?.name || id,
    logo: leagueOf(id) ? flag(leagueOf(id)) : "",
    press: () => SportsFollows.update((p) => setPins(p, [id], false))
  }));
  return teams.concat(
    leagues,
    f.words.map((w) => ({
      label: w,
      logo: "",
      press: () => SportsFollows.update((p) => removeWord(p, w))
    }))
  );
}

function model(host, ed) {
  const settings = host.settings(),
    f = SportsFollows.get(),
    list = ed.tab === "leagues";
  const all = orderedLeagues(settings).filter((l) => list || (!l.guideOnly && l.kind !== "EVENT"));
  const rail = (list ? [] : [FOL]).concat(
    sportsOrder(settings).filter((s) => all.some((l) => l.sport === s))
  );
  const sport = rail[ed.rail] || rail[0];
  const leagues = catalog(settings, f, list, sport);
  if (!leagues.some((l) => l.id === ed.league)) ed.league = leagues[0]?.id;
  const league = leagues.find((l) => l.id === ed.league);
  ed.leagueIndex = leagues.indexOf(league);
  const teams = sport === FOL ? following(f) : ed.loaded === ed.league ? ed.teams : [];
  return { settings, f, list, all, rail, sport, leagues, league, teams };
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
  return `<button type="button" class="focusable mui-focusable ${cls}${selected ? " is-selected" : ""}" data-zone="page:mySports" data-pos="${zone}:${index}">${content}</button>`;
}

function railHtml(ed, m) {
  return m.rail
    .map((s, i) => {
      const leagues = m.all.filter((l) => l.sport === s);
      const n =
        s === FOL
          ? m.f.teams.length + new Set(m.f.pins.concat(m.f.leagues)).size + m.f.words.length
          : leagues.filter((l) => mine(m.f, l.id)).length;
      const total = m.list
        ? `${leagues.filter((l) => mine(m.f, l.id) || isShown(l, m.settings)).length}/${leagues.length}`
        : n || "";
      return action(
        "rail",
        i,
        "sports-follow-rail-row",
        `<span>${s === FOL ? "★　Following" : escapeHtml(SPORTS[s]?.label || s)}</span><small>${total}</small>`,
        i === ed.rail
      );
    })
    .join("");
}

function rightHtml(ed, m) {
  if (m.list) {
    const start = Math.max(0, Math.min(ed.row - 3, m.leagues.length - 7));
    const count = m.leagues.filter((l) => mine(m.f, l.id) || isShown(l, m.settings)).length;
    return `<div class="sports-follow-toolbar"><div><b>${escapeHtml(SPORTS[m.sport]?.label || m.sport || "")}</b><small>${count} of ${m.leagues.length} on</small></div>${action("tools", 0, "mui-pill", "Turn All On")}${action("tools", 1, "mui-pill", "Turn All Off")}</div><div class="sports-follow-list">${m.leagues
      .slice(start, start + 7)
      .map((l, j) => {
        const isMine = mine(m.f, l.id),
          on = isMine || isShown(l, m.settings);
        return action(
          "row",
          start + j,
          "sports-follow-list-row",
          `${flag(l)}<span><b>${escapeHtml(l.name)}</b><small>${escapeHtml([l.women ? "Women" : "", place(l)[0], isMine ? "Following" : ""].filter(Boolean).join(" · "))}</small></span><i aria-label="${on ? "On" : "Off"}" class="sports-follow-switch${on ? " is-on" : ""}"></i>`
        );
      })
      .join("")}</div>`;
  }
  const start = Math.max(0, Math.floor(ed.row / 4) - 3) * 4;
  const grid = m.teams
    .slice(start, start + 20)
    .map((t, j) => {
      const selected = m.sport === FOL || followsTeam(m.f, t.leagueId, t.id);
      return action(
        "row",
        start + j,
        `sports-follow-team mui-card${selected ? " is-followed" : ""}`,
        `${t.logo && m.sport === FOL ? t.logo : m.sport === FOL ? "" : teamLogo(t, 47)}<span>${escapeHtml(t.label || t.name)}</span>${selected ? "<i>✓</i>" : ""}`
      );
    })
    .join("");
  const at = Math.max(
    0,
    m.leagues.findIndex((l) => l.id === ed.league)
  );
  const first = Math.max(0, at - 1);
  const isEvery = m.league && every(m.f, m.league.id);
  const top =
    m.sport === FOL
      ? `<div class="sports-follow-section">YOUR TEAMS AND LEAGUES</div>`
      : m.league
        ? `
    <div class="sports-follow-pills">${m.leagues
      .slice(first, first + 6)
      .map((l, i) =>
        action(
          "league",
          first + i,
          "mui-pill",
          `${flag(l)}${escapeHtml(l.name)}${mine(m.f, l.id) ? " ✓" : ""}`,
          l.id === m.league.id
        )
      )
      .join("")}</div>
    <div class="sports-follow-toolbar"><div><b>${flag(m.league)}${escapeHtml(m.league.name)}</b></div>${action("tools", 0, "mui-pill", isEvery ? "✓ Following Every Game" : "+ Follow Every Game", isEvery)}</div>`
        : "";
  return `${top}<div class="sports-follow-grid">${grid || `<small>${m.sport === FOL ? "Nothing yet. Pick some teams or leagues to follow." : ed.loaded !== ed.league ? "Getting the teams…" : "No teams to show."}</small>`}</div>`;
}

export function renderEditor(host, state) {
  const ed = state.editor,
    m = model(host, ed);
  return `<div class="sports-follow mui-screen"><div class="sports-follow-head"><div><b>${m.list ? "Edit League List" : "Pick Your Teams"}</b><small>${m.list ? "OK turns a league on or off. Hold OK to move it." : "Pick the teams and leagues you want to follow."}</small></div>${action("head", 0, "mui-pill", "☆ Pick Your Teams", !m.list)}${action("head", 1, "mui-pill", "✓ Edit League List", m.list)}${action("head", 2, "mui-round", "×")}</div><div class="sports-follow-content"><div class="sports-follow-rail">${railHtml(ed, m)}</div><div class="sports-follow-right">${rightHtml(ed, m)}</div></div></div>`;
}

export function editorFocus(host, state, root) {
  const ed = state.editor;
  if (!ed || !root) return;
  const index = ed.zone === "league" ? ed.leagueIndex : ed[ed.zone];
  const target =
    root.querySelector(`[data-pos="${ed.zone}:${index}"]`) ||
    root.querySelector(`[data-pos="rail:${ed.rail}"]`) ||
    root.querySelector('[data-pos="head:0"]');
  if (target) {
    host.mark(target);
    if (ed.zone === "rail") {
      const rail = target.parentNode;
      if (target.offsetTop < rail.scrollTop) rail.scrollTop = target.offsetTop;
      if (target.offsetTop + target.offsetHeight > rail.scrollTop + rail.clientHeight)
        rail.scrollTop = target.offsetTop + target.offsetHeight - rail.clientHeight + 5;
    }
  }
}

function redraw(host, state, rail = false, right = true) {
  const root = document.querySelector(".sports-follow");
  if (!root || host.isLeaving()) return;
  const ed = state.editor,
    m = model(host, ed);
  if (rail) root.querySelector(".sports-follow-rail").innerHTML = railHtml(ed, m);
  if (right) root.querySelector(".sports-follow-right").innerHTML = rightHtml(ed, m);
  editorFocus(host, state, root);
}

function load(host, state) {
  const ed = state.editor,
    m = model(host, ed);
  const league = m.league;
  if (m.list || !league || ed.loaded === league.id || ed.loading === league.id) return;
  ed.loading = league.id;
  void teamsOf(league)
    .catch(() => [])
    .then((teams) => {
      if (state.editor !== ed || ed.loading !== league.id) return;
      ed.loaded = league.id;
      ed.loading = null;
      ed.teams = teams;
      redraw(host, state);
    });
}

const MOVE_DIALOG = {
  className: "sports-modern-dialog",
  render(host, d) {
    return `<div class="sports-dialog-title">${escapeHtml(d.args.name)}</div><div class="sports-dialog-sub">Order in Sports</div><div class="sports-dialog-list">${["Move Up", "Move Down", "Close"].map((label, i) => `<button type="button" class="sports-dialog-row mui-focusable focusable" data-zone="dialog" data-pos="${i}">${label}</button>`).join("")}</div>`;
  },
  focus(host, d, root) {
    host.mark(root?.querySelector(`[data-pos="${d.index}"]`));
  },
  onKey(host, code, d) {
    if (code === KEY.UP || code === KEY.DOWN) {
      d.index = clamp(d.index + (code === KEY.UP ? -1 : 1), 0, 2);
      host.render();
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
    const ids = m.leagues.map((l) => l.id);
    const at = ids.indexOf(d.args.id),
      to = at + (d.index === 0 ? -1 : 1);
    if (
      at < 0 ||
      to < 0 ||
      to >= ids.length ||
      Boolean(m.leagues[at].women) !== Boolean(m.leagues[to].women)
    )
      return;
    ids.splice(at, 1);
    ids.splice(to, 0, d.args.id);
    host.repo.updateSettings({
      leagueOrder: (m.settings.leagueOrder || []).filter((id) => ids.indexOf(id) < 0).concat(ids)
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

export function editorKey(host, code, state, event) {
  const ed = state.editor,
    m = model(host, ed);
  if (code === KEY.ENTER) {
    if (event?.repeat || ed.hold) return true;
    if (ed.zone === "row" && m.list && m.leagues[ed.row]) {
      const l = m.leagues[ed.row];
      ed.hold = setTimeout(() => {
        ed.hold = null;
        if (host.isLeaving()) return;
        if (state.editor === ed && ed.zone === "row" && m.leagues[ed.row]?.id === l.id)
          host.openDialog(MOVE_DIALOG, { index: 0, name: l.name, id: l.id, state });
      }, 540);
    } else press(host, state);
    return true;
  }
  if ([KEY.LEFT, KEY.RIGHT, KEY.UP, KEY.DOWN].indexOf(code) < 0) return true;
  clearTimeout(ed.hold);
  ed.hold = null;
  const startZone = ed.zone,
    startRow = ed.row;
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
    else if (up && ed.rail === 0) ed.zone = "head";
    else if (!left && !right) {
      const next = clamp(ed.rail + (up ? -1 : 1), 0, m.rail.length - 1);
      if (next !== ed.rail) {
        ed.rail = next;
        ed.league = null;
        ed.row = ed.tools = 0;
        redrawRail = redrawRight = true;
        load(host, state);
      }
    }
  } else if (ed.zone === "league") {
    const at = m.leagues.findIndex((l) => l.id === ed.league);
    if (left && at <= 0) ed.zone = "rail";
    else if (up) ed.zone = "head";
    else if (!left && !right) ed.zone = "tools";
    else {
      ed.league = m.leagues[clamp(at + (right ? 1 : -1), 0, m.leagues.length - 1)]?.id;
      if (ed.league !== m.league?.id) {
        ed.row = 0;
        redrawRight = true;
        load(host, state);
      }
    }
  } else if (ed.zone === "tools") {
    if (left && ed.tools === 0) ed.zone = "rail";
    else if (left || right) ed.tools = clamp(ed.tools + (right ? 1 : -1), 0, m.list ? 1 : 0);
    else if (up) ed.zone = m.list ? "head" : "league";
    else if (count) ed.zone = "row";
  } else if (ed.zone === "row") {
    const columns = m.list ? 1 : 4;
    if (left && ed.row % columns === 0) ed.zone = "rail";
    else if (up && ed.row < columns) ed.zone = m.sport === FOL ? "head" : "tools";
    else if (!left && !right) {
      const next = ed.row + (up ? -columns : columns);
      if (next >= 0 && next < count) ed.row = next;
    } else if (columns !== 1 && !(right && ed.row % columns === columns - 1))
      ed.row = clamp(ed.row + (right ? 1 : -1), 0, count - 1);
    redrawRight =
      ed.row !== startRow && (m.list || Math.floor(ed.row / 4) !== Math.floor(startRow / 4));
  }
  if (ed.zone === "league") model(host, ed);
  if (
    redrawRail ||
    redrawRight ||
    startZone !== ed.zone ||
    ["head", "tools", "row"].indexOf(ed.zone) >= 0
  )
    redraw(host, state, redrawRail, redrawRight);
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
    ed.league = model(host, ed).leagues[index]?.id;
    ed.leagueIndex = index;
    ed.row = 0;
    load(host, state);
    redraw(host, state);
  } else {
    ed[zone] = index;
    if (zone === "rail") {
      ed.league = null;
      ed.row = 0;
      load(host, state);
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
  if (ed.tab === "teams" && !following(SportsFollows.get()).length) ed.rail = 1;
  state.editor = ed;
  if (!quiet) host.render();
  load(host, state);
}

export function closeEditor(host, state) {
  clearTimeout(state.editor?.hold);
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
