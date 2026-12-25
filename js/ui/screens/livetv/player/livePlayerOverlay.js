import { PlayerController } from "../../../../core/player/playerController.js";
import { LocalStore } from "../../../../core/storage/localStore.js";
import { catchUpAction } from "../../../../livetv/data/catchUpAction.js";
import { titleMarks } from "../../../../livetv/data/titleMarks.js";
import { LiveTvGuide } from "../../../../livetv/data/liveTvGuide.js";
import { isLocked } from "../../../../livetv/data/liveTvLock.js";
import { ALL_CHANNELS_GROUP, LiveTvRepository } from "../../../../livetv/data/liveTvRepository.js";
import { LiveTvSources } from "../../../../livetv/data/liveTvSources.js";
import {
  feedKey,
  feedQuality,
  matchingFeeds,
  nextFeedAfterFailure
} from "../../../../livetv/player/stationBackups.js";
import {
  BACKUP_GROUPING,
  BACKUP_TAP_MS,
  BAR_LAYOUT,
  BAR_SECONDS,
  DARKNESS,
  LIST_MS,
  PLAYER_FAVORITES,
  PLAYER_RECENTS,
  PLAYER_PREFS,
  SELECT_HOLD_MS,
  audioFormat,
  groupBackupFeeds,
  pictureQuality,
  playerPreferences,
  wrapIndex
} from "../../../../livetv/player/livePlayerPresentation.js";
import { LiveTvGuideDisplay } from "../../../../livetv/data/liveTvGuideDisplay.js";
import * as sportsWatch from "../../../../livetv/sports/sportsWatch.js";
import { LiveTvRecents } from "../../../../livetv/data/liveTvRecents.js";
import { LiveTvChannelPrefs } from "../../../../livetv/data/liveTvChannelPrefs.js";
import { livePlayerIcon as icon } from "./livePlayerIcons.js";
import { Platform } from "../../../../platform/index.js";
import { Router } from "../../../navigation/routerState.js";
import { escapeHtml as esc } from "../../home/homeUtils.js";
import {
  getSleepTimerMinutes,
  setSleepTimer,
  sleepTimerChoiceLabel
} from "../../player/playerSleepTimer.js";

const ROWS = 10;
const RECENT_LIMIT = 30;
const REMINDER_ARM_MS = 700;
const ZAP_SETTLE_MS = 400;
const REMINDERS = "nuvio_live_player_reminders";
let recent = [];
let registered = false;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const time = (ms) =>
  new Date(ms).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    hour12: LiveTvGuideDisplay.get().use24HourClock !== true
  });
const pick = (list, i, delta) => clamp(i + delta, 0, Math.max(0, list.length - 1));
const badge = (s, kind = "") => (s ? `<span class="live-player-tag ${kind}">${esc(s)}</span>` : "");
const text = (...parts) => parts.filter(Boolean).join(" · ");
// A programme's title without its LIVE and NEW marks, as the guide shows it.
const titleOf = (p) => (p ? titleMarks(p.title).title : "");
const range = (p) => (p ? `${time(p.start)} – ${time(p.end)}` : "");
const elapsed = (p, now = Date.now()) =>
  p ? clamp(((now - p.start) * 100) / Math.max(1, p.end - p.start), 0, 100) : 0;
const remaining = (p, now = Date.now()) =>
  `${Math.max(1, Math.ceil((p.end - now) / 60000))} min left`;
const track = (p) =>
  `<div class="live-player-track"><span style="width:${elapsed(p)}%"></span></div>`;
const art = (p) => p?.poster || p?.icon;
const cycle = (list, value) => list[(list.indexOf(value) + 1) % list.length];
const selectKey = (event) => [13, 23, 66].includes(Number(event.keyCode)) || event.key === "Enter";
const image = (src) =>
  /^(?:https?:\/\/|\/[^/])/i.test(src || "") ? `<img alt="" src="${esc(src)}">` : "";
const swallow = (e) => {
  e.preventDefault?.();
  e.stopImmediatePropagation?.();
};

function registerKeys() {
  if (registered || !Platform.isTizen()) return;
  registered = true;
  [
    "ChannelUp",
    "ChannelDown",
    "PreviousChannel",
    ...Array.from({ length: 10 }, (_, i) => String(i))
  ].forEach((key) => {
    try {
      window.tizen?.tvinputdevice?.registerKey?.(key);
    } catch (_) {
      /* not supplied by all remotes */
    }
  });
}

function catalogs(sources = LiveTvSources.list()) {
  // The newer repository exposes the already-loaded secondary playlists via
  // its Sports snapshot. Do not load or switch the active playlist from here.
  const extra = new Map();
  for (const channel of LiveTvRepository.sportsChannels?.()?.channels || []) {
    if (!channel.sourceId || !channel.originalId) continue;
    if (!extra.has(channel.sourceId)) extra.set(channel.sourceId, []);
    extra.get(channel.sourceId).push(channel);
  }
  return sources
    .map((source) => {
      const data = LiveTvRepository.getLoaded(source.id);
      const channels = data
        ? data.channels.filter((channel) => !LiveTvRepository.isHidden?.(channel))
        : extra.get(source.id);
      return { source, data, channels };
    })
    .filter(({ channels }) => channels?.length);
}

export function attachLivePlayerOverlay(screen) {
  const params = screen.params || {};
  if (
    params.itemType !== "channel" ||
    !String(params.itemId || "").startsWith("livetv:") ||
    !screen.container
  )
    return null;
  const sources = LiveTvSources.list();
  const source = sources.find((entry) => String(params.itemId).startsWith(`livetv:${entry.id}:`));
  if (!source) return null;
  const loaded = catalogs(sources);
  const channel = loaded
    .find((catalog) => catalog.source.id === source.id)
    ?.channels.find((entry) => feedKey({ source, channel: entry }) === params.itemId);
  // A live route restored before its playlist has loaded can still play the given URL.
  return new LivePlayerOverlay(screen, {
    source,
    channel: channel || {
      id: String(params.itemId).slice(`livetv:${source.id}:`.length),
      name: params.playerTitle,
      group: params.playerSubtitle,
      logo: params.poster
    }
  });
}

