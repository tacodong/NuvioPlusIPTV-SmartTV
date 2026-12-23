import { SportsFollows } from "../../../../livetv/sports/sportsFollows.js";
import { teamKey } from "../../../../livetv/sports/sportsFollowsModel.js";
import { pageIcon } from "../mysports/sportsPageIcons.js";
import { escapeAttribute, escapeHtml } from "../../home/homeUtils.js";
import { leagueOf, shownLeagues } from "../../../../livetv/sports/sportsCatalog.js";
import {
  liveTable,
  loadStandings,
  playoffLines,
  rowForTeam,
  shortGroup,
  hasStandingsFeed,
  standingsView,
  tableSnapshot,
  tableWindows
} from "../../../../livetv/sports/sportsStandings.js";
import { registerSports } from "../sportsExtensions.js";
import { fullDate, leagueMark, teamLogo } from "../sportsParts.js";
import "./sportsLeagueNetworks.js";

const zone = "page:tables";
const trophy =
  "M19 3h-1V2H6v1H5a3 3 0 0 0-3 3v1a4 4 0 0 0 4 4h1a6 6 0 0 0 4 3v4H7v2h10v-2h-4v-4a6 6 0 0 0 4-3h1a4 4 0 0 0 4-4V6a3 3 0 0 0-3-3zM6 9a2 2 0 0 1-2-2V6a1 1 0 0 1 1-1h1v4zm6 3a4 4 0 0 1-4-4V4h8v4a4 4 0 0 1-4 4zm8-5a2 2 0 0 1-2 2V5h1a1 1 0 0 1 1 1v1z";
const requests = new WeakMap();
const loading = new WeakMap();
let readFollows = null;

// The coordinator connects My Sports when its parallel branch is merged.
export function setTablesFollowsReader(reader) {
  readFollows = reader;
}
const european = ["soccer/uefa.champions", "soccer/uefa.europa", "soccer/uefa.europa.conf"];

function requestTable(host, league, retry = false) {
  if (!league || host.settings().hideScores) return {};
  const snapshot = tableSnapshot(league);
  let asked = loading.get(host);
  if (!asked) {
    asked = new Set();
    loading.set(host, asked);
  }
  if (!asked.has(league.id) && (!snapshot.until || (retry && snapshot.failed))) {
    asked.add(league.id);
    loadStandings(league, { retry }).then(() => {
      asked.delete(league.id);
      if (!host.isLeaving()) host.scheduleRender();
    });
  }
  return snapshot;
}

function followed(settings) {
  return (
    readFollows?.() ||
    settings.follows || {
      teams: settings.followedTeams || [],
      leagues: settings.followedLeagues || []
    }
  );
}

function pickerLeagues(host, game) {
  const settings = host.settings();
  const { teams = [], leagues = [], pins = [], order = [] } = followed(settings);
  const ids = new Set();
  const addTeam = (team) => {
    if (!team) return;
    ids.add(team.leagueId);
    if (
      team.leagueId?.indexOf("soccer/uefa.") === 0 ||
      /^soccer\/(eng|esp|ger|ita|fra|por|ned|sco|bel|tur)\./.test(team.leagueId || "")
    )
      european.forEach((id) => ids.add(id));
  };
  const leagueId = (l) => (typeof l === "string" ? l : l.leagueId || l.id);
  order.forEach((key) => {
    if (key.indexOf("t:") === 0) addTeam(teams.find((t) => teamKey(t) === key.slice(2)));
    else if (key.indexOf("l:") === 0) ids.add(key.slice(2));
  });
  teams.forEach(addTeam);
  leagues.forEach((l) => ids.add(leagueId(l)));
  pins.concat(settings.topBarLeagues || []).forEach((l) => ids.add(leagueId(l)));
  const eligible = (l) => l && hasStandingsFeed(l);
  const preferred = Array.from(ids, leagueOf).filter(eligible);
  const choices = preferred.length
    ? preferred
    : shownLeagues(settings).filter(eligible).slice(0, 30);
  const requested = leagueOf(game?.leagueId);
  return eligible(requested) && !choices.some((l) => l.id === requested.id)
    ? [requested].concat(choices)
    : choices;
}

