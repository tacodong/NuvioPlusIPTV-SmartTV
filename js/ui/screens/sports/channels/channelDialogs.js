// Sports (Nuvio + IPTV): the channel dialogs of a game page (Android
// SportsScreen.kt FixChannelDialog, ChannelPickerDialog,
// EndedGameChannelsDialog, SportsChannelRegion.kt RegionDialog and
// BackupOrderSettings.kt BackupOrderDialog, as Sports uses it).
//
// The search boxes are real text boxes: OK opens the TV's keyboard on them
// (channelDialogList.js).

import { escapeHtml } from "../../home/homeUtils.js";
import { bands } from "../sportsParts.js";
import { leagueOf, orderedSides } from "../../../../livetv/sports/sportsCatalog.js";
import { addonKey, networkKey } from "../../../../livetv/sports/sportsMatcher.js";
import { channelPickerSearch, resultsFor } from "../../../../livetv/sports/sportsPickedChannels.js";
import { regionChoicesFor, regionName } from "../../../../livetv/sports/sportsChannelRegion.js";
import {
  groupKey,
  moved,
  orderCustomized,
  preferredGroups,
  qualityLabel,
  qualityOrder,
  sourceOrder,
  sourceOrderChange
} from "../../../../livetv/sports/sportsChannelSort.js";
import { listDialog } from "./channelDialogList.js";

function head(title, sub, extra = "") {
  return `
    ${extra}
    <div class="sports-chan-title">${escapeHtml(title)}</div>
    ${sub ? `<div class="sports-chan-sub">${escapeHtml(sub)}</div>` : ""}`;
}

function gameBands(ev, host) {
  return `<div class="sports-chan-bands">${bands(ev, Boolean(host.settings().hideScores), false)}</div>`;
}

function countLabel(n) {
  return n === 1 ? "1 channel" : `${n} channels`;
}

// ---- the channel picker (ChannelPickerDialog) ---------------------------------------

// picker: { title, hint?, channels, suggested?, detail(channel), onPick(channel) }
function pickerRows(picker, state) {
  const rows = [{ key: "search", search: "Type part of the channel's name" }];
  const query = state.query || "";
  let list;
  if (!query.trim()) list = picker.suggested || [];
  else {
    if (!state.search || state.search.query !== query)
      state.search = channelPickerSearch(picker.channels || [], query);
    list = resultsFor(state.search, query);
  }
  if (query.trim().length >= 2 && !list.length) rows.push({ heading: "No channel names match." });
  else if (!query.trim() && list.length) rows.push({ heading: "SUGGESTED" });
  list.forEach((channel) =>
    rows.push({
      key: `c:${channel.id}`,
      className: "is-channel",
      cells: [
        {
          label: channel.name,
          detail: picker.detail(channel),
          logo: channel,
          press: () => picker.onPick(channel)
        }
      ]
    })
  );
  return rows;
}

function pickerHead(picker, state, extra = "") {
  return head(picker.title, picker.hint, extra);
}

// Suggestions first when there are some (Android), else the search box.
function pickerFirstLine(picker, state, rows) {
  if (state.query || !(picker.suggested || []).length) return 0;
  const at = rows.findIndex((row) => row.className === "is-channel");
  return at >= 0 ? at : 0;
}

// args: the picker.
export const CHANNEL_PICKER = listDialog({
  className: "is-picker",
  drawer: "wide",
  head: (host, state) => pickerHead(state.args, state),
  rows: (host, state) => pickerRows(state.args, state),
  firstLine: (host, state, rows) => pickerFirstLine(state.args, state, rows)
});

// ---- Fix channel (FixChannelDialog) -------------------------------------------------

// args: { ev, ctx } — ctx from sportsChannels.js: matches(ev), pickerChannels(),
// channelDetail(ch), pick(ev, ch, options), block(ev, ch), find(ev) -> Promise<count>.
// One dialog in three steps: fix, pick a channel, use it for more games.
function fixRows(host, state) {
  const { ev, ctx } = state.args;
  if (state.stage === "pick") return pickerRows(fixPicker(host, state), state);
  if (state.stage === "scope") return scopeRows(host, state);
  const rows = [];
  rows.push({
    key: "find",
    cells: [
      {
        label: state.searching ? "Finding channels…" : "Find Channels",
        press: () => startFind(host, state)
      }
    ]
  });
  ctx.matches(ev).forEach((m) =>
    rows.push({
      key: `m:${m.channel.id}`,
      className: "is-channel",
      cells: [
        {
          label: m.channel.name,
          detail: "Not this channel",
          logo: m.channel,
          press: () => {
            ctx.block(ev, m.channel);
            host.notice(`${m.channel.name} won't be used for this game`);
          }
        }
      ]
    })
  );
  rows.push({
    key: "pick",
    cells: [
      {
        label: "Pick the right channel…",
        press: () => {
          state.stage = "pick";
          state.query = "";
          state.line = null;
          state.top = 0;
        }
      }
    ]
  });
  rows.push({ key: "done", cells: [{ label: "Done", press: () => host.closeDialog() }] });
  return rows;
}

