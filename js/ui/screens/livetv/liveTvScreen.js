// Live TV: Android 1.2.0 Guide and Channels, with windowed rows on both tabs.

import { displaySections, renderDisplayPanel } from "./liveTvDisplayPanel.js";
import { MuiLook, MUI_BACKGROUNDS } from "../../mui/muiLook.js";
import { promptLiveTvPin, requestUnlock } from "./liveTvPinPrompt.js";
import {
  clearPin,
  hasPin,
  isLocked,
  setLocked,
  setPin,
  verify
} from "../../../livetv/data/liveTvLock.js";
import { Router } from "../../navigation/routerState.js";
import {
  guideFeedLabel,
  matchesGuideLanguage,
  matchesGuideListings
} from "../../../livetv/data/guideChannelFilters.js";
import {
  findGuideTitleMatches,
  guideTitleMatch,
  saveGuideTitleMatch
} from "../../../livetv/data/guideTitleMatch.js";
import { isCatchupAvailable } from "../../../livetv/data/catchupUrlBuilder.js";
import { titleMarks } from "../../../livetv/data/titleMarks.js";
import { ScreenUtils } from "../../navigation/screen.js";
import { LayoutPreferences } from "../../../data/local/layoutPreferences.js";
import { focusWithoutScroll } from "../../navigation/focusWithoutScroll.js";
import { scrollFocusedIntoContainer } from "../../navigation/scrollFocusedIntoContainer.js";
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
// Live TV (fork)
import {
  clamp,
  guideFlagArtwork,
  initialGuideStart,
  minuteScale,
  MINUTE
} from "./liveTvBrowseLayout.js";
import { LiveTvRecents } from "../../../livetv/data/liveTvRecents.js";
import { PLAYER_FAVORITES, PLAYER_RECENTS } from "../../../livetv/player/livePlayerPresentation.js";
import { LiveTvChannelPrefs } from "../../../livetv/data/liveTvChannelPrefs.js";
import { playlistSignature } from "../../../livetv/data/liveTvChannelCache.js";
import { LiveTvRepository } from "../../../livetv/data/liveTvRepository.js";
import { LiveTvGuide } from "../../../livetv/data/liveTvGuide.js";
import { LiveTvSetupSync } from "../../../livetv/sync/liveTvSetupSyncService.js";
import { SportsVideoWindow as video } from "../../../livetv/sports/sportsVideoWindow.js";
import { normalizeServer, xtreamFromPlaylistUrl } from "../../../livetv/data/xtreamClient.js";
import { LiveTvGuideDisplay } from "../../../livetv/data/liveTvGuideDisplay.js";

const ROUTE = "liveTv";
const GUIDE_ROWS = 7;
const NO_LISTINGS = [];

const HALF_HOUR = 30 * MINUTE;
const CELL_INSET = 4;
// Under this width a card has no room for text, only for its shape.
const NARROW_CELL = 60;
const TAB_LABELS = { guide: "Guide", channels: "Channels", last: "Last used" };
const TAB_ICONS = {
  guide:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M4 5h16v16H4zm0 5h16M8 2v6m8-6v6m-9 6h3m4 0h3m-10 4h3m4 0h3"/></svg>',
  channels:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M3 5h18v13H3zm4 16h10"/></svg>'
};
const CLOCK_MS = 30000;
const GUIDE_REDRAW_MS = 120;
// Android: moving through the groups shows a group after a short pause.
const GROUP_PREVIEW_MS = 350;
// Android: typed channel numbers jump after 1.2 s without another digit.
const DIGIT_JUMP_MS = 1200;
const MAX_DIGITS = 5;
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
  REWIND: 412,
  FORWARD: 417,
  DIGIT_0: 48,
  DIGIT_9: 57,
  IME_DONE: 65376,
  IME_CANCEL: 65385
};

const SEARCH_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>';
const FAVORITES = "__favorites__";
const RECENTS = "__recents__";
const GROUP_ICON =
  '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 4h8v7H3zm10 0h8v7h-8zM3 13h8v7H3zm10 0h8v7h-8z"/></svg>';
const STAR_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="#f5b041" d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/></svg>';
const ARCHIVE_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 4v6h6M4 10a8 8 0 1 1 1 7m7-10v5l3 2"/></svg>';
const GEAR_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M3 6h18M3 12h18M3 18h18M8 3v6m8 0v6m-8 0v6"/></svg>';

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
      { key: "name", label: "Name (optional)", placeholder: "My IPTV", type: "text" },
      {
        key: "xtreamBackupHosts",
        label: "Backup servers",
        placeholder: "Server URLs separated by commas",
        type: "text"
      },
      {
        key: "lineupM3uUrl",
        label: "Channel lineup from an M3U link",
        placeholder: "http://example.com/lineup.m3u",
        type: "url"
      }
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

// Where you were, kept across trips to the player and to search.
const memory = {
  sourceId: "",
  groupIndex: 0,
  channelIndex: 0,
  panelIndex: -1,
  zone: "",
  playedId: "",
  // Full screen was opened from here; see followPlayer.
  watching: false,
  // The channel in the preview window, to bring back after full screen.
  preview: null
};

const USE_12_HOUR = (() => {
  try {
    return /am|pm/i.test(new Date(2020, 0, 1, 13, 0).toLocaleTimeString());
  } catch (_) {
    return false;
  }
})();

// The guide's 24-hour clock switch, or the TV's own setting.
function use12HourClock() {
  const choice = LiveTvGuideDisplay.get().use24HourClock;
  return choice === null ? USE_12_HOUR : !choice;
}

function pad2(value) {
  return value < 10 ? `0${value}` : String(value);
}

function windowStart(index, total, visible) {
  return clamp(index - Math.floor(visible / 2), 0, Math.max(0, total - visible));
}

// "1:30 PM" (or "13:30" where the TV uses a 24-hour clock).
function formatTime(ms) {
  const date = new Date(ms);
  const minutes = pad2(date.getMinutes());
  const hours = date.getHours();
  if (!use12HourClock()) return `${pad2(hours)}:${minutes}`;
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

function startOfDay(ms) {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

// Android GuideDayLabels: "Today", "Tomorrow", else "Fri".
function dayLabel(ms) {
  const days = Math.round((startOfDay(ms) - startOfDay(Date.now())) / (24 * 60 * MINUTE));
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(ms).getDay()];
}

// TiviMate's ruler date: "Mon, Dec 21, 1:39 AM".
function formatDateTime(ms) {
  const date = new Date(ms);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec"
  ];
  return `${days[date.getDay()]} ${date.getDate()} ${months[date.getMonth()]} · ${formatTime(ms)}`;
}

function dayClock(ms) {
  const day = dayLabel(ms);
  return day === "Today" ? formatTime(ms) : `${day} ${formatTime(ms)}`;
}

function floorHalfHour(ms) {
  const date = new Date(ms);
  date.setMinutes(date.getMinutes() < 30 ? 0 : 30, 0, 0);
  return date.getTime();
}

