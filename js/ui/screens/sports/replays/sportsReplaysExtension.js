import { norm, orderedSides } from "../../../../livetv/sports/sportsCatalog.js";
import { candidateChannels } from "../../../../livetv/sports/sportsMatcher.js";
import { fetchReplays, replayDetail } from "../../../../livetv/sports/sportsReplays.js";
import { escapeAttribute, escapeHtml } from "../../home/homeUtils.js";
import { registerSports } from "../sportsExtensions.js";
import { bandColor, channelLogo, clamp, teamColor } from "../sportsParts.js";
import { playReplay } from "./sportsReplayPlayer.js";

export const REPLAY_TAB_ID = "highlights";
export const REPLAY_COLUMN_ZONE = "replays";
const TAB_ZONE = `tab:${REPLAY_TAB_ID}`;
const entries = new Map();

function entry(ev, host) {
  const existing = entries.get(ev.id);
  if (existing && (existing.loading || existing.until > host.now())) return existing;
  const result = { loading: true, rows: existing?.rows || [] };
  entries.delete(ev.id);
  entries.set(ev.id, result);
  if (entries.size > 32) entries.delete(entries.keys().next().value);
  fetchReplays(ev)
    .then(
      ({ rows, failed }) => {
        result.rows = rows;
        result.failed = failed;
      },
      () => {
        result.failed = true;
      }
    )
    .then(() => {
      result.loading = false;
      result.until = host.now() + (result.failed ? 60000 : 10 * 60000);
      if (
        !host.isLeaving() &&
        (host.gameEvent()?.id === ev.id || host.hasHighlights?.(ev.leagueId))
      )
        host.scheduleRender();
    });
  return result;
}

function rowsFor(ev, host) {
  const settings = host.settings();
  return entry(ev, host).rows.filter(
    (row) =>
      (settings.showCondensed !== false || row.kind !== "condensed") &&
      (settings.showHighlights !== false || !["highlights", "recap", "play"].includes(row.kind))
  );
}

function line({ name, detail, zone, index, decoration = "", key = "" }) {
  return `<button type="button" class="sports-replay-line mui-focusable focusable" data-zone="${zone}" data-pos="${index}" data-replay-key="${escapeAttribute(key)}">${decoration}<span class="sports-replay-name"><span>${escapeHtml(name)}</span></span><span class="sports-replay-detail">${escapeHtml(detail)}</span></button>`;
}

function swatch(ev, url) {
  const sides = orderedSides(ev);
  return `<span class="sports-replay-swatch" aria-hidden="true">${sides.map(({ team }) => `<span style="background:rgb(${bandColor(teamColor(team)).join(",")})"></span>`).join("")}${url ? `<img alt="" data-replay-thumb="${escapeAttribute(url)}">` : ""}</span>`;
}

function renderList(ev, host, zone) {
  const result = entry(ev, host);
  const rows = rowsFor(ev, host);
  if (!rows.length) {
    const text = result.loading
      ? "Looking for replays and highlights…"
      : result.failed
        ? "Couldn't check all replay sources. Try again in a moment."
        : "No replays or highlights for this game yet. They're often added a few hours after the game ends.";
    return `<div class="sports-replay-empty" role="status">${escapeHtml(text)}</div>`;
  }
  requestAnimationFrame(() =>
    document.querySelectorAll(".sports-replay-list").forEach(loadVisibleThumbnails)
  );
  return `<div class="sports-replay-list">${rows.map((row, index) => line({ name: row.title, detail: replayDetail(row), zone, index, decoration: swatch(ev, row.thumbnail), key: row.id })).join("")}</div>`;
}

if (typeof document !== "undefined") {
  document.addEventListener(
    "scroll",
    (event) => {
      if (event.target.classList?.contains("sports-replay-list"))
        loadVisibleThumbnails(event.target);
    },
    true
  );
}

