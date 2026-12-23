// Live TV: Android 1.2.0 Guide and Channels, with windowed rows on both tabs.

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
  guideLanguages,
  listingModes,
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
import { flagCodeFor, flagMarkup } from "../../components/countryFlags.js";
import { LiveTvChannelPrefs } from "../../../livetv/data/liveTvChannelPrefs.js";
import { playlistSignature } from "../../../livetv/data/liveTvChannelCache.js";
import { LiveTvRepository } from "../../../livetv/data/liveTvRepository.js";
import { LiveTvGuide } from "../../../livetv/data/liveTvGuide.js";
import { LiveTvSetupSync } from "../../../livetv/sync/liveTvSetupSyncService.js";
import { SportsVideoWindow as video } from "../../../livetv/sports/sportsVideoWindow.js";
import { normalizeServer, xtreamFromPlaylistUrl } from "../../../livetv/data/xtreamClient.js";
import {
  DARKNESS,
  DARKNESS_LABELS,
  LiveTvGuideDisplay,
  SIZES,
  SIZE_LABELS
} from "../../../livetv/data/liveTvGuideDisplay.js";

const ROUTE = "liveTv";
const GUIDE_ROWS = 7;
const SIZE_METRICS = { compact: 87, standard: 102, large: 118 };
const MINUTE = 60000;
const HALF_HOUR = 30 * MINUTE;
const WINDOW_MS = 195 * MINUTE;
const CELL_INSET = 4;
const MIN_TITLE_WIDTH = 82;
const TABS = ["guide", "channels", "last"];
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
  DIGIT_0: 48,
  DIGIT_9: 57,
  IME_DONE: 65376,
  IME_CANCEL: 65385
};

