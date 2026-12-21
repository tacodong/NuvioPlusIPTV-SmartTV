// Live TV (Nuvio + IPTV): a TV guide in the style of TiviMate. Channels of
// your IPTV playlist run down the left, their programmes across a timeline,
// and the focused programme is described above. Left opens the channel
// groups; OK watches. Playlists (Xtream logins or M3U links) are added on
// the TV itself under "Playlists".

import { Router } from "../../navigation/routerState.js";
import { ScreenUtils } from "../../navigation/screen.js";
import { LayoutPreferences } from "../../../data/local/layoutPreferences.js";
import { focusWithoutScroll } from "../../navigation/focusWithoutScroll.js";
import { requestAppExit } from "../../navigation/appExit.js";
import { allowDpadRepeat, resetDpadRepeat } from "../../navigation/dpadRepeatThrottle.js";
import {
  activateLegacySidebarAction,
  bindRootSidebarEvents,
  getRootSidebarNodes,
  getRootSidebarSelectedNode,
  getSidebarProfileState,
  isRootSidebarNode,
  isSelectedSidebarAction,
  renderRootSidebar,
  setLegacySidebarExpanded,
  setModernSidebarExpanded,
  setModernSidebarPillIconOnly
} from "../../components/sidebarNavigation.js";
import { renderLoadingIndicator } from "../../components/loadingIndicator.js";
import { escapeAttribute, escapeHtml } from "../home/homeUtils.js";
import { LiveTvSources, sourceLabel } from "../../../livetv/data/liveTvSources.js";
import { LiveTvRepository } from "../../../livetv/data/liveTvRepository.js";
import { LiveTvGuide } from "../../../livetv/data/liveTvGuide.js";
import { normalizeServer, xtreamFromPlaylistUrl } from "../../../livetv/data/xtreamClient.js";

const ROUTE = "liveTv";
const VISIBLE_PANEL_ROWS = 12;
// Guide geometry on the 1920 x 1080 canvas, after TiviMate's proportions.
const GUIDE_ROWS = 8;
const GRID_WIDTH = 1380;
const CHANNEL_WIDTH = 540;
const PX_PER_MIN = 320 / 30;
const CELL_GAP = 6;
const MINUTE = 60000;
const HALF_HOUR = 30 * MINUTE;
const WINDOW_MS = Math.floor(GRID_WIDTH / PX_PER_MIN) * MINUTE;
const CLOCK_MS = 30000;
const HINT_MS = 9000;
const GUIDE_REDRAW_MS = 120;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KEY = {
  ENTER: 13,
  LEFT: 37,
  UP: 38,
  RIGHT: 39,
  DOWN: 40,
  PAGE_UP: 33,
  PAGE_DOWN: 34,
  CHANNEL_UP: 427,
  CHANNEL_DOWN: 428,
  IME_DONE: 65376,
  IME_CANCEL: 65385
};

const FORMS = {
  xtream: {
    title: "Add an Xtream login",
    hint: "From your IPTV provider: the server address, username and password.",
    fields: [
      {
        key: "server",
        label: "Server address",
        placeholder: "http://example.com:8080",
        type: "url"
      },
      { key: "username", label: "Username", placeholder: "", type: "text" },
      { key: "password", label: "Password", placeholder: "", type: "password" },
      { key: "name", label: "Name (optional)", placeholder: "My IPTV", type: "text" }
    ]
  },
  m3u: {
    title: "Add an M3U playlist link",
    hint: "The playlist link from your IPTV provider (ends in .m3u, or get.php?…).",
    fields: [
      {
        key: "url",
        label: "Playlist link",
        placeholder: "http://example.com/playlist.m3u",
        type: "url"
      },
      {
        key: "epgUrl",
        label: "Guide link (optional)",
        placeholder: "Only needed if the playlist doesn't name its own guide",
        type: "url"
      },
      { key: "name", label: "Name (optional)", placeholder: "My IPTV", type: "text" }
    ]
  }
};

// Where you were, kept across trips to the player.
const memory = { sourceId: "", groupIndex: 0, channelIndex: 0, zone: "grid" };

const USE_12_HOUR = (() => {
  try {
    return /am|pm/i.test(new Date(2020, 0, 1, 13, 0).toLocaleTimeString());
  } catch (_) {
    return false;
  }
})();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function pad2(value) {
  return value < 10 ? `0${value}` : String(value);
}

function windowStart(index, total, visible) {
  return clamp(index - Math.floor(visible / 2), 0, Math.max(0, total - visible));
}

function formatTime(ms, { padHour = true } = {}) {
  const date = new Date(ms);
  const minutes = pad2(date.getMinutes());
  let hours = date.getHours();
  if (!USE_12_HOUR) return `${pad2(hours)}:${minutes}`;
  const suffix = hours < 12 ? "AM" : "PM";
  hours = hours % 12 || 12;
  return `${padHour ? pad2(hours) : hours}:${minutes} ${suffix}`;
}

function formatDateTime(ms) {
  const date = new Date(ms);
  return `${DAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}, ${formatTime(ms, { padHour: false })}`;
}

function floorHalfHour(ms) {
  const date = new Date(ms);
  date.setMinutes(date.getMinutes() < 30 ? 0 : 30, 0, 0);
  return date.getTime();
}

function minutesBetween(from, to) {
  return Math.max(0, Math.round((to - from) / MINUTE));
}

function logoHtml(channel, className) {
  if (!channel?.logo) return `<span class="${className} is-empty"></span>`;
  return `<span class="${className}"><img src="${escapeAttribute(channel.logo)}" alt="" onerror="this.style.visibility='hidden'" /></span>`;
}