export function renderReplayColumn(ev, host) {
  if (ev?.state !== "POST") return "";
  return `<div class="sports-watch-head sports-replay-head"><span class="sports-watch-title">REPLAYS &amp; HIGHLIGHTS</span></div>${renderList(ev, host, REPLAY_COLUMN_ZONE)}`;
}

export function replayRowsAvailable(ev, host) {
  return ev?.state === "POST" && rowsFor(ev, host).length > 0;
}

function loadVisibleThumbnails(list) {
  const bounds = list.getBoundingClientRect();
  list.querySelectorAll("img[data-replay-thumb]").forEach((img) => {
    const box = img.getBoundingClientRect();
    if (box.bottom <= bounds.top || box.top >= bounds.bottom || img.hasAttribute("src")) return;
    img.onload = () => img.classList.add("is-loaded");
    img.src = img.dataset.replayThumb;
  });
}

function markRow(host, node) {
  if (!node) return false;
  host.mark(node);
  const list = node.parentElement;
  const bounds = list.getBoundingClientRect();
  const row = node.getBoundingClientRect();
  if (row.top < bounds.top + 4) list.scrollTop += row.top - bounds.top - 4;
  else if (row.bottom > bounds.bottom - 4) list.scrollTop += row.bottom - bounds.bottom + 4;
  loadVisibleThumbnails(list);
  const name = node.querySelector(".sports-replay-name");
  const span = name?.firstElementChild;
  if (span) {
    const distance = Math.ceil(span.getBoundingClientRect().width - name.clientWidth);
    span.style.setProperty("--sports-replay-marquee-x", `${-Math.max(0, distance)}px`);
    node.classList.toggle("is-long", distance > 0);
  }
  return true;
}

function focusRow(ev, host, state, root, zone) {
  if (state.eventId !== ev.id) {
    state.eventId = ev.id;
    state.key = "";
  }
  state.root = root;
  const nodes = root?.querySelectorAll(`[data-zone="${zone}"]`);
  const kept = Array.from(nodes || []).find((node) => node.dataset.replayKey === state.key);
  const node = kept || nodes?.[0];
  if (!node) return false;
  state.key = node.dataset.replayKey;
  return markRow(host, node);
}

function pickReplay(ev, host, state, node) {
  const row = rowsFor(ev, host).find((entry) => entry.id === node?.dataset.replayKey);
  if (!row) return false;
  state.key = row.id;
  markRow(host, node);
  if (state.opening) return true;
  state.opening = true;
  const stillHere = () => !host.isLeaving() && host.gameEvent()?.id === ev.id;
  playReplay(row, host, stillHere)
    .catch(() => {
      if (stillHere()) host.notice("This video is unavailable.");
    })
    .then(() => {
      state.opening = false;
    });
  return true;
}

function onReplayKey(ev, host, code, state, zone) {
  const nodes = Array.from(state.root?.querySelectorAll(`[data-zone="${zone}"]`) || []);
  if (!nodes.length) return false;
  const index = Math.max(
    0,
    nodes.findIndex((node) => node.dataset.replayKey === state.key)
  );
  if (code === 13) return pickReplay(ev, host, state, nodes[index]);
  if (code === 38 && index === 0) return false;
  if (code !== 38 && code !== 40) return false;
  const node = nodes[clamp(index + (code === 38 ? -1 : 1), 0, nodes.length - 1)];
  state.key = node.dataset.replayKey;
  return markRow(host, node);
}

export function focusReplayColumn(ev, host, state, root) {
  return focusRow(ev, host, state, root, REPLAY_COLUMN_ZONE);
}
export function onReplayColumnKey(ev, host, code, state) {
  return onReplayKey(ev, host, code, state, REPLAY_COLUMN_ZONE);
}
export function onReplayColumnClick(ev, host, node, state) {
  state.eventId = ev.id;
  return pickReplay(ev, host, state, node);
}