function marksFor(table, host, game) {
  const rows = [].concat(...table.groups.map((g) => g.rows));
  const marked = new Set();
  const friends = new Set();
  (followed(host.settings()).teams || []).forEach((t) => {
    if (t.leagueId === table.leagueId && t.teamId != null) friends.add(String(t.teamId));
  });
  if (game?.leagueId === table.leagueId)
    [game.home?.team, game.away?.team].forEach((t) => {
      const row = rowForTeam(rows, t);
      if (row) marked.add(row.id);
    });
  return { marked, friends };
}

function defaultGroup(table, marks) {
  return table.groups.find((group) => group.rows.some((r) => marks.has(r.id)));
}

function knownForm(rows, events) {
  const byId = new Map(rows.map((r) => [r.id, []]));
  events
    .filter((ev) => ev.state === "POST" && ev.home && ev.away)
    .sort((a, b) => a.startMs - b.startMs)
    .forEach((ev) => {
      [ev.home, ev.away].forEach((side, i) => {
        const games = byId.get(String(side.team?.id));
        const us = Number(side.score);
        const them = Number((i === 0 ? ev.away : ev.home).score);
        if (
          games &&
          side.score != null &&
          side.score !== "" &&
          (i === 0 ? ev.away : ev.home).score != null &&
          isFinite(us) &&
          isFinite(them)
        )
          games.push(us > them ? "W" : us < them ? "L" : "D");
      });
    });
  return new Map(Array.from(byId, ([id, games]) => [id, games.slice(-5)]));
}

function headings(columns, form, live) {
  return `<div class="sports-tables-head sports-tables-line"><span class="sports-tables-name"></span>
    ${columns.map(([, label]) => `<span class="sports-tables-stat">${escapeHtml(label)}</span>`).join("")}
    ${live ? '<span class="sports-tables-form">LIVE</span>' : form ? '<span class="sports-tables-form">LAST 5</span>' : ""}</div>`;
}

function standingLine(row, columns, { marked, friends, form, live, i }) {
  const active = marked.has(row.id);
  const friend = friends.has(row.id);
  const name = row.name || row.shortName;
  const focus = i == null ? "" : ` tabindex="-1" data-zone="${zone}" data-pos="${i}"`;
  const stripe = row.zone?.color
    ? `<i class="sports-tables-stripe" style="background:${escapeAttribute(row.zone.color)}"></i>`
    : "";
  return `<div class="sports-tables-line sports-tables-row${active || friend ? " is-marked" : ""}${i == null ? "" : " mui-focusable focusable"}"${focus}>${stripe}
    <span class="sports-tables-pos">${row.pos}${row.change ? `<small class="${row.change > 0 ? "is-up" : "is-down"}">${pageIcon(row.change > 0 ? "up" : "down")}${Math.abs(row.change)}</small>` : ""}</span>
    ${teamLogo(row, 40, "sports-tables-logo")}
    <span class="sports-tables-name">${escapeHtml(name)}${friend ? ` <span class="sports-tables-star">${pageIcon("star")}</span>` : ""}${row.clincher ? ` <small class="${row.clincher.toLowerCase() === "e" ? "is-down" : "is-up"}">${escapeHtml(row.clincher)}</small>` : ""}</span>
    ${columns.map(([key]) => `<span class="sports-tables-stat">${escapeHtml(row.values[key] ?? "")}</span>`).join("")}
    ${live ? `<span class="sports-tables-form sports-tables-live">${escapeHtml([row.liveScore, row.liveClock].filter(Boolean).join(" · "))}</span>` : form ? `<span class="sports-tables-form">${(form.get(row.id) || []).map((r) => `<i class="result-${r}" title="${r}"></i>`).join("")}</span>` : ""}</div>`;
}

function legend(table) {
  const entries = new Map();
  table.groups.forEach((g) =>
    g.rows.forEach((r) => {
      if (r.zone)
        entries.set(
          r.zone.label,
          `<span class="sports-tables-dot" style="background:${r.zone.color}"></span>`
        );
      if (r.clincher && r.clincherText)
        entries.set(
          r.clincherText,
          `<b class="${r.clincher.toLowerCase() === "e" ? "is-down" : "is-up"}">${escapeHtml(r.clincher)}</b>`
        );
    })
  );
  return entries.size
    ? `<aside class="sports-tables-key">${Array.from(entries, ([label, swatch]) => `<div>${swatch}${escapeHtml(label)}</div>`).join("")}</aside>`
    : "";
}