const SEARCH_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>';
const FAVORITES = "__favorites__";
const STAR_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="#f5b041" d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/></svg>';
const ARCHIVE_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 4v6h6M4 10a8 8 0 1 1 1 7m7-10v5l3 2"/></svg>';
const GEAR_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.14 12.94a7.1 7.1 0 0 0 .06-.94 7.1 7.1 0 0 0-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54A.48.48 0 0 0 13.92 2h-3.84a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.72 8.47a.48.48 0 0 0 .12.61l2.03 1.58a7.4 7.4 0 0 0 0 1.88l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.3.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.25.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.03-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/></svg>';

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

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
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
  return `${days[date.getDay()]}, ${months[date.getMonth()]} ${date.getDate()}, ${formatTime(ms)}`;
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
  const art = flagMarkup(flagCodeFor(title));
  return art ? `<span class="livetv-country-flag" aria-hidden="true">${art}</span>` : "";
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
      this.groupIndex = memory.groupIndex;
      this.channelIndex = memory.channelIndex;
      this.zone = memory.zone === "gear" ? "grid" : memory.zone;
      this.panelIndex = memory.panelIndex >= 0 ? memory.panelIndex : this.groupIndex + 1;
    } else {
      // Android opens on the group list, on "All channels".
      this.groupIndex = 0;
      this.channelIndex = 0;
      this.panelIndex = 1;
      this.zone = this.mode === "browse" ? "groups" : "list";
    }
    this.lastMainZone = this.zone;
    this.refreshCategories();
    this.refreshGroupChannels();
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
      this.panelIndex = clamp(this.panelIndex, 0, this.categories.length);
      this.refreshGroupChannels();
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
          else if (this.zone === "header") this.zone = "groups";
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
    if (this.panelIndex === oldGroupIndex + 1) this.panelIndex = this.groupIndex + 1;
    this.panelIndex = clamp(this.panelIndex, 0, this.categories.length);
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
          ...visible.map((group) => ({ ...group, name: options(group).name || group.name }))
        ]
      : [];
  },

  channelName(channel) {
    return (
      LiveTvChannelPrefs.get(this.source?.id, "channels", channel.originalId || channel.id).name ||
      channel.name
    );
  },

  refreshGroupChannels() {
    const group = this.categories?.[this.groupIndex];
    const raw = group?.custom
      ? this.customChannels.get(group.id) || []
      : group
        ? LiveTvRepository.channelsInGroup(group.id === FAVORITES ? null : group.id)
        : [];
    const options = LiveTvChannelPrefs.get(this.source?.id, "layout", "channels");
    const channels =
      group?.id === FAVORITES || options.hasHidden
        ? raw.filter(
            (channel) =>
              !LiveTvRepository.isHidden(channel) &&
              (group?.id !== FAVORITES || LiveTvChannelPrefs.isFavorite(this.source?.id, channel))
          )
        : raw;
    const display = LiveTvGuideDisplay.get();
    const now = Date.now();
    this.groupChannels =
      this.tab === "guide" && (display.guideListingMode || display.guideLanguage)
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
    const guide = SIZE_METRICS[LiveTvGuideDisplay.get().size] || SIZE_METRICS.standard;
    return this.tab === "guide" ? guide : guide - 14;
  },

  channelColumn(width) {
    const { showNames, showNumbers, showLogos, detailedRows } = LiveTvGuideDisplay.get();
    if (showNames && detailedRows) return clamp(Math.round(width * 0.34), 368, 672);
    if (showNames) return clamp(Math.round(width * 0.26), 304, 528);
    return Math.max(144, 42 + (showNumbers ? 78 : 0) + (showLogos ? 105 : 0));
  },

  // Programmes of a channel (all of them, sorted), or null while loading.
  programmesOf(channel) {
    return isLocked(this.source?.id, channel) ? [] : LiveTvGuide.programmesFor(channel);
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
      this.browsingArchive ? this.focusTime : Math.max(this.focusTime, Date.now())
    );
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

  pxPerMinute() {
    return (this.areaWidth || 1200) / (WINDOW_MS / MINUTE);
  },

  // The programme area's width, read from the page (it narrows while the
  // groups are open, as on Android).
  measureArea() {
    const rows = this.container?.querySelector("#liveTvRows");
    if (!rows) return;
    if (this.tab === "guide") {
      this.columnWidth = this.channelColumn(rows.clientWidth);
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
      <div class="home-shell home-screen-shell livetv-shell${this.isGuideView() ? ` mui-screen livetv-guide-mode livetv-tab-${this.tab} ${this.displayClasses()}` : ""}">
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
    const classes = [`livetv-size-${display.size}`, `livetv-darkness-${display.darkness}`];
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
    const preview = this.previewOn()
      ? `<div class="livetv-preview" id="liveTvPreview"><p class="livetv-preview-note" id="liveTvPreviewNote">${escapeHtml(this.previewNote())}</p></div>`
      : "";
    const guide = this.tab === "guide";
    return `<div class="livetv-guide" style="--livetv-row-pitch:${this.rowPitch()}px">
      ${this.renderTopBar()}
      ${guide ? `<section class="livetv-hero" id="liveTvHero"><div class="livetv-hero-info" id="liveTvHeroInfo"></div>${preview}</section>` : ""}
      ${this.gearOpen ? this.renderGear() : ""}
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

  panelRow(index) {
    if (index === 0) return { kind: "search" };
    const group = this.categories?.[index - 1];
    return group && { kind: "group", index: index - 1, label: group.name, count: group.count };
  },

  renderGroups() {
    const groups = this.categories?.length || 0;
    const body = this.container.querySelector(".livetv-body");
    const visible = Math.max(1, Math.floor(((body?.clientHeight || 620) - 81) / 79));
    const start = windowStart(this.panelIndex - 1, groups, visible);
    let tiles = "";
    for (let i = start; i < Math.min(groups, start + visible); i += 1) {
      const row = this.panelRow(i + 1);
      const selected = i === this.groupIndex ? " is-active" : "";
      tiles += `<div class="livetv-group-tile focusable${selected}" data-zone="groups" data-row="${i + 1}">${this.showFlags ? liveTvFlagHtml(row.label) : ""}<span class="livetv-group-name">${escapeHtml(row.label)}</span><span class="livetv-group-count">${row.count}</span></div>`;
    }
    return `<div class="livetv-group-search focusable" data-zone="groups" data-row="0">${SEARCH_ICON}<span>Search</span></div><div class="livetv-group-list">${tiles}</div>`;
  },

  renderChannelPreview() {
    const playing = (video.current() && this.previewChannel) || this.currentChannel();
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
      return `<div class="livetv-preview-show"><div class="livetv-preview-clock">${escapeHtml(formatTime(programme.start))}<br><span class="mui-tag${isLive ? " is-live" : ""}">${label}</span></div><div class="livetv-preview-program"><h2>${escapeHtml(marks.title)} ${tagsHtml({ ...marks, live: false })}</h2>${isLive ? `<div class="livetv-hero-progress"><span style="width:${progress.toFixed(1)}%"></span></div><p>${escapeHtml(timeLeftLabel(programme.end - now))}</p>` : ""}</div></div>`;
    };
    return `${logoHtml(playing, "livetv-preview-logo")}<h2>${escapeHtml(playing.name)}</h2>${current ? info(current, "LIVE") : ""}${current?.description ? `<p class="livetv-preview-description">${escapeHtml(current.description)}</p>` : ""}${next ? info(next, "NEXT") : ""}${!current && !next ? "<p>No guide for this channel</p>" : ""}`;
  },

  renderHeroInfo() {
    const channel = this.currentChannel();
    if (!channel) {
      return `<div class="livetv-hero-text"><h2 class="livetv-hero-title">No channels in this group</h2><p class="livetv-hero-description">Press left to pick another group.</p></div>`;
    }
    const now = Date.now();
    const programme = this.focusedProgramme();
    const group = this.categories?.[this.groupIndex]?.name || "";
    const live = Boolean(programme && programme.start <= now && programme.end > now);
    const channelLine = [channel.number, this.channelName(channel)].filter(Boolean).join("  ");
    const show = (part) => LiveTvGuideDisplay.showsPart(part);
    let meta = "";
    let progress = "";
    let description = "";
    if (programme) {
      const parts = [
        show("time") ? `${dayClock(programme.start)} – ${formatTime(programme.end)}` : "",
        live && show("left") ? timeLeftLabel(programme.end - now) : ""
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
    const artwork = match?.poster || programme?.icon || "";
    const marks = programme ? titleMarks(programme.title) : { title: channel.name };
    const title = marks.title;
    const tag = show("tags") ? tagsHtml(marks) : "";
    const channelRow = show("channel")
      ? `<div class="livetv-hero-channel">
          ${logoHtml(channel, "livetv-hero-channel-logo")}
          <span class="livetv-hero-channel-name">${escapeHtml(channelLine)}${group ? `<span class="livetv-hero-dot">·</span>${escapeHtml(group)}` : ""}</span>
          ${tag}
        </div>`
      : tag
        ? `<div class="livetv-hero-channel">${tag}</div>`
        : "";
    return `
      ${artwork ? `<img class="livetv-hero-poster" src="${escapeAttribute(artwork)}" alt="">` : ""}
      <div class="livetv-hero-text">
        ${channelRow}
        ${show("title") ? `<h2 class="livetv-hero-title">${escapeHtml(title)}</h2>` : ""}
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
    for (let offset = 0; offset < WINDOW_MS - 15 * MINUTE; offset += HALF_HOUR) {
      const left = this.columnWidth + (offset / MINUTE) * this.pxPerMinute();
      labels.push(
        `<span class="livetv-ruler-label" style="left:${Math.round(left)}px">${escapeHtml(formatTime(this.windowStart + offset))}</span>`
      );
    }
    return `<span class="livetv-ruler-date">${escapeHtml(dayLabel(this.windowStart))}</span>${labels.join("")}`;
  },

  renderRows() {
    const channels = this.visibleChannels();
    if (!channels.length) {
      return `<div class="livetv-empty-state"><h3>No channels in this group</h3><p>Press left to pick another group.</p></div>`;
    }
    const focused = this.focusedProgramme();
    return channels
      .map((channel, offset) => this.renderRow(channel, this.rowTop + offset, focused))
      .join("");
  },

  rowClass(channel, index) {
    let name = "livetv-row";
    if (index === this.channelIndex) name += " is-focused";
    if (channel.id === memory.playedId) name += " is-playing";
    return name;
  },

  renderRow(channel, index, focused) {
    const display = LiveTvGuideDisplay.get();
    const number = display.showNumbers
      ? `<span class="livetv-row-number">${escapeHtml(channel.number || String(index + 1))}</span>`
      : "";
    const logo = display.showLogos ? logoHtml(channel, "livetv-row-logo") : "";
    const channelName = this.channelName(channel);
    const star = LiveTvChannelPrefs.isFavorite(this.source?.id, channel) ? STAR_ICON : "";
    const name = display.showNames
      ? `<span class="livetv-row-name">${escapeHtml(channelName)}</span>`
      : "";
    if (this.tab === "channels") {
      const current = (this.programmesOf(channel) || []).find(
        (show) => show.start <= this.now && show.end > this.now
      );
      const marks = current && titleMarks(current.title);
      const playing = this.isPreviewing(channel) || channel.id === memory.playedId;
      return `<div class="livetv-row livetv-channel-item focusable${playing ? " is-playing" : ""}" data-channel="${escapeAttribute(channel.id)}" data-zone="grid" data-row="${index}">${number}${logo}${this.showFlags ? liveTvFlagHtml(channelName) : ""}<div class="livetv-channel-copy">${name || (!marks ? `<span class="livetv-row-name">${escapeHtml(channel.name)}</span>` : "")}${marks ? `<div class="livetv-current-show"><span>${escapeHtml(marks.title)}</span>${tagsHtml(marks)}</div>` : ""}</div>${star}</div>`;
    }
    const [mainLabel, feed] = display.detailedRows
      ? guideFeedLabel(channelName)
      : [channelName, ""];
    const detail = [feed, display.showNumbers ? channel.number || String(index + 1) : ""]
      .filter(Boolean)
      .join(" · ");
    const groupName = display.showNames
      ? `<div class="livetv-channel-copy"><span class="livetv-row-name">${escapeHtml(mainLabel)}</span>${detail ? `<span class="livetv-row-number${display.detailedRows ? " is-detail" : ""}">${escapeHtml(detail)}</span>` : ""}</div>`
      : "";
    const quality = /(?:4K|UHD|FHD|HD|SD)\b/i.exec(channel.name);
    const slots = `<span class="livetv-channel-slots"><span>${star}</span><span>${channel.catchup ? ARCHIVE_ICON : ""}</span><span>${quality ? escapeHtml(quality[0].toUpperCase()) : ""}</span></span>`;
    return `<div class="${this.rowClass(channel, index)}" data-channel="${escapeAttribute(channel.id)}">
        <div class="livetv-row-channel" data-zone="channel" data-row="${index}" style="width:${this.columnWidth}px">${display.showNames ? "" : number}${logo}${this.showFlags ? liveTvFlagHtml(channelName) : ""}${groupName}${slots}</div>
        <div class="livetv-row-programmes">${this.renderCells(channel, index, focused)}</div>
      </div>`;
  },

  renderCells(channel, index, focused) {
    const now = Date.now();
    const from = this.windowStart;
    const to = from + WINDOW_MS;
    const area = this.areaWidth || 1200;
    const ppm = this.pxPerMinute();
    const isFocusedRow = index === this.channelIndex;
    const list = this.programmesOf(channel);
    const xOf = (time) => clamp(((time - from) / MINUTE) * ppm, 0, area);
    let cells = "";
    let lit = false;
    let cursor = from;
    const gap = (start, end) => {
      const left = xOf(start);
      const width = Math.round(xOf(end) - left - CELL_INSET * 2);
      if (width > 4)
        cells += `<div class="livetv-cell livetv-cell-empty" style="left:${Math.round(left + CELL_INSET)}px;width:${width}px" aria-hidden="true"></div>`;
    };
    (list || []).forEach((programme, programmeIndex) => {
      if (programme.end <= from || programme.start >= to) return;
      if (programme.start > cursor) gap(cursor, programme.start);
      cursor = Math.max(cursor, programme.end);
      const left = xOf(programme.start);
      const width = Math.round(xOf(programme.end) - left - CELL_INSET * 2);
      if (width < 4) return;
      let classes = "livetv-cell focusable";
      if (programme.end <= now) classes += " is-past";
      if (isFocusedRow && programme === focused) {
        classes += " is-current";
        lit = true;
      }
      const marks = titleMarks(programme.title);
      const title = width > MIN_TITLE_WIDTH ? escapeHtml(marks.title) : "";
      const archive = programme.end <= now && isCatchupAvailable(channel, programme, now);
      const tags =
        width > 145
          ? `${archive ? `<span aria-label="Catch-up" class="livetv-archive-mark">${ARCHIVE_ICON}</span>` : ""}${tagsHtml(marks)}`
          : "";
      cells += `<div class="${classes}" data-zone="grid" data-row="${index}" data-cell="${programmeIndex}" style="left:${Math.round(left + CELL_INSET)}px;width:${width}px"><span>${title}${tags}</span></div>`;
    });
    if (cursor > from && cursor < to) gap(cursor, to);
    if (!cells || !/focusable/.test(cells)) {
      // No listings in this window: one blank block across the row.
      const text = list === null ? "Loading…" : "No program information";
      const current = isFocusedRow ? " is-current" : "";
      return `<div class="livetv-cell livetv-cell-empty focusable${current}" data-zone="grid" data-row="${index}" data-cell="-1" style="left:${CELL_INSET}px;width:${Math.round(area - CELL_INSET * 2)}px"><span>${text}</span></div>`;
    }
    if (isFocusedRow && !lit) {
      // Nothing on in this window: put the highlight on the row's first show.
      cells = cells.replace("livetv-cell focusable", "livetv-cell focusable is-current");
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
    const focused = this.focusedProgramme();
    const holder = document.createElement("div");
    let before = rows.firstElementChild;
    channels.forEach((channel, offset) => {
      const index = this.rowTop + offset;
      const key = `${index}:${channel.id}`;
      let node = existing.get(key);
      if (node && node.channel === channel) {
        if (this.tab === "guide") {
          node.className = this.rowClass(channel, index);
          node.firstElementChild.style.width = `${this.columnWidth}px`;
          this.patchRegion(node.lastElementChild, this.renderCells(channel, index, focused));
        } else {
          const current = (this.programmesOf(channel) || []).find(
            (show) => show.start <= this.now && show.end > this.now
          );
          if (node.listing !== current) node = null;
          else
            node.classList.toggle(
              "is-playing",
              this.isPreviewing(channel) || channel.id === memory.playedId
            );
        }
      } else node = null;
      if (!node) {
        holder.innerHTML = this.renderRow(channel, index, focused);
        node = holder.firstElementChild;
        node.channel = channel;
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
    const offset = ((Date.now() - this.windowStart) / MINUTE) * this.pxPerMinute();
    if (offset < 0 || offset > this.areaWidth) {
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
    this.container.querySelectorAll(".livetv-guide .focusable").forEach((node) => {
      node.tabIndex = 0;
    });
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
    const floor = floorHalfHour(Date.now());
    if (!this.browsingArchive && this.windowStart < floor) this.windowStart = floor;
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
      return "Playlists stay on this TV. Turn on to share them with your Nuvio account's other devices.";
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
    shell.classList.toggle("livetv-groups-open", this.isGuideView() && this.zone === "groups");
  },

  focusTarget() {
    const main = this.container?.querySelector(".livetv-main");
    if (!main) return null;
    if (this.zone === "header") {
      return main.querySelector(`[data-zone="header"][data-row="${this.headerIndex}"]`);
    }
    if (this.popup) {
      if (this.popup.dayFocus >= 0)
        return this.container.querySelector(
          `[data-zone="popup-day"][data-row="${this.popup.dayFocus}"]`
        );
      return this.container.querySelector(`[data-zone="popup"][data-row="${this.popup.index}"]`);
    }
    if (this.zone === "top")
      return main.querySelector(`[data-zone="top"][data-row="${this.topIndex}"]`);
    if (this.zone === "gear") {
      return main.querySelector(
        `[data-zone="gear"][data-row="${this.gearRow}"][data-col="${this.gearCol}"]`
      );
    }
    if (this.zone === "groups") {
      return main.querySelector(`[data-zone="groups"][data-row="${this.panelIndex}"]`);
    }
    if (this.zone === "grid") {
      return this.tab === "channels"
        ? main.querySelector(`.livetv-channel-item[data-row="${this.channelIndex}"]`)
        : main.querySelector(".livetv-row.is-focused .livetv-cell.is-current");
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
    this.container.querySelectorAll(".focusable.focused").forEach((node) => {
      if (node !== target) node.classList.remove("focused");
    });
    if (!target) return;
    target.classList.add("focused");
    focusWithoutScroll(target);
    if (this.zone === "gear" && !this.popup) this.keepGearRowInView(target);
    if (!this.popup) this.lastMainZone = this.zone;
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

  // Back from the side menu: Android puts you on the groups.
  focusMain() {
    if (this.layoutPrefs?.modernSidebar && this.sidebarExpanded) {
      this.sidebarExpanded = false;
      setModernSidebarExpanded(this.container, false);
    }
    if (this.isGuideView()) {
      this.zone = "groups";
      if (this.panelIndex < 1) this.panelIndex = this.groupIndex + 1;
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
        memory.preview = { sourceId: this.source.id, id: channel.id, name: channel.name };
        this.previewChannel = channel;
        this.updatePreviewNote();
        this.updateGuide({ groups: false });
        return;
      }
    }
    memory.preview = this.isPreviewing(channel)
      ? { sourceId: this.source.id, id: channel.id, name: channel.name }
      : null;
    video.stop();
    memory.playedId = channel.id;
    this.rememberPosition();
    Router.navigate("player", params);
  },

  activateProgramme() {
    const channel = this.currentChannel();
    const programme = this.tab === "guide" ? this.focusedProgramme() : null;
    if (programme?.end <= Date.now() && isCatchupAvailable(channel, programme))
      this.playArchive(channel, programme);
    else if (programme?.start > Date.now() || programme?.end <= Date.now())
      this.openProgramInfo(channel, programme);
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
    const programme = this.focusedProgramme();
    if (!channel) return;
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
    this.openPopup(this.channelName(channel), "", choices);
  },

  setPreference(kind, id, change) {
    const sourceId = this.source.id;
    if (change.hidden)
      LiveTvChannelPrefs.update(sourceId, "layout", "channels", { hasHidden: true });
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
    this.panelIndex = this.groupIndex + 1;
    this.refreshGroupChannels();
    this.channelIndex = clamp(this.channelIndex, 0, Math.max(0, this.groupChannels.length - 1));
    this.render();
  },

  openCategoryMenu() {
    const group = this.panelRow(this.panelIndex);
    const category = this.categories[group?.index];
    if (!category || category.id === FAVORITES || group.index === 0) return;
    const order = this.categories.slice(2).map(({ id }) => id);
    const move = (delta) => {
      const index = order.indexOf(category.id);
      const destination = clamp(index + delta, 0, order.length - 1);
      order.splice(index, 1);
      order.splice(destination, 0, category.id);
      this.setPreference("layout", "categories", { order });
    };
    this.openPopup("Category options", category.name, [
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
    ]);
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

  openPopup(title, text, actions) {
    if (this.popup) this.popupStack.push(this.popup);
    else this.popupStack = [];
    this.popup = { title, text, actions, index: 0 };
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
    this.container.querySelector(".livetv-popup-layer")?.remove();
    if (!this.popup) return;
    const { title, text, actions, index, input, dayPills, dayFocus } = this.popup;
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
    const shown = dayPills?.length ? 4 : 7;
    const first = windowStart(index, actions.length, shown);
    const html = actions
      .slice(first, first + shown)
      .map(
        ({ label, time, description, heading }, i) =>
          `${heading ? `<h3>${escapeHtml(heading)}</h3>` : ""}<button class="mui-focusable focusable${time ? " livetv-archive-show" : ""}" data-zone="popup" data-row="${first + i}">${time ? `<time>${escapeHtml(time)}</time>` : ""}${escapeHtml(label)}${description ? `<small>${escapeHtml(description)}</small>` : ""}</button>`
      )
      .join("");
    this.container
      .querySelector(".livetv-shell")
      ?.insertAdjacentHTML(
        "beforeend",
        `<div class="livetv-popup-layer" role="dialog" aria-label="${escapeAttribute(title)}"><div class="livetv-popup mui-card"><h2>${escapeHtml(title)}</h2>${text ? `<p>${escapeHtml(text)}</p>` : ""}${input !== undefined ? `<input type="text" value="${escapeAttribute(input)}" aria-label="${escapeAttribute(title)}">` : ""}${pills ? `<div class="livetv-archive-days">${pills}</div>` : ""}${html}</div></div>`
      );
  },

  runPopupAction() {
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
        0,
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
    return (
      display.showPreview &&
      (this.tab === "channels" || display.showInfo) &&
      this.mode === "browse" &&
      Boolean(this.data)
    );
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
    const rect = this.gearOpen || this.popup ? null : this.previewRect();
    if (rect) video.move(rect);
    else this.stopPreview({ keep: Boolean(this.gearOpen || this.popup) });
  },

  stopPreview({ keep = false } = {}) {
    if (!keep) memory.preview = null;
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

  openSearch() {
    this.rememberPosition();
    // Opened from the guide, search shows Live TV channels (Android's
    // guide search scope).
    Router.navigate("search", { liveTvScope: "guide" });
  },

  resetToNow() {
    this.browsingArchive = false;
    this.focusTime = Date.now();
    this.windowStart = floorHalfHour(this.focusTime);
  },

  openGroups() {
    clearTimeout(this.groupTimer);
    this.resetToNow();
    this.zone = "groups";
    this.panelIndex = this.groupIndex + 1;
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
    next = clamp(next, 0, this.categories?.length || 0);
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
    const index = this.focusedProgrammeIndex(
      list,
      this.browsingArchive ? this.focusTime : Math.max(this.focusTime, now)
    );
    const next = index >= 0 ? list[index + 1] : list.find((entry) => entry.start > now);
    if (!next) return;
    this.focusTime = next.start;
    this.browsingArchive = next.start < now && next.end <= now;
    // Android scrolls 30 minutes at a time near the end of the window.
    while (this.focusTime >= this.windowStart + WINDOW_MS - HALF_HOUR / 2) {
      this.windowStart += HALF_HOUR;
    }
    this.updateGuide({ groups: false });
  },

  // Left: the previous programme, or the groups from what's on now.
  moveProgrammeLeft() {
    const list = this.programmesOf(this.currentChannel());
    const now = Date.now();
    const index = this.focusedProgrammeIndex(
      list,
      this.browsingArchive ? this.focusTime : Math.max(this.focusTime, now)
    );
    const current = index >= 0 ? list[index] : null;
    if (
      current &&
      index > 0 &&
      (this.browsingArchive ||
        (current.start <= now && isCatchupAvailable(this.currentChannel(), list[index - 1], now)))
    ) {
      const previous = list[index - 1];
      this.browsingArchive = true;
      this.focusTime = previous.start;
      if (this.focusTime < this.windowStart) this.windowStart = floorHalfHour(this.focusTime);
      this.updateGuide({ groups: false });
      return;
    }
    if (!current || current.start <= now || index === 0) {
      this.openGroups();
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
    let index = this.groupChannels.findIndex((channel) => String(channel.number) === wanted);
    if (index < 0 && this.groupIndex !== 0) {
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
    if (index < 0) return;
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
    this.selectGroup(row.index);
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
    if (this.zone === "grid" || this.zone === "top") {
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

    if (code >= KEY.DIGIT_0 && code <= KEY.DIGIT_9 && this.mode === "browse") {
      if (this.typeDigit(String(code - KEY.DIGIT_0))) event?.preventDefault?.();
      return;
    }

    if (
      [KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN].includes(code) &&
      !allowDpadRepeat(this, event, { horizontalMs: 120, verticalMs: 70 })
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
    else if (this.zone === "groups") handled = this.onPanelKey(code);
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
    if (key === "tools") this.openGear();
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
    else if (code === KEY.DOWN) this.openGroups();
    else if (code === KEY.LEFT && this.topIndex === 0) this.focusSidebar();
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
      if (this.panelIndex === 0) this.closeGroups();
      else this.selectGroup(this.panelRow(this.panelIndex)?.index);
      return true;
    }
    if (code === KEY.LEFT) {
      // Android: Left from further down jumps to the top, then the menu.
      if (this.panelIndex > 1) this.moveGroupFocus(1);
      else this.focusSidebar();
      return true;
    }
    return false;
  },

  onGridKey(code, event) {
    if (code === KEY.UP) {
      // On the first row, a tap goes round to the last channel and a held
      // Up reaches the header card (Android).
      if (this.channelIndex === 0) {
        if (!event?.repeat) this.pendingTopUp = true;
        else if (this.pendingTopUp) {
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
      else this.moveProgrammeLeft();
      return true;
    }
    if (code === KEY.RIGHT) {
      if (this.tab === "guide") this.moveProgrammeRight();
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
  gearSections() {
    const display = LiveTvGuideDisplay.get();
    const part = (key, label, note) => ({
      id: `part:${key}`,
      label,
      note,
      on: LiveTvGuideDisplay.showsPart(key)
    });
    return [
      {
        heading: "Info panel",
        rows: [
          [
            {
              id: "showInfo",
              label: "Show info panel",
              note: "Off hides all of it",
              on: display.showInfo
            },
            part("channel", "Channel name & logo")
          ],
          [part("tags", "Tags", "Live"), part("title", "Show title")],
          [part("time", "Start – end time"), part("left", "Time left")],
          [part("progress", "Progress bar"), part("description", "Description")]
        ]
      },
      {
        heading: "Layout",
        rows: [
          [
            {
              id: "preview",
              label: "Preview window",
              note: display.showInfo ? "Small live video" : "Shown in the info panel",
              on: display.showPreview
            },
            {
              id: "smallHeader",
              label: "Smaller top",
              note: "More channels fit",
              on: display.smallHeader
            }
          ],
          [
            { id: "clock24", label: "24-hour clock", on: !use12HourClock() },
            { id: "openTab", label: "Open Live TV on", value: TAB_LABELS[display.openTab] }
          ],
          [
            { id: "size", label: "Interface size", value: SIZE_LABELS[display.size] },
            { id: "darkness", label: "Guide darkness", value: DARKNESS_LABELS[display.darkness] }
          ]
        ]
      },
      {
        heading: "Channels",
        rows: [
          [
            { id: "numbers", label: "Channel numbers", on: display.showNumbers },
            { id: "logos", label: "Channel logos", on: display.showLogos }
          ],
          [
            { id: "names", label: "Channel names", on: display.showNames },
            { id: "detailedRows", label: "Detailed rows", on: display.detailedRows }
          ],
          [{ id: "flags", label: "Country flags", on: display.showFlags }],
          [
            {
              id: "guideFilters",
              label: "Guide filters",
              value: listingModes[display.guideListingMode]
            }
          ]
        ]
      },
      { heading: "Categories", rows: [[{ id: "newGroup", label: "New group", link: true }]] },
      {
        heading: "Parental controls",
        rows: [
          [{ id: "pin", label: hasPin() ? "Remove Live TV PIN" : "Set Live TV PIN", link: true }]
        ]
      },
      {
        divider: true,
        rows: [
          [
            { id: "playlists", label: "Playlists", note: "Add, choose or reload", link: true },
            { id: "hidden", label: "Hidden channels and categories", link: true }
          ]
        ]
      }
    ];
  },

  gearRows() {
    const rows = [];
    this.gearSections().forEach((section) => section.rows.forEach((row) => rows.push(row)));
    return rows;
  },

  renderGear() {
    let rowIndex = 0;
    const sections = this.gearSections()
      .map((section) => {
        const rows = section.rows
          .map((row) => {
            const index = rowIndex;
            rowIndex += 1;
            const items = row
              .map((item, col) => {
                let end = "";
                if (item.link)
                  end =
                    '<svg class="livetv-gear-value" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="m9 5 7 7-7 7"/></svg>';
                else if (item.value)
                  end = `<span class="livetv-gear-value">${escapeHtml(item.value)}</span>`;
                else
                  end = `<span class="livetv-gear-switch${item.on ? " is-on" : ""}"><span></span></span>`;
                return `<div class="livetv-gear-item focusable" data-zone="gear" data-row="${index}" data-col="${col}">
                    <span class="livetv-gear-text">
                      <span class="livetv-gear-label">${escapeHtml(item.label)}</span>
                      ${item.note ? `<span class="livetv-gear-note">${escapeHtml(item.note)}</span>` : ""}
                    </span>
                    ${end}
                  </div>`;
              })
              .join("");
            return `<div class="livetv-gear-row">${items}</div>`;
          })
          .join("");
        const top = section.divider
          ? '<div class="livetv-gear-divider"></div>'
          : `<div class="livetv-gear-heading">${escapeHtml(section.heading)}</div>`;
        return top + rows;
      })
      .join("");
    return `
      <div class="livetv-gear" id="liveTvGear">
        <div class="livetv-gear-head">
          <span class="livetv-gear-title">Guide display</span>
          <span class="livetv-gear-hint">The guide changes as you go</span>
        </div>
        <div class="livetv-gear-list">${sections}</div>
      </div>
    `;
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

  openGear() {
    if (this.zone !== "gear") this.lastGuideZone = this.zone;
    this.gearOpen = true;
    this.gearRow = 0;
    this.gearCol = 0;
    this.gearScroll = 0;
    this.zone = "gear";
    this.render();
  },

  // Android puts you back on the guide.
  closeGear() {
    this.gearOpen = false;
    this.zone = this.lastGuideZone || "grid";
    this.render();
  },

  activateGearItem() {
    const item = this.gearRows()[this.gearRow]?.[this.gearCol];
    if (!item) return;
    const display = LiveTvGuideDisplay.get();
    if (item.id === "newGroup") {
      this.newGroup();
      return;
    }
    if (item.id === "pin") {
      const change = hasPin()
        ? promptLiveTvPin("Enter PIN to remove parental controls", clearPin)
        : this.choosePin();
      void change.then((saved) => {
        if (saved && !this.destroyed) this.render();
      });
      return;
    }
    if (item.id === "hidden") {
      this.openHidden();
      return;
    }
    if (item.id === "guideFilters") {
      const set = (change) => {
        LiveTvGuideDisplay.update(change);
        this.channelIndex = 0;
        this.rowTop = 0;
        this.refreshGroupChannels();
        this.closePopup();
        this.render();
      };
      const languages = [["", "All languages"], ...guideLanguages, ["unknown", "Unknown"]];
      this.openPopup(
        "Guide filters",
        "Listing coverage depends on the guide provided by your playlist.",
        [
          ...listingModes.map((label, i) => ({ label, run: () => set({ guideListingMode: i }) })),
          {
            label: `Language: ${languages.find(([code]) => code === display.guideLanguage)?.[1] || "All languages"}`,
            run: () => {
              this.closePopup();
              this.openPopup(
                "Guide language",
                "",
                languages.map(([code, label]) => ({
                  label,
                  run: () => set({ guideLanguage: code })
                }))
              );
            }
          },
          {
            label: `${display.guideIncludeUnknown ? "Exclude" : "Include"} unknown language`,
            run: () => set({ guideIncludeUnknown: !display.guideIncludeUnknown })
          }
        ]
      );
      return;
    }
    if (item.id === "playlists") {
      this.gearOpen = false;
      this.openPlaylists();
      return;
    }
    if (item.id.indexOf("part:") === 0) LiveTvGuideDisplay.togglePart(item.id.slice(5));
    else if (item.id === "showInfo") LiveTvGuideDisplay.update({ showInfo: !display.showInfo });
    else if (item.id === "preview") {
      LiveTvGuideDisplay.update({ showPreview: !display.showPreview });
      if (display.showPreview) this.stopPreview();
    } else if (item.id === "smallHeader") {
      LiveTvGuideDisplay.update({ smallHeader: !display.smallHeader });
    } else if (item.id === "clock24") {
      LiveTvGuideDisplay.update({ use24HourClock: use12HourClock() });
    } else if (item.id === "openTab") LiveTvGuideDisplay.cycle("openTab", TABS);
    else if (item.id === "size") LiveTvGuideDisplay.cycle("size", SIZES);
    else if (item.id === "darkness") LiveTvGuideDisplay.cycle("darkness", DARKNESS);
    else if (item.id === "numbers")
      LiveTvGuideDisplay.update({ showNumbers: !display.showNumbers });
    else if (item.id === "logos") LiveTvGuideDisplay.update({ showLogos: !display.showLogos });
    else if (item.id === "names") LiveTvGuideDisplay.update({ showNames: !display.showNames });
    else if (item.id === "flags") LiveTvGuideDisplay.update({ showFlags: !display.showFlags });
    else if (item.id === "detailedRows")
      LiveTvGuideDisplay.update({ detailedRows: !display.detailedRows });
    // The guide changes underneath as you go.
    this.render();
  },

  // Arrows stay inside the panel (Android keeps the highlight there).
  onGearKey(code) {
    const rows = this.gearRows();
    if (code === KEY.UP || code === KEY.DOWN) {
      this.gearRow = clamp(this.gearRow + (code === KEY.UP ? -1 : 1), 0, rows.length - 1);
      this.gearCol = Math.min(this.gearCol, rows[this.gearRow].length - 1);
      this.applyFocus();
      return true;
    }
    if (code === KEY.LEFT || code === KEY.RIGHT) {
      const row = rows[this.gearRow] || [];
      this.gearCol = clamp(this.gearCol + (code === KEY.LEFT ? -1 : 1), 0, row.length - 1);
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