function startFind(host, state) {
  if (state.searching) return;
  const { ev, ctx } = state.args;
  state.searching = true;
  state.message = null;
  Promise.resolve()
    .then(() => ctx.find(ev))
    .then(
      (count) => {
        state.searching = false;
        if (host.isLeaving()) return;
        if (count > 0) {
          host.notice(`Channel list updated for ${ev.title}`);
          host.closeDialog();
          return;
        }
        state.message = "No channels matched this game. You can still pick one by name.";
        host.render();
      },
      () => {
        state.searching = false;
        state.message = "Channel search failed. Try again.";
        if (!host.isLeaving()) host.render();
      }
    );
}

function fixPicker(host, state) {
  const { ev, ctx } = state.args;
  if (state.picker) return state.picker;
  state.picker = {
    title: `Pick the channel for ${ev.title}`,
    channels: ctx.pickerChannels(),
    suggested: [],
    detail: ctx.channelDetail,
    onPick: (channel) => {
      const networks = [];
      const seen = {};
      (ev.broadcasts || []).forEach((n) => {
        const k = networkKey(n);
        if (!seen[k] && networks.length < 6) {
          seen[k] = true;
          networks.push(n);
        }
      });
      const league = leagueOf(ev.leagueId);
      const teams = orderedSides(ev).map((side) => side.team);
      if (!networks.length && !teams.length && league?.kind !== "EVENT") {
        ctx.pick(ev, channel, {});
        host.notice(`Saved: ${ev.title} on ${channel.name}`);
        host.closeDialog();
        return;
      }
      state.scope = { chosen: channel, networks, teams, league };
      state.stage = "scope";
      state.line = null;
      state.top = 0;
    }
  };
  return state.picker;
}

// "Use <channel> for more games?"
function scopeRows(host, state) {
  const { ev, ctx } = state.args;
  const { chosen, networks, teams, league } = state.scope;
  const save = (options, text) => {
    ctx.pick(ev, chosen, options);
    host.notice(text);
    host.closeDialog();
  };
  const rows = [];
  networks.forEach((n) =>
    rows.push({
      key: `n:${n}`,
      cells: [
        {
          label: `Yes, every ${n} game`,
          press: () => save({ forNetwork: n }, `Saved: ${n} games use ${chosen.name}`)
        }
      ]
    })
  );
  // A race series, a golf tour, a fight promotion: every event of it on this channel.
  if (league?.kind === "EVENT")
    rows.push({
      key: "league",
      cells: [
        {
          label: `Yes, every ${league.name} event`,
          press: () => save({ forLeague: true }, `Saved: ${league.name} events use ${chosen.name}`)
        }
      ]
    });
  teams.forEach((t) =>
    rows.push({
      key: `t:${t.id}`,
      cells: [
        {
          label: `Yes, every ${t.name} game`,
          press: () => save({ forTeam: t }, `Saved: ${t.name} games use ${chosen.name}`)
        }
      ]
    })
  );
  rows.push({
    key: "just",
    cells: [
      { label: "Just this game", press: () => save({}, `Saved: ${ev.title} on ${chosen.name}`) }
    ]
  });
  return rows;
}

export const FIX_CHANNEL = listDialog({
  className: "is-fix",
  head(host, state) {
    const { ev } = state.args;
    if (state.stage === "pick") return pickerHead(fixPicker(host, state), state);
    if (state.stage === "scope") {
      const { chosen, networks } = state.scope;
      return head(
        `Use ${chosen.name} for more games?`,
        `${networks.length ? `${ev.title} is on ${networks.join(", ")}. ` : ""}Pick a network or a team, and their games from now on use ${chosen.name} too (a team's own channel, say).`,
        gameBands(ev, host)
      );
    }
    return head(
      "Fix the channel",
      state.message ||
        "Search your channels and TV guide for this game, or pick a channel by name.",
      gameBands(ev, host)
    );
  },
  rows: fixRows,
  firstLine(host, state, rows) {
    if (state.stage === "pick") return pickerFirstLine(fixPicker(host, state), state, rows);
    return 0;
  }
});