function choose(host, state, type, index) {
  const strip = state.root?.querySelector(`[data-table-strip="${type}"]`);
  if (!strip) return false;
  if (type === "rows") {
    if (!state.rows.length) return false;
    index = Math.max(0, Math.min(state.rows.length - 1, index ?? 0));
    if (!strip.querySelector(`[data-pos="${index}"]`)) {
      strip.innerHTML = tableWindow(state, index);
      strip.scrollTop = index < (state.index ?? 0) ? strip.scrollHeight : 0;
    }
  }
  const items = strip.querySelectorAll(".focusable");
  if (!items.length) return false;
  const selected = Array.prototype.indexOf.call(items, strip.querySelector(".is-picked"));
  if (index == null) index = Math.max(0, selected);
  state.type = type;
  state.index = type === "rows" ? index : Math.max(0, Math.min(items.length - 1, index));
  const el =
    type === "rows" ? strip.querySelector(`[data-pos="${state.index}"]`) : items[state.index];
  host.mark(el);
  if (el.offsetTop < strip.scrollTop) strip.scrollTop = el.offsetTop - 5;
  if (el.offsetTop + el.offsetHeight > strip.scrollTop + strip.clientHeight)
    strip.scrollTop = el.offsetTop + el.offsetHeight - strip.clientHeight + 5;
  if (el.offsetLeft < strip.scrollLeft) strip.scrollLeft = el.offsetLeft - 5;
  if (el.offsetLeft + el.offsetWidth > strip.scrollLeft + strip.clientWidth)
    strip.scrollLeft = el.offsetLeft + el.offsetWidth - strip.clientWidth + 5;
  return true;
}

function selectLeague(state, id) {
  state.leagueId = id;
  state.view = "groups";
  state.conference = null;
}

export function standingsWindow(size, index) {
  const start = Math.max(0, Math.min(size - 20, index - 6));
  return [start, Math.min(size, start + 20)];
}

function tableWindow(state, index) {
  const [start, end] = standingsWindow(state.rows.length, index ?? 0);
  const { columns, marked, friends, form, live, lines, key, source } = state.data;
  return (
    state.rows
      .slice(start, end)
      .map(({ row, group, first }, j) => {
        const heading = first || j === 0;
        return (
          (heading && group.title
            ? `<div class="sports-tables-group">${escapeHtml(group.title)}</div>`
            : "") +
          (heading ? headings(columns, form, live) : "") +
          standingLine(row, columns, { marked, friends, form, live, i: start + j }) +
          (lines.has(row.pos) ? `<div class="sports-tables-cut">${lines.get(row.pos)}</div>` : "")
        );
      })
      .join("") +
    (end === state.rows.length
      ? key + `<div class="sports-tables-season">${escapeHtml(source)}</div>`
      : "")
  );
}

