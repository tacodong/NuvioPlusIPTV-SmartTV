import { escapeAttribute, escapeHtml } from "../../home/homeUtils.js";
import { titleMarks } from "../../../../livetv/data/titleMarks.js";
import { LiveTvGuide } from "../../../../livetv/data/liveTvGuide.js";
import { hasWord, leagueOf, norm } from "../../../../livetv/sports/sportsCatalog.js";
import { isBanner, networkKey, preferenceRank } from "../../../../livetv/sports/sportsMatcher.js";
import { formatTime, WEEKDAYS } from "../sportsParts.js";
import { registerSports } from "../sportsExtensions.js";

const titleOf = (programme) => titleMarks(programme.title).title;

const ZONE = "page:leagueNetworks";
const antenna =
  "M12 2a10 10 0 0 0-10 10h2a8 8 0 0 1 16 0h2A10 10 0 0 0 12 2zm0 4a6 6 0 0 0-6 6h2a4 4 0 1 1 8 0h2a6 6 0 0 0-6-6zm0 4a2 2 0 0 0-1 3.73V17l-4 4 1.4 1.4 3.6-3.6 3.6 3.6L17 21l-4-4v-3.27A2 2 0 0 0 12 10z";
const networks = [
  [
    "nfl",
    "football/nfl",
    "NFL Network",
    "NFL",
    "#1c4f9c",
    ["nfl network"],
    ["redzone", "red zone"]
  ],
  ["redzone", "football/nfl", "NFL RedZone", "RZ", "#a8322d", ["redzone", "red zone"]],
  ["nbatv", "basketball/nba", "NBA TV", "NBA", "#8a3b1f", ["nba tv"], ["canada"]],
  ["nbatvca", "basketball/nba", "NBA TV Canada", "NBA", "#5a3a8f", ["nba tv canada"]],
  ["mlb", "baseball/mlb", "MLB Network", "MLB", "#1d6b5a", ["mlb network"], ["strike zone"]],
  ["strikezone", "baseball/mlb", "MLB Strike Zone", "SZ", "#4b5870", ["strike zone"]],
  ["nhl", "hockey/nhl", "NHL Network", "NHL", "#2f5d8a", ["nhl network"]],
  ["golf", "golf/pga", "Golf Channel", "GC", "#2e7d4f", ["golf channel"]],
  ["tennis", "tennis/atp", "Tennis Channel", "TC", "#7a8a22", ["tennis channel"]],
  ["laliga", "soccer/esp.1", "LaLiga TV", "LL", "#b5372e", ["laliga tv", "la liga tv"]],
  ["ligue1", "soccer/fra.1", "Ligue 1+", "L1", "#2a3f8f", ["ligue 1 plus"]]
].map(([id, league, name, mark, color, words, not = []]) => ({
  id,
  league,
  name,
  mark,
  color,
  words,
  not
}));
const archives = ["replay", "replays", "24 7", "classic", "vault", "encore", "highlights"];
const regions = {
  US: ["us", "usa", "united states"],
  UK: ["uk", "gb", "united kingdom"],
  CA: ["ca", "can", "canada"],
  AU: ["au", "australia"],
  IE: ["ie", "ireland"],
  OTHER: ["other"]
};
const choices = ["leagueNetworkChannels", "networkChannels", "leagueChannels"];
const idsFor = (net) => [net.id, networkKey(net.name), net.league];
const channelId = (ch) => ch?.id;
const quality = (ch) => {
  const name = norm(ch.name);
  if (/\b(4k|uhd)\b/.test(name)) return 4;
  if (/\b(fhd|1080p?)\b/.test(name)) return 3;
  return /\b(sd|480|576)\b/.test(name) ? 1 : 2;
};

function find(channels) {
  const out = new Map();
  channels.forEach((ch) => {
    if (isBanner(ch.name)) return;
    const name = ` ${networkKey(ch.name)} `;
    if (archives.some((word) => hasWord(name, word))) return;
    networks.forEach((net) => {
      if (
        !net.words.some((word) => hasWord(name, word)) ||
        net.not.some((word) => hasWord(name, word))
      )
        return;
      if (!out.has(net.id)) out.set(net.id, []);
      out.get(net.id).push(ch);
    });
  });
  return out;
}