// ---- Watch live channel, after the game (EndedGameChannelsDialog) ---------------------

// args: { ev, ctx }
export function openEndedGameChannels(host, ev, ctx) {
  const suggested = ctx.matches(ev).map((m) => m.channel);
  const searchable = ctx.pickerChannels();
  let hint;
  if (suggested.length) hint = "Tune the current broadcast. Coverage may have moved on.";
  else if (!searchable.length) hint = "No live channels available.";
  else hint = "No matching broadcast found. Search for a channel to watch it live.";
  host.openDialog(CHANNEL_PICKER, {
    title: "Watch live channel",
    hint,
    channels: searchable,
    suggested,
    detail: ctx.channelDetail,
    onPick: (channel) => {
      if (!ctx.mayPlay(channel)) {
        host.notice("That channel is no longer available");
        return;
      }
      host.closeDialog();
      host.play(channel);
    }
  });
}

// ---- Channels from (RegionDialog) ---------------------------------------------------

// args: { codes: [region code | null per channel], current, onPick(code) }
export const REGION_DIALOG = listDialog({
  className: "is-region",
  head() {
    return head(
      "Channels from",
      "Shows only that region's channels for every game (handy for commentary in your language). Watch uses them first too. The others are one click away."
    );
  },
  rows(host, state) {
    const { codes, current, onPick } = state.args;
    const rows = [
      {
        key: "all",
        cells: [
          {
            label: "All regions",
            check: current === "",
            detail: countLabel(codes.length),
            press: () => onPick("")
          }
        ]
      }
    ];
    regionChoicesFor(codes, current).forEach(([code, n]) =>
      rows.push({
        key: `r:${code}`,
        cells: [
          {
            label: regionName(code),
            check: code === current,
            detail: n === 0 ? "None for this game" : countLabel(n),
            press: () => onPick(code)
          }
        ]
      })
    );
    return rows;
  },
  firstLine(host, state, rows) {
    const at = rows.findIndex((row) => row.cells && row.cells[0].check);
    return at >= 0 ? at : 0;
  }
});

// ---- Channel Order (BackupOrderDialog, as a game page's Sort channels) ----------------

// One line you can move: its name, then the arrows (then Remove). The
// highlight goes with it, so pressing an arrow again keeps moving it.
function movableRow(state, { key, label, detail, list, i, save, remove }) {
  const arrow = (by, name, icon) => ({
    label: name,
    icon,
    disabled: !moved(list, i, by),
    press: () => {
      save(moved(list, i, by));
      state.line += by;
    }
  });
  const cells = [
    { label, detail, wide: true, press: () => {} },
    arrow(-1, "Move up", "up"),
    arrow(1, "Move down", "down")
  ];
  if (remove) cells.push({ label: "Remove", press: remove });
  return { key, cells };
}

// The playlists and add-ons Sports looks in.
function sourceRows(host, state, settings, update, at) {
  if (!state.askedAddons) {
    state.askedAddons = true;
    void host.repo.loadAddonNames();
  }
  const { playlists, addons, others } = host.repo.channelSources();
  const names = new Map(playlists.map((p) => [p.id, [p.name, "Playlist"]]));
  addons.forEach((name) => names.set(addonKey(name), [name, "Add-on"]));
  const list = sourceOrder(settings, Array.from(names.keys()));
  // Add-ons can arrive while the page is open: stay on the line you were on.
  if (state.sources != null && state.line > at + state.sources)
    state.line += list.length - state.sources;
  state.sources = list.length;
  const rows = [{ heading: "PLAYLIST & ADD-ON ORDER · the top one goes first" }];
  if (!list.length) rows.push({ heading: "No playlists or add-ons yet" });
  list.forEach((key, i) =>
    rows.push(
      movableRow(state, {
        key: `s:${key}`,
        label: names.get(key)[0],
        detail: names.get(key)[1],
        list,
        i,
        save: (order) => update(sourceOrderChange(settings, order))
      })
    )
  );
  if (others > 0)
    rows.push({
      heading: "Sports uses the playlist Live TV is on, plus any set to Sports Hub Only"
    });
  return rows;
}

