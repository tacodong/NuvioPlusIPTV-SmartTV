// Live TV (Nuvio + IPTV): browse the channels of your IPTV playlist by group,
// see what's on now and next, and watch. Playlists (Xtream logins or M3U
// links) are added on the TV itself under "Playlists".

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
import { normalizeServer, xtreamFromPlaylistUrl } from "../../../livetv/data/xtreamClient.js";

const ROUTE = "liveTv";
const VISIBLE_GROUPS = 11;
const VISIBLE_CHANNELS = 10;
const EPG_DELAY_MS = 350;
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
      { key: "name", label: "Name (optional)", placeholder: "My IPTV", type: "text" }
    ]
  }
};

// Where you were, kept across trips to the player.
const memory = { sourceId: "", groupIndex: 0, channelIndex: 0, zone: "channels" };

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function windowStart(index, total, visible) {
  return clamp(index - Math.floor(visible / 2), 0, Math.max(0, total - visible));
}

function formatClock(ms) {
  const date = new Date(ms);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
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
    this.epg = null;
    this.loadError = "";
    this.source = LiveTvSources.getActive();
    this.data = this.source ? LiveTvRepository.getLoaded(this.source.id) : null;
    this.mode = this.source ? "browse" : "playlists";
    if (this.source && memory.sourceId === this.source.id) {
      this.groupIndex = memory.groupIndex;
      this.channelIndex = memory.channelIndex;
      this.zone = memory.zone === "groups" ? "groups" : "channels";
    } else {
      this.groupIndex = 0;
      this.channelIndex = 0;
      this.zone = this.mode === "browse" ? "channels" : "list";
    }
    this.lastMainZone = this.zone;
    this.refreshGroupChannels();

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
    this.render();
    if (this.source && !this.data) {
      void this.loadChannels();
    } else if (this.data) {
      this.scheduleEpg();
    }
  },

  cleanup() {
    this.destroyed = true;
    resetDpadRepeat(this);
    clearTimeout(this.epgTimer);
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
    memory.zone = this.zone === "groups" ? "groups" : "channels";
  },

  // ---- data -------------------------------------------------------------

  async loadChannels({ force = false } = {}) {
    const source = this.source;
    if (!source) return;
    this.loading = true;
    this.loadError = "";
    if (this.mode === "browse") this.render();
    try {
      const data = await LiveTvRepository.load(source, { force });
      if (this.destroyed || this.source?.id !== source.id) return;
      this.data = data;
      this.groupIndex = clamp(this.groupIndex, 0, Math.max(0, data.groups.length - 1));
      this.refreshGroupChannels();
      this.channelIndex = clamp(this.channelIndex, 0, Math.max(0, this.groupChannels.length - 1));
    } catch (error) {
      if (this.destroyed || this.source?.id !== source.id) return;
      this.data = null;
      this.loadError = String(error?.message || "Couldn't load this playlist.");
    } finally {
      if (!this.destroyed && this.source?.id === source.id) {
        this.loading = false;
        if (this.mode === "browse") {
          if (!this.data) this.zone = "header";
          this.render();
          this.scheduleEpg();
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

  scheduleEpg() {
    clearTimeout(this.epgTimer);
    const channel = this.currentChannel();
    if (!channel || this.source?.type !== "xtream") return;
    if (this.epg?.channelId === channel.id) return;
    this.epg = { channelId: channel.id, loading: true };
    this.epgTimer = setTimeout(() => {
      const source = this.source;
      LiveTvRepository.nowNext(source, channel)
        .then((value) => {
          if (this.destroyed || this.epg?.channelId !== channel.id) return;
          this.epg = { channelId: channel.id, value };
          this.updateDetails();
        })
        .catch(() => {
          if (this.destroyed || this.epg?.channelId !== channel.id) return;
          this.epg = { channelId: channel.id, error: true };
          this.updateDetails();
        });
    }, EPG_DELAY_MS);
  },

  // ---- rendering --------------------------------------------------------

  render() {
    if (!this.container || this.destroyed) return;
    let main = "";
    if (this.mode === "form") main = this.renderForm();
    else if (this.mode === "playlists") main = this.renderPlaylists();
    else main = this.renderBrowse();
    this.container.innerHTML = `
      <div class="home-shell home-screen-shell livetv-shell">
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
  },

  headerActions() {
    if (this.mode !== "browse") return [];
    const actions = [{ key: "playlists", label: "Playlists" }];
    if (this.source) actions.push({ key: "reload", label: "Reload" });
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

  renderBrowse() {
    const label = sourceLabel(this.source);
    if (!this.data) {
      const body = this.loading
        ? `<div class="livetv-message">${renderLoadingIndicator({ className: "livetv-loading" })}<p>Loading your channels…</p></div>`
        : `<div class="livetv-message"><p class="livetv-error">${escapeHtml(this.loadError || "Couldn't load this playlist.")}</p><p>Choose Reload to try again, or Playlists to check its details.</p></div>`;
      return `${this.renderHeader("Live TV", label)}${body}`;
    }
    const count = this.data.channels.length;
    const subtitle = `${label} · ${count.toLocaleString()} channel${count === 1 ? "" : "s"}${this.loading ? " · refreshing…" : ""}`;
    return `
      ${this.renderHeader("Live TV", subtitle)}
      <div class="livetv-body">
        <section class="livetv-groups" id="liveTvGroups">${this.renderGroups()}</section>
        <section class="livetv-channels" id="liveTvChannels">${this.renderChannels()}</section>
        <aside class="livetv-details" id="liveTvDetails">${this.renderDetails()}</aside>
      </div>
    `;
  },

  renderGroups() {
    const groups = this.data?.groups || [];
    const start = windowStart(this.groupIndex, groups.length, VISIBLE_GROUPS);
    return groups
      .slice(start, start + VISIBLE_GROUPS)
      .map((group, offset) => {
        const index = start + offset;
        const selected = index === this.groupIndex ? " is-selected" : "";
        return `<div class="livetv-group-row focusable${selected}" data-zone="groups" data-row="${index}">
            <span class="livetv-group-name">${escapeHtml(group.name)}</span>
            <span class="livetv-group-count">${group.count}</span>
          </div>`;
      })
      .join("");
  },

  renderChannels() {
    const channels = this.groupChannels || [];
    if (!channels.length) {
      return `<div class="livetv-empty">No channels in this group.</div>`;
    }
    const start = windowStart(this.channelIndex, channels.length, VISIBLE_CHANNELS);
    return channels
      .slice(start, start + VISIBLE_CHANNELS)
      .map((channel, offset) => {
        const index = start + offset;
        const selected = index === this.channelIndex ? " is-selected" : "";
        const logo = channel.logo
          ? `<img class="livetv-channel-logo" src="${escapeAttribute(channel.logo)}" alt="" onerror="this.style.visibility='hidden'" />`
          : `<span class="livetv-channel-logo livetv-channel-logo-empty"></span>`;
        const badge = channel.catchup ? `<span class="livetv-badge">Catch-up</span>` : "";
        return `<div class="livetv-channel-row focusable${selected}" data-zone="channels" data-row="${index}">
            <span class="livetv-channel-number">${escapeHtml(channel.number || String(index + 1))}</span>
            ${logo}
            <span class="livetv-channel-name">${escapeHtml(channel.name)}</span>
            ${badge}
          </div>`;
      })
      .join("");
  },

  renderProgramme(entry, label) {
    if (!entry) return "";
    const now = Date.now();
    const total = Math.max(1, entry.end - entry.start);
    const progress = clamp(Math.round(((now - entry.start) / total) * 100), 0, 100);
    const isNow = label === "Now";
    return `<div class="livetv-programme${isNow ? " is-now" : ""}">
        <div class="livetv-programme-label">${escapeHtml(label)} · ${formatClock(entry.start)}–${formatClock(entry.end)}</div>
        <div class="livetv-programme-title">${escapeHtml(entry.title)}</div>
        ${isNow ? `<div class="livetv-progress"><div class="livetv-progress-bar" style="width:${progress}%"></div></div>` : ""}
        ${isNow && entry.description ? `<div class="livetv-programme-description">${escapeHtml(entry.description)}</div>` : ""}
      </div>`;
  },

  renderDetails() {
    const channel = this.currentChannel();
    if (!channel) return "";
    let guide = "";
    if (this.source?.type !== "xtream") {
      guide = `<p class="livetv-muted">Programme info for M3U playlists is coming with the guide.</p>`;
    } else if (this.epg?.channelId === channel.id && this.epg.value) {
      const { now, next } = this.epg.value;
      guide =
        now || next
          ? `${this.renderProgramme(now, "Now")}${this.renderProgramme(next, "Next")}`
          : `<p class="livetv-muted">No programme info for this channel.</p>`;
    } else if (this.epg?.channelId === channel.id && this.epg.error) {
      guide = `<p class="livetv-muted">Couldn't load programme info.</p>`;
    } else {
      guide = `<p class="livetv-muted">Loading programme info…</p>`;
    }
    const logo = channel.logo
      ? `<img class="livetv-details-logo" src="${escapeAttribute(channel.logo)}" alt="" onerror="this.style.display='none'" />`
      : "";
    const catchup = channel.catchup?.days
      ? `<p class="livetv-muted">Catch-up: ${channel.catchup.days} days</p>`
      : "";
    return `
      <div class="livetv-details-head">
        ${logo}
        <div>
          <div class="livetv-details-name">${escapeHtml(channel.name)}</div>
          <div class="livetv-muted">${escapeHtml(channel.group || "")}</div>
        </div>
      </div>
      <div class="livetv-details-guide">${guide}</div>
      ${catchup}
      <p class="livetv-hint">Press OK to watch</p>
    `;
  },

  updateLists() {
    if (this.mode !== "browse" || !this.data || !this.container) return;
    const groups = this.container.querySelector("#liveTvGroups");
    const channels = this.container.querySelector("#liveTvChannels");
    if (groups) groups.innerHTML = this.renderGroups();
    if (channels) channels.innerHTML = this.renderChannels();
    // New rows need a tabindex before they can take focus.
    [groups, channels].forEach((section) => {
      section?.querySelectorAll(".focusable").forEach((node) => {
        node.tabIndex = 0;
      });
    });
    this.updateDetails();
    this.applyFocus();
  },

  updateDetails() {
    const details = this.container?.querySelector("#liveTvDetails");
    if (details) details.innerHTML = this.renderDetails();
  },

  playlistRows() {
    const rows = LiveTvSources.list().map((source) => ({ kind: "source", source }));
    rows.push({ kind: "add", type: "xtream", label: "+ Add an Xtream login" });
    rows.push({ kind: "add", type: "m3u", label: "+ Add an M3U playlist link" });
    if (this.source) rows.push({ kind: "back", label: "Back to channels" });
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

  focusTarget() {
    const main = this.container?.querySelector(".livetv-main");
    if (!main) return null;
    if (this.zone === "header") {
      return main.querySelector(`[data-zone="header"][data-row="${this.headerIndex}"]`);
    }
    if (this.zone === "groups") {
      return main.querySelector(`[data-zone="groups"][data-row="${this.groupIndex}"]`);
    }
    if (this.zone === "channels") {
      return main.querySelector(`[data-zone="channels"][data-row="${this.channelIndex}"]`);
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
    if (this.zone === "sidebar") {
      this.focusSidebar();
      return;
    }
    let target = this.focusTarget();
    if (!target) {
      // Fall back to whatever exists on this page.
      const main = this.container.querySelector(".livetv-main");
      target =
        main?.querySelector('[data-zone="channels"]') ||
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
    this.zone =
      this.lastMainZone && this.lastMainZone !== "sidebar" ? this.lastMainZone : "channels";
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

  selectGroup(index) {
    const groups = this.data?.groups || [];
    if (!groups.length) return;
    const next = clamp(index, 0, groups.length - 1);
    if (next === this.groupIndex) return;
    this.groupIndex = next;
    this.channelIndex = 0;
    this.refreshGroupChannels();
    this.updateLists();
    this.scheduleEpg();
  },

  selectChannel(index) {
    const total = this.groupChannels?.length || 0;
    if (!total) return;
    const next = clamp(index, 0, total - 1);
    if (next === this.channelIndex) return;
    this.channelIndex = next;
    this.updateLists();
    this.scheduleEpg();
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
    this.zone = this.data ? "channels" : "header";
    this.render();
  },

  useSource(source) {
    if (!source) return;
    const changed = source.id !== this.source?.id;
    LiveTvSources.setActive(source.id);
    this.source = source;
    if (changed) {
      LiveTvRepository.forget();
      this.data = null;
      this.groupIndex = 0;
      this.channelIndex = 0;
      this.groupChannels = [];
      this.epg = null;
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
        this.source = LiveTvSources.getActive();
        this.data = null;
        this.groupIndex = 0;
        this.channelIndex = 0;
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
      const xtream = xtreamFromPlaylistUrl(values.url);
      source = xtream
        ? { type: "xtream", name: values.name || "", ...xtream }
        : { type: "m3u", name: values.name || "", url: values.url };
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
      this.zone = "groups";
      this.selectGroup(index);
      this.applyFocus();
    } else if (zone === "channels") {
      this.zone = "channels";
      if (index === this.channelIndex) {
        this.play();
      } else {
        this.selectChannel(index);
      }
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

  runHeaderAction() {
    const action = this.headerActions()[this.headerIndex]?.key;
    if (action === "playlists") this.openPlaylists();
    if (action === "reload") {
      this.epg = null;
      void this.loadChannels({ force: true });
    }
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
    if (this.zone === "channels") {
      this.zone = "groups";
      this.applyFocus();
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

    const handled =
      this.mode === "form"
        ? this.onFormKey(code)
        : this.mode === "playlists"
          ? this.onPlaylistKey(code)
          : this.onBrowseKey(code);
    if (handled) event?.preventDefault?.();
  },

  onKeyUp(event) {
    if ([KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(Number(event?.keyCode || 0))) {
      resetDpadRepeat(this);
    }
  },

  onHeaderKey(code, below) {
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
    if (code === KEY.DOWN && below) {
      this.zone = below;
      this.applyFocus();
      return true;
    }
    if (code === KEY.ENTER) {
      this.runHeaderAction();
      return true;
    }
    return code === KEY.UP || code === KEY.DOWN;
  },

  onBrowseKey(code) {
    if (this.zone === "header") {
      return this.onHeaderKey(code, this.data ? this.lastListZone || "channels" : null);
    }
    if (!this.data) return false;
    const page = VISIBLE_CHANNELS - 1;
    if (this.zone === "groups") {
      this.lastListZone = "groups";
      if (code === KEY.UP) {
        if (this.groupIndex === 0) {
          this.zone = "header";
          this.applyFocus();
        } else {
          this.selectGroup(this.groupIndex - 1);
        }
        return true;
      }
      if (code === KEY.DOWN) {
        this.selectGroup(this.groupIndex + 1);
        return true;
      }
      if (code === KEY.PAGE_UP || code === KEY.CHANNEL_UP) {
        this.selectGroup(this.groupIndex - page);
        return true;
      }
      if (code === KEY.PAGE_DOWN || code === KEY.CHANNEL_DOWN) {
        this.selectGroup(this.groupIndex + page);
        return true;
      }
      if (code === KEY.RIGHT || code === KEY.ENTER) {
        if (this.groupChannels.length) {
          this.zone = "channels";
          this.applyFocus();
        }
        return true;
      }
      if (code === KEY.LEFT) {
        this.focusSidebar();
        return true;
      }
      return false;
    }
    // channels
    this.lastListZone = "channels";
    if (code === KEY.UP) {
      if (this.channelIndex === 0) {
        this.zone = "header";
        this.applyFocus();
      } else {
        this.selectChannel(this.channelIndex - 1);
      }
      return true;
    }
    if (code === KEY.DOWN) {
      this.selectChannel(this.channelIndex + 1);
      return true;
    }
    if (code === KEY.PAGE_UP || code === KEY.CHANNEL_UP) {
      this.selectChannel(this.channelIndex - page);
      return true;
    }
    if (code === KEY.PAGE_DOWN || code === KEY.CHANNEL_DOWN) {
      this.selectChannel(this.channelIndex + page);
      return true;
    }
    if (code === KEY.LEFT) {
      this.zone = "groups";
      this.applyFocus();
      return true;
    }
    if (code === KEY.ENTER) {
      this.play();
      return true;
    }
    return code === KEY.RIGHT;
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