registerSports("gameTabs", {
  id: REPLAY_TAB_ID,
  order: -20,
  label: () => "Replays",
  available: (ev) => ev.state === "POST",
  render: (ev, host) => renderList(ev, host, TAB_ZONE),
  focusable: replayRowsAvailable,
  focus: (ev, host, state, root) => focusRow(ev, host, state, root, TAB_ZONE),
  onKey: (ev, host, code, state) => onReplayKey(ev, host, code, state, TAB_ZONE),
  onClick: onReplayColumnClick
});

function matchingChannels(host, ev, query) {
  const channels = host.repo.playlist()?.channels || [];
  if (!channels.length) return [];
  const words = norm(query).trim();
  if (words) return channels.filter((channel) => norm(channel.name).indexOf(words) !== -1);
  const allowed = new Map(channels.map((channel) => [channel.id, channel]));
  const suggested = (host.matches().get(ev.id) || [])
    .map(({ channel }) => allowed.get(channel.id))
    .filter(Boolean);
  // The matcher stops checking older finals; still suggest known broadcasters.
  const seen = new Set();
  return suggested.concat(candidateChannels(ev, channels)).filter((channel) => {
    if (seen.has(channel.id)) return false;
    seen.add(channel.id);
    return true;
  });
}

function channelRows(host, state) {
  state.channels = matchingChannels(host, state.args, state.query);
  const page = state.channels.slice(state.offset || 0, (state.offset || 0) + 50);
  const hint = state.query
    ? state.channels.length
      ? `${state.channels.length} matching channels`
      : "No matching channels."
    : state.channels.length
      ? "Tune the current broadcast. Coverage may have moved on."
      : host.repo.playlist()?.channels?.length
        ? "No matching broadcast found. Search for a channel to watch it live."
        : "No live channels available.";
  return `<div class="sports-dialog-sub">${escapeHtml(hint)}</div><div class="sports-replay-list sports-replay-picker-list">${page.map((channel, i) => line({ name: channel.name, detail: [channel.sourceName, channel.group].filter(Boolean).join(" · "), zone: "dialog", index: i + 1, decoration: `<span class="sports-replay-channel-logo">${channelLogo(channel)}</span>` })).join("")}</div>`;
}

function activateChannel(host, state, node) {
  const index = Number(node?.dataset.pos || 0);
  if (!index) {
    state.root?.querySelector(".sports-replay-search")?.focus();
    return;
  }
  const picked = state.channels[(state.offset || 0) + index - 1];
  const current =
    picked && host.repo.playlist()?.channels?.find((channel) => channel.id === picked.id);
  host.closeDialog();
  if (current) host.play(current);
  else host.notice("That channel is no longer available");
}