// args: { groupNames() -> [names in the playlist] }
function orderRows(host, state) {
  const repo = host.repo;
  const settings = host.settings();
  const update = (change) => repo.updateSettings(change);
  if (state.adding) return groupPickerRows(host, state, settings, update);
  const rows = [];
  const onOff = (value) => (value ? "On" : "Off");
  rows.push({ heading: "SPORTS" });
  rows.push({
    key: "best",
    cells: [
      {
        label: "Best channel first",
        detail: onOff(settings.bestChannelFirst !== false),
        press: () => update({ bestChannelFirst: settings.bestChannelFirst === false })
      }
    ]
  });
  rows.push({
    key: "auto",
    cells: [
      {
        label: "Check channels automatically",
        detail: onOff(Boolean(settings.autoCheckChannels)),
        press: () => update({ autoCheckChannels: !settings.autoCheckChannels })
      }
    ]
  });
  rows.push(...sourceRows(host, state, settings, update, rows.length));
  rows.push({ heading: "QUALITY ORDER · put FHD above 4K if 4K struggles on this TV" });
  const qualities = qualityOrder(settings);
  qualities.forEach((q, i) =>
    rows.push(
      movableRow(state, {
        key: `q:${q}`,
        label: qualityLabel(q),
        list: qualities,
        i,
        save: (order) => update({ backupQualityOrder: order.join(",") })
      })
    )
  );
  rows.push({ heading: "CHANNEL GROUPS FIRST · they go to the top, in this order" });
  const groups = preferredGroups(settings);
  const names = state.args.groupNames();
  const nameOf = (key) => names.find((n) => groupKey(n) === key) || key;
  groups.forEach((g, i) =>
    rows.push(
      movableRow(state, {
        key: `g:${g}`,
        label: nameOf(g),
        list: groups,
        i,
        save: (order) => update({ preferredGroups: order }),
        remove: () => update({ preferredGroups: groups.filter((x) => x !== g) })
      })
    )
  );
  rows.push({
    key: "add",
    cells: [
      {
        label: "Add a preferred group",
        press: () => {
          state.adding = true;
          state.query = "";
          state.line = null;
          state.top = 0;
        }
      }
    ]
  });
  rows.push({
    key: "reset",
    cells: [
      {
        label: "Back to default order",
        disabled: !orderCustomized(settings),
        press: () => update({ backupSourceOrder: "", backupQualityOrder: "", preferredGroups: [] })
      }
    ]
  });
  return rows;
}

// The playlist's channel groups, searchable by their letters.
function groupPickerRows(host, state, settings, update) {
  const taken = preferredGroups(settings);
  const all = state.args.groupNames().filter((name) => taken.indexOf(groupKey(name)) === -1);
  const query = (state.query || "").trim().toLowerCase();
  const results = query ? all.filter((name) => name.toLowerCase().indexOf(query) !== -1) : all;
  const rows = [{ key: "search", search: "Type part of the group's name" }];
  if (!results.length)
    rows.push({ heading: all.length ? "No groups match" : "No groups in this playlist" });
  results.slice(0, 200).forEach((name) =>
    rows.push({
      key: `a:${name}`,
      cells: [
        {
          label: name,
          press: () => {
            update({ preferredGroups: taken.concat([groupKey(name)]) });
            state.adding = false;
            state.line = null;
            state.top = 0;
          }
        }
      ]
    })
  );
  return rows;
}

export const CHANNEL_ORDER = listDialog({
  className: "is-order",
  head(host, state) {
    if (state.adding) return head("Add a preferred group", "Search this playlist's groups");
    return head(
      "Channel Order",
      "How Sports game pages sort a channel's feeds, and which one Watch picks"
    );
  },
  rows: orderRows,
  firstLine(host, state, rows) {
    if (!state.adding) return null;
    const at = rows.findIndex((row) => row.key && row.key.indexOf("a:") === 0);
    return at >= 0 && !state.query ? at : 0;
  },
  // Back while adding a group goes back to the order (the screen closes the
  // dialog on Back, so it opens again where it was).
  onClose(host, state) {
    if (state.adding) host.openDialog(CHANNEL_ORDER, state.args);
  }
});

FIX_CHANNEL.drawer = "narrow";
CHANNEL_ORDER.drawer = "wide";
REGION_DIALOG.drawer = "narrow";