export class LivePlayerOverlay {
  constructor(screen, feed) {
    this.screen = screen;
    this.feed = feed;
    this.key = feedKey(feed);
    this.prefs = playerPreferences(LocalStore.get(PLAYER_PREFS));
    this.buttonIndex = -1;
    this.rows = [];
    this.cursor = 0;
    this.groupCursor = 0;
    this.tab = "channels";
    this.root = document.createElement("div");
    this.root.className = "live-player";
    this.userPaused = false;
    this.root.innerHTML = `<div class="live-player-paused" hidden>Paused</div><div class="live-player-bar"><div class="live-player-info"></div><div class="live-player-timing"></div><div class="live-player-controls"><div class="live-player-actions"></div></div><div class="live-player-quick"></div></div><div class="live-player-sheet-host"></div><div class="live-player-notice" role="status" hidden></div><div class="live-player-spinner" role="status" hidden>Loading…</div><div class="live-player-error" hidden><strong class="mui-strong">This channel isn’t playing</strong><span>Press OK to retry or Up or Down for another channel</span></div>`;
    this.bar = this.root.querySelector(".live-player-bar");
    this.pausedLabel = this.root.querySelector(".live-player-paused");
    this.info = this.root.querySelector(".live-player-info");
    this.timing = this.root.querySelector(".live-player-timing");
    this.controls = this.root.querySelector(".live-player-controls");
    this.actionRail = this.root.querySelector(".live-player-actions");
    this.quickRail = this.root.querySelector(".live-player-quick");
    this.host = this.root.querySelector(".live-player-sheet-host");
    this.noticeNode = this.root.querySelector(".live-player-notice");
    this.error = this.root.querySelector(".live-player-error");
    this.spinner = this.root.querySelector(".live-player-spinner");
    this.root.addEventListener("click", (event) => {
      const button = event.target.closest?.("[data-live-action]");
      if (!button || this.sportsOpen()) return;
      swallow(event);
      const action = button.dataset.liveAction;
      const i = Number(button.dataset.liveIndex);
      if (action === "bar") {
        this.buttonIndex = i;
        this.actions[i]?.run();
      } else if (action === "group") {
        this.selectGroup(i);
      } else if (action === "row") {
        this.cursor = i;
        this.activateRow(i);
      } else if (action === "quick") {
        this.quickCards[i]?.run();
      } else if (action === "quick-list") {
        this.changeQuickList(i);
      } else if (action === "detail") {
        this.detailActions[i]?.run();
      } else this.onBack();
    });
    this.root.addEventListener(
      "error",
      (event) => {
        const img = event.target;
        if (img.tagName === "IMG") {
          if (img.parentNode.classList.contains("live-player-poster")) img.parentNode.hidden = true;
          else img.hidden = true;
        }
      },
      true
    );
    screen.container.appendChild(this.root);
    screen.uiRefs?.root?.classList.add("live-player-active");
    registerKeys();
    if (!recent.length)
      recent = LiveTvRecents.ids(feed.source.id)
        .slice(0, RECENT_LIMIT)
        .map((id) => feedKey({ source: feed.source, channel: { id } }));
    LiveTvRecents.note(feed.source.id, feed.channel.id);
    if (recent[0] !== this.key && !screen.params.livePlayerRecovery)
      recent = [this.key, ...recent.filter((key) => key !== this.key)].slice(0, RECENT_LIMIT);
    this.recovery = screen.params.livePlayerRecovery || {};
    this.backupAnchor = this.recovery.anchor || this.key;
    this.groupId = screen.params.livePlayerGroup || ALL_CHANNELS_GROUP;
    this.refreshCatalogs();
    this.unsubscribe = LiveTvRepository.onRefresh(() => this.refreshCatalogs());
    this.unsubscribeSources = LiveTvSources.onChange(() => this.refreshCatalogs());
    this.unsubscribePrefs = LiveTvChannelPrefs.subscribe(() => this.update());
    this.unsubscribeGuide = LiveTvGuide.subscribe(() => {
      this.update();
      if (this.sheet === "channels") this.renderSheet({ requestGuide: false });
    });
    this.timer = setInterval(() => this.update(), 1000);
    this.applyAppearance();
    if (screen.params.livePlayerKeepSheet) this.open(screen.params.livePlayerKeepSheet);
    else this.show();
  }

  refreshCatalogs() {
    this.catalogs = catalogs();
    const catalog = this.catalogs.find(({ source }) => source.id === this.feed.source.id);
    this.data = catalog?.data;
    this.channels = catalog?.channels || [];
    const updated = this.channels.find((channel) => channel.id === this.feed.channel.id);
    if (updated) this.feed.channel = updated;
    if (this.data) LiveTvGuide.attach(this.feed.source, this.data);
    LiveTvGuide.request([this.feed.channel]);
    const anchor = this.findFeed(this.backupAnchor) || this.feed;
    this.backups = matchingFeeds(anchor, this.catalogs)
      .concat(anchor)
      .filter((entry) => feedKey(entry) !== this.key);
    this.update();
  }