// Android minutesLeftLabel: "42m left", "1h 5m left".
function timeLeftLabel(ms) {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 60) return `${minutes}m left`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)}h ${rest}m left` : `${minutes / 60}h left`;
}

function logoHtml(channel, className) {
  const words = String(channel?.name || "")
    .replace(/^[[|(]?[A-Za-z]{2,3}[\]|)]\s*/, "")
    .split(/[^0-9A-Za-z\u00c0-\u02af\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]+/)
    .filter(Boolean);
  const real = words.filter(
    (word) => !/^(USA|US|UK|FR|HD|FHD|UHD|SD|4K|TV|EAST|WEST|LHD|[0-9]+)$/i.test(word)
  );
  const initials = (real.length ? real : words)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();
  if (!channel?.logo) return `<span class="${className} is-empty">${escapeHtml(initials)}</span>`;
  return `<span class="${className}"><img src="${escapeAttribute(channel.logo)}" alt="" onerror="this.style.visibility='hidden'" /></span>`;
}

// A "LIVE:" prefix becomes the red tag, as in the Android guide.
// The title without its LIVE / NEW marks ("LIVE: …", "Squawk Box ᴸᶦᵛᵉ").

function liveTvFlagHtml(title) {
  const art = guideFlagArtwork(title);
  return art
    ? `<span class="livetv-country-flag" aria-hidden="true"><svg viewBox="0 0 42 42">${art}</svg></span>`
    : "";
}

function tagsHtml(marks) {
  return `${marks.live ? '<span class="mui-tag is-live">LIVE</span>' : ""}${marks.isNew ? '<span class="mui-tag livetv-tag-new">NEW</span>' : ""}`;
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
    const display = LiveTvGuideDisplay.get();
    this.tab =
      _context?.previousRoute === "search" || _context?.previousRoute === "player"
        ? memory.tab || display.lastTab
        : display.openTab === "last"
          ? display.lastTab
          : display.openTab;
    this.topIndex = this.tab === "guide" ? 0 : 1;
    this.listIndex = 0;
    this.listColumn = 0;
    this.confirmRemoveId = "";
    this.formType = "";
    this.formIndex = 0;
    this.formValues = {};
    this.formStatus = null;
    this.loadError = "";
    this.rowTop = 0;
    this.guideRows = 0;
    this.previewChannel = null;
    this.playlistCollapsed = false;
    this.timelineInitial = true;
    this.gearOpen = false;
    this.gearRow = 0;
    this.gearCol = 0;
    this.popup = null;
    this.digits = "";
    this.browsingArchive = false;
    this.focusTime = Date.now();
    this.windowStart = floorHalfHour(Date.now());
    this.areaWidth = 0;
    this.source = LiveTvSources.getActive();
    this.data = this.source ? LiveTvRepository.getLoaded(this.source.id) : null;
    if (this.data && this.data.signature !== playlistSignature(this.source)) this.data = null;
    this.mode = this.source ? "browse" : "playlists";
    if (this.source && memory.sourceId === this.source.id && memory.zone) {
      // Back from the player or search: where you were.
      this.groupIndex =
        LiveTvGuideDisplay.get().openGroup === "default" && !memory.playedId
          ? 0
          : memory.groupIndex;
      this.channelIndex = memory.channelIndex;
      this.zone = memory.zone === "gear" ? "grid" : memory.zone;
      this.panelIndex = memory.panelIndex >= 0 ? memory.panelIndex : this.groupIndex + 1;
    } else {
      // Android opens on the group list, on "All channels".
      this.groupIndex = 0;
      this.channelIndex = 0;
      this.panelIndex = 1;
      this.zone = this.mode === "browse" ? (this.tab === "guide" ? "grid" : "groups") : "list";
    }
    this.lastMainZone = this.zone;
    this.refreshCategories();
    if (
      this.source &&
      memory.sourceId !== this.source.id &&
      LiveTvGuideDisplay.get().openGroup === "favorites"
    )
      this.groupIndex = Math.max(
        0,
        this.categories.findIndex((group) => group.id === FAVORITES)
      );
    this.refreshGroupChannels();
    this.followPlayer();
    this.channelIndex = clamp(this.channelIndex, 0, Math.max(0, this.groupChannels.length - 1));
    this.keepRowInView();

    // The last known picture stays until the new one is in, so the menu doesn't jump.
    getSidebarProfileState({ cacheOnly: true })
      .then((profile) => {
        if (!profile || this.destroyed || Router.getCurrent() !== ROUTE) return;
        const changed = JSON.stringify(profile) !== JSON.stringify(this.sidebarProfile);
        this.sidebarProfile = profile;
        if (changed) this.render();
      })
      .catch(() => {});

    if (!this.clickBound) {
      this.clickBound = (event) => this.handleClick(event);
      this.inputBound = (event) => this.handleInput(event);
      this.container.addEventListener("click", this.clickBound);
      this.container.addEventListener("input", this.inputBound);
    }
    this.guideUnsubscribe = LiveTvGuide.subscribe(() => this.scheduleGuideRedraw());
    this.prefsUnsubscribe = LiveTvChannelPrefs.subscribe(({ sourceId }) => {
      if (this.source?.id === sourceId) this.prefsChanged = true;
    });
    this.refreshUnsubscribe = LiveTvRepository.onRefresh((data) => this.onPlaylistRefreshed(data));
    this.syncUnsubscribe = LiveTvSetupSync.subscribe((status) => this.onSetupSync(status));
    video.attach();
    this.videoUnsubscribe = video.subscribe(() => this.updatePreviewNote());
    void LiveTvSetupSync.syncOnOpen();
    this.clockTimer = setInterval(() => this.onClockTick(), CLOCK_MS);
    if (this.data) LiveTvGuide.attach(this.source, this.data);
    this.render();
    if (this.source && !this.data) void this.loadChannels();
    // Already in memory: this only starts a background refresh once it's a day old.
    else if (this.source) void LiveTvRepository.load(this.source).catch(() => {});
  },

  cleanup() {
    this.destroyed = true;
    resetDpadRepeat(this);
    clearTimeout(this.okTimer);
    this.okTimer = null;
    this.okAction = null;
    this.popup = null;
    clearTimeout(this.redrawTimer);
    clearTimeout(this.groupTimer);
    clearTimeout(this.digitTimer);
    this.redrawTimer = null;
    this.groupTimer = null;
    this.digitTimer = null;
    clearInterval(this.clockTimer);
    this.guideUnsubscribe?.();
    this.guideUnsubscribe = null;
    this.prefsUnsubscribe?.();
    this.prefsUnsubscribe = null;
    this.refreshUnsubscribe?.();
    this.refreshUnsubscribe = null;
    this.syncUnsubscribe?.();
    this.syncUnsubscribe = null;
    this.videoUnsubscribe?.();
    this.videoUnsubscribe = null;
    video.stop();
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
    if (!this.source || this.mode !== "browse") return;
    memory.sourceId = this.source.id;
    memory.tab = this.tab;
    memory.groupIndex = this.groupIndex;
    memory.channelIndex = this.channelIndex;
    memory.panelIndex = this.panelIndex;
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
      if (this.destroyed || this.source !== source) return;
      if (!data) return;
      this.data = data;
      this.refreshCategories();
      this.groupIndex = clamp(this.groupIndex, 0, Math.max(0, this.categories.length - 1));
      if (memory.sourceId !== source.id && LiveTvGuideDisplay.get().openGroup === "favorites")
        this.groupIndex = 1;
      this.panelIndex = this.selectedTile();
      this.refreshGroupChannels();
      this.followPlayer();
      this.channelIndex = clamp(this.channelIndex, 0, Math.max(0, this.groupChannels.length - 1));
      this.keepRowInView();
      LiveTvGuide.attach(source, data, { force });
    } catch (error) {
      if (this.destroyed || this.source !== source) return;
      this.data = null;
      this.loadError = String(error?.message || "Couldn't load this playlist.");
    } finally {
      if (!this.destroyed && this.source === source) {
        this.loading = false;
        if (this.mode === "browse") {
          if (!this.data) this.zone = "header";
          else if (this.zone === "header") this.zone = this.tab === "guide" ? "grid" : "groups";
          this.render();
        }
      }
    }
  },

  // Setup Sync finished or changed state. When it changed this TV's playlists,
  // follow them: the playlist in use may have gone, or this TV had none yet.
  onSetupSync(status) {
    if (this.destroyed) return;
    if (status.state === "ok" && status.changedHere) {
      const active = LiveTvSources.getActive();
      if (
        active?.id !== this.source?.id ||
        playlistSignature(active || {}) !== playlistSignature(this.source || {})
      ) {
        if (active) {
          this.useSource(active);
        } else {
          LiveTvRepository.forget();
          LiveTvGuide.forget();
          this.source = null;
          this.data = null;
          this.mode = "playlists";
          this.zone = "list";
          this.listIndex = 0;
          this.render();
        }
        return;
      }
    }
    if (this.mode === "playlists") this.render();
  },

  // A background refresh replaced the saved list: keep the same group and
  // channel highlighted where they still exist.
  onPlaylistRefreshed(data) {
    if (this.destroyed || !data || data.sourceId !== this.source?.id || !this.data) return;
    const groupId = this.categories[this.groupIndex]?.id;
    const current = this.currentChannel();
    this.data = data;
    const oldGroupIndex = this.groupIndex;
    this.refreshCategories();
    const groupIndex = this.categories.findIndex((group) => group.id === groupId);
    this.groupIndex = groupIndex >= 0 ? groupIndex : 0;
    if (this.panelIndex === oldGroupIndex + 1) this.panelIndex = this.selectedTile();
    this.panelIndex = clamp(this.panelIndex, 0, this.groupTiles().length - 1);
    this.refreshGroupChannels();
    // M3U IDs follow the list's order, so the name has to match too.
    const channelIndex = current
      ? this.groupChannels.findIndex(
          (channel) => channel.id === current.id && channel.name === current.name
        )
      : -1;
    this.channelIndex = clamp(
      channelIndex >= 0 ? channelIndex : this.channelIndex,
      0,
      Math.max(0, this.groupChannels.length - 1)
    );
    this.keepRowInView();
    LiveTvGuide.attach(this.source, data);
    if (this.mode === "browse") this.render();
  },

  refreshCategories() {
    const id = this.source?.id;
    const [all, ...providerGroups] = this.data?.groups || [];
    this.customChannels = new Map();
    const custom = this.customGroups();
    const membership = new Map();
    custom.forEach((group) => {
      this.customChannels.set(group.id, []);
      group.channels.forEach((key) => {
        if (!membership.has(key)) membership.set(key, []);
        membership.get(key).push(group.id);
      });
    });
    if (membership.size)
      (this.data?.channels || []).forEach((channel) => {
        const groups = membership.get(channel.id);
        if (groups && !LiveTvRepository.isHidden(channel))
          groups.forEach((id) => this.customChannels.get(id).push(channel));
      });
    const groups = providerGroups.concat(
      custom.map(({ id, name }) => ({
        id,
        name,
        custom: true,
        count: this.customChannels.get(id).length
      }))
    );
    const options = (group) => LiveTvChannelPrefs.get(id, "groups", group.id);
    const order = LiveTvChannelPrefs.get(id, "layout", "categories").order || [];
    const ordered = new Map(order.map((name, index) => [name, index]));
    const visible = groups.filter((group) => !options(group).hidden);
    if (order.length)
      visible.sort(
        (a, b) => (ordered.get(a.id) ?? order.length) - (ordered.get(b.id) ?? order.length)
      );
    this.categories = all
      ? [
          all,
          {
            id: FAVORITES,
            name: "Favorites",
            count: (this.data.channels || []).filter(
              (channel) =>
                LiveTvChannelPrefs.isFavorite(id, channel) && !LiveTvRepository.isHidden(channel)
            ).length
          },
          { id: RECENTS, name: "Recents", count: this.recentChannels().length },
          ...visible.map((group) => ({ ...group, name: options(group).name || group.name }))
        ]
      : [];
  },

  recentChannels() {
    const ids = LiveTvRecents.ids(this.source?.id);
    if (!ids.length) return [];
    const matches = new Map();
    const wanted = new Set(ids);
    (this.data?.channels || []).forEach((channel) => {
      if (wanted.has(channel.id) && !LiveTvRepository.isHidden(channel))
        matches.set(channel.id, channel);
    });
    return ids.map((id) => matches.get(id)).filter(Boolean);
  },

  noteTuned(channel) {
    LiveTvRecents.note(this.source?.id, channel.id);
  },

  // Back from full screen, perhaps on another channel: highlight that one, and
  // it's the one the preview goes on with.
  followPlayer() {
    if (!memory.watching || !this.data) return;
    memory.watching = false;
    const channel = this.recentChannels()[0];
    if (!channel) return;
    memory.playedId = channel.id;
    if (this.previewOn())
      memory.preview = { sourceId: this.source.id, id: channel.id, name: channel.name };
    const index = this.groupChannels.findIndex((entry) => entry.id === channel.id);
    if (index >= 0) this.channelIndex = index;
  },

  channelName(channel) {
    return (
      LiveTvChannelPrefs.get(this.source?.id, "channels", channel.originalId || channel.id).name ||
      channel.name
    );
  },

  refreshGroupChannels() {
    const group = this.categories?.[this.groupIndex];
    const raw =
      group?.id === RECENTS
        ? this.recentChannels()
        : group?.custom
          ? this.customChannels.get(group.id) || []
          : group
            ? LiveTvRepository.channelsInGroup(group.id === FAVORITES ? null : group.id)
            : [];
    const channels =
      group?.id === FAVORITES || LiveTvChannelPrefs.hasHidden(this.source?.id)
        ? raw.filter(
            (channel) =>
              !LiveTvRepository.isHidden(channel) &&
              (group?.id !== FAVORITES || LiveTvChannelPrefs.isFavorite(this.source?.id, channel))
          )
        : raw;
    const display = LiveTvGuideDisplay.get();
    const now = Date.now();
    this.groupChannels =
      display.guideListingMode || display.guideLanguage
        ? channels.filter(
            (channel) =>
              matchesGuideLanguage(channel, display.guideLanguage, display.guideIncludeUnknown) &&
              matchesGuideListings(this.programmesOf(channel), display.guideListingMode, now)
          )
        : channels;
  },

  currentChannel() {
    return this.groupChannels?.[this.channelIndex] || null;
  },

  // Keeps the highlighted row on screen, resting on whole rows.
  keepRowInView() {
    const total = this.groupChannels?.length || 0;
    const rows = Math.max(1, this.rowsOnScreen() - (this.hasPartialRow ? 1 : 0));
    const maxTop = Math.max(0, total - rows);
    if (this.channelIndex < this.rowTop) this.rowTop = this.channelIndex;
    if (this.channelIndex > this.rowTop + rows - 1) {
      this.rowTop = this.channelIndex - rows + 1;
    }
    this.rowTop = clamp(this.rowTop, 0, maxTop);
  },

  visibleChannels() {
    return (this.groupChannels || []).slice(this.rowTop, this.rowTop + this.rowsOnScreen());
  },

  rowsOnScreen() {
    return this.guideRows || GUIDE_ROWS;
  },

  rowPitch() {
    return this.tab === "guide" ? 91 : 78;
  },

  channelColumn(width) {
    const { showNames, showNumbers, showLogos, detailedRows, showQuality } =
      LiveTvGuideDisplay.get();
    if (showNames && detailedRows) return clamp(Math.round(width * 0.34), 326, 595);
    if (showNames) return clamp(Math.round(width * 0.26), 269, 467);
    return Math.max(
      127,
      42 + (showNumbers ? 79 : 0) + (showLogos ? 130 : 0) + 62 + (showQuality ? 74 : 0)
    );
  },

  // Programmes of a channel (all of them, sorted), or null while loading.
  programmesOf(channel) {
    const listings = isLocked(this.source?.id, channel)
      ? NO_LISTINGS
      : LiveTvGuide.programmesFor(channel);
    return listings?.length === 0 ? NO_LISTINGS : listings;
  },

  // Browsing later shows (Android's PROGRAM column) rather than resting on now.
  isBrowsingTime() {
    return this.browsingArchive || this.focusTime > Date.now() + MINUTE;
  },

  // The programme the highlight sits on in the highlighted row.
  focusedProgramme() {
    const list = this.programmesOf(this.currentChannel());
    const index = this.focusedProgrammeIndex(
      list,
      this.isBrowsingTime() ? this.focusTime : Date.now()
    );
    return index >= 0 ? list[index] : null;
  },

  focusedProgrammeIndex(list, time) {
    if (!list || !list.length) return -1;
    let nearest = -1;
    let distance = Infinity;
    const stop = this.windowStart + this.visibleTime();
    for (let index = 0; index < list.length; index += 1) {
      const { start, end } = list[index];
      if (start >= stop) break;
      if (end <= this.windowStart) continue;
      if (start <= time && end > time) return index;
      const delta = Math.min(Math.abs(time - start), Math.abs(time - end));
      if (delta < distance) {
        nearest = index;
        distance = delta;
      }
    }
    return nearest;
  },

  pxPerMinute() {
    return this.timeScale || 5.5 * 1.416;
  },

  visibleTime() {
    return ((this.areaWidth || 1200) / this.pxPerMinute()) * MINUTE;
  },

  // The programme area's width, read from the page (it narrows while the
  // groups are open, as on Android).
  measureArea() {
    const rows = this.container?.querySelector("#liveTvRows");
    if (!rows) return;
    if (this.tab === "guide") {
      const width = this.container.querySelector(".livetv-body").clientWidth;
      this.columnWidth = this.channelColumn(width);
      this.timeScale = minuteScale(width, this.columnWidth);
      this.areaWidth = Math.max(1, rows.clientWidth - this.columnWidth);
    }
    this.guideRows = Math.max(1, Math.ceil(rows.clientHeight / this.rowPitch()));
    this.hasPartialRow = rows.clientHeight % this.rowPitch() !== 0;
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
      <div class="home-shell home-screen-shell livetv-shell mui-screen${this.isGuideView() ? ` livetv-guide-mode livetv-tab-${this.tab} ${this.displayClasses()}` : ""}">
        ${renderRootSidebar({
          selectedRoute: ROUTE,
          profile: this.sidebarProfile,
          layout: this.layoutPrefs,
          expanded: Boolean(this.sidebarExpanded),
          pillIconOnly: Boolean(this.pillIconOnly)
        })}
        <main class="home-main livetv-main">${main}</main>
        ${this.gearOpen ? `<div class="livetv-popup-layer livetv-display-layer">${this.renderGear()}</div>` : ""}
      </div>
    `;
    ScreenUtils.indexFocusables(this.container);
    bindRootSidebarEvents(this.container, {
      currentRoute: ROUTE,
      onSelectedAction: () => this.focusMain(),
      onExpandSidebar: () => this.focusSidebar()
    });
    if (this.isGuideView()) {
      this.renderPopup();
      this.setShellState();
      this.updateGuide();
      this.placePreview();
      this.resumePreview();
      return;
    }
    this.placePreview();
    this.applyFocus();
  },

  // The guide display switches, as classes on the screen.
  displayClasses() {
    const display = LiveTvGuideDisplay.get();
    const classes = [];
    if (this.previewOn()) classes.push("livetv-has-preview");
    if (display.twoLineNames) classes.push("livetv-two-line");
    if (display.detailedRows) classes.push("livetv-detailed");
    if (!display.showArtwork) classes.push("livetv-artwork-off");
    if (!display.showInfo && !display.showPreview) classes.push("livetv-hero-off");
    if (!display.showInfo) classes.push("livetv-info-off");
    else if (display.smallHeader) classes.push("livetv-info-small");
    return classes.join(" ");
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
      ? `<div class="livetv-message">${renderLoadingIndicator({ className: "livetv-loading" })}<p>Loading your channels…</p><p class="livetv-muted">Large playlists can take a minute the first time.</p></div>`
      : `<div class="livetv-message"><p class="livetv-error">${escapeHtml(this.loadError || "Couldn't load this playlist.")}</p><p>Choose Try again, or Playlists to check its details.</p></div>`;
    return `${this.renderHeader("Live TV", label)}${body}`;
  },

  topActions() {
    return this.tab === "guide"
      ? ["guide", "channels", "search", "tools"]
      : ["guide", "channels", "tools"];
  },

  renderTopBar() {
    const actions = this.topActions().map((key, index) => {
      const selected = key === this.tab;
      const icon = TAB_ICONS[key] || (key === "search" ? SEARCH_ICON : GEAR_ICON);
      const label = TAB_LABELS[key] || (key === "search" ? "Search" : "Tools");
      return `<button class="focusable mui-focusable ${key === "search" ? "mui-round" : "mui-pill"}${selected ? " is-selected" : ""}${key === "tools" ? " livetv-tools" : ""}" data-zone="top" data-row="${index}" aria-label="${label}">${icon}${TAB_ICONS[key] ? `<span>${label}</span>` : ""}</button>`;
    });
    return `<div class="mui-topbar livetv-topbar">${actions.join("")}<span class="mui-topbar-clock" id="liveTvClock">${escapeHtml(formatDateTime(Date.now()))}</span></div>`;
  },

  renderGuide() {
    const preview =
      this.previewOn() || this.tab === "channels"
        ? `<div class="livetv-preview" id="liveTvPreview"><p class="livetv-preview-note" id="liveTvPreviewNote">${this.tab === "guide" ? escapeHtml(this.previewNote()) : ""}</p></div>`
        : "";
    const guide = this.tab === "guide";
    return `<div class="livetv-guide" style="--livetv-row-pitch:${this.rowPitch()}px">
      ${this.renderTopBar()}
      ${guide ? `<section class="livetv-hero" id="liveTvHero"><div class="livetv-hero-info" id="liveTvHeroInfo"></div>${preview}</section>` : ""}

      <div class="livetv-body">
        <aside class="livetv-groups mui-card" id="liveTvGroups"></aside>
        <div class="livetv-grid${guide ? "" : " mui-card"}">
          ${guide ? '<div class="livetv-ruler" id="liveTvRuler"></div>' : ""}
          <div class="livetv-rows" id="liveTvRows"></div>
          ${guide ? '<div class="livetv-now-line" id="liveTvNowLine"></div>' : ""}
        </div>
        ${guide ? "" : `<section class="livetv-channel-preview mui-card">${preview}<div id="liveTvHeroInfo"></div></section>`}
      </div>
    </div>`;
  },

  groupTiles() {
    const d = LiveTvGuideDisplay.get();
    const builtIn = [
      [1, d.showFavorites],
      [2, d.showRecents],
      [0, d.showAll]
    ];
    const tiles = [{ kind: "search" }];
    const add = (index) => {
      const group = this.categories[index];
      if (group)
        tiles.push({ kind: "group", index, id: group.id, label: group.name, count: group.count });
    };
    builtIn.forEach(([index, show]) => {
      if (show) add(index);
    });
    if (d.groupByPlaylist && this.source)
      tiles.push({
        kind: "playlist",
        label: sourceLabel(this.source),
        count: Math.max(0, this.categories.length - 3)
      });
    if (!d.groupByPlaylist || !this.playlistCollapsed)
      for (let index = 3; index < this.categories.length; index += 1) add(index);
    return tiles;
  },

  panelRow(index) {
    return this.groupTiles()[index];
  },

  selectedTile() {
    return Math.max(
      0,
      this.groupTiles().findIndex((row) => row.index === this.groupIndex)
    );
  },

  renderGroups() {
    const d = LiveTvGuideDisplay.get();
    const rows = this.groupTiles();
    const body = this.container.querySelector(".livetv-body");
    const pitch = this.tab === "guide" ? 91 : 75;
    const visible = Math.max(
      1,
      Math.ceil(((body?.clientHeight || 620) - (this.tab === "guide" ? 65 : 130)) / pitch)
    );
    const start = windowStart(
      (this.zone === "groups" ? this.panelIndex : this.selectedTile()) - 1,
      rows.length - 1,
      visible
    );
    const tiles = rows
      .slice(start + 1, start + 1 + visible)
      .map((row, offset) => {
        const playlist = row.kind === "playlist";
        const selected = row.index === this.groupIndex;
        const flag = d.showFlags && liveTvFlagHtml(row.label);
        const icon = playlist
          ? `<svg class="livetv-playlist-chevron${this.playlistCollapsed ? " is-collapsed" : ""}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>`
          : d.groupIcons
            ? row.id === FAVORITES
              ? STAR_ICON
              : row.id === RECENTS
                ? ARCHIVE_ICON
                : flag || GROUP_ICON
            : "";
        const locked = !playlist && isLocked(this.source?.id, { group: row.id });
        return `<div class="livetv-group-tile focusable${selected ? " is-active" : ""}${playlist ? " is-playlist" : ""}" data-zone="groups" data-row="${start + offset + 1}">${icon ? `<span class="livetv-group-icon">${icon}</span>` : ""}<span class="livetv-group-name">${escapeHtml(row.label)}</span>${locked ? '<span class="livetv-group-lock" aria-label="Locked">🔒</span>' : ""}${playlist || d.groupCounts ? `<span class="livetv-group-count">${playlist && this.playlistCollapsed && this.groupIndex >= 3 ? "•" : row.id === RECENTS ? this.recentChannels().length : row.count}</span>` : ""}</div>`;
      })
      .join("");
    return `<div class="livetv-group-search focusable" data-zone="groups" data-row="0">${SEARCH_ICON}<span>Search…</span></div><div class="livetv-group-list">${tiles}</div>`;
  },

  renderChannelPreview() {
    const playing =
      this.previewChannel || this.data?.channels?.find((channel) => channel.id === memory.playedId);
    if (!playing)
      return `<h2>${this.previewOn() ? "Pick a channel to watch" : "Preview window is off"}</h2><p>${this.previewOn() ? "OK plays it here. OK again opens it full screen." : "Press OK on a channel to watch."}</p>`;
    const list = this.programmesOf(playing) || [];
    const now = Date.now();
    const current = list.find((show) => show.start <= now && show.end > now);
    const next = list.find((show) => show.start > now);
    const info = (programme, label) => {
      const marks = titleMarks(programme.title);
      const isLive = label === "LIVE";
      const progress = clamp(
        (100 * (now - programme.start)) / (programme.end - programme.start),
        0,
        100
      );
      return `<div class="livetv-preview-show"><div class="livetv-preview-clock">${escapeHtml(formatTime(programme.start))}<br><span class="mui-tag${isLive ? " is-live" : ""}">${label}</span></div><div class="livetv-preview-program"><h2>${escapeHtml(marks.title)}</h2><p>${escapeHtml(programme.category || playing.name)}</p>${isLive ? `<div class="livetv-hero-progress"><span style="width:${progress.toFixed(1)}%"></span></div><p>${escapeHtml(timeLeftLabel(programme.end - now))}</p>` : ""}</div></div>`;
    };
    return `${current ? info(current, "LIVE") : ""}${next ? info(next, "NEXT") : ""}${!current && !next ? `<h2>${escapeHtml(playing.name)}</h2><p>No guide for this channel</p>` : ""}<footer class="livetv-channels-footer"><small>Hold OK for channel options</small>${playing.catchup ? `<button class="mui-pill focusable" data-zone="preview" data-row="0">${ARCHIVE_ICON} Past shows · ${clamp(Number(playing.catchup.days) || 1, 1, 14)} days</button>` : ""}<button class="mui-pill focusable" data-zone="preview" data-row="1">··· &nbsp; Options</button></footer>`;
  },

  renderHeroInfo() {
    const channel = this.currentChannel();
    if (!channel) {
      return `<div class="livetv-hero-text"><h2 class="livetv-hero-title">No channels in this group</h2><p class="livetv-hero-description">Press left to pick another group.</p></div>`;
    }
    const now = Date.now();
    const programme = this.focusedProgramme();
    const display = LiveTvGuideDisplay.get();
    const live = Boolean(programme && programme.start <= now && programme.end > now);
    const channelLine = [
      display.showNumbers && (display.sequentialNumbers ? this.channelIndex + 1 : channel.number),
      this.channelName(channel)
    ]
      .filter(Boolean)
      .join("  ");
    const state = programme ? (live ? "ON NOW" : programme.end <= now ? "EARLIER" : "LATER") : "";
    const show = (part) => LiveTvGuideDisplay.showsPart(part);
    let meta = "";
    let progress = "";
    let description = "";
    if (programme) {
      const parts = [
        show("time") ? `${dayClock(programme.start)} – ${formatTime(programme.end)}` : "",
        live && show("left") ? timeLeftLabel(programme.end - now) : "",
        show("category") && programme.category,
        display.showEpisodes && programme.episode,
        display.smallHeader && show("channel") && channelLine,
        display.smallHeader && display.showPlaylist && sourceLabel(this.source)
      ].filter(Boolean);
      meta = parts.join("  ·  ");
      if (live && show("progress")) {
        const total = Math.max(1, programme.end - programme.start);
        const percent = clamp(((now - programme.start) / total) * 100, 0, 100);
        progress = `<div class="livetv-hero-progress"><span style="width:${percent.toFixed(1)}%"></span></div>`;
      }
      const subtitle =
        programme.subtitle && programme.subtitle.toLowerCase() !== programme.title.toLowerCase()
          ? programme.subtitle
          : "";
      description =
        [subtitle, programme.description].filter(Boolean).join(" · ") || "No program information";
    } else {
      description = this.guideStatusText(channel);
    }
    const match = guideTitleMatch(programme);
    const artwork = display.showPoster ? match?.poster || programme?.icon || "" : "";
    const marks = programme ? titleMarks(programme.title) : { title: channel.name };
    const title = marks.title;
    const tag = show("tags")
      ? `${tagsHtml(marks)}${channel.catchup ? '<span class="mui-tag livetv-tag-new">CATCH-UP</span>' : ""}${show("category") && programme?.category ? `<span class="mui-tag livetv-tag-new">${escapeHtml(programme.category)}</span>` : ""}`
      : "";
    const channelRow =
      show("channel") && !display.smallHeader
        ? `<div class="livetv-hero-channel">${display.showLogos ? logoHtml(channel, "livetv-hero-channel-logo") : ""}<span class="livetv-hero-channel-name">${escapeHtml([channelLine, state, display.showPlaylist && sourceLabel(this.source)].filter(Boolean).join(" · "))}</span></div>`
        : "";
    return `
      ${display.showArtwork ? `<div class="livetv-hero-poster">${logoHtml(channel, "livetv-hero-poster-logo")}${artwork ? `<img src="${escapeAttribute(artwork)}" alt="" onerror="this.style.display='none'">` : ""}</div>` : ""}
      <div class="livetv-hero-text">
        ${channelRow}
        ${show("title") || tag ? `<div class="livetv-hero-title-row">${show("title") ? `<h2 class="livetv-hero-title mui-strong">${escapeHtml(title)}</h2>` : ""}${display.smallHeader ? "" : tag}</div>` : ""}
        ${meta ? `<div class="livetv-hero-meta">${escapeHtml(meta)}</div>` : ""}
        ${progress}
        ${show("description") ? `<p class="livetv-hero-description">${escapeHtml(description)}</p>` : ""}
      </div>
    `;
  },

  guideStatusText(channel) {
    const status = LiveTvGuide.status();
    if (!status || status.kind === "none") {
      return "No program information. Add a guide link to this playlist to fill in the guide.";
    }
    if (status.status === "error") return `Guide: ${status.error}`;
    if (this.programmesOf(channel) === null) return "Loading the guide…";
    return "No program information";
  },

  renderRuler() {
    const labels = [];
    const now = this.now;
    const ppm = this.pxPerMinute();
    const offset = ((now - this.windowStart) / MINUTE) * ppm;
    for (
      let tick = floorHalfHour(this.windowStart);
      tick < this.windowStart + this.visibleTime();
      tick += HALF_HOUR
    ) {
      const x = ((tick - this.windowStart) / MINUTE) * ppm;
      if (x >= 0 && Math.abs(x - offset) > 57)
        labels.push(
          `<span class="livetv-ruler-label" style="left:${Math.max(this.columnWidth + 4, this.columnWidth + x - 31)}px">${escapeHtml(formatTime(tick))}</span>`
        );
    }
    if (offset >= 0 && offset < this.areaWidth)
      labels.push(
        `<span class="livetv-ruler-label livetv-ruler-now" style="left:${Math.max(this.columnWidth, this.columnWidth + offset - 40)}px">${escapeHtml(formatTime(now))}</span>`
      );
    return `<span class="livetv-ruler-date mui-strong">${escapeHtml(dayLabel(this.windowStart))}</span>${labels.join("")}`;
  },

  renderRows() {
    const channels = this.visibleChannels();
    if (!channels.length) {
      return `<div class="livetv-empty-state"><h3>No channels in this group</h3><p>Press left to pick another group.</p></div>`;
    }
    return channels
      .map((channel, offset) => this.renderRow(channel, this.rowTop + offset))
      .join("");
  },

  rowClass(channel, index) {
    let name = "livetv-row";
    if (index === this.channelIndex) name += " is-focused";
    if (
      LiveTvGuideDisplay.get().showPlayingOutline &&
      (this.isPreviewing(channel) || channel.id === memory.playedId)
    )
      name += " is-playing";
    return name;
  },

  renderRow(channel, index) {
    const display = LiveTvGuideDisplay.get();
    const rowNumber = display.sequentialNumbers
      ? String(index + 1)
      : channel.number || String(index + 1);
    const number = display.showNumbers
      ? `<span class="livetv-row-number">${escapeHtml(rowNumber)}</span>`
      : "";
    const logo = display.showLogos ? logoHtml(channel, "livetv-row-logo") : "";
    const channelName = this.channelName(channel);
    const star = LiveTvChannelPrefs.isFavorite(this.source?.id, channel) ? STAR_ICON : "";
    const quality = /\b(?:4K|UHD|FHD|HD|SD)\b/i.exec(`${channel.name} ${channel.group || ""}`);
    const slots = `<span class="livetv-channel-slots"><span>${star}</span><span>${channel.catchup ? ARCHIVE_ICON : ""}</span><span>${quality && display.showQuality ? `<b>${escapeHtml(quality[0].toUpperCase())}</b>` : ""}</span></span>`;
    const name = display.showNames
      ? `<span class="livetv-row-name">${escapeHtml(channelName)}</span>`
      : "";
    if (this.tab === "channels") {
      const current = (this.programmesOf(channel) || []).find(
        (show) => show.start <= this.now && show.end > this.now
      );
      const marks = current && titleMarks(current.title);
      const playing =
        this.isPreviewing(channel) || (!this.previewChannel && channel.id === memory.playedId);
      return `<div class="livetv-row livetv-channel-item focusable${marks ? " has-show" : ""}${playing ? " is-playing" : ""}" data-channel="${escapeAttribute(channel.id)}" data-zone="grid" data-row="${index}">${number}${logo}${this.showFlags ? liveTvFlagHtml(channelName) : ""}<div class="livetv-channel-copy">${name || (!marks ? `<span class="livetv-row-name">${escapeHtml(channel.name)}</span>` : "")}${marks ? `<div class="livetv-current-show"><span>${escapeHtml(marks.title)}</span>${tagsHtml(marks)}</div>` : ""}</div>${slots}</div>`;
    }
    const [mainLabel, feed] = display.detailedRows
      ? guideFeedLabel(channelName)
      : [channelName, ""];
    const detail = [
      feed,
      display.showNumbers && (!display.twoLineNames || display.detailedRows) ? rowNumber : ""
    ]
      .filter(Boolean)
      .join(" · ");
    const groupName = display.showNames
      ? `<div class="livetv-channel-copy"><span class="livetv-row-name">${escapeHtml(mainLabel)}</span>${detail ? `<span class="livetv-row-number${display.detailedRows ? " is-detail" : ""}">${escapeHtml(detail)}</span>` : ""}</div>`
      : "";
    return `<div class="${this.rowClass(channel, index)}" data-channel="${escapeAttribute(channel.id)}">
        <div class="livetv-row-channel" data-zone="channel" data-row="${index}" style="width:${this.columnWidth - 17}px">${!display.showNames || (display.twoLineNames && !display.detailedRows) ? number : ""}${logo}${this.showFlags ? liveTvFlagHtml(channelName) : ""}${groupName}${slots}</div>
        <div class="livetv-row-programmes">${this.renderCells(channel, index)}</div>
      </div>`;
  },

  renderCells(channel, index) {
    const now = this.now;
    const from = this.windowStart;
    const to = from + this.visibleTime();
    const area = this.areaWidth || 1200;
    const ppm = this.pxPerMinute();
    const list = this.programmesOf(channel);
    const xOf = (time) => clamp(((time - from) / MINUTE) * ppm, 0, area);
    let cells = "";
    let cursor = from;
    const gap = (start, end) => {
      const left = xOf(start);
      const width = Math.round(xOf(end) - left - CELL_INSET * 2);
      if (end - start > MINUTE && width > 11)
        cells += `<div class="livetv-cell livetv-cell-empty${width < NARROW_CELL ? " is-narrow" : ""}" style="left:${Math.round(left + CELL_INSET)}px;width:${width}px" aria-hidden="true">${width > 127 ? "No information" : ""}</div>`;
    };
    (list || []).forEach((programme, programmeIndex) => {
      if (programme.end <= from || programme.start >= to) return;
      if (programme.start > cursor) gap(cursor, programme.start);
      cursor = Math.max(cursor, programme.end);
      const left = xOf(programme.start);
      const width = Math.round(xOf(programme.end) - left - CELL_INSET * 2);
      if (width < 4) return;
      let classes = "livetv-cell focusable";
      if (width < NARROW_CELL) classes += " is-narrow";
      if (programme.end <= now) classes += " is-past";
      const onNow = programme.start <= now && programme.end > now;
      if (onNow) classes += " is-on-now";
      const marks = titleMarks(programme.title);
      const title = escapeHtml(marks.title);
      const archive = programme.end <= now && isCatchupAvailable(channel, programme, now);
      // Half an hour has room for the title and one tag.
      const tags =
        width > 145
          ? tagsHtml(width > 220 || !marks.live ? marks : { ...marks, isNew: false })
          : "";
      cells += `<div class="${classes}" data-zone="grid" data-row="${index}" data-cell="${programmeIndex}" style="left:${Math.round(left + CELL_INSET)}px;width:${width}px"><span class="livetv-cell-title">${archive ? `<i class="livetv-archive-mark" aria-label="Catch-up">${ARCHIVE_ICON}</i>` : ""}<span>${title}</span>${tags ? `<i class="livetv-cell-tags">${tags}</i>` : ""}</span>${LiveTvGuideDisplay.get().showTimes && width > 91 ? `<small>${formatTime(programme.start)} – ${formatTime(programme.end)}</small>` : ""}${onNow ? `<i class="livetv-cell-progress" style="width:${Math.max(0, Math.round(xOf(now) - left - CELL_INSET))}px"></i>` : ""}</div>`;
    });
    if (cursor > from && cursor < to) gap(cursor, to);
    if (!cells || !/focusable/.test(cells)) {
      // No listings in this window: one blank block across the row.
      const text = list === null ? "Loading…" : escapeHtml(this.channelName(channel));
      return `<div class="livetv-cell livetv-cell-empty focusable" data-zone="grid" data-row="${index}" data-cell="-1" style="left:${CELL_INSET}px;width:${Math.round(area - CELL_INSET * 2)}px"><span>${text}</span></div>`;
    }
    return cells;
  },

  // Updates the rows in place. Rows that stay on screen keep their element,
  // so channel logos aren't fetched again on every key press.
  updateRows(rows) {
    const channels = this.visibleChannels();
    if (!channels.length) {
      this.patchRegion(rows, this.renderRows());
      return;
    }
    rows.renderedHtml = null;
    const existing = new Map();
    Array.prototype.forEach.call(rows.children, (node) => {
      if (node.hasAttribute("data-channel")) existing.set(node.getAttribute("data-row-key"), node);
      else rows.removeChild(node);
    });
    const holder = document.createElement("div");
    let before = rows.firstElementChild;
    channels.forEach((channel, offset) => {
      const index = this.rowTop + offset;
      const key = `${index}:${channel.id}`;
      let node = existing.get(key);
      if (node && node.channel === channel) {
        if (this.tab === "guide") {
          node.className = this.rowClass(channel, index);
          node.firstElementChild.style.width = `${this.columnWidth - 17}px`;
          const listings = this.programmesOf(channel);
          const signature = `${this.windowStart}:${this.areaWidth}:${this.clockRevision}`;
          if (node.cellSignature !== signature || node.listings !== listings) {
            this.patchRegion(node.lastElementChild, this.renderCells(channel, index));
            node.cellSignature = signature;
            node.listings = listings;
          }
        } else {
          const current = (this.programmesOf(channel) || []).find(
            (show) => show.start <= this.now && show.end > this.now
          );
          if (node.listing !== current) node = null;
          else
            node.classList.toggle(
              "is-playing",
              this.isPreviewing(channel) || (!this.previewChannel && channel.id === memory.playedId)
            );
        }
      } else node = null;
      if (!node) {
        holder.innerHTML = this.renderRow(channel, index);
        node = holder.firstElementChild;
        node.channel = channel;
        node.cellSignature = `${this.windowStart}:${this.areaWidth}:${this.clockRevision}`;
        node.listings = this.programmesOf(channel);
        node.listing =
          this.tab === "channels"
            ? (this.programmesOf(channel) || []).find(
                (show) => show.start <= this.now && show.end > this.now
              )
            : null;
        node.setAttribute("data-row-key", key);
      } else existing.delete(key);
      if (node !== before) rows.insertBefore(node, before);
      before = node.nextElementSibling;
    });
    existing.forEach((node) => rows.removeChild(node));
  },

  patchRegion(node, html) {
    if (node && node.renderedHtml !== html) {
      node.innerHTML = html;
      node.renderedHtml = html;
    }
  },

  positionNowLine() {
    const line = this.container?.querySelector("#liveTvNowLine");
    if (!line) return;
    const offset = ((this.now - this.windowStart) / MINUTE) * this.pxPerMinute();
    if (!LiveTvGuideDisplay.get().showNowLine || offset < 0 || offset > this.areaWidth) {
      line.style.display = "none";
      return;
    }
    line.style.display = "";
    line.style.left = `${Math.round(this.columnWidth + offset)}px`;
    line.style.height = `${Math.min(this.visibleChannels().length * this.rowPitch(), this.container.querySelector("#liveTvRows")?.clientHeight || 0)}px`;
  },

  // Redraws the guide in place: header card, groups, ruler and rows.
  updateGuide({ groups = true } = {}) {
    if (!this.isGuideView() || !this.container) return;
    const rows = this.container.querySelector("#liveTvRows");
    if (!rows) {
      this.render();
      return;
    }
    this.setShellState();
    this.measureArea();
    this.keepRowInView();
    this.now = Date.now();
    if (
      this.timelineInitial &&
      this.tab === "guide" &&
      this.programmesOf(this.currentChannel())?.length
    ) {
      this.timelineInitial = false;
      this.resetToNow();
    }
    this.showFlags = LiveTvGuideDisplay.get().showFlags;
    this.updateRows(rows);
    const hero = this.container.querySelector("#liveTvHeroInfo");
    this.patchRegion(
      hero,
      this.tab === "guide" ? this.renderHeroInfo() : this.renderChannelPreview()
    );
    const ruler = this.container.querySelector("#liveTvRuler");
    this.patchRegion(ruler, this.tab === "guide" ? this.renderRuler() : "");
    if (groups) {
      const node = this.container.querySelector("#liveTvGroups");
      this.patchRegion(node, this.renderGroups());
    }

    this.applyFocus();
    this.requestVisibleGuide();
  },

  requestVisibleGuide() {
    let channels = (this.groupChannels || []).slice(
      Math.max(0, this.rowTop - 2),
      this.rowTop + this.rowsOnScreen() * 2
    );
    if (this.previewChannel && video.current()) channels = channels.concat(this.previewChannel);
    LiveTvGuide.request(channels);
    this.positionNowLine();
  },

  scheduleGuideRedraw() {
    if (this.destroyed || this.redrawTimer) return;
    this.redrawTimer = setTimeout(() => {
      this.redrawTimer = null;
      if (!this.destroyed) {
        if (
          this.tab === "guide" &&
          LiveTvGuideDisplay.get().guideListingMode &&
          LiveTvGuide.status()?.kind === "xmltv"
        ) {
          const previous = this.currentChannel();
          this.refreshGroupChannels();
          const index = previous ? this.groupChannels.indexOf(previous) : -1;
          this.channelIndex = clamp(
            index >= 0 ? index : this.channelIndex,
            0,
            Math.max(0, this.groupChannels.length - 1)
          );
        }
        this.updateGuide({ groups: false });
      }
    }, GUIDE_REDRAW_MS);
  },

  onClockTick() {
    if (this.destroyed || !this.isGuideView()) return;
    if (this.prefsChanged && !this.popup && !this.gearOpen) {
      this.prefsChanged = false;
      this.refreshAfterPreferences();
    }
    const clock = this.container.querySelector("#liveTvClock");
    if (clock) clock.textContent = formatDateTime(Date.now());
    this.clockRevision = (this.clockRevision || 0) + 1;
    this.updateGuide({ groups: false });
  },

  // ---- playlists ------------------------------------------------------

  playlistRows() {
    const rows = LiveTvSources.list().map((source) => ({ kind: "source", source }));
    if (LiveTvSetupSync.available()) rows.push({ kind: "sync" });
    rows.push({ kind: "add", type: "xtream", label: "+ Add an Xtream login" });
    rows.push({ kind: "add", type: "m3u", label: "+ Add an M3U playlist link" });
    if (this.source) {
      rows.push({ kind: "reload", label: "Reload channels and guide" });
      rows.push({ kind: "back", label: "Back to the guide" });
    }
    return rows;
  },

  syncStatusText() {
    if (!LiveTvSetupSync.enabled()) {
      return "For invited accounts only. Turning it on sends your Nuvio sign-in and playlists to a test server.";
    }
    const status = LiveTvSetupSync.status;
    if (status.state === "syncing") return "Syncing…";
    if (status.state === "error") return status.message;
    if (status.lastSyncAt) {
      const minutes = Math.floor((Date.now() - status.lastSyncAt) / 60000);
      const when =
        minutes < 1 ? "just now" : minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
      return `Playlists synced with your Nuvio account · ${when}`;
    }
    return "Playlists sync with your Nuvio account's other devices.";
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
                <span class="livetv-playlist-name">${escapeHtml(sourceLabel(source))}${source.sportsOnly ? " · Sports Hub Only" : ""}</span>
                <span class="livetv-muted">${escapeHtml(kind)}${source.id === activeId ? " · in use" : ""}</span>
              </div>
              <div class="livetv-list-button focusable livetv-edit-source" data-zone="list" data-row="${index}" data-col="2">Edit</div>
              <div class="livetv-list-button livetv-remove-button focusable${removing ? " is-warning" : ""}" data-zone="list" data-row="${index}" data-col="1">${removing ? "Press OK again to remove" : "Remove"}</div>
            </div>`;
        }
        if (row.kind === "sync") {
          const on = LiveTvSetupSync.enabled();
          return `<div class="livetv-playlist-row">
              <div class="livetv-list-button focusable" data-zone="list" data-row="${index}" data-col="0">
                <span class="livetv-playlist-name">${on ? "Sync now" : "Setup Sync is off"}</span>
                <span class="livetv-muted">${escapeHtml(this.syncStatusText())}</span>
              </div>
              <div class="livetv-list-button livetv-remove-button focusable" data-zone="list" data-row="${index}" data-col="1">${on ? "Turn off" : "Turn on"}</div>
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
      {
        kind: "button",
        action: "sportsOnly",
        label: `Sports Hub Only: ${this.formSportsOnly ? "On" : "Off"}`
      },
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

  // The group column shows while it has the focus (Android slides it in).
  setShellState() {
    const shell = this.container?.querySelector(".livetv-shell");
    if (!shell) return;
    shell.classList.toggle(
      "livetv-groups-open",
      this.isGuideView() &&
        (this.zone === "groups" || (this.zone === "gear" && this.lastGuideZone === "groups"))
    );
  },

  focusTarget() {
    const main = this.container?.querySelector(".livetv-main");
    if (!main) return null;
    if (this.zone === "header") {
      return main.querySelector(`[data-zone="header"][data-row="${this.headerIndex}"]`);
    }
    if (this.popup) {
      if (this.popup.index === -1) return this.container.querySelector('[data-zone="popup-close"]');
      if (this.popup.dayFocus >= 0)
        return this.container.querySelector(
          `[data-zone="popup-day"][data-row="${this.popup.dayFocus}"]`
        );
      return this.container.querySelector(`[data-zone="popup"][data-row="${this.popup.index}"]`);
    }
    if (this.zone === "top")
      return main.querySelector(`[data-zone="top"][data-row="${this.topIndex}"]`);
    if (this.zone === "gear") {
      return this.container.querySelector(
        `[data-zone="gear"][data-row="${this.gearRow}"][data-col="${this.gearCol}"]`
      );
    }
    if (this.zone === "groups") {
      return main.querySelector(`[data-zone="groups"][data-row="${this.panelIndex}"]`);
    }
    if (this.zone === "preview")
      return main.querySelector(`[data-zone="preview"][data-row="${this.previewIndex}"]`);
    if (this.zone === "name")
      return main.querySelector(".livetv-row.is-focused .livetv-row-channel");
    if (this.zone === "grid") {
      return this.tab === "channels"
        ? main.querySelector(`.livetv-channel-item[data-row="${this.channelIndex}"]`)
        : main.querySelector(
            `.livetv-row.is-focused [data-cell="${this.programmesOf(this.currentChannel())?.indexOf(this.focusedProgramme()) ?? -1}"]`
          ) || main.querySelector(".livetv-row.is-focused .livetv-cell.focusable");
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
    if (this.zone === "sidebar" && !this.popup) {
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
        main?.querySelector('[data-zone="groups"]') ||
        null;
      if (target) {
        this.zone = target.dataset.zone;
        const index = Number(target.dataset.row || 0);
        if (this.zone === "header") this.headerIndex = index;
        if (this.zone === "list") this.listIndex = index;
        if (this.zone === "form") this.formIndex = index;
        if (this.zone === "groups") this.panelIndex = index;
        this.setShellState();
      }
    }
    this.container
      .querySelectorAll(
        ".focusable.focused, .livetv-row-channel.focused, .livetv-drawer-close.focused"
      )
      .forEach((node) => {
        if (node !== target) node.classList.remove("focused");
      });
    if (!target) return;
    target.classList.add("focused");
    if (!target.hasAttribute("tabindex") && target.tagName !== "BUTTON") target.tabIndex = 0;
    focusWithoutScroll(target);
    if (this.zone === "gear" && !this.popup && this.gearRow >= 0) this.keepGearRowInView(target);
    if (this.zone === "list" && !this.popup) this.keepPlaylistRowInView(target);
    if (!this.popup) this.lastMainZone = this.zone;
    if (!this.layoutPrefs?.modernSidebar) {
      setLegacySidebarExpanded(this.container, false);
    }
  },

  keepPlaylistRowInView(target) {
    const list = this.container.querySelector(".livetv-playlists");
    const row = target.closest(".livetv-playlist-row");
    if (!list || !row) return;
    const view = list.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (box.top < view.top + 4) list.scrollTop -= view.top + 4 - box.top;
    else if (box.bottom > view.bottom - 4) list.scrollTop += box.bottom - view.bottom + 4;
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
    this.container
      .querySelectorAll(
        ".focusable.focused, .livetv-row-channel.focused, .livetv-drawer-close.focused"
      )
      .forEach((entry) => {
        if (entry !== node) entry.classList.remove("focused");
      });
    node.classList.add("focused");
    focusWithoutScroll(node);
    if (!this.layoutPrefs?.modernSidebar) {
      setLegacySidebarExpanded(this.container, true);
    }
  },

  // Back from the side menu: Android puts you on the groups.
  focusMain() {
    if (this.layoutPrefs?.modernSidebar && this.sidebarExpanded) {
      this.sidebarExpanded = false;
      setModernSidebarExpanded(this.container, false);
    }
    if (this.isGuideView()) {
      this.zone = "groups";
      if (this.panelIndex < 1) this.panelIndex = this.selectedTile();
      this.updateGuide();
      return;
    }
    this.zone = this.lastMainZone && this.lastMainZone !== "sidebar" ? this.lastMainZone : "list";
    this.applyFocus();
  },

  onSidebarReselect() {
    this.focusMain();
  },

  // ---- guide actions ----------------------------------------------------

  // With the preview window on, OK plays a channel there and OK on the same
  // channel again goes full screen (Android); otherwise straight to full screen.
  async play(channel = this.currentChannel(), { full = false } = {}) {
    const source = this.source;
    if (isLocked(source?.id, channel) && !(await requestUnlock(source.id, channel))) return;
    if (this.destroyed || this.source !== source) return;
    const params = LiveTvRepository.playbackParams(this.source, channel);
    if (!params) return;
    if (!full && this.previewOn() && !this.isPreviewing(channel)) {
      const rect = this.previewRect();
      if (rect && video.play(channel, { rect, params })) {
        this.noteTuned(channel);
        memory.preview = { sourceId: this.source.id, id: channel.id, name: channel.name };
        this.previewChannel = channel;
        this.updatePreviewNote();
        this.updateGuide({ groups: false });
        return;
      }
    }
    video.stop();
    this.noteTuned(channel);
    memory.playedId = channel.id;
    memory.watching = true;
    this.rememberPosition();
    const group = this.categories[this.groupIndex];
    const playerGroups = { [FAVORITES]: PLAYER_FAVORITES, [RECENTS]: PLAYER_RECENTS };
    Router.navigate("player", {
      ...params,
      // Your own groups aren't in the player's list: it starts on all channels.
      livePlayerGroup: group?.custom ? null : playerGroups[group?.id] || group?.id || null
    });
  },

  activateProgramme() {
    const channel = this.currentChannel();
    const programme = this.tab === "guide" ? this.focusedProgramme() : null;
    if (programme?.end <= Date.now() && isCatchupAvailable(channel, programme))
      this.playArchive(channel, programme);
    else if (programme?.start > Date.now() || programme?.end <= Date.now()) this.openShowMenu();
    else this.play(channel);
  },

  async playArchive(channel, programme) {
    const source = this.source;
    if (isLocked(source?.id, channel) && !(await requestUnlock(source.id, channel))) return;
    if (this.destroyed || this.source !== source) return;
    const params = LiveTvRepository.archivePlaybackParams(this.source, channel, programme);
    if (!params) {
      this.openPopup("Replay unavailable", "This programme cannot be replayed.", [
        { label: "Close", run: () => this.closePopup() }
      ]);
      return;
    }
    this.popup = null;
    video.stop();
    this.rememberPosition();
    Router.navigate("player", params);
  },

  openShowMenu() {
    const channel = this.currentChannel();
    const programme = this.tab === "guide" ? this.focusedProgramme() : null;
    if (!programme) return this.openChannelOptions(channel);
    this.openPopup(
      titleMarks(programme.title).title,
      `${this.channelName(channel)} · ${formatTime(programme.start)} – ${formatTime(programme.end)}`,
      [
        { label: "Program info", run: () => this.openProgramInfo(channel, programme) },
        { label: "Fix match", run: () => this.openFixMatch(programme) },
        ...(isCatchupAvailable(channel, programme)
          ? [{ label: "Watch replay", run: () => this.playArchive(channel, programme) }]
          : []),
        { label: "Channel options", run: () => this.openChannelOptions(channel, programme) }
      ],
      true
    );
  },

  openChannelOptions(channel = this.currentChannel(), programme = null) {
    if (!channel) return;
    if (!programme)
      programme = (this.programmesOf(channel) || []).find(
        (show) => show.start <= Date.now() && show.end > Date.now()
      );
    const id = this.source.id;
    const favorite = LiveTvChannelPrefs.isFavorite(id, channel);
    const choices = [
      {
        label: favorite ? "Remove from Favorites" : "Add to Favorites",
        run: () => {
          LiveTvChannelPrefs.setFavorite(id, channel, !favorite);
          this.refreshAfterPreferences();
        }
      }
    ];
    if (isCatchupAvailable(channel, programme))
      choices.push({
        label: programme.end > Date.now() ? "Watch from the beginning" : "Watch replay",
        run: () => this.playArchive(channel, programme)
      });
    choices.push({
      label: "Watch full screen",
      run: () => {
        this.closePopup();
        this.play(channel, { full: true });
      }
    });
    if (channel.catchup)
      choices.push({ label: "Past shows", run: () => this.openPastShows(channel) });
    if (programme)
      choices.push(
        { label: "Program info", run: () => this.openProgramInfo(channel, programme) },
        { label: "Fix match", run: () => this.openFixMatch(programme) }
      );
    choices.push({
      label: "Rename channel",
      run: () =>
        this.openTextPrompt("Rename channel", this.channelName(channel), (name) =>
          this.setPreference("channels", channel.id, { name })
        )
    });
    choices.push({
      label: "Hide channel",
      run: () => this.setPreference("channels", channel.id, { hidden: true })
    });
    choices.push({ label: "Add to group", run: () => this.openAddToGroup(channel) });
    if (hasPin()) choices.push(this.lockOption("channels", channel.originalId || channel.id));
    this.openPopup(
      this.channelName(channel),
      channel.number ? `Channel ${channel.number}` : "",
      choices,
      true
    );
  },

  setPreference(kind, id, change) {
    const sourceId = this.source.id;
    LiveTvChannelPrefs.update(sourceId, kind, id, change);
    this.refreshAfterPreferences();
  },

  refreshAfterPreferences() {
    this.prefsChanged = false;
    const group = this.categories[this.groupIndex]?.id;
    this.popupStack = [];
    this.popup = null;
    this.refreshCategories();
    this.groupIndex = Math.max(
      0,
      this.categories.findIndex((entry) => entry.id === group)
    );
    this.panelIndex = this.selectedTile();
    this.refreshGroupChannels();
    this.channelIndex = clamp(this.channelIndex, 0, Math.max(0, this.groupChannels.length - 1));
    this.render();
  },

  openCategoryMenu() {
    const group = this.panelRow(this.panelIndex);
    const category = this.categories[group?.index];
    if (group?.kind === "playlist") return this.openLiveTvSettings();
    if (!category || group.index < 3) return;
    const order = this.categories.slice(3).map(({ id }) => id);
    const move = (delta) => {
      const index = order.indexOf(category.id);
      const destination = clamp(index + delta, 0, order.length - 1);
      order.splice(index, 1);
      order.splice(destination, 0, category.id);
      this.setPreference("layout", "categories", { order });
    };
    this.openPopup(
      "Category options",
      category.name,
      [
        {
          label: "Rename category",
          run: () =>
            this.openTextPrompt("Rename category", category.name, (name) =>
              this.setPreference("groups", category.id, { name })
            )
        },
        { label: "Move up", run: () => move(-1) },
        { label: "Move down", run: () => move(1) },
        {
          label: "Hide category",
          run: () => this.setPreference("groups", category.id, { hidden: true })
        },
        ...(category.custom
          ? [
              {
                label: "Delete group",
                run: () =>
                  this.openPopup("Delete group?", category.name, [
                    {
                      label: "Delete group",
                      run: () =>
                        this.saveCustomGroups(
                          this.customGroups().filter(({ id }) => id !== category.id)
                        )
                    },
                    { label: "Cancel", run: () => this.closePopup() }
                  ])
              }
            ]
          : hasPin()
            ? [this.lockOption("groups", category.id)]
            : [])
      ],
      true
    );
  },

  customGroups() {
    return LiveTvChannelPrefs.get(this.source?.id, "layout", "customGroups").groups || [];
  },

  saveCustomGroups(groups) {
    this.setPreference("layout", "customGroups", { groups });
  },

  newGroup(channel = null) {
    this.openTextPrompt("New group", "", (name) => {
      if (!name) return;
      const id = `custom:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
      this.saveCustomGroups(
        this.customGroups().concat({ id, name, channels: channel ? [channel.id] : [] })
      );
    });
  },

  openAddToGroup(channel) {
    const groups = this.customGroups();
    const actions = groups.map((group) => {
      const has = group.channels.includes(channel.id);
      return {
        label: `${has ? "Remove from" : "Add to"} ${group.name}`,
        run: () => {
          const channels = has
            ? group.channels.filter((id) => id !== channel.id)
            : group.channels.concat(channel.id);
          this.saveCustomGroups(
            groups.map((entry) => (entry === group ? { ...entry, channels } : entry))
          );
        }
      };
    });
    actions.push({ label: "New group", run: () => this.newGroup(channel) });
    this.openPopup("Custom groups", this.channelName(channel), actions);
  },

  lockOption(kind, id) {
    const sourceId = this.source.id;
    const locked = LiveTvChannelPrefs.get(sourceId, kind, id).locked;
    return {
      label: locked ? "Remove lock" : "Lock with PIN",
      run: async () => {
        if (locked && !(await promptLiveTvPin("Enter PIN to remove lock", verify))) return;
        setLocked(sourceId, kind, id, !locked);
        if (!this.destroyed && this.source?.id === sourceId) this.refreshAfterPreferences();
      }
    };
  },

  openHidden() {
    const sourceId = this.source.id;
    const actions = [];
    (this.data?.groups || []).forEach((group) => {
      if (LiveTvChannelPrefs.get(sourceId, "groups", group.id).hidden)
        actions.push({
          label: `Show category: ${group.name}`,
          run: () => this.setPreference("groups", group.id, { hidden: false })
        });
    });
    (this.data?.channels || []).forEach((channel) => {
      if (LiveTvChannelPrefs.get(sourceId, "channels", channel.id).hidden)
        actions.push({
          label: `Show channel: ${this.channelName(channel)}`,
          run: () => this.setPreference("channels", channel.id, { hidden: false })
        });
    });
    this.openPopup(
      "Hidden channels and categories",
      actions.length ? "" : "Nothing is hidden",
      actions.length ? actions : [{ label: "Close", run: () => this.closePopup() }]
    );
  },

  openTextPrompt(title, value, onSave) {
    const popup = this.openPopup(title, "", [
      {
        label: "Save",
        run: () => onSave(this.container.querySelector(".livetv-popup input").value.trim())
      },
      { label: "Cancel", run: () => this.closePopup() }
    ]);
    popup.input = value;
    this.renderPopup();
    this.container.querySelector(".livetv-popup input")?.focus();
  },

  openFixMatch(programme, query = titleMarks(programme.title).title, type = "multi") {
    const choices = [
      {
        label: "Edit search",
        run: () =>
          this.openTextPrompt("Search TMDB", query, (value) => {
            this.closePopup();
            this.closePopup();
            this.openFixMatch(programme, value, type);
          })
      },
      {
        label: `Type: ${{ multi: "All", tv: "Shows", movie: "Movies" }[type]}`,
        run: () => {
          this.closePopup();
          this.openFixMatch(programme, query, { multi: "tv", tv: "movie", movie: "multi" }[type]);
        }
      }
    ];
    if (guideTitleMatch(programme))
      choices.push({
        label: "Clear match",
        run: () => {
          saveGuideTitleMatch(programme, null);
          this.refreshAfterPreferences();
        }
      });
    const popup = this.openPopup("Fix match", `${query} · Searching…`, choices);
    void findGuideTitleMatches(query, type)
      .catch(() => [])
      .then((results) => {
        if (this.destroyed || this.popup !== popup) return;
        popup.text = results.length ? query : `${query} · No matches found`;
        popup.actions = choices.concat(
          results.map((choice) => ({
            label: [choice.name, choice.type === "tv" ? "Show" : "Movie", choice.year]
              .filter(Boolean)
              .join(" · "),
            run: () => {
              saveGuideTitleMatch(programme, choice);
              this.refreshAfterPreferences();
            }
          }))
        );
        if (results.length) popup.index = choices.length;
        this.renderPopup();
        this.applyFocus();
      });
  },

  openProgramInfo(channel, programme) {
    const actions = [];
    if (isCatchupAvailable(channel, programme))
      actions.push({
        label: programme.end > Date.now() ? "Watch from the beginning" : "Watch replay",
        run: () => this.playArchive(channel, programme)
      });
    actions.push({ label: "Close", run: () => this.closePopup() });
    const description = `${dayClock(programme.start)} – ${formatTime(programme.end)} · ${channel.name}${programme.description ? `\n\n${programme.description}` : ""}`;
    this.openPopup(titleMarks(programme.title).title, description, actions);
  },

  async openPastShows(channel) {
    const source = this.source;
    if (isLocked(source?.id, channel) && !(await requestUnlock(source.id, channel))) return;
    if (this.destroyed || this.source !== source) return;
    const waiting = this.openPopup("Past shows", "Loading…", [
      { label: "Close", run: () => this.closePopup() }
    ]);
    const shows = await LiveTvGuide.archiveFor(channel);
    if (this.destroyed || this.popup !== waiting) return;
    const days = new Map();
    const now = Date.now();
    shows
      .slice()
      .reverse()
      .forEach((programme) => {
        if (programme.end > now || !isCatchupAvailable(channel, programme, now)) return;
        const day = startOfDay(programme.start);
        if (!days.has(day)) days.set(day, []);
        days.get(day).push(programme);
      });
    const actions = [];
    const dayPills = [];
    days.forEach((programmes, day) => {
      const heading = `${dayLabel(day)} · ${new Date(day).toLocaleDateString()}`;
      dayPills.push({ label: dayLabel(day), index: actions.length });
      programmes.forEach((programme, index) =>
        actions.push({
          heading: index === 0 ? heading : "",
          time: formatTime(programme.start),
          label: titleMarks(programme.title).title,
          description: programme.description || "",
          run: () => this.playArchive(channel, programme)
        })
      );
    });
    waiting.actions = actions.length ? actions : [{ label: "Close", run: () => this.closePopup() }];
    waiting.text = actions.length ? channel.name : "No past shows available";
    waiting.dayPills = dayPills;
    waiting.dayFocus = -1;
    this.renderPopup();
    this.applyFocus();
  },

  openPopup(title, text, actions, drawer = false) {
    if (this.popup) this.popupStack.push(this.popup);
    else this.popupStack = [];
    this.popup = { title, text, actions, index: 0, drawer };
    this.placePreview();
    this.renderPopup();
    this.applyFocus();
    return this.popup;
  },

  closePopup() {
    this.popup = this.popupStack?.pop() || null;
    this.renderPopup();
    this.applyFocus();
    this.resumePreview();
  },

  renderPopup() {
    this.container.querySelector(".livetv-popup-layer:not(.livetv-display-layer)")?.remove();
    if (!this.popup) return;
    const { title, text, actions, index, input, dayPills, dayFocus, drawer, search, dropdown } =
      this.popup;
    const dayStart = Math.max(
      0,
      (dayFocus >= 0
        ? dayFocus
        : dayPills?.findIndex(
            (entry, i) => index >= entry.index && index < (dayPills[i + 1]?.index ?? actions.length)
          )) - 3 || 0
    );
    const pills = dayPills
      ?.slice(dayStart, dayStart + 7)
      .map(
        ({ label }, i) =>
          `<button class="mui-pill mui-focusable focusable" data-zone="popup-day" data-row="${dayStart + i}">${escapeHtml(label)}</button>`
      )
      .join("");
    const shown = dropdown ? 6 : drawer ? 11 : dayPills?.length ? 4 : 7;
    const first = windowStart(index, actions.length, shown);
    const html = actions
      .slice(first, first + shown)
      .map(
        ({ label, time, description, heading }, i) =>
          `${heading ? `<h3>${escapeHtml(heading)}</h3>` : ""}<button class="mui-focusable focusable${time ? " livetv-archive-show" : ""}" data-zone="popup" data-row="${first + i}">${time ? `<time>${escapeHtml(time)}</time>` : ""}${escapeHtml(label)}${description ? `<small>${escapeHtml(description)}</small>` : ""}</button>`
      )
      .join("");
    const dropdownStyle = dropdown
      ? `style="left:${dropdown.left}px;top:${dropdown.top}px;width:${dropdown.width}px"`
      : "";
    this.container
      .querySelector(".livetv-shell")
      ?.insertAdjacentHTML(
        "beforeend",
        `<div class="livetv-popup-layer${dropdown ? " livetv-dropdown-layer" : ""}" role="dialog" aria-label="${escapeAttribute(title)}"><div ${dropdownStyle} class="livetv-popup ${drawer && !dropdown ? "mui-drawer livetv-menu-drawer" : "mui-card"}${search ? " livetv-search-prompt" : ""}${dropdown ? " livetv-display-dropdown" : ""}">${drawer && !dropdown ? '<button class="mui-round livetv-drawer-close" data-zone="popup-close" aria-label="Close">×</button>' : ""}${dropdown ? "" : `<h2>${escapeHtml(title)}</h2>`}${text ? `<p>${escapeHtml(text)}</p>` : ""}${input !== undefined ? `<input type="text" value="${escapeAttribute(input)}" aria-label="${escapeAttribute(title)}">` : ""}${pills ? `<div class="livetv-archive-days">${pills}</div>` : ""}${html}</div></div>`
      );
  },

  runPopupAction() {
    if (this.popup?.index === -1) return this.closePopup();
    this.popup?.actions[this.popup.index]?.run();
  },

  onPopupKey(code) {
    const popup = this.popup;
    if (popup.dayPills?.length) {
      if (popup.dayFocus >= 0) {
        if (code === KEY.LEFT || code === KEY.RIGHT)
          popup.dayFocus = clamp(
            popup.dayFocus + (code === KEY.LEFT ? -1 : 1),
            0,
            popup.dayPills.length - 1
          );
        else if (code === KEY.ENTER || code === KEY.DOWN) {
          if (this.okAction) return true;
          popup.index = popup.dayPills[popup.dayFocus].index;
          popup.dayFocus = -1;
        } else return code === KEY.UP;
        this.renderPopup();
        this.applyFocus();
        return true;
      }
      if (code === KEY.LEFT || (code === KEY.UP && popup.index === 0)) {
        popup.dayFocus = 0;
        this.renderPopup();
        this.applyFocus();
        return true;
      }
    }
    if (code === KEY.ENTER) {
      if (!this.okAction) this.runPopupAction();
      return true;
    }
    if (code === KEY.UP || code === KEY.DOWN) {
      this.popup.index = clamp(
        this.popup.index + (code === KEY.UP ? -1 : 1),
        this.popup.drawer && !this.popup.dropdown ? -1 : 0,
        this.popup.actions.length - 1
      );
      this.renderPopup();
      this.applyFocus();
      return true;
    }
    return code === KEY.LEFT || code === KEY.RIGHT;
  },

  // ---- preview window ---------------------------------------------------

  previewOn() {
    const display = LiveTvGuideDisplay.get();
    return display.showPreview && this.mode === "browse" && Boolean(this.data);
  },

  isPreviewing(channel) {
    const current = video.current();
    return Boolean(
      current && channel && current.id === channel.id && current.name === channel.name
    );
  },

  previewRect() {
    const slot = this.container?.querySelector("#liveTvPreview");
    const app = document.getElementById("app");
    if (!slot || !app) return null;
    const r = slot.getBoundingClientRect();
    const a = app.getBoundingClientRect();
    if (!r.width || !a.width) return null;
    const scale = a.width / (app.offsetWidth || a.width);
    return {
      x: (r.left - a.left) / scale,
      y: (r.top - a.top) / scale,
      width: r.width / scale,
      height: r.height / scale
    };
  },

  previewNote() {
    if (!video.current()) return "Press OK on a channel to preview";
    if (video.state === "starting") return "Loading…";
    if (video.state === "error")
      return "This channel didn't play here. Press OK again for full screen.";
    return "";
  },

  updatePreviewNote() {
    const note = this.container?.querySelector("#liveTvPreviewNote");
    if (note) note.textContent = this.previewNote();
  },

  // After each redraw the picture follows its slot; no slot, no picture.
  placePreview() {
    if (!video.current()) return;
    const rect = !this.previewOn() || this.gearOpen || this.popup ? null : this.previewRect();
    if (rect) video.move(rect);
    else this.stopPreview({ keep: Boolean(this.gearOpen || this.popup) });
  },

  stopPreview({ keep = false } = {}) {
    if (!keep) {
      memory.preview = null;
      this.previewChannel = null;
    }
    if (video.current()) video.stop();
    this.updatePreviewNote();
  },

  // Back from full screen, or the gear closed: the same channel again.
  resumePreview() {
    const wanted = memory.preview;
    if (!wanted || !this.previewOn() || this.gearOpen || this.popup || video.current()) return;
    if (wanted.sourceId !== this.source?.id) return;
    const channel = (this.data?.channels || []).find(
      (entry) => entry.id === wanted.id && entry.name === wanted.name
    );
    const rect = this.previewRect();
    if (isLocked(this.source?.id, channel)) {
      memory.preview = null;
      return;
    }
    const params = channel && LiveTvRepository.playbackParams(this.source, channel);
    if (!rect || !params || !video.play(channel, { rect, params })) memory.preview = null;
    else this.previewChannel = channel;
    this.updatePreviewNote();
    this.updateGuide({ groups: false });
  },

  openSearch({ all = false } = {}) {
    if (all) {
      this.rememberPosition();
      Router.navigate("search");
      return;
    }
    const submit = () => {
      const query = this.container.querySelector(".livetv-popup input")?.value.trim() || "";
      this.popup = null;
      this.rememberPosition();
      Router.navigate("search", { liveTvScope: "guide", query });
    };
    const popup = this.openPopup("Search channels", "", [{ label: "Search", run: submit }]);
    popup.input = "";
    popup.search = true;
    this.renderPopup();
    this.container.querySelector(".livetv-popup input")?.focus();
  },

  resetToNow() {
    this.browsingArchive = false;
    this.focusTime = Date.now();
    const current = (this.programmesOf(this.currentChannel()) || []).find(
      (show) => show.start <= this.focusTime && show.end > this.focusTime
    );
    this.windowStart = initialGuideStart(this.focusTime, current?.start);
  },

  openGroups() {
    clearTimeout(this.groupTimer);
    this.resetToNow();
    this.zone = "groups";
    this.panelIndex = this.selectedTile();
    this.updateGuide();
  },

  closeGroups() {
    clearTimeout(this.groupTimer);
    this.zone = "grid";
    this.updateGuide();
  },

  // Shows a group's channels (the group column stays open).
  showGroup(index) {
    const groups = this.categories || [];
    if (!groups.length || index == null) return false;
    const next = clamp(index, 0, groups.length - 1);
    if (next === this.groupIndex) return false;
    this.groupIndex = next;
    this.channelIndex = 0;
    this.rowTop = 0;
    this.refreshGroupChannels();
    return true;
  },

  // OK on a group: show it and go to its channels.
  async selectGroup(index) {
    const group = this.categories[index];
    const source = this.source;
    const target = group && { group: group.id };
    if (isLocked(source?.id, target) && !(await requestUnlock(source.id, target))) return;
    if (this.destroyed || this.source !== source) return;
    clearTimeout(this.groupTimer);
    this.showGroup(index);
    this.resetToNow();
    this.zone = "grid";
    this.updateGuide();
  },

  moveGroupFocus(next) {
    next = clamp(next, 0, this.groupTiles().length - 1);
    if (next === this.panelIndex) return;
    this.panelIndex = next;
    this.updateGuide();
    clearTimeout(this.groupTimer);
    const row = this.panelRow(next);
    if (row?.kind !== "group") return;
    this.groupTimer = setTimeout(() => {
      this.groupTimer = null;
      if (this.destroyed || this.zone !== "groups") return;
      if (
        !isLocked(this.source?.id, { group: this.categories[row.index]?.id }) &&
        this.showGroup(row.index)
      )
        this.updateGuide({ groups: true });
    }, GROUP_PREVIEW_MS);
  },

  // Up and Down go round the list, as on Android; paging doesn't.
  moveRow(delta, { wrap = false } = {}) {
    const total = this.groupChannels?.length || 0;
    if (!total) return;
    let next = this.channelIndex + delta;
    next = wrap ? (next + total) % total : clamp(next, 0, total - 1);
    if (next === this.channelIndex) return;
    this.channelIndex = next;
    this.keepRowInView();
    this.updateGuide({ groups: false });
  },

  // Right: the next programme, moving the timeline along when needed.
  moveProgrammeRight() {
    const list = this.programmesOf(this.currentChannel());
    if (!list || !list.length) return;
    const now = Date.now();
    const index = this.focusedProgrammeIndex(list, this.isBrowsingTime() ? this.focusTime : now);
    const next = index >= 0 ? list[index + 1] : list.find((entry) => entry.start > now);
    if (!next) return;
    this.focusTime = next.start;
    this.browsingArchive = next.start < now && next.end <= now;
    // Android scrolls 30 minutes at a time near the end of the window.
    while (this.focusTime >= this.windowStart + this.visibleTime() - HALF_HOUR / 2) {
      this.windowStart += HALF_HOUR;
    }
    this.updateGuide({ groups: false });
  },

  // Left: the previous programme, or the groups from what's on now.
  canMoveToPast() {
    const channel = this.currentChannel();
    const list = this.programmesOf(channel);
    const index = list?.indexOf(this.focusedProgramme());
    return index > 0 && isCatchupAvailable(channel, list[index - 1]);
  },

  moveProgrammeLeft(held = false) {
    const list = this.programmesOf(this.currentChannel());
    const now = Date.now();
    const index = this.focusedProgrammeIndex(list, this.isBrowsingTime() ? this.focusTime : now);
    const current = index >= 0 ? list[index] : null;
    if (
      current &&
      index > 0 &&
      (this.browsingArchive ||
        (held &&
          current.start <= now &&
          isCatchupAvailable(this.currentChannel(), list[index - 1], now)))
    ) {
      const previous = list[index - 1];
      this.browsingArchive = true;
      this.focusTime = previous.start;
      if (this.focusTime < this.windowStart) this.windowStart = floorHalfHour(this.focusTime);
      this.updateGuide({ groups: false });
      return;
    }
    if (!current || current.start <= now || index === 0) {
      if (LiveTvGuideDisplay.get().browseNames) {
        this.zone = "name";
        this.applyFocus();
      } else this.openGroups();
      return;
    }
    const previous = list[index - 1];
    this.focusTime = Math.max(previous.start, now);
    while (this.windowStart > floorHalfHour(now) && this.focusTime < this.windowStart) {
      this.windowStart -= HALF_HOUR;
    }
    this.updateGuide({ groups: false });
  },

  // Typing a channel number jumps to it after a short pause.
  typeDigit(digit) {
    if (!this.isGuideView()) return false;
    this.digits = (this.digits + digit).slice(0, MAX_DIGITS);
    this.showDigits();
    clearTimeout(this.digitTimer);
    this.digitTimer = setTimeout(() => this.jumpToNumber(), DIGIT_JUMP_MS);
    return true;
  },

  showDigits() {
    const grid = this.container?.querySelector(".livetv-grid");
    if (!grid) return;
    let badge = grid.querySelector(".livetv-digits");
    if (!this.digits) {
      badge?.parentNode?.removeChild(badge);
      return;
    }
    if (!badge) {
      badge = document.createElement("div");
      badge.className = "livetv-digits";
      grid.appendChild(badge);
    }
    badge.textContent = this.digits;
  },

  async jumpToNumber() {
    const wanted = this.digits;
    this.digits = "";
    this.digitTimer = null;
    this.showDigits();
    if (!wanted || this.destroyed) return;
    let index = LiveTvGuideDisplay.get().sequentialNumbers
      ? Number(wanted) - 1
      : this.groupChannels.findIndex((channel) => String(channel.number) === wanted);
    if (index < 0 && !LiveTvGuideDisplay.get().sequentialNumbers && this.groupIndex !== 0) {
      // Not in this group: look in all channels.
      const all = LiveTvRepository.channelsInGroup(this.data?.groups?.[0]?.id).filter(
        (channel) => !LiveTvRepository.isHidden(channel)
      );
      const found = all.findIndex((channel) => String(channel.number) === wanted);
      if (found >= 0) {
        this.showGroup(0);
        index = this.groupChannels.indexOf(all[found]);
      }
    }
    if (index < 0 || index >= this.groupChannels.length) return;
    const target = this.groupChannels[index];
    if (isLocked(this.source?.id, target) && !(await requestUnlock(this.source.id, target))) return;
    if (this.destroyed || this.groupChannels[index] !== target) return;
    this.channelIndex = index;
    this.resetToNow();
    this.keepRowInView();
    this.zone = "grid";
    this.updateGuide();
  },

  // ---- clicks (Magic Remote) ----------------------------------------------

  async handleClick(event) {
    const target = event?.target?.closest?.("[data-zone]");
    if (!target || !this.container?.contains(target)) return;
    const zone = target.dataset.zone;
    const index = Number(target.dataset.row || 0);
    if (zone === "popup-close" && this.popup) {
      this.closePopup();
      return;
    }
    if (zone === "popup-day" && this.popup) {
      this.popup.dayFocus = index;
      this.onPopupKey(KEY.ENTER);
    } else if (zone === "popup" && this.popup) {
      this.popup.index = index;
      this.runPopupAction();
    } else if (this.popup) return;
    else if (zone === "header") {
      this.zone = "header";
      this.headerIndex = index;
      this.runHeaderAction();
    } else if (zone === "top") {
      this.zone = "top";
      this.topIndex = index;
      this.runTopAction();
    } else if (zone === "gear") {
      this.gearRow = index;
      this.gearCol = Number(target.dataset.col || 0);
      this.activateGearItem();
    } else if (zone === "groups") {
      this.panelIndex = index;
      this.activatePanelRow();
    } else if (zone === "preview") {
      this.zone = "preview";
      this.previewIndex = index;
      this.onPreviewKey(KEY.ENTER);
    } else if (zone === "grid" || zone === "channel") {
      if (index === this.channelIndex && this.zone === "grid") {
        this.activateProgramme();
        return;
      }
      this.zone = "grid";
      this.channelIndex = index;
      const list = this.programmesOf(this.currentChannel());
      const cell = list?.[Number(target.dataset.cell)];
      this.browsingArchive = Boolean(cell && cell.end <= Date.now());
      this.focusTime = zone === "grid" && cell ? cell.start : Date.now();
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
    const row = this.panelRow(this.panelIndex);
    if (!row) return;
    if (row.kind === "search") {
      this.openSearch();
      return;
    }
    if (row.kind === "playlist") {
      this.playlistCollapsed = !this.playlistCollapsed;
      this.updateGuide();
    } else this.selectGroup(row.index);
  },

  runHeaderAction() {
    const action = this.headerActions()[this.headerIndex]?.key;
    if (action === "playlists") this.openPlaylists();
    if (action === "reload") void this.loadChannels({ force: true });
  },

  // ---- keys -------------------------------------------------------------

  // Android's Back order: later shows -> now, channels -> groups,
  // groups -> Nuvio's side menu.
  consumeBackRequest() {
    const input = this.activeInput();
    if (input) {
      if (this.popup?.search) this.closePopup();
      else this.closeInput(input);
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
    if (this.popup) {
      this.closePopup();
      return true;
    }
    if (this.zone === "gear") {
      this.closeGear();
      return true;
    }
    if (this.digits) {
      clearTimeout(this.digitTimer);
      this.digits = "";
      this.showDigits();
      return true;
    }
    if (this.zone === "grid" && this.isBrowsingTime()) {
      this.resetToNow();
      this.updateGuide({ groups: false });
      return true;
    }
    if (this.zone === "preview") {
      this.zone = "grid";
      this.applyFocus();
      return true;
    }
    if (this.zone === "grid" && this.tab === "guide" && LiveTvGuideDisplay.get().browseNames) {
      this.zone = "name";
      this.applyFocus();
      return true;
    }
    if (this.zone === "grid" || this.zone === "top" || this.zone === "name") {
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
        if (this.popup?.search && code !== KEY.IME_CANCEL) this.runPopupAction();
        else if (this.popup?.search) this.closePopup();
        else this.closeInput(input);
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
      code >= KEY.DIGIT_0 &&
      code <= KEY.DIGIT_9 &&
      this.mode === "browse" &&
      !this.popup &&
      !this.gearOpen
    ) {
      if (this.typeDigit(String(code - KEY.DIGIT_0))) event?.preventDefault?.();
      return;
    }

    if (
      [KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(code) &&
      !allowDpadRepeat(this, event, {
        horizontalMs: code === KEY.LEFT && !this.isBrowsingTime() ? 250 : 120,
        verticalMs: 70
      })
    ) {
      event?.preventDefault?.();
      return;
    }

    if (this.popup) {
      if (this.onPopupKey(code)) event?.preventDefault?.();
      return;
    }
    if (
      code === KEY.ENTER &&
      ((this.zone === "grid" && this.currentChannel()) || this.zone === "groups")
    ) {
      event?.preventDefault?.();
      if (!event?.repeat && !this.okAction) {
        const groups = this.zone === "groups";
        this.okAction = () => (groups ? this.activatePanelRow() : this.activateProgramme());
        this.okTimer = setTimeout(() => {
          this.okTimer = null;
          this.okAction = () => {};
          if (groups) this.openCategoryMenu();
          else this.openShowMenu();
        }, 540);
      }
      return;
    }
    let handled = false;
    if (this.mode === "form") handled = this.onFormKey(code);
    else if (this.mode === "playlists") handled = this.onPlaylistKey(code);
    else if (this.zone === "header") handled = this.onHeaderKey(code);
    else if (this.zone === "top") handled = this.onTopKey(code);
    else if (this.zone === "gear") handled = this.onGearKey(code);
    else if (this.zone === "groups" && code === KEY.LEFT && this.leftHeld && event?.repeat) {
      if (this.canMoveToPast()) {
        this.zone = "grid";
        this.moveProgrammeLeft(true);
      }
      handled = true;
    } else if (this.zone === "groups") handled = this.onPanelKey(code);
    else if (this.zone === "preview") handled = this.onPreviewKey(code);
    else if (this.isGuideView()) handled = this.onGridKey(code, event);
    if (handled) event?.preventDefault?.();
  },

  onKeyUp(event) {
    const code = Number(event?.keyCode || 0);
    if (code === KEY.ENTER && this.okAction) {
      clearTimeout(this.okTimer);
      this.okTimer = null;
      const action = this.okAction;
      this.okAction = null;
      event?.preventDefault?.();
      action();
    }
    if (code === KEY.LEFT) this.leftHeld = false;
    if ([KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(code)) {
      resetDpadRepeat(this);
    }
    if (code === KEY.UP && this.pendingTopUp) {
      this.pendingTopUp = false;
      if (this.zone === "grid") this.moveRow(-1, { wrap: true });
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

  runTopAction() {
    const key = this.topActions()[this.topIndex];
    if (key === "tools") this.openTools();
    else if (key === "search") this.openSearch();
    else if (key && this.tab !== key) {
      this.tab = key;
      this.refreshGroupChannels();
      this.channelIndex = clamp(this.channelIndex, 0, Math.max(0, this.groupChannels.length - 1));
      LiveTvGuideDisplay.update({ lastTab: key });
      this.topIndex = key === "guide" ? 0 : 1;
      this.resetToNow();
      this.render();
    }
  },

  onTopKey(code) {
    if (code === KEY.ENTER) this.runTopAction();
    else if (code === KEY.DOWN) {
      if (this.tab === "channels") this.openGroups();
      else {
        this.zone = "grid";
        this.updateGuide();
      }
    } else if (code === KEY.LEFT && this.topIndex === 0) this.focusSidebar();
    else if (code === KEY.LEFT || code === KEY.RIGHT) {
      this.topIndex = clamp(
        this.topIndex + (code === KEY.LEFT ? -1 : 1),
        0,
        this.topActions().length - 1
      );
      this.applyFocus();
    } else return code === KEY.UP;
    return true;
  },

  focusTop() {
    this.zone = "top";
    this.topIndex = this.tab === "guide" ? 0 : 1;
    this.applyFocus();
  },

  onPanelKey(code) {
    const page = this.rowsOnScreen() - 1;
    if (code === KEY.UP) {
      if (this.panelIndex === 0) this.focusTop();
      else this.moveGroupFocus(this.panelIndex - 1);
      return true;
    }
    if (code === KEY.DOWN) {
      this.moveGroupFocus(this.panelIndex + 1);
      return true;
    }
    if (code === KEY.PAGE_UP || code === KEY.CHANNEL_UP) {
      this.moveGroupFocus(Math.max(1, this.panelIndex - page));
      return true;
    }
    if (code === KEY.PAGE_DOWN || code === KEY.CHANNEL_DOWN) {
      this.moveGroupFocus(this.panelIndex + page);
      return true;
    }
    if (code === KEY.ENTER) {
      this.activatePanelRow();
      return true;
    }
    if (code === KEY.RIGHT) {
      this.closeGroups();
      return true;
    }
    if (code === KEY.LEFT) {
      // Android: Left from further down jumps to the top, then the menu.
      if (this.panelIndex > 0) this.moveGroupFocus(0);
      else this.focusSidebar();
      return true;
    }
    return false;
  },

  onPreviewKey(code) {
    if (code === KEY.LEFT || code === KEY.RIGHT) {
      const other =
        this.previewIndex === 1 && code === KEY.LEFT
          ? 0
          : this.previewIndex === 0 && code === KEY.RIGHT
            ? 1
            : -1;
      if (other >= 0 && this.container.querySelector(`[data-zone="preview"][data-row="${other}"]`))
        this.previewIndex = other;
      else if (code === KEY.LEFT) this.zone = "grid";
      this.applyFocus();
      return true;
    }
    const channel =
      this.previewChannel || this.data?.channels?.find((entry) => entry.id === memory.playedId);
    if (code === KEY.ENTER && channel) {
      if (this.previewIndex === 0) this.openPastShows(channel);
      else this.openChannelOptions(channel);
      return true;
    }
    return false;
  },

  onGridKey(code, event) {
    if (this.tab === "guide" && (code === KEY.REWIND || code === KEY.FORWARD)) {
      const now = Date.now();
      const anchor = this.isBrowsingTime() ? this.focusTime : now;
      this.focusTime = clamp(
        anchor + (code === KEY.FORWARD ? 120 : -120) * MINUTE,
        now - 1440 * MINUTE,
        now + 4320 * MINUTE
      );
      this.browsingArchive = this.focusTime < now;
      this.windowStart = floorHalfHour(this.focusTime);
      this.updateGuide({ groups: false });
      return true;
    }
    if (code === KEY.UP) {
      // On the first row, a tap goes round to the last channel and a held
      // Up reaches the header card (Android).
      if (this.channelIndex === 0) {
        if (!event?.repeat) this.pendingTopUp = Date.now();
        else if (this.pendingTopUp && Date.now() - this.pendingTopUp >= 400) {
          this.pendingTopUp = false;
          this.focusTop();
        }
        return true;
      }
      this.moveRow(-1);
      return true;
    }
    if (code === KEY.DOWN) {
      this.moveRow(1, { wrap: !event?.repeat });
      return true;
    }
    if (code === KEY.PAGE_UP || code === KEY.CHANNEL_UP) {
      this.moveRow(-8);
      return true;
    }
    if (code === KEY.PAGE_DOWN || code === KEY.CHANNEL_DOWN) {
      this.moveRow(8);
      return true;
    }
    if (code === KEY.LEFT) {
      if (this.tab === "channels") this.openGroups();
      else if (this.zone === "name") this.openGroups();
      else {
        this.leftHeld = true;
        this.moveProgrammeLeft(Boolean(event?.repeat));
      }
      return true;
    }
    if (code === KEY.RIGHT) {
      if (this.zone === "name") {
        this.zone = "grid";
        this.applyFocus();
      } else if (this.tab === "guide") this.moveProgrammeRight();
      else if (this.container.querySelector('[data-zone="preview"]')) {
        this.zone = "preview";
        this.previewIndex = this.container.querySelector('[data-zone="preview"][data-row="0"]')
          ? 0
          : 1;
        this.applyFocus();
      }
      return true;
    }
    if (code === KEY.ENTER) {
      this.play();
      return true;
    }
    return false;
  },

  // ---- guide display (the gear) ------------------------------------------

  // Android's "Guide display" panel: rows of one or two switches.
  gearRows() {
    return displaySections(this.gearTab, this.gearPage, !use12HourClock()).reduce(
      (rows, section) => rows.concat(section.rows),
      []
    );
  },

  renderGear() {
    return renderDisplayPanel(
      displaySections(this.gearTab, this.gearPage, !use12HourClock()),
      this.gearTab,
      this.gearPage
    );
  },

  // A new PIN is typed twice: a slip would lock its channels for good.
  async choosePin() {
    let chosen = "";
    const first = await promptLiveTvPin("Choose a 4-digit Live TV PIN", (pin) => {
      chosen = pin;
      return true;
    });
    if (!first) return false;
    let same = false;
    const saved = await promptLiveTvPin(
      "Enter the new PIN again",
      (pin) => {
        same = pin === chosen;
        return same && setPin(pin);
      },
      () => (same ? "This TV can’t store a PIN safely." : "That’s not the same PIN. Try again.")
    );
    chosen = "";
    return saved;
  },

  // The panel is taller than the screen. A change redraws it, so it goes back
  // to where it was scrolled first.
  keepGearRowInView(target) {
    const list = this.container.querySelector(".livetv-gear-list");
    if (!list) return;
    list.scrollTop = this.gearScroll || 0;
    scrollFocusedIntoContainer(list, target, { isTopRow: this.gearRow === 0 });
    this.gearScroll = list.scrollTop;
  },

  openTools() {
    this.openPopup(
      "Live TV",
      "Tools",
      [
        {
          label: "Search…",
          description: "Channels, shows and On Demand",
          run: () => {
            this.closePopup();
            this.openSearch({ all: true });
          }
        },
        {
          label: "Live TV display",
          description: "Groups, channels, guide and look",
          run: () => {
            this.closePopup();
            this.openGear();
          }
        },
        { label: "Live TV settings", run: () => this.openLiveTvSettings() },
        {
          label: "Refresh playlists and guide",
          run: () => {
            this.closePopup();
            this.loadChannels({ force: true });
          }
        }
      ],
      true
    );
  },

  openLiveTvSettings() {
    this.openPopup(
      "Live TV settings",
      "",
      [
        {
          label: "Playlists",
          run: () => {
            this.popup = null;
            this.openPlaylists();
          }
        },
        { label: "New group", run: () => this.newGroup() },
        { label: "Hidden channels and categories", run: () => this.openHidden() },
        {
          label: hasPin() ? "Remove Live TV PIN" : "Set Live TV PIN",
          run: async () => {
            if (hasPin()) await promptLiveTvPin("Enter PIN to remove parental controls", clearPin);
            else await this.choosePin();
            if (!this.destroyed) this.closePopup();
          }
        }
      ],
      true
    );
  },

  openGear() {
    this.lastGuideZone = this.zone;
    this.gearOpen = true;
    this.gearTab = this.tab === "guide" ? 1 : 0;
    this.gearPage = "";
    this.gearRow = -1;
    this.gearCol = this.gearTab;
    this.gearScroll = 0;
    this.zone = "gear";
    this.render();
  },

  closeGear() {
    if (this.gearPage) {
      this.gearPage = "";
      [this.gearRow, this.gearCol] = this.gearAnchor;
    } else {
      this.gearOpen = false;
      this.zone = this.lastGuideZone || "grid";
    }
    this.render();
  },

  activateGearItem() {
    if (this.gearRow === -2) return this.closeGear();
    if (this.gearRow === -1) {
      this.gearTab = this.gearCol;
      this.gearScroll = 0;
      this.render();
      return;
    }
    const item = this.gearRows()[this.gearRow]?.[this.gearCol];
    if (!item) return;
    const { id } = item;
    const d = LiveTvGuideDisplay.get();
    const changeFilters = (change) => {
      LiveTvGuideDisplay.update(change);
      this.channelIndex = this.rowTop = 0;
      this.refreshGroupChannels();
    };
    if (id === "settings") {
      this.closeGear();
      this.openLiveTvSettings();
      return;
    }
    if (id === "builtIns" || id === "parts") {
      this.gearPage = id;
      this.gearAnchor = [this.gearRow, this.gearCol];
      this.gearRow = this.gearCol = this.gearScroll = 0;
    } else if (item.dropdown) {
      const shell = this.container.querySelector(".livetv-shell");
      const anchor = this.focusTarget().getBoundingClientRect();
      const bounds = shell.getBoundingClientRect();
      const scale = bounds.width / shell.offsetWidth;
      const height = 20 + 59 * Math.min(item.choices.length, 6);
      const below = (anchor.bottom - bounds.top) / scale + 5;
      const dropdown = {
        left: (anchor.left - bounds.left) / scale,
        top:
          below + height < shell.clientHeight
            ? below
            : Math.max(8, (anchor.top - bounds.top) / scale - height - 5),
        width: anchor.width / scale
      };
      this.openPopup(
        item.label,
        "",
        item.choices.map(([value, label]) => ({
          label: `${d[id] === value ? "✓  " : ""}${label}`,
          run: () => {
            changeFilters({ [id]: value });
            this.closePopup();
            this.render();
          }
        })),
        true
      );
      this.popup.dropdown = dropdown;
      this.popup.index = Math.max(
        0,
        item.choices.findIndex(([value]) => d[id] === value)
      );
      this.renderPopup();
      this.applyFocus();
      return;
    } else if (id === "background") {
      const index = MUI_BACKGROUNDS.findIndex(([key]) => key === MuiLook.background());
      MuiLook.setBackground(MUI_BACKGROUNDS[(index + 1) % MUI_BACKGROUNDS.length][0]);
      return this.render();
    } else if (id === "clearFilters")
      changeFilters({ guideLanguage: "", guideListingMode: 0, guideIncludeUnknown: true });
    else if (id === "guideIncludeUnknown")
      changeFilters({ guideIncludeUnknown: !d.guideIncludeUnknown });
    else if (id.indexOf("part:") === 0) LiveTvGuideDisplay.togglePart(id.slice(5));
    else if (item.choices)
      LiveTvGuideDisplay.cycle(
        id,
        item.choices.map(([value]) => value)
      );
    else if (typeof item.on === "boolean") {
      LiveTvGuideDisplay.update({ [id]: !item.on });
      if (id === "showPreview" && item.on) this.stopPreview();
      if (id === "groupByPlaylist") this.playlistCollapsed = false;
      if (["showFavorites", "showRecents", "showAll"].includes(id)) {
        const tiles = this.groupTiles();
        if (!tiles.some((tile) => tile.index === this.groupIndex)) {
          this.groupIndex = tiles.find((tile) => tile.kind === "group")?.index ?? 0;
          this.channelIndex = this.rowTop = 0;
          this.refreshGroupChannels();
        }
        this.panelIndex = this.selectedTile();
      }
    }
    this.render();
  },

  onGearKey(code) {
    const rows = this.gearRows();
    if (code === KEY.UP || code === KEY.DOWN) {
      if (this.gearRow === 0 && code === KEY.UP) {
        this.gearRow = this.gearPage ? -2 : -1;
        this.gearCol = this.gearPage ? 0 : this.gearTab;
      } else if (this.gearRow === -1 && code === KEY.UP) {
        this.gearRow = -2;
        this.gearCol = 0;
      } else if (code === KEY.DOWN && this.gearRow < 0) {
        this.gearRow = this.gearRow === -2 && !this.gearPage ? -1 : 0;
        this.gearCol = this.gearRow === -1 ? this.gearTab : 0;
      } else if (this.gearRow >= 0) {
        this.gearRow = clamp(this.gearRow + (code === KEY.UP ? -1 : 1), 0, rows.length - 1);
        this.gearCol = Math.min(this.gearCol, rows[this.gearRow].length - 1);
      }
      this.applyFocus();
      return true;
    }
    if (code === KEY.LEFT || code === KEY.RIGHT) {
      const cols = this.gearRow === -1 ? 3 : rows[this.gearRow]?.length || 1;
      this.gearCol = clamp(this.gearCol + (code === KEY.LEFT ? -1 : 1), 0, cols - 1);
      this.applyFocus();
      return true;
    }
    if (code === KEY.ENTER) {
      this.activateGearItem();
      return true;
    }
    return false;
  },

  // ---- playlist actions -----------------------------------------------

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
    this.zone = this.data ? "groups" : "header";
    if (this.source && !this.data) void this.loadChannels();
    else this.render();
  },

  useSource(source) {
    if (!source) return;
    const changed =
      source.id !== this.source?.id ||
      playlistSignature(source) !== playlistSignature(this.source || {});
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
      this.categories = [];
    }
    this.openBrowse();
  },

  openForm(type, original = null) {
    this.mode = "form";
    this.formType = type;
    this.formIndex = 0;
    this.formOriginal = original;
    this.formSportsOnly = original?.sportsOnly === true;
    this.formValues = original
      ? { ...original, xtreamBackupHosts: original.xtreamBackupHosts?.join(", ") || "" }
      : {};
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
    if (row.kind === "sync") {
      if (this.listColumn === 1) {
        LiveTvSetupSync.setEnabled(!LiveTvSetupSync.enabled());
        this.listColumn = 0;
      } else if (LiveTvSetupSync.enabled()) {
        void LiveTvSetupSync.syncNow();
      } else {
        LiveTvSetupSync.setEnabled(true);
      }
      this.render();
      return;
    }
    if (row.kind === "reload") {
      this.mode = "browse";
      this.zone = "grid";
      void this.loadChannels({ force: true });
      return;
    }
    if (this.listColumn === 2) {
      this.openForm(row.source.type, row.source);
      return;
    }
    if (this.listColumn === 1) {
      if (this.confirmRemoveId !== row.source.id) {
        this.confirmRemoveId = row.source.id;
        this.render();
        return;
      }
      LiveTvSources.remove(row.source.id);
      LiveTvRepository.removeSaved(row.source.id);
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
    if (row.source.sportsOnly && LiveTvSources.getActive()?.id !== row.source.id)
      this.openForm(row.source.type, row.source);
    else this.useSource(row.source);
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
    if (this.popup) this.popup.input = input.value;
    else this.formValues[input.dataset.field] = input.value;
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
    if (row.action === "sportsOnly") {
      this.formSportsOnly = !this.formSportsOnly;
      this.render();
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
      if (values.lineupM3uUrl && !/^https?:\/\//i.test(values.lineupM3uUrl)) {
        this.formStatus = { kind: "error", text: "Enter a full HTTP or HTTPS M3U lineup link." };
        this.render();
        return;
      }
      source = {
        type: "xtream",
        name: values.name || "",
        server: normalizeServer(values.server),
        username: values.username,
        password: values.password,
        xtreamBackupHosts: (values.xtreamBackupHosts || "")
          .split(/[,\n]+/)
          .map(normalizeServer)
          .filter(Boolean),
        lineupM3uUrl: values.lineupM3uUrl || ""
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
    source.sportsOnly = this.formSportsOnly === true;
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
    const saved = this.formOriginal
      ? LiveTvSources.update(this.formOriginal.id, source)
      : LiveTvSources.add(source);
    if (!saved) return;
    if (saved.sportsOnly && LiveTvSources.getActive()?.id !== saved.id) {
      const active = LiveTvSources.getActive();
      if (this.source?.id === saved.id && active) this.useSource(active);
      else this.openPlaylists();
    } else this.useSource(saved);
  },

  // ---- playlist keys ---------------------------------------------------

  onPlaylistKey(code) {
    const rows = this.playlistRows();
    const row = rows[this.listIndex];
    if (code === KEY.UP || code === KEY.DOWN) {
      this.listIndex = clamp(this.listIndex + (code === KEY.UP ? -1 : 1), 0, rows.length - 1);
      if (
        !["source", "sync"].includes(rows[this.listIndex]?.kind) ||
        (rows[this.listIndex]?.kind === "sync" && this.listColumn === 2)
      )
        this.listColumn = 0;
      if (this.confirmRemoveId) {
        this.confirmRemoveId = "";
        this.render();
      } else {
        this.applyFocus();
      }
      return true;
    }
    if (code === KEY.RIGHT && (row?.kind === "source" || row?.kind === "sync")) {
      this.listColumn = row.kind === "source" ? (this.listColumn === 0 ? 2 : 1) : 1;
      this.applyFocus();
      return true;
    }
    if (code === KEY.LEFT) {
      if (this.listColumn) {
        this.listColumn = this.listColumn === 1 && row?.kind === "source" ? 2 : 0;
        this.confirmRemoveId = "";
        this.render();
      } else this.focusSidebar();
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