function tiles(host, state) {
  const channels = host.repo.sportsChannels().channels;
  if (state.channels !== channels) {
    state.channels = channels;
    state.found = find(channels);
    state.byId = new Map(channels.map((ch) => [String(channelId(ch)), ch]));
  }
  const settings = host.settings();
  const region = regions[settings.channelRegion] || [];
  const rank = preferenceRank(settings);
  return networks.map((net) => {
    const matches = state.found.get(net.id) || EMPTY;
    const scoped = region.length
      ? matches.filter((ch) =>
          region.some((word) => hasWord(norm(`${ch.group || ""} ${ch.name}`), word))
        )
      : EMPTY;
    const sorted = (scoped.length ? scoped : matches)
      .slice()
      .sort((a, b) => rank(b) - rank(a) || quality(b) - quality(a));
    const ids = idsFor(net);
    const saved = choices.map((key, i) => settings[key]?.[ids[i]]);
    const picked = state.byId.get(String(saved[0])) || state.byId.get(String(saved[1]));
    const lead = picked || sorted[0];
    return { net, lead, saved, others: sorted.filter((ch) => ch !== lead) };
  });
}
const EMPTY = [];

export function networkProgramme(guide, now) {
  const current = guide.find((p) => p.start <= now && p.end > now);
  const next = guide.reduce(
    (soonest, p) => (p.start > now && (!soonest || p.start < soonest.start) ? p : soonest),
    null
  );
  return { current, next };
}

function guideLine({ current, next }, now) {
  if (current) return `Now ${titleOf(current)}${next ? ` · Next: ${titleOf(next)}` : ""}`;
  if (!next) return "No guide for this channel";
  const date = new Date(next.start);
  const day =
    date.toDateString() === new Date(now).toDateString() ? "" : `${WEEKDAYS[date.getDay()]} `;
  return `Next: ${titleOf(next)} at ${day}${formatTime(next.start)}`;
}

const notFound = "Not found in your playlists · OK to pick a channel";
function hasChannel(tile, channel) {
  return (
    channel &&
    (channelId(tile.lead) === channelId(channel) ||
      tile.others.some((c) => channelId(c) === channelId(channel)))
  );
}

function networkDetails(host, state) {
  const playing = host.playing?.()?.channel;
  const live = state.video && state.cards.find((t) => hasChannel(t, playing));
  const tile = live || (state.active ? state.cards[state.index] : null);
  if (!tile) return "";
  const { current, next } = tile.programme;
  const times = current
    ? `${formatTime(current.start)} – ${formatTime(current.end)}${next ? ` · Next: ${titleOf(next)} at ${formatTime(next.start)}` : ""}`
    : "";
  return `<small>${escapeHtml(tile.net.name)}</small>${current ? `<div class="sports-networks-now mui-strong">${escapeHtml(titleOf(current))}</div><small>${escapeHtml(times)}</small>` : ""}
    <div class="sports-networks-hints"><small>${tile.lead ? (state.video && tile !== live ? "OK plays it here · OK again for full screen" : "OK full screen") : notFound}</small><small>Hold OK: other copies · pick a channel · automatic</small></div>`;
}

function networkRows(host, state, start) {
  const playing = host.playing?.()?.channel;
  return state.cards
    .slice(start, start + 11)
    .map((tile, i) => {
      const { net, lead, others, programme } = tile;
      return `<div tabindex="-1" class="sports-networks-card mui-focusable focusable" data-zone="${ZONE}" data-pos="${start + i}">
      <div class="sports-networks-logo mui-strong" style="background:${net.color}">${escapeHtml(net.mark)}</div>
      <div class="sports-networks-text"><div class="sports-networks-name mui-strong mui-ellipsis">${escapeHtml(net.name)}</div>
      <div class="mui-ellipsis">${programme.current ? '<i class="sports-networks-dot"></i>' : ""}${escapeHtml(lead ? guideLine(programme, state.now) : notFound)}</div></div>
      ${others.length ? `<small>+${others.length} more</small>` : ""}${state.video && hasChannel(tile, playing) ? '<span class="mui-tag is-live">PLAYING</span>' : ""}</div>`;
    })
    .join("");
}

function render(host, state) {
  const now = host.now();
  const all = tiles(host, state);
  const guides = all.map((tile) => tile.lead).filter(Boolean);
  const guideKey = `${Math.floor(now / 300000)}:${guides.map(channelId).join(",")}`;
  if (guideKey !== state.guideKey) {
    state.guideKey = guideKey;
    LiveTvGuide.request(guides);
  }
  state.cards = all
    .filter((t) => t.lead)
    .concat(all.filter((t) => !t.lead))
    .map((tile) => ({
      ...tile,
      programme: networkProgramme(
        tile.lead ? LiveTvGuide.programmesFor(tile.lead) || EMPTY : EMPTY,
        now
      )
    }));
  const slot = host.videoSlot?.() || "";
  state.now = now;
  state.video = host.settings().videoWindow !== false;
  const start = Math.max(0, Math.min(state.index - 3, state.cards.length - 11));
  return `<section class="sports-networks${state.video ? " has-video" : ""}"><div class="sports-networks-list">${networkRows(host, state, start)}</div><aside class="sports-networks-side">${state.video ? `<div class="sports-networks-preview">${slot || '<div class="sports-video-slot"></div>'}</div>` : ""}<div class="sports-networks-details"></div></aside></section>`;
}