const WATCH_DIALOG = {
  render(host, state) {
    return `<div class="sports-dialog-title">Watch live channel</div><div class="sports-replay-search-wrap"><button type="button" class="sports-replay-search-button focusable" data-zone="dialog" data-pos="0">Search channels</button><input class="sports-replay-search" aria-label="Search channels" type="text" maxlength="120" value="${escapeAttribute(state.query || "")}"></div><div class="sports-replay-picker-results">${channelRows(host, state)}</div>`;
  },
  focus(host, state, root) {
    if (!root) return;
    state.root = root;
    const input = root.querySelector(".sports-replay-search");
    const results = root.querySelector(".sports-replay-picker-results");
    input.addEventListener("input", () => {
      state.query = input.value.trim();
      state.offset = 0;
      state.index = 0;
      results.innerHTML = channelRows(host, state);
    });
    const nativeKeys = (e) => {
      if (e.target !== input) return;
      // Sports consumes all dialog keys at document capture. Leave text/IME and
      // caret editing native, but let OK, Down and TV Back reach the dialog.
      const code = e.keyCode;
      if (e.isComposing || (code < 400 && ![13, 27, 40].includes(code))) e.stopPropagation();
    };
    // A listener on this input's window must be removed even if redraw detaches it.
    const stopEditing = () => window.removeEventListener("keydown", nativeKeys, true);
    state.stopEditing?.();
    state.stopEditing = stopEditing;
    input.addEventListener("focus", () => window.addEventListener("keydown", nativeKeys, true));
    input.addEventListener("blur", () => {
      state.editing = false;
      stopEditing();
    });
    if (state.editing) input.focus();
    else {
      const node =
        root.querySelector(`[data-zone="dialog"][data-pos="${state.index}"]`) ||
        root.querySelector(".sports-replay-search-button");
      if (node) {
        if (state.index) markRow(host, node);
        else host.mark(node);
      }
    }
    input.addEventListener("focus", () => {
      state.editing = true;
    });
  },
  onClose(_host, state) {
    state.stopEditing?.();
  },
  onClick(host, node, state) {
    activateChannel(host, state, node);
  },
  onKey(host, code, state) {
    const root = state.root;
    if (!root) return false;
    const input = root.querySelector(".sports-replay-search");
    const editing = document.activeElement === input;
    const count = Math.min(50, state.channels.length - (state.offset || 0));
    if (editing && (code === 13 || code === 40)) {
      input.blur();
      state.index = count ? 1 : 0;
    } else if (code === 13) {
      activateChannel(
        host,
        state,
        root.querySelector(`[data-zone="dialog"][data-pos="${state.index}"]`)
      );
      return true;
    } else if (
      code === 40 &&
      state.index === count &&
      (state.offset || 0) + count < state.channels.length
    ) {
      state.offset = (state.offset || 0) + count;
      state.index = 1;
      root.querySelector(".sports-replay-picker-results").innerHTML = channelRows(host, state);
    } else if (code === 38 && state.index === 1 && state.offset) {
      state.offset -= 50;
      state.index = 50;
      root.querySelector(".sports-replay-picker-results").innerHTML = channelRows(host, state);
    } else if (code === 38 || code === 40) {
      state.index = clamp(state.index + (code === 38 ? -1 : 1), 0, count);
    } else return false;
    const node = root.querySelector(`[data-zone="dialog"][data-pos="${state.index}"]`);
    if (state.index) markRow(host, node);
    else if (node) host.mark(node);
    return true;
  }
};

registerSports("gameActions", {
  id: "ended-game-channels",
  order: 0,
  buttons: (ev, host) =>
    ev?.state === "POST"
      ? [
          {
            key: "watch-live-channel",
            label: "Watch live channel",
            press: () => host.openDialog(WATCH_DIALOG, ev)
          }
        ]
      : []
});

export function shelfClips(events, host) {
  if (host.settings().showHighlights === false) return [];
  const byId = new Map();
  events.slice(0, 4).forEach((ev) =>
    rowsFor(ev, host).forEach((row) => {
      if (["play", "highlights", "recap"].includes(row.kind)) byId.set(row.id, row);
    })
  );
  return Array.from(byId.values()).slice(0, 8);
}

export function highlightTile(row, zone, index) {
  const duration = row.seconds
    ? `${Math.floor(row.seconds / 60)}:${String(row.seconds % 60).padStart(2, "0")}`
    : "";
  return `<button class="sports-highlight-tile focusable" data-zone="${zone}" data-pos="${index}"><span class="sports-highlight-picture">${row.thumbnail ? `<img src="${escapeAttribute(row.thumbnail)}" alt="" onerror="this.style.display='none'">` : ""}<span class="sports-highlight-play">▶</span><span class="sports-highlight-kind">${escapeHtml(row.short ? "Shorts" : row.kind === "recap" ? "Recap" : "Highlights")}</span>${duration ? `<span class="sports-highlight-duration">${duration}</span>` : ""}</span><span class="sports-highlight-title">${escapeHtml(row.title)}</span><span class="sports-highlight-source">${escapeHtml(row.from || "")}</span></button>`;
}