function renderTables(host, state) {
  state.rows = [];
  state.filters = [];
  const leagues = pickerLeagues(host, state.game);
  let league = leagues.find((l) => l.id === state.leagueId);
  if (!league) {
    league = leagues[0];
    selectLeague(state, league?.id);
  }
  if (!league)
    return '<p class="sports-tables-msg">No tables for your leagues yet. Follow a league or team first.</p>';
  const events = host.events();
  const logos = new Map();
  events.forEach((e) => {
    if (e.leagueLogo && !logos.has(e.leagueId)) logos.set(e.leagueId, e.leagueLogo);
  });
  const leagueBar = `<div class="sports-tables-pills" data-table-strip="leagues">${leagues.map((l, i) => `<button type="button" tabindex="-1" aria-label="${escapeAttribute(l.name)}" class="sports-tables-disc mui-focusable focusable${league.id === l.id ? " is-picked" : ""}" data-zone="${zone}" data-pos="${i}" style="background:${escapeAttribute(l.color || "")}">${leagueMark({ leagueId: l.id, leagueLogo: logos.get(l.id) }, "sports-tables-league-logo")}</button>`).join("")}</div><div class="sports-tables-title">${escapeHtml(league.name)}</div>`;
  const snapshot = requestTable(host, league);
  const table = snapshot.table;
  state.leagues = leagues;
  if (!table) {
    const message = host.settings().hideScores
      ? "Choose Show Scores in the Sports bar to see tables."
      : snapshot.until
        ? `No table for ${league.name}.`
        : "Loading the table…";
    return `<section class="sports-tables-page">${leagueBar}<p class="sports-tables-msg">${escapeHtml(message)}</p></section>`;
  }
  const match = state.game?.leagueId === league.id ? state.game : null;
  const { marked, friends } = marksFor(table, host, match);
  if (!state.conference) {
    const focusGroup = defaultGroup(table, marked.size ? marked : friends);
    state.conference = table.groupTabs
      ? focusGroup?.parent || focusGroup?.name || table.tabs[0]
      : focusGroup?.parent || table.conferences[0];
    const markedConferences = table.conferences.filter((c) =>
      table.groups.some((g) => g.parent === c && g.rows.some((r) => marked.has(r.id)))
    );
    if (state.autoFocus && table.hasDivisions && markedConferences.length > 1)
      state.view = "league";
  }
  const leagueEvents = events.filter((ev) => ev.leagueId === league.id);
  const liveGames = match
    ? [host.events().find((e) => e.id === match.id && e.leagueId === league.id) || match].concat(
        leagueEvents.filter((e) => e.id !== match.id)
      )
    : leagueEvents;
  let groups =
    state.view === "groups" ? table.groups : standingsView(table, state.view, state.conference);
  if (league.sport === "FOOTBALL" && table.kind === "table")
    groups = groups.map((g) => liveTable(g, liveGames));
  const live = groups.some((g) => g.liveGames);
  const allRows = [].concat(...groups.map((g) => g.rows));
  const formData = !live && table.kind !== "racing" ? knownForm(allRows, leagueEvents) : null;
  const form = formData && allRows.some((r) => formData.get(r.id)?.length) ? formData : null;
  if (table.groupTabs)
    state.filters = table.tabs.map((c) => ({
      value: c,
      label: table.groups.find((g) => (g.parent || g.name) === c)?.short || shortGroup(c),
      type: "conference"
    }));
  if (table.hasDivisions) {
    state.filters = [
      ["groups", "All groups"],
      ["division", "Division"],
      ["conference", "Conference"],
      ["league", "League"]
    ].map(([value, label]) => ({ value, label, type: "view" }));
    if (state.view !== "league")
      table.conferences.forEach((c) =>
        state.filters.push({ value: c, label: shortGroup(c), type: "conference" })
      );
  }
  groups.forEach((g) => {
    const group = { ...g, title: groups.length > 1 ? g.name : "" };
    g.rows.forEach((row, i) =>
      state.rows.push({
        row,
        group,
        league,
        first: i === 0,
        form: form?.get(row.id),
        marked: marked.has(row.id) || friends.has(row.id)
      })
    );
  });
  state.data = {
    columns: table.columns.slice(0, 8),
    marked,
    friends,
    form,
    live,
    lines: new Map(playoffLines(table, state.view)),
    key: legend(table),
    source: [
      table.season ? `Season ${table.season}` : "",
      `from ${table.source}`,
      live ? "Live table · as it stands" : ""
    ]
      .filter(Boolean)
      .join(" · ")
  };
  return `<section class="sports-tables-page">${leagueBar}<div class="sports-tables-rows" data-table-strip="rows">${tableWindow(state, state.type === "rows" ? state.index : 0)}</div></section>`;
}

const tableMenu = {
  className: "mui-drawer sports-parity-drawer",
  render(host, d) {
    const { state, league } = d.args;
    const filters = state.leagueId === league.id ? state.filters : [];
    const isFollowed = SportsFollows.followsLeague(league.id);
    d.items = [
      [
        "Open league",
        () => {
          host.closeDialog();
          host.openLeague(league.id);
        }
      ],
      [
        isFollowed ? "Stop following league" : "Follow league",
        () => {
          SportsFollows.togglePin(league.id);
          host.closeDialog();
        }
      ],
      ...filters.map((f) => [
        f.label,
        () => {
          state[f.type] = f.value;
          if (f.type === "conference" && state.view === "groups") state.view = "division";
          host.closeDialog();
        }
      ]),
      ["Done", () => host.closeDialog()]
    ];
    return `<div class="sports-parity-title mui-strong">${escapeHtml(league.name)}</div>${d.items.map(([label], i) => `<button type="button" class="sports-parity-row mui-focusable focusable" data-zone="dialog" data-pos="${i}">${escapeHtml(label)}</button>`).join("")}`;
  },
  focus(host, d, root) {
    d.root = root;
    host.mark(root.querySelector(`[data-pos="${d.index}"]`));
  },
  onKey(host, code, d) {
    if (code === 13) d.items[d.index]?.[1]();
    if (code === 38 || code === 40) {
      d.index = Math.max(0, Math.min(d.items.length - 1, d.index + (code === 38 ? -1 : 1)));
      this.focus(host, d, d.root);
    }
    return true;
  },
  onClick(host, el, d) {
    d.items[Number(el.dataset.pos)]?.[1]();
  }
};