function mark(host, state, index) {
  if (index < 0 || index >= state.cards.length) return;
  const viewport = state.root?.querySelector(".sports-networks-list");
  if (!viewport) return;
  let el = viewport.querySelector(`[data-pos="${index}"]`);
  if (!el) {
    viewport.innerHTML = networkRows(
      host,
      state,
      Math.max(0, Math.min(index - 3, state.cards.length - 11))
    );
    el = viewport.querySelector(`[data-pos="${index}"]`);
  }
  state.index = index;
  state.active = true;
  host.mark(el);
  if (el.offsetTop < viewport.scrollTop) viewport.scrollTop = el.offsetTop - 6;
  else if (el.offsetTop + el.offsetHeight > viewport.scrollTop + viewport.clientHeight)
    viewport.scrollTop = el.offsetTop + el.offsetHeight - viewport.clientHeight + 6;
  const details = state.root.querySelector(".sports-networks-details");
  if (details) details.innerHTML = networkDetails(host, state);
}

function save(host, tile, field, channel) {
  const key = choices[field];
  const id = idsFor(tile.net)[field];
  const values = { ...host.settings()[key] };
  if (channel) values[id] = channelId(channel);
  else delete values[id];
  host.repo.updateSettings({ [key]: values });
  host.closeDialog();
  host.notice(
    channel ? `Saved: ${tile.net.name} uses ${channel.name}` : `${tile.net.name} is automatic again`
  );
}

function renderMenu(host, state) {
  const { tile, mode = "menu", field = 0 } = state.args;
  const { net, lead, others } = tile;
  let title = net.name;
  let sub = lead ? [lead.name, lead.group].filter(Boolean).join(" · ") : "";
  let items = [];
  if (mode === "choose") {
    title = "Choose a channel for…";
    items = tile.group.map((t) => ({
      label: t.net.name,
      run: () => switchMenu(host, state, { tile: t, mode: "pick" })
    }));
  } else if (mode === "pick" || mode === "copies") {
    title =
      mode === "copies"
        ? `Other copies of ${net.name}`
        : `Pick the channel for ${field === 2 ? leagueOf(net.league)?.name || net.name : net.name}`;
    sub =
      mode === "copies"
        ? "OK uses that copy."
        : "Select Search channels to filter by name or group.";
    const all = host.repo.sportsChannels().channels;
    const terms = norm(state.query || "")
      .split(" ")
      .filter(Boolean);
    const selected =
      mode === "copies"
        ? [lead].concat(others)
        : all.filter(
            (ch) =>
              !isBanner(ch.name) &&
              terms.every((term) => norm(`${ch.name} ${ch.group || ""}`).indexOf(term) >= 0)
          );
    items = selected.map((ch) => ({
      label: ch.name,
      detail: ch === lead ? "In use" : ch.group,
      run: () => save(host, tile, field, ch)
    }));
    if (mode === "pick")
      items.unshift({
        label: state.query ? `Search: ${state.query}` : "Search channels…",
        run: () => startSearch(host, state)
      });
  } else {
    if (lead)
      items.push({
        label: "Watch full screen",
        run: () => {
          host.closeDialog();
          host.play(lead);
        }
      });
    if (others.length)
      items.push({
        label: "Other copies",
        detail: String(others.length),
        run: () => switchMenu(host, state, { mode: "copies" })
      });
    items.push({
      label: "Pick a different channel",
      run: () => switchMenu(host, state, { mode: "pick", field: 0 })
    });
    items.push({
      label: "Use a channel for matching broadcasts…",
      run: () => switchMenu(host, state, { mode: "pick", field: 1 })
    });
    items.push({
      label: `Use a channel for ${leagueOf(net.league)?.name || net.name} games…`,
      run: () => switchMenu(host, state, { mode: "pick", field: 2 })
    });
    tile.saved.forEach((id, i) => {
      if (id != null)
        items.push({
          label: ["Back to automatic", "Reset matching broadcasts", "Reset league channel"][i],
          run: () => save(host, tile, i, null)
        });
    });
  }
  state.items = items;
  state.index = Math.max(0, Math.min(items.length - 1, state.index));
  // Window long playlists independently of the screen's asynchronous redraws.
  const start = Math.max(0, Math.min(items.length - 7, state.index - 3));
  return `<div class="sports-parity-title mui-strong">${escapeHtml(title)}</div>${sub ? `<div class="sports-parity-sub">${escapeHtml(sub)}</div>` : ""}
    ${state.editing ? `<input class="sports-networks-search" aria-label="Search channels" value="${escapeAttribute(state.query || "")}">` : ""}
    <div class="sports-networks-menu">${items
      .slice(start, start + 7)
      .map(
        (item, i) =>
          `<div tabindex="-1" class="sports-parity-row mui-focusable focusable" data-zone="dialog" data-pos="${start + i}"><span class="mui-ellipsis">${escapeHtml(item.label)}</span>${item.detail ? `<small>${escapeHtml(item.detail)}</small>` : ""}</div>`
      )
      .join(
        ""
      )}${!items.length || (mode === "pick" && items.length === 1) ? '<p class="sports-tables-msg">No channels found.</p>' : ""}</div>`;
}