export const LiveTvScreen = {
  container: null,

  async mount(_params = {}, _context = {}) {
    this.container = document.getElementById("liveTv");
    ScreenUtils.show(this.container);
    this.destroyed = false;
    this.layoutPrefs = LayoutPreferences.get();
    this.sidebarExpanded = false;
    this.pillIconOnly = false;
    this.headerIndex = 0;
    this.listIndex = 0;
    this.listColumn = 0;
    this.confirmRemoveId = "";
    this.formType = "";
    this.formIndex = 0;
    this.formValues = {};
    this.formStatus = null;
    this.loadError = "";
    this.panelIndex = 0;
    this.rowTop = 0;
    this.focusTime = Date.now();
    this.windowStart = floorHalfHour(Date.now());
    this.showHint = true;
    this.source = LiveTvSources.getActive();
    this.data = this.source ? LiveTvRepository.getLoaded(this.source.id) : null;
    this.mode = this.source ? "browse" : "playlists";
    if (this.source && memory.sourceId === this.source.id) {
      this.groupIndex = memory.groupIndex;
      this.channelIndex = memory.channelIndex;
      this.zone = memory.zone === "groups" ? "groups" : "grid";
    } else {
      this.groupIndex = 0;
      this.channelIndex = 0;
      this.zone = this.mode === "browse" ? "grid" : "list";
    }
    if (this.zone === "groups") this.panelIndex = this.groupIndex + 1;
    this.lastMainZone = this.zone;
    this.refreshGroupChannels();
    this.keepRowInView();

    this.sidebarProfile = null;
    getSidebarProfileState({ cacheOnly: true })
      .then((profile) => {
        if (profile && !this.destroyed && Router.getCurrent() === ROUTE) {
          this.sidebarProfile = profile;
        }
      })
      .catch(() => {});

    if (!this.clickBound) {
      this.clickBound = (event) => this.handleClick(event);
      this.inputBound = (event) => this.handleInput(event);
      this.container.addEventListener("click", this.clickBound);
      this.container.addEventListener("input", this.inputBound);
    }
    this.guideUnsubscribe = LiveTvGuide.subscribe(() => this.scheduleGuideRedraw());
    this.clockTimer = setInterval(() => this.onClockTick(), CLOCK_MS);
    this.hintTimer = setTimeout(() => {
      this.showHint = false;
      this.container?.querySelector(".livetv-hint")?.classList.add("is-hidden");
    }, HINT_MS);
    if (this.data) LiveTvGuide.attach(this.source, this.data);
    this.render();
    if (this.source && !this.data) void this.loadChannels();
  },

  cleanup() {
    this.destroyed = true;
    resetDpadRepeat(this);
    clearTimeout(this.redrawTimer);
    this.redrawTimer = null;
    clearTimeout(this.hintTimer);
    clearInterval(this.clockTimer);
    this.guideUnsubscribe?.();
    this.guideUnsubscribe = null;
    this.rememberPosition();
    if (this.container && this.clickBound) {
      this.container.removeEventListener("click", this.clickBound);
      this.container.removeEventListener("input", this.inputBound);
    }
    this.clickBound = null;
    this.inputBound = null;
    this.data = null;
    this.groupChannels = [];
    ScreenUtils.hide(this.container);
  },

  rememberPosition() {
    if (!this.source) return;
    memory.sourceId = this.source.id;
    memory.groupIndex = this.groupIndex;
    memory.channelIndex = this.channelIndex;
    memory.zone = this.zone === "groups" ? "groups" : "grid";
  },

  // ---- data -------------------------------------------------------------

  async loadChannels({ force = false } = {}) {
    const source = this.source;
    if (!source) return;
    this.loading = true;
    this.loadError = "";
    if (force) this.data = null;
    if (this.mode === "browse") this.render();
    try {
      const data = await LiveTvRepository.load(source, { force });
      if (this.destroyed || this.source?.id !== source.id) return;
      this.data = data;
      this.groupIndex = clamp(this.groupIndex, 0, Math.max(0, data.groups.length - 1));
      this.refreshGroupChannels();
      this.channelIndex = clamp(this.channelIndex, 0, Math.max(0, this.groupChannels.length - 1));
      this.keepRowInView();
      LiveTvGuide.attach(source, data, { force });
    } catch (error) {
      if (this.destroyed || this.source?.id !== source.id) return;
      this.data = null;
      this.loadError = String(error?.message || "Couldn't load this playlist.");
    } finally {
      if (!this.destroyed && this.source?.id === source.id) {
        this.loading = false;
        if (this.mode === "browse") {
          this.zone = this.data ? (this.zone === "groups" ? "groups" : "grid") : "header";
          this.render();
        }
      }
    }
  },

  refreshGroupChannels() {
    const group = this.data?.groups?.[this.groupIndex];
    this.groupChannels = group ? LiveTvRepository.channelsInGroup(group.id) : [];
  },

  currentChannel() {
    return this.groupChannels?.[this.channelIndex] || null;
  },

  // Keeps the focused row on screen, one row in from the edges.
  keepRowInView() {
    const total = this.groupChannels?.length || 0;
    const maxTop = Math.max(0, total - GUIDE_ROWS);
    if (this.channelIndex < this.rowTop + 1) this.rowTop = this.channelIndex - 1;
    if (this.channelIndex > this.rowTop + GUIDE_ROWS - 2) {
      this.rowTop = this.channelIndex - GUIDE_ROWS + 2;
    }
    this.rowTop = clamp(this.rowTop, 0, maxTop);
  },

  visibleChannels() {
    return (this.groupChannels || []).slice(this.rowTop, this.rowTop + GUIDE_ROWS);
  },

  // Programmes of a channel (all of them, sorted), or null while loading.
  programmesOf(channel) {
    return LiveTvGuide.programmesFor(channel);
  },

  // The programme the focus sits on in the focused row.
  focusedProgramme() {
    const list = this.programmesOf(this.currentChannel());
    const index = this.focusedProgrammeIndex(list, Math.max(this.focusTime, Date.now()));
    return index >= 0 ? list[index] : null;
  },

  focusedProgrammeIndex(list, time) {
    if (!list || !list.length) return -1;
    for (let index = 0; index < list.length; index += 1) {
      if (list[index].start <= time && list[index].end > time) return index;
    }
    for (let index = 0; index < list.length; index += 1) {
      if (list[index].start > time && list[index].start < this.windowStart + WINDOW_MS) {
        return index;
      }
    }
    return -1;
  },

  // ---- rendering --------------------------------------------------------

  isGuideView() {
    return this.mode === "browse" && Boolean(this.data);
  },

  render() {
    if (!this.container || this.destroyed) return;
    let main = "";
    if (this.mode === "form") main = this.renderForm();
    else if (this.mode === "playlists") main = this.renderPlaylists();
    else main = this.isGuideView() ? this.renderGuide() : this.renderBrowseMessage();
    this.container.innerHTML = `
      <div class="home-shell home-screen-shell livetv-shell${this.isGuideView() ? " livetv-guide-mode" : ""}">
        ${renderRootSidebar({
          selectedRoute: ROUTE,
          profile: this.sidebarProfile,
          layout: this.layoutPrefs,
          expanded: Boolean(this.sidebarExpanded),
          pillIconOnly: Boolean(this.pillIconOnly)
        })}
        <main class="home-main livetv-main">${main}</main>
      </div>
    `;
    ScreenUtils.indexFocusables(this.container);
    bindRootSidebarEvents(this.container, {
      currentRoute: ROUTE,
      onSelectedAction: () => this.focusMain(),
      onExpandSidebar: () => this.focusSidebar()
    });
    this.applyFocus();
    if (this.isGuideView()) this.requestVisibleGuide();
  },

  headerActions() {
    if (this.mode !== "browse") return [];
    const actions = [{ key: "playlists", label: "Playlists" }];
    if (this.source) actions.push({ key: "reload", label: "Try again" });
    return actions;
  },

  renderHeader(title, subtitle) {
    const actions = this.headerActions()
      .map(
        (action, index) =>
          `<button type="button" class="livetv-header-button focusable" data-zone="header" data-row="${index}" data-action="${action.key}">${escapeHtml(action.label)}</button>`
      )
      .join("");
    return `
      <header class="livetv-header">
        <div class="livetv-header-text">
          <h1 class="livetv-title">${escapeHtml(title)}</h1>
          ${subtitle ? `<p class="livetv-subtitle">${escapeHtml(subtitle)}</p>` : ""}
        </div>
        <div class="livetv-header-actions">${actions}</div>
      </header>
    `;
  },

  renderBrowseMessage() {
    const label = sourceLabel(this.source);
    const body = this.loading
      ? `<div class="livetv-message">${renderLoadingIndicator({ className: "livetv-loading" })}<p>Loading your channels…</p></div>`
      : `<div class="livetv-message"><p class="livetv-error">${escapeHtml(this.loadError || "Couldn't load this playlist.")}</p><p>Choose Try again, or Playlists to check its details.</p></div>`;
    return `${this.renderHeader("Live TV", label)}${body}`;
  },

  renderGuide() {
    return `
      <div class="livetv-guide">
        <aside class="livetv-panel" id="liveTvPanel">${this.renderPanel()}</aside>
        <div class="livetv-guide-content">
          <div class="livetv-preview" id="liveTvPreview">${this.renderPreview()}</div>
          <section class="livetv-info" id="liveTvInfo">${this.renderInfo()}</section>
          <div class="livetv-ruler" id="liveTvRuler">${this.renderRuler()}</div>
          <div class="livetv-rows" id="liveTvRows">${this.renderRows()}</div>
          <div class="livetv-now-line" id="liveTvNowLine"><span class="livetv-now-dot"></span></div>
          <div class="livetv-hint${this.showHint ? "" : " is-hidden"}">
            <div><b>OK</b>: watch</div>
            <div><b>Left</b>: show groups</div>
            <div><b>CH +/−</b>: page through channels</div>
          </div>
        </div>
      </div>
    `;
  },

  panelRows() {
    const rows = [{ kind: "action", key: "playlists", label: "Playlists" }];
    (this.data?.groups || []).forEach((group, index) => {
      rows.push({ kind: "group", index, label: group.name, count: group.count });
    });
    return rows;
  },

  renderPanel() {
    const rows = this.panelRows();
    const start = windowStart(this.panelIndex, rows.length, VISIBLE_PANEL_ROWS);
    const html = rows
      .slice(start, start + VISIBLE_PANEL_ROWS)
      .map((row, offset) => {
        const index = start + offset;
        if (row.kind === "action") {
          return `<div class="livetv-panel-row livetv-panel-action focusable" data-zone="groups" data-row="${index}">
              <span class="livetv-panel-name">${escapeHtml(row.label)}</span>
              <span class="livetv-panel-count">${escapeHtml(sourceLabel(this.source))}</span>
            </div>`;
        }
        const active = row.index === this.groupIndex ? " is-active" : "";
        return `<div class="livetv-panel-row focusable${active}" data-zone="groups" data-row="${index}">
            <span class="livetv-panel-name">${escapeHtml(row.label)}</span>
            <span class="livetv-panel-count">${row.count}</span>
          </div>`;
      })
      .join("");
    return `<div class="livetv-panel-list">${html}</div>`;
  },

  renderPreview() {
    const channel = this.currentChannel();
    if (!channel) return "";
    return `
      ${logoHtml(channel, "livetv-preview-logo")}
      <div class="livetv-preview-caption">Press OK to watch</div>
    `;
  },

  renderInfo() {
    const channel = this.currentChannel();
    if (!channel) {
      return `<h2 class="livetv-info-title">No channels in this group</h2>`;
    }
    const now = Date.now();
    const programme = this.focusedProgramme();
    const group = this.data?.groups?.[this.groupIndex]?.name || "";
    let meta = "";
    let description = "";
    if (programme) {
      const live = programme.start <= now && programme.end > now;
      const total = Math.max(1, programme.end - programme.start);
      const progress = live ? clamp(((now - programme.start) / total) * 100, 0, 100) : 0;
      const minutes = live
        ? minutesBetween(now, programme.end)
        : minutesBetween(programme.start, programme.end);
      meta = `
        <span>${formatTime(programme.start)} — ${formatTime(programme.end)}</span>
        ${live ? `<span class="livetv-info-progress"><span style="width:${progress.toFixed(1)}%"></span></span>` : ""}
        <span>${minutes} min</span>
      `;
      const subtitle =
        programme.subtitle && programme.subtitle.toLowerCase() !== programme.title.toLowerCase()
          ? programme.subtitle
          : "";
      description = [subtitle, programme.description].filter(Boolean).join(" · ");
    } else {
      description = this.guideStatusText(channel);
    }
    const title = programme ? programme.title : channel.name;
    const channelLabel = channel.number ? `${channel.number}  ${channel.name}` : channel.name;
    return `
      <div class="livetv-info-side">
        <div class="livetv-info-channel">${escapeHtml(channelLabel)}</div>
        <div class="livetv-info-group">${escapeHtml(group)}</div>
      </div>
      <h2 class="livetv-info-title">${escapeHtml(title)}</h2>
      ${meta ? `<div class="livetv-info-meta">${meta}</div>` : ""}
      ${description ? `<p class="livetv-info-description">${escapeHtml(description)}</p>` : ""}
    `;
  },

  guideStatusText(channel) {
    const status = LiveTvGuide.status();
    if (!status || status.kind === "none") {
      return "No programme information. Add a guide link to this playlist to fill in the guide.";
    }
    if (status.status === "error") return `Guide: ${status.error}`;
    if (this.programmesOf(channel) === null) return "Loading the guide…";
    return "No programme information";
  },

  renderRuler() {
    const labels = [];
    for (let time = this.windowStart; time < this.windowStart + WINDOW_MS; time += HALF_HOUR) {
      const left = CHANNEL_WIDTH + ((time - this.windowStart) / MINUTE) * PX_PER_MIN;
      labels.push(
        `<span class="livetv-ruler-label" style="left:${Math.round(left)}px">${formatTime(time)}</span>`
      );
    }
    return `<span class="livetv-ruler-date">${escapeHtml(formatDateTime(Date.now()))}</span>${labels.join("")}`;
  },

  renderRows() {
    const channels = this.visibleChannels();
    if (!channels.length) {
      return `<div class="livetv-empty">No channels in this group.</div>`;
    }
    const focused = this.focusedProgramme();
    return channels
      .map((channel, offset) => this.renderRow(channel, this.rowTop + offset, focused))
      .join("");
  },

  renderRow(channel, index, focused) {
    const isFocusedRow = index === this.channelIndex;
    return `<div class="livetv-row${isFocusedRow ? " is-focused" : ""}" data-channel="${escapeAttribute(channel.id)}">
        <div class="livetv-row-channel" data-zone="channel" data-row="${index}">
          <span class="livetv-row-number">${escapeHtml(channel.number || String(index + 1))}</span>
          ${logoHtml(channel, "livetv-row-logo")}
          <span class="livetv-row-name">${escapeHtml(channel.name)}</span>
        </div>
        <div class="livetv-row-programmes">${this.renderCells(channel, index, focused)}</div>
      </div>`;
  },

  renderCells(channel, index, focused) {
    const now = Date.now();
    const from = this.windowStart;
    const to = from + WINDOW_MS;
    const isFocusedRow = index === this.channelIndex;
    const list = this.programmesOf(channel);
    let cells = "";
    (list || []).forEach((programme, programmeIndex) => {
      if (programme.end <= from || programme.start >= to) return;
      const left = Math.max(0, ((programme.start - from) / MINUTE) * PX_PER_MIN);
      const right = Math.min(GRID_WIDTH, ((programme.end - from) / MINUTE) * PX_PER_MIN);
      const width = Math.round(right - left - CELL_GAP);
      if (width < 2) return;
      let classes = "livetv-cell focusable";
      if (programme.end <= now) classes += " is-past";
      if (isFocusedRow && programme === focused) classes += " is-current";
      const title = width > 40 ? escapeHtml(programme.title) : "";
      cells += `<div class="${classes}" data-zone="grid" data-row="${index}" data-cell="${programmeIndex}" style="left:${Math.round(left)}px;width:${width}px"><span>${title}</span></div>`;
    });
    if (!cells) {
      const text = list === null ? "Loading…" : channel.name;
      const current = isFocusedRow ? " is-current" : "";
      return `<div class="livetv-cell livetv-cell-empty focusable${current}" data-zone="grid" data-row="${index}" data-cell="-1" style="left:0;width:${GRID_WIDTH - CELL_GAP}px"><span>${escapeHtml(text)}</span></div>`;
    }
    if (isFocusedRow && !focused) {
      // Nothing on in this window: put the focus on the row's first block.
      cells = cells.replace("livetv-cell focusable", "livetv-cell focusable is-current");
    }
    return cells;
  },

  // Updates the rows in place. Rows that stay on screen keep their element,
  // so channel logos aren't fetched again on every key press.
  updateRows(rows) {
    const channels = this.visibleChannels();
    if (!channels.length) {
      rows.innerHTML = this.renderRows();
      return;
    }
    const existing = {};
    Array.prototype.forEach.call(rows.querySelectorAll(".livetv-row"), (node) => {
      existing[node.getAttribute("data-channel")] = node;
    });
    const focused = this.focusedProgramme();
    const fragment = document.createDocumentFragment();
    channels.forEach((channel, offset) => {
      const index = this.rowTop + offset;
      let node = existing[channel.id];
      if (node) {
        delete existing[channel.id];
        node.className = `livetv-row${index === this.channelIndex ? " is-focused" : ""}`;
        node.querySelector(".livetv-row-channel").setAttribute("data-row", String(index));
        node.querySelector(".livetv-row-number").textContent = channel.number || String(index + 1);
        node.querySelector(".livetv-row-programmes").innerHTML = this.renderCells(
          channel,
          index,
          focused
        );
      } else {
        const holder = document.createElement("div");
        holder.innerHTML = this.renderRow(channel, index, focused);
        node = holder.firstElementChild;
      }
      fragment.appendChild(node);
    });
    while (rows.firstChild) rows.removeChild(rows.firstChild);
    rows.appendChild(fragment);
  },

  positionNowLine() {
    const line = this.container?.querySelector("#liveTvNowLine");
    if (!line) return;
    const offset = ((Date.now() - this.windowStart) / MINUTE) * PX_PER_MIN;
    if (offset < 0 || offset > GRID_WIDTH) {
      line.style.display = "none";
      return;
    }
    line.style.display = "";
    line.style.left = `${Math.round(CHANNEL_WIDTH + offset)}px`;
  },

  // Redraws the guide in place: rows, info, preview and timeline.
  updateGuide({ panel = false } = {}) {
    if (!this.isGuideView() || !this.container) return;
    const rows = this.container.querySelector("#liveTvRows");
    if (!rows) {
      this.render();
      return;
    }
    this.updateRows(rows);
    const info = this.container.querySelector("#liveTvInfo");
    if (info) info.innerHTML = this.renderInfo();
    const preview = this.container.querySelector("#liveTvPreview");
    const channelId = this.currentChannel()?.id || "";
    if (preview && preview.getAttribute("data-channel") !== channelId) {
      preview.setAttribute("data-channel", channelId);
      preview.innerHTML = this.renderPreview();
    }
    const ruler = this.container.querySelector("#liveTvRuler");
    if (ruler) ruler.innerHTML = this.renderRuler();
    if (panel) {
      const node = this.container.querySelector("#liveTvPanel");
      if (node) node.innerHTML = this.renderPanel();
    }
    this.container.querySelectorAll(".livetv-guide .focusable").forEach((node) => {
      node.tabIndex = 0;
    });
    this.applyFocus();
    this.requestVisibleGuide();
  },

  requestVisibleGuide() {
    const channels = (this.groupChannels || []).slice(
      Math.max(0, this.rowTop - 2),
      this.rowTop + GUIDE_ROWS * 2
    );
    LiveTvGuide.request(channels);
    this.positionNowLine();
  },

  scheduleGuideRedraw() {
    if (this.destroyed || this.redrawTimer) return;
    this.redrawTimer = setTimeout(() => {
      this.redrawTimer = null;
      if (!this.destroyed) this.updateGuide();
    }, GUIDE_REDRAW_MS);
  },

  onClockTick() {
    if (this.destroyed || !this.isGuideView()) return;
    const floor = floorHalfHour(Date.now());
    if (this.windowStart < floor) this.windowStart = floor;
    this.updateGuide();
  },

  playlistRows() {
    const rows = LiveTvSources.list().map((source) => ({ kind: "source", source }));
    rows.push({ kind: "add", type: "xtream", label: "+ Add an Xtream login" });
    rows.push({ kind: "add", type: "m3u", label: "+ Add an M3U playlist link" });
    if (this.source) {
      rows.push({ kind: "reload", label: "Reload channels and guide" });
      rows.push({ kind: "back", label: "Back to the guide" });
    }
    return rows;
  },

  renderPlaylists() {
    const rows = this.playlistRows();
    const activeId = this.source?.id || "";
    const html = rows
      .map((row, index) => {
        if (row.kind === "source") {
          const source = row.source;
          const kind = source.type === "xtream" ? "Xtream login" : "M3U link";
          const removing = this.confirmRemoveId === source.id;
          return `<div class="livetv-playlist-row">
              <div class="livetv-list-button focusable" data-zone="list" data-row="${index}" data-col="0">
                <span class="livetv-playlist-name">${escapeHtml(sourceLabel(source))}</span>
                <span class="livetv-muted">${escapeHtml(kind)}${source.id === activeId ? " · in use" : ""}</span>
              </div>
              <div class="livetv-list-button livetv-remove-button focusable${removing ? " is-warning" : ""}" data-zone="list" data-row="${index}" data-col="1">${removing ? "Press OK again to remove" : "Remove"}</div>
            </div>`;
        }
        return `<div class="livetv-playlist-row">
            <div class="livetv-list-button focusable" data-zone="list" data-row="${index}" data-col="0">${escapeHtml(row.label)}</div>
          </div>`;
      })
      .join("");
    const intro = LiveTvSources.list().length
      ? "Choose the playlist to watch, or add another."
      : "Add your IPTV playlist to start watching. You only need to do this once on this TV.";
    return `
      ${this.renderHeader("Live TV playlists", intro)}
      <div class="livetv-playlists">${html}</div>
    `;
  },

  formRows() {
    const form = FORMS[this.formType];
    if (!form) return [];
    return [
      ...form.fields.map((field) => ({ kind: "field", field })),
      { kind: "button", action: "save", label: "Save" },
      { kind: "button", action: "cancel", label: "Cancel" }
    ];
  },

  renderForm() {
    const form = FORMS[this.formType];
    if (!form) return "";
    const rows = this.formRows()
      .map((row, index) => {
        if (row.kind === "field") {
          const { field } = row;
          return `<div class="livetv-form-row focusable" data-zone="form" data-row="${index}">
              <label class="livetv-form-label">${escapeHtml(field.label)}</label>
              <input class="livetv-form-input" data-field="${field.key}" type="${field.type === "password" ? "password" : field.type === "url" ? "url" : "text"}"
                     autocomplete="off" autocapitalize="none" spellcheck="false" dir="ltr" tabindex="-1"
                     placeholder="${escapeAttribute(field.placeholder)}" value="${escapeAttribute(this.formValues[field.key] || "")}" />
            </div>`;
        }
        return `<div class="livetv-form-row livetv-form-button focusable" data-zone="form" data-row="${index}" data-action="${row.action}">${escapeHtml(row.label)}</div>`;
      })
      .join("");
    const status = this.formStatus
      ? `<p class="livetv-form-status ${this.formStatus.kind === "error" ? "livetv-error" : ""}">${escapeHtml(this.formStatus.text)}</p>`
      : "";
    return `
      ${this.renderHeader(form.title, form.hint)}
      <div class="livetv-form">${rows}${status}</div>
    `;
  },

  // ---- focus ------------------------------------------------------------

  isSidebarNode(node) {
    return isRootSidebarNode(node);
  },

  setShellState() {
    const shell = this.container?.querySelector(".livetv-shell");
    if (!shell) return;
    const guide = this.isGuideView();
    shell.classList.toggle("livetv-groups-open", guide && this.zone === "groups");
    shell.classList.toggle("livetv-sidebar-open", guide && this.zone === "sidebar");
  },

  focusTarget() {
    const main = this.container?.querySelector(".livetv-main");
    if (!main) return null;
    if (this.zone === "header") {
      return main.querySelector(`[data-zone="header"][data-row="${this.headerIndex}"]`);
    }
    if (this.zone === "groups") {
      return main.querySelector(`[data-zone="groups"][data-row="${this.panelIndex}"]`);
    }
    if (this.zone === "grid") {
      return main.querySelector(".livetv-cell.is-current");
    }
    if (this.zone === "list") {
      return (
        main.querySelector(
          `[data-zone="list"][data-row="${this.listIndex}"][data-col="${this.listColumn}"]`
        ) || main.querySelector(`[data-zone="list"][data-row="${this.listIndex}"][data-col="0"]`)
      );
    }
    if (this.zone === "form") {
      return main.querySelector(`[data-zone="form"][data-row="${this.formIndex}"]`);
    }
    return null;
  },

  applyFocus() {
    if (!this.container) return;
    this.setShellState();
    if (this.zone === "sidebar") {
      this.focusSidebar();
      return;
    }
    let target = this.focusTarget();
    if (!target) {
      // Fall back to whatever exists on this page.
      const main = this.container.querySelector(".livetv-main");
      target =
        main?.querySelector('[data-zone="list"]') ||
        main?.querySelector('[data-zone="form"]') ||
        main?.querySelector('[data-zone="header"]') ||
        null;
      if (target) {
        this.zone = target.dataset.zone;
        const index = Number(target.dataset.row || 0);
        if (this.zone === "header") this.headerIndex = index;
        if (this.zone === "list") this.listIndex = index;
        if (this.zone === "form") this.formIndex = index;
        this.setShellState();
      }
    }
    this.container.querySelectorAll(".focusable.focused").forEach((node) => {
      if (node !== target) node.classList.remove("focused");
    });
    if (!target) return;
    target.classList.add("focused");
    focusWithoutScroll(target);
    this.lastMainZone = this.zone;
    if (!this.layoutPrefs?.modernSidebar) {
      setLegacySidebarExpanded(this.container, false);
    }
  },

  focusSidebar() {
    this.zone = "sidebar";
    this.setShellState();
    if (this.layoutPrefs?.modernSidebar && !this.sidebarExpanded) {
      this.sidebarExpanded = true;
      setModernSidebarExpanded(this.container, true);
    }
    const target =
      getRootSidebarSelectedNode(this.container, this.layoutPrefs) ||
      getRootSidebarNodes(this.container, this.layoutPrefs)[0] ||
      null;
    if (!target) return false;
    this.setSidebarFocus(target);
    return true;
  },

  setSidebarFocus(node) {
    this.container.querySelectorAll(".focusable.focused").forEach((entry) => {
      if (entry !== node) entry.classList.remove("focused");
    });
    node.classList.add("focused");
    focusWithoutScroll(node);
    if (!this.layoutPrefs?.modernSidebar) {
      setLegacySidebarExpanded(this.container, true);
    }
  },

  focusMain() {
    if (this.layoutPrefs?.modernSidebar && this.sidebarExpanded) {
      this.sidebarExpanded = false;
      setModernSidebarExpanded(this.container, false);
    }
    if (this.lastMainZone && this.lastMainZone !== "sidebar") {
      this.zone = this.lastMainZone;
    } else {
      this.zone = this.isGuideView() ? "grid" : "list";
    }
    this.applyFocus();
  },

  onSidebarReselect() {
    this.focusMain();
  },

  // ---- actions ----------------------------------------------------------

  play() {
    const channel = this.currentChannel();
    const params = LiveTvRepository.playbackParams(this.source, channel);
    if (!params) return;
    this.rememberPosition();
    Router.navigate("player", params);
  },

  refreshPanel() {
    const panel = this.container?.querySelector("#liveTvPanel");
    if (!panel) return;
    panel.innerHTML = this.renderPanel();
    panel.querySelectorAll(".focusable").forEach((node) => {
      node.tabIndex = 0;
    });
  },

  openGroups() {
    this.zone = "groups";
    this.panelIndex = this.groupIndex + 1;
    this.refreshPanel();
    this.applyFocus();
  },

  closeGroups() {
    this.zone = "grid";
    this.applyFocus();
  },

  selectGroup(index) {
    const groups = this.data?.groups || [];
    if (!groups.length) return;
    const next = clamp(index, 0, groups.length - 1);
    if (next !== this.groupIndex) {
      this.groupIndex = next;
      this.channelIndex = 0;
      this.rowTop = 0;
      this.refreshGroupChannels();
    }
    this.zone = "grid";
    this.updateGuide({ panel: true });
  },

  moveRow(delta) {
    const total = this.groupChannels?.length || 0;
    if (!total) return;
    const next = clamp(this.channelIndex + delta, 0, total - 1);
    if (next === this.channelIndex) return;
    this.channelIndex = next;
    this.keepRowInView();
    this.updateGuide();
  },

  // Right: the next programme, moving the timeline along when needed.
  moveProgrammeRight() {
    const list = this.programmesOf(this.currentChannel());
    if (!list || !list.length) return;
    const now = Date.now();
    const index = this.focusedProgrammeIndex(list, Math.max(this.focusTime, now));
    const next = index >= 0 ? list[index + 1] : list.find((entry) => entry.start > now);
    if (!next) return;
    this.focusTime = next.start;
    if (next.start >= this.windowStart + WINDOW_MS - HALF_HOUR) {
      this.windowStart = Math.max(floorHalfHour(now), floorHalfHour(next.start) - HALF_HOUR);
    }
    this.updateGuide();
  },

  // Left: the previous programme, or the groups from what's on now.
  moveProgrammeLeft() {
    const list = this.programmesOf(this.currentChannel());
    const now = Date.now();
    const index = this.focusedProgrammeIndex(list, Math.max(this.focusTime, now));
    const current = index >= 0 ? list[index] : null;
    if (!current || current.start <= now || index === 0) {
      this.focusTime = now;
      if (this.windowStart !== floorHalfHour(now)) {
        this.windowStart = floorHalfHour(now);
        this.updateGuide();
      }
      this.openGroups();
      return;
    }
    const previous = list[index - 1];
    this.focusTime = Math.max(previous.start, now);
    if (previous.start < this.windowStart) {
      this.windowStart = Math.max(floorHalfHour(now), floorHalfHour(previous.start));
    }
    this.updateGuide();
  },

  openPlaylists() {
    this.mode = "playlists";
    this.zone = "list";
    this.listIndex = 0;
    this.listColumn = 0;
    this.confirmRemoveId = "";
    this.render();
  },

  openBrowse() {
    this.mode = "browse";
    this.zone = this.data ? "grid" : "header";
    this.render();
  },

  useSource(source) {
    if (!source) return;
    const changed = source.id !== this.source?.id;
    LiveTvSources.setActive(source.id);
    this.source = source;
    if (changed) {
      LiveTvRepository.forget();
      LiveTvGuide.forget();
      this.data = null;
      this.groupIndex = 0;
      this.channelIndex = 0;
      this.rowTop = 0;
      this.groupChannels = [];
    }
    this.openBrowse();
    if (!this.data) void this.loadChannels();
  },

  openForm(type) {
    this.mode = "form";
    this.formType = type;
    this.formIndex = 0;
    this.formValues = {};
    this.formStatus = null;
    this.zone = "form";
    this.render();
  },

  activateListRow() {
    const row = this.playlistRows()[this.listIndex];
    if (!row) return;
    if (row.kind === "add") {
      this.openForm(row.type);
      return;
    }
    if (row.kind === "back") {
      this.openBrowse();
      return;
    }
    if (row.kind === "reload") {
      this.mode = "browse";
      this.zone = "grid";
      void this.loadChannels({ force: true });
      return;
    }
    if (this.listColumn === 1) {
      if (this.confirmRemoveId !== row.source.id) {
        this.confirmRemoveId = row.source.id;
        this.render();
        return;
      }
      LiveTvSources.remove(row.source.id);
      this.confirmRemoveId = "";
      if (this.source?.id === row.source.id) {
        LiveTvRepository.forget();
        LiveTvGuide.forget();
        this.source = LiveTvSources.getActive();
        this.data = null;
        this.groupIndex = 0;
        this.channelIndex = 0;
        this.rowTop = 0;
        this.groupChannels = [];
      }
      this.listColumn = 0;
      this.listIndex = clamp(this.listIndex, 0, this.playlistRows().length - 1);
      this.render();
      return;
    }
    this.useSource(row.source);
  },

  activeInput() {
    const active = document.activeElement;
    return active && active.tagName === "INPUT" && this.container?.contains(active) ? active : null;
  },

  handleInput(event) {
    const input = event?.target;
    if (input?.dataset?.field) {
      this.formValues[input.dataset.field] = input.value;
    }
  },

  closeInput(input) {
    if (!input) return;
    this.formValues[input.dataset.field] = input.value;
    input.blur();
    this.applyFocus();
  },

  activateFormRow() {
    const row = this.formRows()[this.formIndex];
    if (!row) return;
    if (row.kind === "field") {
      const input = this.focusTarget()?.querySelector("input");
      if (input) {
        input.focus();
        try {
          const end = input.value.length;
          input.setSelectionRange(end, end);
        } catch (_) {
          // Some input types don't support a caret position.
        }
      }
      return;
    }
    if (row.action === "cancel") {
      this.mode = "playlists";
      this.zone = "list";
      this.render();
      return;
    }
    void this.saveForm();
  },

  async saveForm() {
    if (this.saving) return;
    const values = {};
    Object.keys(this.formValues).forEach((key) => {
      values[key] = String(this.formValues[key] || "").trim();
    });
    let source = null;
    if (this.formType === "xtream") {
      if (!values.server || !values.username || !values.password) {
        this.formStatus = {
          kind: "error",
          text: "Fill in the server address, username and password."
        };
        this.render();
        return;
      }
      source = {
        type: "xtream",
        name: values.name || "",
        server: normalizeServer(values.server),
        username: values.username,
        password: values.password
      };
    } else {
      if (!/^https?:\/\//i.test(values.url || "")) {
        this.formStatus = {
          kind: "error",
          text: "Enter the full playlist link, starting with http:// or https://."
        };
        this.render();
        return;
      }
      if (values.epgUrl && !/^https?:\/\//i.test(values.epgUrl)) {
        this.formStatus = {
          kind: "error",
          text: "Enter the full guide link, starting with http:// or https://, or leave it empty."
        };
        this.render();
        return;
      }
      const xtream = xtreamFromPlaylistUrl(values.url);
      source = xtream
        ? { type: "xtream", name: values.name || "", ...xtream }
        : { type: "m3u", name: values.name || "", url: values.url };
      if (!xtream && values.epgUrl) source.epgUrl = values.epgUrl;
    }
    this.saving = true;
    this.formStatus = { kind: "info", text: "Checking with your provider…" };
    this.render();
    try {
      await LiveTvRepository.verify(source);
    } catch (error) {
      this.saving = false;
      if (this.destroyed) return;
      this.formStatus = {
        kind: "error",
        text: String(error?.message || "That didn't work. Check the details.")
      };
      this.render();
      return;
    }
    this.saving = false;
    if (this.destroyed) return;
    const saved = LiveTvSources.add(source);
    this.source = null;
    this.useSource(saved);
  },

  async handleClick(event) {
    const target = event?.target?.closest?.("[data-zone]");
    if (!target || !this.container?.contains(target)) return;
    const zone = target.dataset.zone;
    const index = Number(target.dataset.row || 0);
    if (zone === "header") {
      this.zone = "header";
      this.headerIndex = index;
      this.runHeaderAction();
    } else if (zone === "groups") {
      this.panelIndex = index;
      this.activatePanelRow();
    } else if (zone === "grid" || zone === "channel") {
      if (index === this.channelIndex && this.zone === "grid") {
        this.play();
        return;
      }
      this.zone = "grid";
      this.channelIndex = index;
      const list = this.programmesOf(this.currentChannel());
      const cell = list?.[Number(target.dataset.cell)];
      if (zone === "grid" && cell) this.focusTime = Math.max(cell.start, Date.now());
      this.keepRowInView();
      this.updateGuide();
    } else if (zone === "list") {
      this.zone = "list";
      this.listIndex = index;
      this.listColumn = Number(target.dataset.col || 0);
      this.activateListRow();
    } else if (zone === "form") {
      this.zone = "form";
      this.formIndex = index;
      if (event.target?.tagName !== "INPUT") this.activateFormRow();
    }
  },

  activatePanelRow() {
    const row = this.panelRows()[this.panelIndex];
    if (!row) return;
    if (row.kind === "action") {
      this.openPlaylists();
      return;
    }
    this.selectGroup(row.index);
  },

  runHeaderAction() {
    const action = this.headerActions()[this.headerIndex]?.key;
    if (action === "playlists") this.openPlaylists();
    if (action === "reload") void this.loadChannels({ force: true });
  },

  // ---- keys -------------------------------------------------------------

  consumeBackRequest() {
    const input = this.activeInput();
    if (input) {
      this.closeInput(input);
      return true;
    }
    if (this.mode === "form") {
      this.mode = "playlists";
      this.zone = "list";
      this.render();
      return true;
    }
    if (this.mode === "playlists" && this.source) {
      this.openBrowse();
      return true;
    }
    if (this.zone === "grid") {
      this.openGroups();
      return true;
    }
    if (this.zone === "sidebar") {
      requestAppExit();
      return true;
    }
    this.focusSidebar();
    return true;
  },

  onKeyDown(event) {
    if (!this.container) return;
    const code = Number(event?.keyCode || 0);

    const input = this.activeInput();
    if (input) {
      if (code === KEY.ENTER || code === KEY.IME_DONE || code === KEY.IME_CANCEL) {
        event?.preventDefault?.();
        this.closeInput(input);
        return;
      }
      if (code !== KEY.UP && code !== KEY.DOWN) return;
      this.closeInput(input);
    }

    if (this.layoutPrefs?.modernSidebar && !this.sidebarExpanded) {
      if (code === KEY.DOWN) {
        this.pillIconOnly = true;
        setModernSidebarPillIconOnly(this.container, true);
      } else if (code === KEY.UP) {
        this.pillIconOnly = false;
        setModernSidebarPillIconOnly(this.container, false);
      }
    }

    if (this.zone === "sidebar") {
      const focused = this.container.querySelector(".focusable.focused");
      if (code === KEY.UP || code === KEY.DOWN) {
        event?.preventDefault?.();
        const nodes = getRootSidebarNodes(this.container, this.layoutPrefs).filter(
          (node) => node.isConnected
        );
        const index = nodes.indexOf(focused);
        const next = nodes[clamp(index + (code === KEY.UP ? -1 : 1), 0, nodes.length - 1)];
        if (next) this.setSidebarFocus(next);
        return;
      }
      if (code === KEY.RIGHT) {
        event?.preventDefault?.();
        this.focusMain();
        return;
      }
      if (code === KEY.ENTER && focused && this.isSidebarNode(focused)) {
        event?.preventDefault?.();
        const action = String(focused.dataset.action || "");
        activateLegacySidebarAction(action, ROUTE);
        if (isSelectedSidebarAction(action, ROUTE)) this.focusMain();
      }
      return;
    }

    if (
      [KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(code) &&
      !allowDpadRepeat(this, event, { horizontalMs: 120, verticalMs: 70 })
    ) {
      event?.preventDefault?.();
      return;
    }

    let handled = false;
    if (this.mode === "form") handled = this.onFormKey(code);
    else if (this.mode === "playlists") handled = this.onPlaylistKey(code);
    else if (this.zone === "header") handled = this.onHeaderKey(code);
    else if (this.zone === "groups") handled = this.onPanelKey(code);
    else if (this.isGuideView()) handled = this.onGridKey(code);
    if (handled) event?.preventDefault?.();
  },

  onKeyUp(event) {
    if ([KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(Number(event?.keyCode || 0))) {
      resetDpadRepeat(this);
    }
  },

  onHeaderKey(code) {
    const count = this.headerActions().length;
    if (code === KEY.LEFT) {
      if (this.headerIndex > 0) {
        this.headerIndex -= 1;
        this.applyFocus();
      } else {
        this.focusSidebar();
      }
      return true;
    }
    if (code === KEY.RIGHT) {
      this.headerIndex = clamp(this.headerIndex + 1, 0, Math.max(0, count - 1));
      this.applyFocus();
      return true;
    }
    if (code === KEY.ENTER) {
      this.runHeaderAction();
      return true;
    }
    return code === KEY.UP || code === KEY.DOWN;
  },

  onPanelKey(code) {
    const rows = this.panelRows();
    const page = VISIBLE_PANEL_ROWS - 1;
    let next = this.panelIndex;
    if (code === KEY.UP) next -= 1;
    else if (code === KEY.DOWN) next += 1;
    else if (code === KEY.PAGE_UP || code === KEY.CHANNEL_UP) next -= page;
    else if (code === KEY.PAGE_DOWN || code === KEY.CHANNEL_DOWN) next += page;
    else if (code === KEY.ENTER || code === KEY.RIGHT) {
      if (code === KEY.RIGHT && rows[this.panelIndex]?.kind === "action") {
        this.closeGroups();
      } else {
        this.activatePanelRow();
      }
      return true;
    } else if (code === KEY.LEFT) {
      this.focusSidebar();
      return true;
    } else {
      return false;
    }
    next = clamp(next, 0, rows.length - 1);
    if (next !== this.panelIndex) {
      this.panelIndex = next;
      this.refreshPanel();
      this.applyFocus();
    }
    return true;
  },

  onGridKey(code) {
    if (code === KEY.UP) {
      this.moveRow(-1);
      return true;
    }
    if (code === KEY.DOWN) {
      this.moveRow(1);
      return true;
    }
    if (code === KEY.PAGE_UP || code === KEY.CHANNEL_UP) {
      this.moveRow(-GUIDE_ROWS);
      return true;
    }
    if (code === KEY.PAGE_DOWN || code === KEY.CHANNEL_DOWN) {
      this.moveRow(GUIDE_ROWS);
      return true;
    }
    if (code === KEY.LEFT) {
      this.moveProgrammeLeft();
      return true;
    }
    if (code === KEY.RIGHT) {
      this.moveProgrammeRight();
      return true;
    }
    if (code === KEY.ENTER) {
      this.play();
      return true;
    }
    return false;
  },

  onPlaylistKey(code) {
    const rows = this.playlistRows();
    const row = rows[this.listIndex];
    if (code === KEY.UP || code === KEY.DOWN) {
      this.listIndex = clamp(this.listIndex + (code === KEY.UP ? -1 : 1), 0, rows.length - 1);
      if (rows[this.listIndex]?.kind !== "source") this.listColumn = 0;
      if (this.confirmRemoveId) {
        this.confirmRemoveId = "";
        this.render();
      } else {
        this.applyFocus();
      }
      return true;
    }
    if (code === KEY.RIGHT && row?.kind === "source" && this.listColumn === 0) {
      this.listColumn = 1;
      this.applyFocus();
      return true;
    }
    if (code === KEY.LEFT) {
      if (this.listColumn === 1) {
        this.listColumn = 0;
        this.confirmRemoveId = "";
        this.render();
      } else {
        this.focusSidebar();
      }
      return true;
    }
    if (code === KEY.ENTER) {
      this.activateListRow();
      return true;
    }
    return false;
  },

  onFormKey(code) {
    const rows = this.formRows();
    if (code === KEY.UP || code === KEY.DOWN) {
      this.formIndex = clamp(this.formIndex + (code === KEY.UP ? -1 : 1), 0, rows.length - 1);
      this.applyFocus();
      return true;
    }
    if (code === KEY.LEFT) {
      this.focusSidebar();
      return true;
    }
    if (code === KEY.ENTER) {
      this.activateFormRow();
      return true;
    }
    return code === KEY.RIGHT;
  }
};