const teamCard = {
  className: "mui-drawer sports-parity-drawer",
  render(host, state) {
    const { row, group, league, form } = state.args;
    const team = { ...row, leagueId: league.id };
    const matches = host
      .events()
      .filter(
        (ev) =>
          ev.leagueId === league.id &&
          [ev.home, ev.away].some((side) => rowForTeam([row], side?.team))
      );
    const next =
      matches.find((ev) => ev.state === "LIVE") ||
      matches
        .filter((ev) => ev.state === "PRE" && ev.startMs >= host.now())
        .sort((a, b) => a.startMs - b.startMs)[0];
    state.items = [];
    if (next)
      state.items.push([
        `${next.state === "LIVE" ? "Live" : "Next"}: ${next.title} · ${fullDate(next.startMs)}`,
        () => {
          host.closeDialog();
          host.openGame(next);
        }
      ]);
    if (row.id && league.kind !== "RACING")
      state.items.push([
        SportsFollows.followsTeam(league.id, row.id)
          ? `Stop following ${row.name}`
          : `Follow ${row.name}`,
        () => {
          SportsFollows.toggleTeam(team);
          host.render();
        }
      ]);
    state.items.push(["Done", () => host.closeDialog()]);
    return `<div class="sports-parity-title sports-tables-team-card mui-strong">${teamLogo(row, 52, "sports-tables-logo")}${escapeHtml(row.name)}</div><div class="sports-parity-sub">${escapeHtml([`#${row.pos} in ${group.name}`, row.record, row.home ? `Home ${row.home}` : "", row.road ? `Road ${row.road}` : "", row.zone?.label, form?.length ? `Form: ${form.join(" ")}` : ""].filter(Boolean).join(" · "))}</div>${state.items.map(([label], i) => `<button type="button" class="sports-parity-row mui-focusable focusable" data-zone="dialog" data-pos="${i}"><span class="mui-ellipsis">${escapeHtml(label)}</span></button>`).join("")}`;
  },
  focus(host, state, root) {
    state.root = root;
    host.mark(root.querySelector(`[data-pos="${state.index}"]`));
  },
  onKey(host, code, state) {
    if (code === 13) state.items[state.index]?.[1]();
    if (code === 38 || code === 40) {
      state.index = Math.max(
        0,
        Math.min(state.items.length - 1, state.index + (code === 38 ? -1 : 1))
      );
      this.focus(host, state, state.root);
    }
    return true;
  },
  onClick(host, el, state) {
    state.items[Number(el.dataset.pos)]?.[1]();
  }
};

function activate(host, state) {
  if (state.type === "leagues") {
    const league = state.leagues?.[state.index];
    if (!league) return;
    const snapshot = tableSnapshot(league);
    if (snapshot.failed) requestTable(host, league, true);
    if (league.id !== state.leagueId) selectLeague(state, league.id);
    host.render();
  } else if (state.rows?.[state.index]) {
    host.openDialog(teamCard, state.rows[state.index]);
  }
}