function switchMenu(host, state, change) {
  state.args = { ...state.args, ...change };
  state.index = 0;
  state.query = "";
  state.editing = false;
  host.render();
}

function startSearch(host, state) {
  state.editing = true;
  host.render();
}

const menu = {
  className: "mui-drawer sports-parity-drawer sports-networks-dialog",
  render: renderMenu,
  focus(host, state, root) {
    state.menuRoot = root;
    root.classList.toggle("is-wide", ["pick", "copies"].includes(state.args.mode));
    const input = root.querySelector("input");
    if (input) {
      input.oninput = () => {
        state.query = input.value;
      };
      input.onkeydown = (event) => {
        event.stopPropagation();
        if (event.keyCode === 13 || event.keyCode === 40 || event.keyCode === 27) {
          event.preventDefault();
          state.editing = false;
          state.index = event.keyCode === 27 ? 0 : 1;
          host.render();
        }
      };
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    } else host.mark(root.querySelector(`[data-pos="${state.index}"]`));
  },
  onKey(host, code, state) {
    if (code === 13) state.items[state.index]?.run();
    else if (code === 38 || code === 40) {
      state.index = Math.max(
        0,
        Math.min(state.items.length - 1, state.index + (code === 38 ? -1 : 1))
      );
      const node = state.menuRoot?.querySelector(`[data-pos="${state.index}"]`);
      if (node) host.mark(node);
      else host.render();
    }
    return true;
  },
  onClick(host, el, state) {
    state.items[Number(el.dataset.pos)]?.run();
  }
};

function activate(host, tile, hold) {
  if (!tile) return;
  if (tile.group) host.openDialog(menu, { tile, mode: "choose" });
  else if (!tile.lead) host.openDialog(menu, { tile, mode: "pick" });
  else if (hold) host.openDialog(menu, { tile });
  else if (!host.playHere?.(tile.lead)) host.play(tile.lead);
}

function cancelHold(state) {
  clearTimeout(state.hold);
  state.hold = null;
}

registerSports("pages", {
  id: "leagueNetworks",
  label: "League Networks",
  icon: antenna,
  order: 40,
  zone: ZONE,
  enter(host, state) {
    cancelHold(state);
    state.index = state.index || 0;
  },
  render,
  focus(host, state, root) {
    state.root = root;
    mark(host, state, Math.min(state.index, state.cards.length - 1));
  },
  onBack(host, state) {
    cancelHold(state);
    return false;
  },
  onKey(host, code, state, event) {
    const tile = state.cards[state.index];
    if (!tile) return false;
    if (code === 13) {
      if (!event?.repeat && !state.hold) {
        const pos = state.index;
        state.hold = setTimeout(() => {
          state.hold = null;
          if (
            !host.isLeaving() &&
            state.root?.isConnected &&
            state.root.querySelector(`[data-pos="${pos}"].focused`)
          )
            activate(host, state.cards[pos], true);
        }, 500);
      }
      return true;
    }
    cancelHold(state);
    if (code === 38 && state.index === 0) {
      state.active = false;
      const details = state.root?.querySelector(".sports-networks-details");
      if (details) details.innerHTML = networkDetails(host, state);
      return host.toTopBar();
    }
    if (code === 38 || code === 40) {
      mark(host, state, state.index + (code === 38 ? -1 : 1));
      return true;
    }
    if (code === 37 || code === 39) return true;
    return false;
  },
  onKeyUp(host, code, state) {
    if (code !== 13 || !state.hold) return false;
    cancelHold(state);
    activate(host, state.cards[state.index], false);
    return true;
  },
  onClick(host, el, state) {
    cancelHold(state);
    mark(host, state, Number(el.dataset.pos));
    activate(host, state.cards[state.index], false);
  }
});