  findFeed(key) {
    for (const { source, channels } of this.catalogs) {
      const prefix = `livetv:${source.id}:`;
      if (!key?.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      const channel = channels.find((entry) => entry.id === id);
      if (channel) return { source, channel };
    }
    return null;
  }

  onStall() {
    if (this.onPlaybackFailure()) return true;
    this.screen.showStartupError?.("This channel isn’t playing");
    return true;
  }

  onPlaybackFailure() {
    if (this.switching) return true;
    if (!this.prefs.automaticBackups || !this.backups.length) return false;
    // A locked copy never takes over by itself: that would ask for the PIN out of nowhere.
    const open = this.backups.filter(({ source, channel }) => !isLocked(source.id, channel));
    const next = open.length ? nextFeedAfterFailure(this.feed, open, this.recovery) : null;
    return next ? this.tune(next.feed, { ...next.state, anchor: this.backupAnchor }) : false;
  }

  tune(feed, recovery = null, { reload = false } = {}) {
    if (!feed || this.switching || (!recovery && !reload && feedKey(feed) === this.key))
      return false;
    const { returnRoute, returnRouteParams } = this.screen.params;
    const params = LiveTvRepository.playbackParams(feed.source, feed.channel, {
      returnRoute,
      returnRouteParams
    });
    if (!params) return false;
    this.cancelZap();
    this.switching = true;
    const sameSource = feed.source.id === this.feed.source.id;
    const change = Router.navigate(
      "player",
      {
        ...params,
        livePlayerRecovery: recovery,
        livePlayerKeepSheet:
          !recovery &&
          !reload &&
          this.prefs.keepOpen &&
          ["channels", "backups"].includes(this.sheet)
            ? this.sheet
            : null,
        livePlayerGroup: sameSource ? this.groupId : ALL_CHANNELS_GROUP,
        sportsWatch: this.screen.params.sportsWatch,
        ...(reload || recovery || (sameSource && feedKey(feed) === this.key)
          ? { sportsEventId: this.screen.params.sportsEventId }
          : {})
      },
      { replaceHistory: true }
    );
    // The new channel is locked and its PIN wasn't entered: this one goes on.
    void Promise.resolve(change).then((opened) => {
      if (opened !== false) return;
      this.switching = false;
      this.show();
    });
    return true;
  }

  leave() {
    return this.screen.navigateBackToStreamScreen?.() || (Router.back({ skipConsume: true }), true);
  }

  sportsMayHandle(event) {
    if (this.sportsOpen()) return true;
    // The Sports strip still owns Down when its live stream is quiet, but
    // not while a Live TV sheet or the Live TV bar owns navigation.
    return Number(event?.keyCode) !== 40 || (!this.visible && !this.sheet && !this.nativePanel());
  }

  sportsOpen() {
    const sports = this.screen.sportsOverlay;
    return Boolean(sports?.panelOpen || sports?.strip);
  }

  nativePanel() {
    const s = this.screen;
    return (
      s.audioDialogVisible ||
      s.subtitleDialogVisible ||
      s.subtitleSyncPanelVisible ||
      s.subtitleTimingDialogVisible ||
      s.subtitleDelayOverlayVisible ||
      s.streamInfoVisible
    );
  }

  applyAppearance() {
    this.root.dataset.style = this.prefs.style;
    this.root.dataset.darkness = this.prefs.darkness;
  }

  savePrefs(change) {
    this.prefs = playerPreferences({ ...this.prefs, ...change });
    LocalStore.set(PLAYER_PREFS, this.prefs);
    this.applyAppearance();
    this.update();
    if (this.sheet) this.renderSheet();
  }

  show({ full = false } = {}) {
    this.visible = true;
    if (full && this.buttonIndex < 0)
      this.buttonIndex = this.actions?.findIndex(({ id }) => id === "pause") ?? 0;
    this.armTimers();
    this.update();
  }

  armTimers() {
    clearTimeout(this.hideTimer);
    clearTimeout(this.sheetTimer);
    if (["channels", "backups"].includes(this.sheet))
      this.sheetTimer = setTimeout(() => this.close(), LIST_MS);
    if (!this.sheet && !this.nativePanel() && !this.userPaused && !this.quickOpen)
      this.hideTimer = setTimeout(() => this.hide(), this.prefs.seconds * 1000);
  }

  hide() {
    clearTimeout(this.hideTimer);
    this.visible = false;
    this.quickOpen = false;
    this.buttonIndex = -1;
    this.update();
  }

  detach() {
    clearInterval(this.timer);
    clearTimeout(this.hideTimer);
    clearTimeout(this.digitTimer);
    this.cancelZap();
    clearTimeout(this.noticeTimer);
    clearTimeout(this.sheetTimer);
    clearTimeout(this.detailsTimer);
    clearTimeout(this.groupTimer);
    clearTimeout(this.selectHold?.timer);
    this.unsubscribe?.();
    this.unsubscribeSources?.();
    this.unsubscribePrefs?.();
    this.unsubscribeGuide?.();
    this.screen.uiRefs?.root?.classList.remove("live-player-active");
    this.root.remove();
  }

  programme(now, channel = this.feed.channel) {
    const list = LiveTvGuide.programmesFor(channel) || [];
    const current = list.find((p) => p.start <= now && now < p.end);
    const next = list.find((p) => p.start >= (current?.end || now));
    return { current, next };
  }

  update() {
    const now = Date.now();
    const eventId = this.screen.params.sportsEventId;
    if (eventId && !this.rememberedSportsChannel && this.screen.hasPresentedPlaybackFrame) {
      sportsWatch.rememberWorkingChannel?.(eventId, this.feed.channel.id);
      this.rememberedSportsChannel = true;
    }
    const native = this.nativePanel();
    if (this.wasNative && !native) {
      this.wasNative = false;
      this.show();
      return;
    }
    this.wasNative = native;
    const covered = this.sportsOpen() || native;
    this.host.hidden = covered;
    const full = this.buttonIndex >= 0 || this.userPaused;
    this.bar.hidden =
      (!this.visible && !this.userPaused) ||
      covered ||
      ["channels", "schedule"].includes(this.sheet);
    this.pausedLabel.hidden = covered || !this.userPaused;
    this.controls.hidden = !full;
    this.error.hidden = covered || !this.screen.isStartupErrorVisible?.();
    this.spinner.hidden =
      !this.error.hidden || !(this.screen.loadingVisible || this.screen.bufferingActive);
    if (!covered && !this.sheet && !this.switching) this.checkReminders(now);
    if (this.sheet === "reminder-popup") this.updateReminderHeading();
    if (this.bar.hidden) return;
    const { current, next } = this.programme(now);
    const { channel } = this.feed;
    const { layout } = this.prefs;
    const height = Number(
      PlayerController.video?.videoHeight ||
        PlayerController.getAvPlayVideoDimensions?.()?.height ||
        0
    );
    const stream = this.screen.getCurrentStreamCandidate?.();
    const fps =
      stream?.frameRate ||
      stream?.raw?.frameRate ||
      (height &&
        PlayerController.getAvPlayCurrentStreamDiagnosticSummary?.().find(
          ({ type }) => type === "VIDEO"
        )?.fps);
    const audio = this.audioEntries().find(({ selected }) => selected)?.track;
    const quality = pictureQuality(height, Number(fps));
    const marks = titleMarks(current?.title);
    const sound = audioFormat(audio);
    const logo = layout.identity && image(channel.logo);
    const poster = layout.poster && image(art(current));
    const heading = layout.identity
      ? text(this.number(channel), channel.name)
      : marks.title || channel.name;
    const metadata = text(
      layout.identity && marks.title,
      range(current),
      current?.episode,
      current?.category
    );
    const nextLine = layout.next && next ? `Up next ${time(next.start)}  ${titleOf(next)}` : "";
    const info = `${poster ? `<div class="live-player-poster">${poster}</div>` : ""}<div class="live-player-copy"><div class="live-player-identity">${logo ? `<div class="live-player-logo">${logo}</div>` : ""}<div class="live-player-programme"><div class="mui-strong mui-ellipsis">${esc(heading)}</div>${metadata ? `<small class="mui-ellipsis">${esc(metadata)}</small>` : ""}</div>${layout.tags ? `<div class="live-player-tags">${badge("● LIVE", "is-live")}${badge(marks.isNew ? "NEW" : "")}${badge(quality)}${badge(sound)}${badge(channel.catchup ? "CATCH-UP" : "")}</div>` : ""}${layout.clock ? '<span class="live-player-clock"></span>' : ""}</div>${(layout.description && current?.description) || nextLine ? `<div class="live-player-description"><span class="mui-ellipsis">${layout.description ? esc(current?.description || "") : ""}</span>${nextLine ? `<small class="mui-ellipsis">${esc(nextLine)}</small>` : ""}</div>` : ""}</div>`;
    if (info !== this.infoMarkup) {
      this.info.innerHTML = info;
      this.infoMarkup = info;
    }
    const clock = this.info.querySelector(".live-player-clock");
    if (clock) clock.textContent = time(now);
    this.timing.hidden = !current || (!layout.progress && !this.userPaused);
    if (!this.timing.hidden) {
      if (!this.timing.firstChild)
        this.timing.innerHTML =
          '<span></span><div class="live-player-track"><span></span></div><span></span><small></small>';
      this.timing.children[0].textContent = time(current.start);
      this.timing.children[1].firstChild.style.width = `${elapsed(current, now)}%`;
      this.timing.children[2].textContent = time(current.end);
      this.timing.children[3].textContent = remaining(current, now);
    }
    this.renderActions(next);
    this.quickRail.hidden = !full || !layout.quick || !this.quickLists().length;
    if (!this.quickRail.hidden) this.renderQuick();
  }

  number(channel) {
    return LiveTvGuideDisplay.get().showNumbers
      ? channel.number ||
          (channel === this.feed.channel ? this.data?.channels.indexOf(channel) + 1 || "" : "")
      : "";
  }

  togglePause() {
    this.userPaused = !this.screen.paused;
    this.screen.togglePause?.({ focusControls: false });
  }

  guide() {
    if (this.screen.params.returnRoute === "liveTv") this.leave();
    else void Router.navigate("liveTv", {}, { replaceHistory: true });
  }

  lastChannel() {
    if (!this.tune(this.findFeed(recent.find((key) => key !== this.key))))
      this.notice("No previous channel");
  }

  renderActions(next) {
    const { source, channel } = this.feed;
    const favorite = LiveTvChannelPrefs.isFavorite(source.id, channel);
    const old = this.actions?.[this.buttonIndex]?.id;
    const action = (id, glyph, label, run, compact = false) => ({ id, glyph, label, run, compact });
    const audio = this.audioEntries().find((entry) => entry.selected);
    this.actions = [
      action(
        "pause",
        this.userPaused ? "play" : "pause",
        this.userPaused ? "Play" : "Pause",
        () => {
          this.togglePause();
          this.show();
        },
        true
      ),
      action("guide", "layers", "TV Guide", () => this.guide()),
      action("channels", "tv", "Channels", () => this.open("channels"))
    ];
    if (this.screen.sportsOverlay?.gameHere)
      this.actions.push(
        action("sports", "sports", "Game", () => {
          this.screen.sportsOverlay.openPanel();
          this.update();
        })
      );
    if (this.backups.length)
      this.actions.push(action("backups", "swap", "Backups", () => this.open("backups")));
    this.actions.push(
      action("favorite", favorite ? "star" : "starBorder", "Favorite", () => {
        LiveTvChannelPrefs.setFavorite(source.id, channel, !favorite);
        this.show();
      }),
      action("audio", "headphones", (audio?.label || "Audio").slice(0, 14), () =>
        this.open("audio")
      )
    );
    const sports = this.screen.sportsOverlay;
    if (sports?.channelId)
      this.actions.push(action("multiview", "grid", "Multiview", () => sports.openMultiview(2)));
    if (next && this.prefs.layout.remind)
      this.actions.push(action("remind", "bell", "Remind me", () => this.toggleReminder(next)));
    this.actions.push(action("more", "more", "More", () => this.open("more"), true));
    if (old)
      this.buttonIndex = Math.max(
        0,
        this.actions.findIndex(({ id }) => id === old)
      );
    const structure = this.actions
      .map(({ id, glyph, label }) => `${id}:${glyph}:${label}`)
      .join("|");
    const changed = structure !== this.actionStructure;
    if (changed) {
      this.actionStructure = structure;
      this.actionRail.innerHTML = this.actions
        .map(
          ({ glyph, label, compact }, i) =>
            `<button type="button" tabindex="-1" class="live-player-action${compact ? " compact" : ""}" data-live-action="bar" data-live-index="${i}" aria-label="${esc(label)}">${icon(glyph)}<span>${esc(label)}</span></button>`
        )
        .join("");
    }
    const focus = this.quickOpen ? -1 : this.buttonIndex;
    if (!changed && focus === this.barFocus && this.controls.clientWidth === this.barWidth) return;
    this.barFocus = focus;
    const width = this.controls.clientWidth;
    this.barWidth = width;
    this.actionRail
      .querySelectorAll("button")
      .forEach((node, i) => node.classList.toggle("focused", i === focus));
    if (!width) return;
    this.actionRail.classList.remove("collapse-labels");
    this.actionRail.style.transform = "";
    if (this.actionRail.scrollWidth > width) this.actionRail.classList.add("collapse-labels");
    const actual = this.actionRail.scrollWidth;
    if (actual > width) this.actionRail.style.transform = `scale(${width / actual})`;
  }

  audioEntries() {
    return this.screen.getAudioEntries?.() || [];
  }

  quickLists() {
    if (!this.prefs.quick) return [];
    const lists = [];
    if (this.prefs.quickRecent) lists.push("Recently Watched");
    if (this.prefs.quickFavorites) lists.push("Favorites");
    return lists;
  }

  changeQuickList(index) {
    const list = this.quickLists()[index];
    if (!list) return;
    this.quickIndex = index;
    this.savePrefs({ quickList: list });
    this.quickCursor = this.quickCards.findIndex(({ selected }) => selected);
    if (this.quickCursor < 0) this.quickCursor = this.quickCards.length > 1 ? 1 : 0;
    this.renderQuick();
  }

  openQuick() {
    const lists = this.quickLists();
    if (!this.prefs.layout.quick || !lists.length) return;
    this.quickOpen = true;
    this.quickTabs = false;
    this.changeQuickList(
      this.prefs.quickFirst ? 0 : Math.max(0, lists.indexOf(this.prefs.quickList))
    );
    this.show();
  }

  renderQuick() {
    const lists = this.quickLists();
    let markup = `<div class="live-player-quick-hint">${icon("expand")}Down for Quick Channels</div>`;
    if (this.quickOpen) {
      const list = lists[this.quickIndex];
      const feeds =
        list === "Favorites"
          ? this.catalogs.flatMap(({ source, channels }) =>
              channels
                .filter((ch) => LiveTvChannelPrefs.isFavorite(source.id, ch))
                .map((channel) => ({ source, channel }))
            )
          : recent.map((key) => this.findFeed(key)).filter(Boolean);
      this.quickCards = [
        { label: "TV Guide", glyph: "layers", run: () => this.guide() },
        ...feeds.map((feed) => ({
          label: text(this.number(feed.channel), feed.channel.name),
          logo: feed.channel.logo,
          selected: feedKey(feed) === this.key,
          hint: titleOf(this.programme(Date.now(), feed.channel).current),
          run: () => {
            if (!this.tune(feed)) this.hide();
          }
        }))
      ];
      if (list === "Recently Watched" && feeds.length)
        this.quickCards.push({
          label: "Clear",
          run: () => {
            recent = [];
            LiveTvRecents.clear(this.feed.source.id);
            this.quickCursor = 0;
            this.renderQuick();
          }
        });
      const start = Math.max(0, (this.quickCursor || 0) - 4);
      markup = `<div class="live-player-quick-title"><span class="mui-strong">QUICK CHANNELS</span>${lists.map((name, i) => `<button type="button" data-live-action="quick-list" data-live-index="${i}" class="${i === this.quickIndex ? "selected" : ""}">${esc(name)}</button>`).join("")}</div><div class="live-player-quick-cards">${this.quickCards
        .slice(start, start + 7)
        .map(
          ({ label, glyph, logo, hint, selected }, i) =>
            `<button type="button" data-live-action="quick" data-live-index="${i + start}" class="${selected ? "selected" : ""}"><span class="mui-strong mui-ellipsis">${image(logo) || (glyph ? icon(glyph) : "")}${esc(label)}</span>${hint ? `<small class="mui-ellipsis">${selected ? "Playing · " : ""}${esc(hint)}</small>` : ""}</button>`
        )
        .join("")}${feeds.length ? "" : "<span>No channels here yet</span>"}</div>`;
    }
    if (markup !== this.quickMarkup) {
      this.quickRail.innerHTML = markup;
      this.quickMarkup = markup;
    }
    this.quickRail
      .querySelectorAll("button")
      .forEach((node) =>
        node.classList.toggle(
          "focused",
          this.quickTabs
            ? node.dataset.liveAction === "quick-list" &&
                Number(node.dataset.liveIndex) === this.quickIndex
            : node.dataset.liveAction === "quick" &&
                Number(node.dataset.liveIndex) === this.quickCursor
        )
      );
  }

  openNative(method) {
    this.screen[method]?.();
    this.update();
  }

  notice(text) {
    clearTimeout(this.noticeTimer);
    this.noticeNode.classList.toggle("digits", Boolean(this.digits));
    this.noticeNode.hidden = false;
    this.noticeNode.textContent = text;
    this.noticeTimer = setTimeout(() => {
      this.noticeNode.hidden = true;
    }, 2200);
    if (!this.sheet) this.show();
  }

  open(sheet) {
    clearTimeout(this.detailsTimer);
    clearTimeout(this.groupTimer);
    if (!this.sheet) this.returnBar = this.buttonIndex >= 0;
    if (sheet === "more") {
      this.moreArmedAt = performance.now() + 900;
      this.show({ full: true });
    }
    this.quickOpen = false;
    this.sheet = sheet;
    if (sheet === "reminder-popup") this.reminderArmedAt = performance.now() + REMINDER_ARM_MS;
    this.cursor = 0;
    this.tab = "channels";
    this.panelMarkup = null;
    this.backupFocused = false;
    this.guideWindow = null;
    if (sheet !== "backups" && sheet !== "backup-settings")
      this.station = this.stationBackups = null;
    if (sheet === "channels") {
      const groups = this.data?.groups || [
        { id: ALL_CHANNELS_GROUP, name: "All channels" },
        ...Array.from(new Set(this.channels.map((channel) => channel.group || "Other"))).map(
          (name) => ({ id: name, name })
        )
      ];
      this.groups = [
        { id: PLAYER_FAVORITES, name: "Favorites" },
        { id: PLAYER_RECENTS, name: "Recently watched" },
        ...groups.filter(({ id }) => !["__favorites__", "__recent__"].includes(id))
      ];
      this.groupCursor = Math.max(
        0,
        this.groups.findIndex((group) => group.id === this.groupId)
      );
      this.setChannelRows();
    }
    if (sheet === "audio")
      this.cursor = Math.max(
        0,
        this.audioEntries().findIndex(({ selected }) => selected)
      );
    this.buildSheet();
    this.renderSheet();
    this.show();
  }

  close() {
    clearTimeout(this.sheetTimer);
    clearTimeout(this.detailsTimer);
    clearTimeout(this.groupTimer);
    this.sheet = null;
    this.pendingReminder = null;
    this.station = this.stationBackups = null;
    this.host.textContent = "";
    if (this.returnBar) this.show({ full: true });
    else this.hide();
  }

  channelList() {
    if (this.groupId === ALL_CHANNELS_GROUP) return this.channels;
    if (this.groupId === PLAYER_FAVORITES)
      return this.channels.filter((ch) => LiveTvChannelPrefs.isFavorite(this.feed.source.id, ch));
    if (this.groupId === PLAYER_RECENTS)
      return recent
        .map((key) => this.findFeed(key))
        .filter((feed) => feed?.source.id === this.feed.source.id)
        .map(({ channel }) => channel);
    return this.channels.filter((channel) => (channel.group || "Other") === this.groupId);
  }

  setChannelRows() {
    this.channelRows = this.channelList();
    this.cursor = Math.max(
      0,
      this.channelRows.findIndex(({ id }) => id === this.feed.channel.id)
    );
    this.detailChannel = this.channelRows[this.cursor];
  }

  selectGroup(i) {
    clearTimeout(this.groupTimer);
    const group = this.groups[i];
    if (!group) return;
    this.groupCursor = i;
    this.groupId = group.id;
    this.tab = "channels";
    this.setChannelRows();
    this.renderSheet();
  }

  buildSheet() {
    this.host.innerHTML = `<div class="live-player-sheet" data-sheet="${this.sheet}"><div class="live-player-groups"></div><div class="live-player-sheet-main"><header><div><strong class="mui-strong"></strong><small></small></div></header><div class="live-player-rows"></div><footer><span>Left: groups · Right: details and schedule</span><span>Hold OK: more</span></footer></div><div class="live-player-details" hidden></div></div>`;
    this.heading = this.host.querySelector("header strong");
    this.subtitle = this.host.querySelector("header small");
    this.groupColumn = this.host.querySelector(".live-player-groups");
    this.panelRows = this.host.querySelector(".live-player-rows");
    this.detailsNode = this.host.querySelector(".live-player-details");
  }

  findInNuvio(programme) {
    if (programme?.title) void Router.navigate("search", { query: titleOf(programme) });
  }

  renderDetails() {
    const channel = this.detailChannel;
    this.detailsNode.hidden =
      !channel || this.tab === "groups" || (!this.prefs.details && this.tab !== "details");
    if (this.detailsNode.hidden) return;
    const now = Date.now();
    const { current } = this.programme(now, channel);
    const schedule = LiveTvGuide.programmesFor(channel) || [];
    const upcoming = schedule.filter((entry) => entry.start >= (current?.end || now)).slice(0, 2);
    const feed = { source: this.feed.source, channel };
    const backups =
      channel.id === this.feed.channel.id ? this.backups : matchingFeeds(feed, this.catalogs);
    const start = catchUpAction(feed.source, channel, current);
    this.detailActions = [
      {
        label: "Watch now",
        glyph: "play",
        run: () => {
          if (!this.tune(feed)) this.close();
        }
      }
    ];
    if (start) this.detailActions.push({ label: start.label, glyph: "history", run: start.run });
    if (backups.length)
      this.detailActions.push({
        label: "Backups",
        glyph: "swap",
        run: () => {
          this.open("backups");
          this.station = feed;
          this.stationBackups = backups;
          this.renderSheet();
        }
      });
    if (current)
      this.detailActions.push({
        label: "Find in Nuvio",
        glyph: "search",
        run: () => this.findInNuvio(current)
      });
    const poster = image(art(current));
    const markup = `<div class="live-player-detail-header"><div class="live-player-detail-poster">${poster || image(channel.logo) || icon("tv")}</div><div><small class="mui-strong">${esc(current ? `${channel.name.toUpperCase()} · ON NOW` : channel.name)}</small><strong class="mui-strong">${esc(titleOf(current) || channel.name)}</strong>${current ? `<span>${esc(text(range(current), remaining(current)))}</span>${track(current)}` : ""}</div></div>${current?.description ? `<p>${esc(current.description)}</p>` : ""}<div class="live-player-detail-actions">${this.detailActions.map(({ glyph, label }, i) => `<button type="button" data-live-action="detail" data-live-index="${i}" aria-label="${esc(label)}">${icon(glyph)}<span>${esc(label)}</span></button>`).join("")}</div>${upcoming.length ? `<div class="live-player-upcoming">${upcoming.map((p) => `<div><small>${esc(time(p.start))}</small><span class="mui-ellipsis">${esc(titleOf(p))}</span></div>`).join("")}</div>` : ""}<footer>Down: full schedule · Up: channels</footer>`;
    if (markup !== this.detailsMarkup || !this.detailsNode.firstChild) {
      this.detailsMarkup = markup;
      this.detailsNode.innerHTML = markup;
    }
    this.detailsNode.classList.toggle("active", this.tab === "details");
    this.detailsNode
      .querySelectorAll("button")
      .forEach((node, i) =>
        node.classList.toggle("focused", this.tab === "details" && i === this.detailCursor)
      );
  }

  channelRow(channel, index) {
    return {
      label: text(
        this.number(channel) ||
          (LiveTvGuideDisplay.get().showNumbers && this.groupId === ALL_CHANNELS_GROUP
            ? index + 1
            : ""),
        channel.name
      ),
      programme: this.programme(Date.now(), channel).current,
      favorite: LiveTvChannelPrefs.isFavorite(this.feed.source.id, channel),
      logo: LiveTvGuideDisplay.get().showLogos ? channel.logo : "",
      glyph: "tv",
      selected: channel.id === this.feed.channel.id,
      run: () => {
        if (!this.tune({ source: this.feed.source, channel })) this.close();
      }
    };
  }

  renderSheet({ requestGuide = true } = {}) {
    const row = (label, run, hint = "", glyph = "") => ({ label, run, hint, glyph });
    let title = "Channels";
    let sub = this.feed.channel.name;
    if (this.sheet === "channels") {
      this.rows = this.channelRows;
      title = this.groups.find(({ id }) => id === this.groupId)?.name || "Channels";
      sub = String(this.rows.length);
      const start = clamp(this.groupCursor - 7, 0, Math.max(0, this.groups.length - 14));
      const groups = this.groups
        .slice(start, start + 14)
        .map(
          (group, i) =>
            `<button type="button" tabindex="-1" class="mui-focusable${group.id === this.groupId ? " selected" : ""}" data-live-action="group" data-live-index="${i + start}">${esc(group.name)}${group.count != null ? `<small>${group.count}</small>` : ""}</button>`
        )
        .join("");
      if (groups !== this.groupsMarkup || !this.groupColumn.firstChild) {
        this.groupColumn.innerHTML = groups;
        this.groupsMarkup = groups;
      }
      this.groupColumn
        .querySelectorAll("button")
        .forEach((node) =>
          node.classList.toggle(
            "focused",
            this.tab === "groups" && Number(node.dataset.liveIndex) === this.groupCursor
          )
        );
    } else if (this.sheet === "backups") {
      const focusedKey = this.rows[this.cursor]?.feedKey;
      const station = this.station || this.feed;
      const feeds = [station, ...(this.stationBackups || this.backups)];
      title = `Backups · ${feeds.length}`;
      sub = station.channel.name;
      this.rows = groupBackupFeeds(feeds, this.prefs.backupGrouping).map(
        ({ feed, heading, count }) => ({
          ...row(
            feed.channel.name,
            () => {
              if (!this.tune(feed)) this.close();
            },
            text(feed.source.name || "Playlist", feed.channel.group)
          ),
          programme: this.programme(Date.now(), feed.channel).current,
          heading,
          count,
          tag: feedQuality(feed.channel.name),
          feedKey: feedKey(feed),
          selected: feedKey(feed) === this.key
        })
      );
      this.rows.unshift(row("Edit order", () => this.open("backup-settings"), "", "swap"));
      if (this.backupFocused && focusedKey) {
        const index = this.rows.findIndex((entry) => entry.feedKey === focusedKey);
        if (index >= 0) this.cursor = index;
      }
    } else if (this.sheet === "backup-settings") {
      title = "‹ Backups";
      sub = "Choose how backup feeds are grouped";
      this.rows = BACKUP_GROUPING.map((mode) => ({
        ...row(mode, () => {
          this.savePrefs({ backupGrouping: mode });
          this.open("backups");
        }),
        selected: mode === this.prefs.backupGrouping
      }));
      this.rows.push({
        ...row("Automatic backups", () =>
          this.savePrefs({ automaticBackups: !this.prefs.automaticBackups })
        ),
        toggle: this.prefs.automaticBackups
      });
    } else if (this.sheet === "schedule") {
      const channel = this.scheduleChannel;
      title = channel.name;
      sub = channel.group;
      const now = Date.now();
      this.rows = (LiveTvGuide.programmesFor(channel) || []).map((p) => ({
        ...row(titleOf(p), () => {
          if (p.start <= now && now < p.end) {
            if (!this.tune({ source: this.feed.source, channel })) this.close();
          } else if (p.end <= now) catchUpAction(this.feed.source, channel, p)?.run();
          else this.findInNuvio(p);
        }),
        tag: time(p.start),
        selected: p.start <= now && now < p.end
      }));
      if (this.scheduleStart) {
        this.cursor = Math.max(
          0,
          this.rows.findIndex(({ selected }) => selected)
        );
        this.scheduleStart = false;
      }
    } else if (this.sheet === "audio") {
      title = "‹ Audio";
      sub = "Applies to this channel";
      this.rows = this.audioEntries().map((entry, i) => ({
        ...row(text(entry.label, entry.secondary), () => {
          if (entry.supported === false) return this.openNative("openAudioDialog");
          this.screen.applyAudioTrack?.(i, { rememberSelection: true });
          this.close();
        }),
        selected: entry.selected
      }));
      if (!this.rows.length) this.rows.push({ label: "No tracks available" });
      this.rows[0].heading = "AUDIO";
      if (this.screen.audioAmplificationAvailable)
        this.rows.push({
          ...row("Audio options", () => this.openNative("openAudioDialog"), "", "headphones"),
          heading: "AUDIO OPTIONS"
        });
    } else if (this.sheet === "more") {
      title = "More";
      const current = this.programme(Date.now()).current;
      const catchUp = catchUpAction(this.feed.source, this.feed.channel, current);
      this.rows = [
        ...(catchUp ? [row("From the start", catchUp.run, "", "history")] : []),
        row("Subtitles", () => this.openNative("openSubtitleDialog"), "", "subtitles"),
        ...((this.screen.aspectModes?.length || 0) > 1
          ? [
              row(
                "Screen size",
                () => {
                  this.screen.cycleAspectMode?.();
                  this.renderSheet();
                },
                this.screen.aspectModes[this.screen.aspectModeIndex]?.label,
                "aspect"
              )
            ]
          : []),
        row(
          "Sleep timer",
          () => this.open("sleep"),
          getSleepTimerMinutes() == null ? "Off" : sleepTimerChoiceLabel(getSleepTimerMinutes()),
          "sleep"
        ),
        row("Stream info", () => this.openNative("showStreamInfo"), "", "info"),
        row("Reload stream", () => this.tune(this.feed, null, { reload: true }), "", "reload"),
        row("Last channel", () => this.lastChannel(), "", "history"),
        ...(this.screen.sportsOverlay?.channelId
          ? [row("Add to Multiview", () => this.screen.sportsOverlay.openMultiview(2), "", "grid")]
          : []),
        ...(current ? [row("Find in Nuvio", () => this.findInNuvio(current), "", "search")] : []),
        { ...row("Play bar layout", () => this.open("layout"), "›"), heading: "PLAY BAR" },
        row(
          "Quick Channels",
          () => this.open("quick-settings"),
          `${this.quickLists().length} list${this.quickLists().length === 1 ? "" : "s"} ›`
        ),
        row(
          "Bar darkness",
          () => this.savePrefs({ darkness: cycle(DARKNESS, this.prefs.darkness) }),
          this.prefs.darkness
        ),
        row(
          "Info bar stays for",
          () => this.savePrefs({ seconds: cycle(BAR_SECONDS, this.prefs.seconds) }),
          `${this.prefs.seconds} seconds`
        ),
        row(
          "Bar style",
          () => this.savePrefs({ style: this.prefs.style === "fade" ? "panel" : "fade" }),
          this.prefs.style === "fade" ? "Fade" : "Panel"
        ),
        row("Hide channel…", () => this.open("hide-channel"), "›"),
        row("All Live TV settings", () => this.open("settings"), "›"),
        row("Reminders", () => this.open("reminders"), "›")
      ];
    } else if (this.sheet === "layout") {
      title = "‹ Play bar layout";
      sub = "The bar changes as you go";
      this.rows = BAR_LAYOUT.map(([id, label, hint]) => ({
        ...row(
          label,
          () => this.savePrefs({ layout: { ...this.prefs.layout, [id]: !this.prefs.layout[id] } }),
          hint
        ),
        toggle: this.prefs.layout[id]
      }));
      this.rows.push(row("Reset to default", () => this.savePrefs({ layout: {} })));
    } else if (this.sheet === "quick-settings" || this.sheet === "settings") {
      const quick = this.sheet === "quick-settings";
      title = quick ? "‹ Quick Channels" : "‹ Live TV settings";
      sub = quick ? "Choose the lists in Quick Channels" : "Full-screen player";
      this.rows = (
        quick
          ? [
              ["quick", "Show Quick Channels"],
              ["quickRecent", "Recently Watched"],
              ["quickFavorites", "Favorites"],
              ["quickFirst", "Always open the first list"]
            ]
          : [
              ["overlay", "Overlay mode"],
              ["details", "Show details"],
              ["keepOpen", "Keep list open"],
              ["automaticBackups", "Automatic backups"]
            ]
      ).map(([key, label]) => ({
        ...row(label, () => this.savePrefs({ [key]: !this.prefs[key] })),
        toggle: this.prefs[key]
      }));
      if (!quick)
        this.rows.push(
          row(
            "Backup grouping",
            () =>
              this.savePrefs({ backupGrouping: cycle(BACKUP_GROUPING, this.prefs.backupGrouping) }),
            this.prefs.backupGrouping
          )
        );
    } else if (this.sheet === "hide-channel") {
      title = "‹ Hide channel?";
      this.rows = [
        row("Cancel", () => this.open("more")),
        row("Hide channel", () => {
          const { channel, source } = this.feed;
          LiveTvChannelPrefs.update(source.id, "channels", channel.originalId || channel.id, {
            hidden: true
          });
          this.leave();
        })
      ];
    } else if (this.sheet === "sleep") {
      title = "‹ Sleep timer";
      sub = "Stops playback after";
      this.rows = [null, 15, 30, 45, 60, 90, 120].map((minutes) => ({
        ...row(minutes == null ? "Off" : sleepTimerChoiceLabel(minutes), () => {
          setSleepTimer(minutes);
          this.close();
        }),
        selected: minutes === getSleepTimerMinutes()
      }));
    } else if (this.sheet === "reminders") {
      title = "Reminders";
      const next = this.programme(Date.now()).next;
      this.rows = next
        ? [
            row(
              "Remind me",
              () => {
                this.toggleReminder(next);
                this.renderSheet();
              },
              titleOf(next)
            )
          ]
        : [];
      this.rows.push(
        ...this.reminders().map((reminder) =>
          row(
            titleOf(reminder),
            () => {
              this.saveReminders(this.reminders().filter((entry) => entry.id !== reminder.id));
              this.renderSheet();
            },
            `${time(reminder.start)} · ${reminder.name} · Remove`
          )
        )
      );
    } else if (this.sheet === "reminder-popup") {
      sub = `${titleOf(this.pendingReminder)} · ${this.pendingReminder.name}`;
      this.rows = [
        row("Watch now", () => {
          const feed = this.findFeed(this.pendingReminder.key);
          if (!this.tune(feed)) this.close();
        }),
        row("Dismiss", () => this.close())
      ];
    }
    this.heading.textContent = title;
    this.subtitle.textContent = sub || "";
    this.groupColumn.hidden = this.sheet !== "channels" || this.tab !== "groups";
    const length = this.rows.length;
    if (this.sheet === "backups" && !this.backupFocused) {
      this.backupFocused = true;
      this.cursor = Math.max(
        1,
        this.rows.findIndex(
          (entry, i) =>
            i > 0 && !entry.selected && entry.feedKey !== feedKey(this.station || this.feed)
        )
      );
    }
    this.cursor = clamp(this.cursor, 0, Math.max(0, length - 1));
    const windowed = ["channels", "backups", "schedule"].includes(this.sheet);
    const start = windowed ? clamp(this.cursor - 4, 0, Math.max(0, length - ROWS)) : 0;
    const visible = this.rows.slice(start, windowed ? start + ROWS : length);
    if (requestGuide && this.sheet === "channels" && start !== this.guideWindow) {
      this.guideWindow = start;
      LiveTvGuide.request(visible);
    }
    const markup =
      visible
        .map((entry, i) => {
          const index = start + i;
          const channel = this.sheet === "channels";
          const backup = this.sheet === "backups";
          const {
            label,
            hint,
            glyph,
            logo,
            tag,
            selected,
            toggle,
            heading,
            count,
            programme,
            favorite
          } = channel ? this.channelRow(entry, index) : entry;
          const card = this.sheet === "more" && glyph;
          const setting = !card && !channel && !backup;
          const iconMarkup = image(logo) || icon(glyph);
          const description = programme
            ? text(titleOf(programme), range(programme))
            : "No program information";
          return `${heading ? `<div class="live-player-section${this.sheet === "audio" ? " audio-section" : ""}">${esc(heading)}${count ? `<small>${count}</small>` : ""}</div>` : ""}<button type="button" tabindex="-1" class="live-player-row${selected ? " selected" : ""}${card ? " tile" : ""}${backup && index === 0 ? " edit" : ""}" data-live-action="row" data-live-index="${index}" aria-label="${esc(label)}">${iconMarkup ? `<span class="live-player-row-icon">${iconMarkup}</span>` : ""}<span class="live-player-row-text"><span class="live-player-row-name mui-ellipsis">${esc(label)}${favorite ? " <i>★</i>" : ""}</span>${channel ? `<small class="mui-ellipsis">${esc(description)}</small>${programme ? track(programme) : ""}` : ""}${(card && hint) || (setting && toggle !== undefined && hint) ? `<small class="mui-ellipsis">${esc(hint)}</small>` : ""}${backup && index > 0 ? `<span class="live-player-backup-detail"><small class="mui-ellipsis">${esc(text(hint, selected ? "Playing now" : "Same channel"))}</small><small class="mui-ellipsis">${esc(titleOf(programme) || "No program information")}</small>${programme ? track(programme) : ""}</span>` : ""}</span>${tag ? badge(tag) : ""}${setting && !card && toggle === undefined && hint ? `<small>${esc(hint)}</small>` : ""}${toggle !== undefined ? `<span class="live-player-switch${toggle ? " on" : ""}"></span>` : ""}${selected && channel ? '<span class="live-player-playing mui-strong">PLAYING</span>' : ""}${selected && backup ? icon("play") : ""}${selected && setting ? "✓" : ""}</button>`;
        })
        .join("") || '<p class="live-player-empty">Nothing to show</p>';
    if (markup !== this.panelMarkup) {
      this.panelRows.innerHTML = markup;
      this.panelMarkup = markup;
    }
    this.panelRows
      .querySelectorAll("button")
      .forEach((node) =>
        node.classList.toggle(
          "focused",
          this.tab === "channels" && Number(node.dataset.liveIndex) === this.cursor
        )
      );
    const focused = this.panelRows.querySelector(".focused");
    if (focused && this.sheet !== "channels") {
      const scroll = this.panelRows.parentNode;
      const offset = focused.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      if (offset < 0) scroll.scrollTop += offset;
      else if (offset + focused.offsetHeight > scroll.clientHeight)
        scroll.scrollTop += offset + focused.offsetHeight - scroll.clientHeight;
    }
    if (this.sheet === "channels") this.renderDetails();
    if (this.sheet === "reminder-popup") this.updateReminderHeading();
  }

  reminders() {
    return LocalStore.get(REMINDERS, []);
  }
  saveReminders(list) {
    LocalStore.set(REMINDERS, list);
  }
  toggleReminder(programme) {
    if (!programme) {
      this.notice("No upcoming show");
      return;
    }
    const id = `${this.key}:${programme.start}`;
    const list = this.reminders().filter(({ end }) => end > Date.now());
    const exists = list.some((entry) => entry.id === id);
    this.saveReminders(
      exists
        ? list.filter((entry) => entry.id !== id)
        : list.concat({
            id,
            key: this.key,
            start: programme.start,
            end: programme.end,
            name: this.feed.channel.name,
            title: titleOf(programme)
          })
    );
    this.notice(exists ? "Reminder removed" : "Reminder set");
  }

  checkReminders(now) {
    const list = this.reminders();
    const reminder = list.find(
      ({ start, end }) => now >= start - 60_000 && now < end && now < start + 60_000
    );
    if (!reminder) return;
    this.saveReminders(list.filter(({ id, end }) => id !== reminder.id && end > now));
    this.pendingReminder = reminder;
    this.open("reminder-popup");
  }

  updateReminderHeading() {
    const left = Math.ceil((this.pendingReminder.start - Date.now()) / 1000);
    this.heading.textContent =
      left > 0
        ? `Starting in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
        : "Starting now";
  }

  zap(delta) {
    const group = this.channelList();
    const channels = group.length ? group : this.channels;
    if (!channels.length) {
      this.show();
      return;
    }
    const from = (this.zapTarget || this.feed.channel).id;
    const index = channels.findIndex(({ id }) => id === from);
    const channel = channels[index < 0 ? 0 : (index + delta + channels.length) % channels.length];
    // Starting a channel holds a TV up for about a second and drops the presses
    // made meanwhile, so flicking shows the names and starts the one you stop on.
    clearTimeout(this.zapTimer);
    this.zapTarget = channel;
    this.notice(channel.number ? `${channel.number}  ${channel.name}` : channel.name);
    this.zapTimer = setTimeout(() => this.commitZap(), ZAP_SETTLE_MS);
  }

  commitZap() {
    const channel = this.zapTarget;
    this.cancelZap();
    if (channel && !this.tune({ source: this.feed.source, channel })) this.show();
  }

  cancelZap() {
    clearTimeout(this.zapTimer);
    this.zapTarget = null;
  }

  commitDigits() {
    clearTimeout(this.digitTimer);
    const digits = this.digits;
    this.digits = "";
    const number = Number(digits);
    this.noticeNode.classList.remove("digits");
    this.noticeNode.hidden = true;
    const channel =
      this.channelList().find((entry) => Number(entry.number) === number) ||
      this.channels.find((entry) => Number(entry.number) === number) ||
      (!this.channels[number - 1]?.number ? this.channels[number - 1] : null);
    if (!channel) this.notice(`No channel ${digits}`);
    else if (!this.tune({ source: this.feed.source, channel })) this.show();
  }

  onBack() {
    if (this.nativePanel()) return false;
    if (this.zapTarget) {
      this.cancelZap();
      this.noticeNode.hidden = true;
      return true;
    }
    if (this.digits) {
      clearTimeout(this.digitTimer);
      this.digits = "";
      this.noticeNode.hidden = true;
      return true;
    }
    if (
      ["layout", "quick-settings", "sleep", "reminders", "settings", "hide-channel"].includes(
        this.sheet
      )
    )
      this.open("more");
    else if (this.sheet === "backup-settings") this.open("backups");
    else if (this.sheet === "schedule") {
      this.open("channels");
      this.cursor = Math.max(0, this.channelRows.indexOf(this.scheduleChannel));
      this.detailChannel = this.channelRows[this.cursor];
      this.tab = "details";
      this.renderSheet();
    } else if (this.sheet === "channels" && this.tab !== "channels") {
      if (this.tab === "groups") this.selectGroup(this.groupCursor);
      this.tab = "channels";
      this.renderSheet();
    } else if (this.sheet) this.close();
    else if (this.quickOpen) {
      this.quickOpen = false;
      this.show();
    } else if (this.visible) this.hide();
    else return this.leave();
    return true;
  }

  handleSelect(hold) {
    if (this.zapTarget) return this.commitZap();
    if (this.digits) return this.commitDigits();
    if (hold) {
      if (!this.sheet) return this.open("more");
      if (this.sheet === "channels" && this.tab === "channels") {
        const channel = this.channelRows[this.cursor];
        if (channel) {
          const feed = { source: this.feed.source, channel };
          const backups =
            channel.id === this.feed.channel.id ? this.backups : matchingFeeds(feed, this.catalogs);
          if (backups.length) {
            this.station = feed;
            this.stationBackups = backups;
            this.open("backups");
          }
        }
      }
      return;
    }
    if (
      (this.sheet === "more" || this.sheet === "reminder-popup") &&
      performance.now() < (this.sheet === "more" ? this.moreArmedAt : this.reminderArmedAt)
    )
      return;
    if (this.sheet) {
      if (this.tab === "groups") return this.selectGroup(this.groupCursor);
      if (this.tab === "details") return this.detailActions[this.detailCursor]?.run();
      return this.activateRow(this.cursor);
    }
    if (this.screen.isStartupErrorVisible?.()) return this.tune(this.feed, null, { reload: true });
    if (this.quickOpen) {
      if (this.quickTabs) {
        this.quickTabs = false;
        this.renderQuick();
      } else this.quickCards[this.quickCursor]?.run();
    } else if (!this.visible || this.buttonIndex < 0) this.show({ full: true });
    else this.actions[this.buttonIndex]?.run();
  }

  onKeyUp(event) {
    if (!selectKey(event) || !this.selectHold) return false;
    swallow(event);
    const pending = this.selectHold;
    this.selectHold = null;
    clearTimeout(pending.timer);
    if (!pending.fired && !this.switching && pending.sheet === this.sheet) this.handleSelect(false);
    return true;
  }

  onKeyDown(event, isBack) {
    if (this.nativePanel() || isBack) return false;
    const code = Number(event.keyCode || 0);
    const ok = selectKey(event);
    const digit = /^\d$/.test(event.key)
      ? event.key
      : code >= 48 && code <= 57
        ? String(code - 48)
        : code >= 96 && code <= 105
          ? String(code - 96)
          : "";
    const channelUp = [33, 427].includes(code) || event.key === "ChannelUp";
    const channelDown = [34, 428].includes(code) || event.key === "ChannelDown";
    const last = code === 10190 || event.key === "PreviousChannel" || event.key === "LastChannel";
    const info = code === 457 || event.key === "Info";
    const menu = code === 18 || event.key === "Menu" || event.key === "ContextMenu";
    const arrow = code >= 37 && code <= 40;
    const media = this.screen.resolveMediaAction?.(event);
    if (!ok && !digit && !channelUp && !channelDown && !last && !arrow && !media && !info && !menu)
      return false;
    swallow(event);
    if (this.switching) return true;
    this.armTimers();
    if (this.zapTarget && !ok && !channelUp && !channelDown && code !== 38 && code !== 40)
      this.cancelZap();
    if (ok) {
      if (this.selectHold) {
        if (!this.selectHold.fired && this.selectHold.timer && event.repeat) {
          clearTimeout(this.selectHold.timer);
          this.selectHold.fired = true;
          this.handleSelect(true);
        }
      } else {
        const holdable =
          !this.digits &&
          !this.zapTarget &&
          (!this.sheet || (this.sheet === "channels" && this.tab === "channels"));
        this.selectHold = {
          sheet: this.sheet,
          fired: false,
          timer: holdable
            ? setTimeout(() => {
                this.selectHold.fired = true;
                this.handleSelect(true);
              }, SELECT_HOLD_MS)
            : null
        };
      }
    } else if (digit && !event.repeat) {
      clearTimeout(this.digitTimer);
      this.digits = `${this.digits || ""}${digit}`.slice(-5);
      this.notice(this.digits);
      this.digitTimer = setTimeout(() => this.commitDigits(), 1300);
    } else if (last && !event.repeat) this.lastChannel();
    else if (menu && !event.repeat && !this.sheet) this.open("more");
    else if (info && !event.repeat && !this.sheet) {
      this.buttonIndex = -1;
      this.show();
    } else if (channelUp || channelDown) {
      const direction = channelUp ? 1 : -1;
      if (!this.sheet) this.zap(direction);
      else if (["channels", "schedule"].includes(this.sheet)) {
        this.tab = "channels";
        this.moveSheet(direction * 8, false);
      }
    } else if (this.sheet && arrow) this.handleSheetArrow(code);
    else if (this.quickOpen && arrow) this.handleQuickArrow(code);
    else if (!this.sheet && this.visible && this.buttonIndex >= 0 && arrow) {
      if (code === 40) this.openQuick();
      else if (code === 37 || code === 39) {
        this.buttonIndex = pick(this.actions, this.buttonIndex, code === 37 ? -1 : 1);
        this.show();
      }
    } else if (code === 38 || code === 40) this.zap(code === 38 ? 1 : -1);
    else if (code === 37 || code === 39) {
      if (!this.prefs.overlay) this.show({ full: true });
      else if (code === 37) this.open("channels");
      else {
        const now = performance.now();
        if (event.repeat && now - this.rightAt >= 600 && !this.rightHeld) {
          this.rightHeld = true;
          this.lastChannel();
        } else if (!event.repeat) {
          this.rightHeld = false;
          if (this.rightAt != null && now - this.rightAt <= BACKUP_TAP_MS) {
            if (this.backups.length) {
              this.open("backups");
              this.show({ full: true });
              this.buttonIndex = this.actions.findIndex(({ id }) => id === "backups");
              this.update();
            } else this.notice("No backups");
            this.rightAt = null;
          } else {
            this.rightAt = now;
            this.show();
          }
        }
      }
    } else if (media && !event.repeat && !this.sheet) {
      if (media === "stop") this.leave();
      else if (["play", "pause", "toggle"].includes(media)) this.togglePause();
      else if (this.screen.isSeekBarAvailable?.()) this.screen.applyMediaAction?.(media, event);
      this.show({ full: true });
    }
    return true;
  }

  moveSheet(delta, wrap = true) {
    this.cursor = wrap
      ? wrapIndex(this.cursor, delta, this.rows.length)
      : pick(this.rows, this.cursor, delta);
    if (this.sheet === "channels") {
      clearTimeout(this.detailsTimer);
      this.detailsTimer = setTimeout(() => {
        this.detailChannel = this.channelRows[this.cursor];
        this.renderDetails();
      }, 200);
    }
    this.renderSheet();
  }

  handleSheetArrow(code) {
    if (this.sheet === "channels") {
      if (this.tab === "groups") {
        if (code === 39) return this.selectGroup(this.groupCursor);
        this.groupCursor =
          code === 37 ? 0 : wrapIndex(this.groupCursor, code === 38 ? -1 : 1, this.groups.length);
        clearTimeout(this.groupTimer);
        this.groupTimer = setTimeout(() => {
          if (this.sheet !== "channels" || this.tab !== "groups") return;
          this.groupId = this.groups[this.groupCursor].id;
          this.setChannelRows();
          this.guideWindow = null;
          this.renderSheet();
        }, 500);
        return this.renderSheet();
      }
      if (this.tab === "details") {
        if (code === 40) {
          this.scheduleChannel = this.detailChannel;
          this.scheduleStart = true;
          return this.open("schedule");
        }
        if (code === 38 || (code === 37 && this.detailCursor === 0)) this.tab = "channels";
        else this.detailCursor = pick(this.detailActions, this.detailCursor, code === 37 ? -1 : 1);
        return this.renderSheet();
      }
      if (code === 37) {
        this.tab = "groups";
        return this.renderSheet();
      }
      if (code === 39 && this.channelRows[this.cursor]) {
        clearTimeout(this.detailsTimer);
        this.detailChannel = this.channelRows[this.cursor];
        this.tab = "details";
        this.detailCursor = 0;
        return this.renderSheet();
      }
    }
    if (code === 37 && ["backups", "schedule"].includes(this.sheet)) return this.onBack();
    if (this.sheet === "more") {
      const tileCount = this.rows.findIndex(({ heading }) => heading === "PLAY BAR");
      if (code === 37 || code === 39) {
        if (
          this.cursor < tileCount &&
          (code === 37
            ? this.cursor % 4 !== 0
            : this.cursor % 4 !== 3 && this.cursor + 1 < tileCount)
        )
          this.moveSheet(code === 37 ? -1 : 1, false);
      } else if (code === 40 && this.cursor < tileCount && this.cursor + 4 >= tileCount)
        this.moveSheet(tileCount - this.cursor, false);
      else this.moveSheet((code === 38 ? -1 : 1) * (this.cursor < tileCount ? 4 : 1), false);
    } else if (code === 38 || code === 40) this.moveSheet(code === 38 ? -1 : 1);
  }

  handleQuickArrow(code) {
    const lists = this.quickLists();
    if (code === 38) {
      if (!this.quickTabs && lists.length > 1) this.quickTabs = true;
      else this.quickOpen = false;
    } else if (code === 40) {
      if (this.quickTabs) this.quickTabs = false;
      else this.changeQuickList(wrapIndex(this.quickIndex, 1, lists.length));
    } else if (this.quickTabs)
      this.changeQuickList(pick(lists, this.quickIndex, code === 37 ? -1 : 1));
    else this.quickCursor = pick(this.quickCards, this.quickCursor, code === 37 ? -1 : 1);
    this.show();
  }

  activateRow(i) {
    if (
      (this.sheet === "more" && performance.now() < this.moreArmedAt) ||
      (this.sheet === "reminder-popup" && performance.now() < this.reminderArmedAt)
    )
      return;
    const entry = this.rows[i];
    if (!entry) return;
    if (this.sheet === "channels") this.channelRow(entry, i).run();
    else entry.run?.();
  }
}