registerSports("pages", {
  id: "tables",
  label: "Tables",
  zone,
  order: 30,
  icon: trophy,
  enter(host, state) {
    state.game = requests.get(host) || null;
    requests.delete(host);
    state.type = "leagues";
    state.index = null;
    state.autoFocus = Boolean(state.game);
    if (state.game) selectLeague(state, state.game.leagueId);
    requestTable(host, leagueOf(state.leagueId), true);
  },
  render: renderTables,
  focus(host, state, root) {
    state.root = root;
    if (state.autoFocus && state.rows?.length) {
      state.autoFocus = false;
      const at = state.rows.findIndex((r) => r.marked);
      if (choose(host, state, "rows", Math.max(0, at))) return;
    }
    if (!choose(host, state, state.type, state.index)) choose(host, state, "leagues");
  },
  onKey(host, code, state, event) {
    const { type, index = 0 } = state;
    if (code === 13) {
      if (event?.repeat || state.hold) return true;
      if (type === "leagues" && state.leagues?.[index]) {
        const league = state.leagues[index];
        state.hold = setTimeout(() => {
          state.hold = null;
          if (
            !host.isLeaving() &&
            state.root?.querySelector(`[data-table-strip="leagues"] [data-pos="${index}"].focused`)
              ?.isConnected
          )
            host.openDialog(tableMenu, { state, league });
        }, 500);
      } else activate(host, state);
      return true;
    }
    clearTimeout(state.hold);
    state.hold = null;
    if (code === 37 || code === 39) {
      if (type !== "rows") choose(host, state, type, index + (code === 37 ? -1 : 1));
      return true;
    }
    if (code === 38) {
      if (type === "rows" && index > 0) return choose(host, state, "rows", index - 1);
      if (type !== "leagues" && choose(host, state, "leagues")) return true;
      return host.toTopBar();
    }
    if (code === 40) {
      return choose(host, state, "rows", type === "rows" ? index + 1 : 0);
    }
    return false;
  },
  onClick(host, el, state) {
    const type = el.closest("[data-table-strip]")?.getAttribute("data-table-strip");
    if (choose(host, state, type, Number(el.dataset.pos))) activate(host, state);
  }
});

registerSports("gameTabs", {
  id: "table",
  order: 50,
  label: () => "Table",
  available(ev, host) {
    if (host.settings().hideScores) return false;
    const league = leagueOf(ev.leagueId);
    return Boolean(hasStandingsFeed(league) && !tableSnapshot(league).empty);
  },
  render(ev, host) {
    if (host.settings().hideScores)
      return '<p class="sports-tables-msg">Choose Show Scores in the Sports bar to see tables.</p>';
    const league = leagueOf(ev.leagueId);
    const { table, failed } = requestTable(host, league);
    if (!table)
      return `<p class="sports-tables-msg">${failed ? "Couldn't get this table right now." : "Getting the table…"}</p>`;
    const { marked, friends } = marksFor(table, host, ev);
    let preview = table;
    if (league.sport === "FOOTBALL" && table.kind === "table") {
      const games = [ev].concat(
        host.events().filter((e) => e.leagueId === ev.leagueId && e.id !== ev.id)
      );
      preview = { ...table, groups: table.groups.map((g) => liveTable(g, games)) };
    }
    const windows = tableWindows(preview, marked, 6);
    const live = windows.some((g) => g.rows.some((r) => r.liveScore));
    const columns = table.columns.filter(([key]) => key !== "streak");
    return `<section class="sports-tables-mini"><div class="sports-tables-mini-title">${escapeHtml(league.name)} ${table.kind === "racing" ? "standings" : "table"}${live ? " · Live" : ""}</div>
      ${headings(columns, false, live)}
      ${windows.map((w, i) => `${w.title || i > 0 ? `<div class="sports-tables-group">${escapeHtml(w.title || "···")}</div>` : ""}${w.rows.map((r) => standingLine(r, columns, { marked, friends, live })).join("")}`).join("")}
      <div class="sports-tables-hint">OK: full table</div></section>`;
  },
  focusable: () => true,
  onKey(ev, host, code, state) {
    const node = state.root?.querySelector(".sports-tables-mini");
    if (code === 13) {
      this.onOk(ev, host);
      return true;
    }
    if (node && (code === 40 || (code === 38 && node.scrollTop > 0))) {
      node.scrollTop += code === 40 ? 52 : -52;
      state.scroll = node.scrollTop;
      return true;
    }
    return false;
  },
  focus(ev, host, state, root) {
    state.root = root;
    const node = root.querySelector(".sports-tables-mini");
    if (node) node.scrollTop = state.scroll || 0;
  },
  onOk(ev, host) {
    requests.set(host, ev);
    host.openPage("tables");
  }
});
