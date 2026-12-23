import { PlayerController } from "../../../../core/player/playerController.js";
import { LocalStore } from "../../../../core/storage/localStore.js";
import { catchUpAction } from "../../../../livetv/data/catchUpAction.js";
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
import * as sportsWatch from "../../../../livetv/sports/sportsWatch.js";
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

const BAR_MS = 4500;
const ROWS = 10;
const RECENT_LIMIT = 30;
const REMINDER_ARM_MS = 700;
const REMINDERS = "nuvio_live_player_reminders";
let recent = [];
let registered = false;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const pick = (list, i, delta) => clamp(i + delta, 0, Math.max(0, list.length - 1));
const badge = (s) => (s ? `<span class="mui-tag">${esc(s)}</span>` : "");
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

class LivePlayerOverlay {
  constructor(screen, feed) {
    this.screen = screen;
    this.feed = feed;
    this.key = feedKey(feed);
    this.buttonIndex = -1;
    this.rows = [];
    this.cursor = 0;
    this.groupCursor = 0;
    this.tab = "channels";
    this.root = document.createElement("div");
    this.root.className = "live-player";
    this.root.innerHTML = `<div class="live-player-clock"></div><div class="live-player-bar"><div class="live-player-info"></div><div class="live-player-actions"></div></div><div class="live-player-sheet-host"></div><div class="live-player-notice" role="status" hidden></div><div class="live-player-spinner" role="status" aria-label="Loading channel" hidden></div><div class="live-player-error" hidden><strong>This channel isn’t playing</strong><span>Press Up or Down for another channel</span></div>`;
    this.bar = this.root.querySelector(".live-player-bar");
    this.clock = this.root.querySelector(".live-player-clock");
    this.info = this.root.querySelector(".live-player-info");
    this.actionRail = this.root.querySelector(".live-player-actions");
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
      } else this.onBack();
    });
    screen.container.appendChild(this.root);
    screen.uiRefs?.root?.classList.add("live-player-active");
    registerKeys();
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
    this.show();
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
    if (!this.backups.length) return false;
    // A locked copy never takes over by itself: that would ask for the PIN out of nowhere.
    const open = this.backups.filter(({ source, channel }) => !isLocked(source.id, channel));
    const next = open.length ? nextFeedAfterFailure(this.feed, open, this.recovery) : null;
    return next ? this.tune(next.feed, { ...next.state, anchor: this.backupAnchor }) : false;
  }

  tune(feed, recovery = null) {
    if (!feed || this.switching || (!recovery && feedKey(feed) === this.key)) return false;
    const { returnRoute, returnRouteParams } = this.screen.params;
    const params = LiveTvRepository.playbackParams(feed.source, feed.channel, {
      returnRoute,
      returnRouteParams
    });
    if (!params) return false;
    this.switching = true;
    const sameSource = feed.source.id === this.feed.source.id;
    const change = Router.navigate(
      "player",
      {
        ...params,
        livePlayerRecovery: recovery,
        livePlayerGroup: sameSource ? this.groupId : ALL_CHANNELS_GROUP,
        sportsWatch: this.screen.params.sportsWatch,
        ...(recovery || (sameSource && feedKey(feed) === this.key)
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
    return this.screen.navigateBackToStreamScreen?.() || (Router.back(), true);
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

  show() {
    this.visible = true;
    clearTimeout(this.hideTimer);
    if (!this.sheet && !this.nativePanel()) this.hideTimer = setTimeout(() => this.hide(), BAR_MS);
    this.update();
  }

  hide() {
    clearTimeout(this.hideTimer);
    this.visible = false;
    this.buttonIndex = -1;
    this.update();
  }

  detach() {
    clearInterval(this.timer);
    clearTimeout(this.hideTimer);
    clearTimeout(this.digitTimer);
    clearTimeout(this.noticeTimer);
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
    this.bar.hidden = !this.visible || covered;
    this.clock.hidden = this.bar.hidden || Boolean(this.sheet);
    this.error.hidden = covered || !this.screen.isStartupErrorVisible?.();
    this.spinner.hidden =
      !this.error.hidden || !(this.screen.loadingVisible || this.screen.bufferingActive);
    if (!covered && !this.sheet && !this.switching) this.checkReminders(now);
    if (this.bar.hidden) return;
    const { current, next } = this.programme(now);
    const { channel } = this.feed;
    const start = current?.start || 0;
    const end = current?.end || 0;
    const progress = end > start ? clamp(((now - start) * 100) / (end - start), 0, 100) : 0;
    const height = Number(
      PlayerController.video?.videoHeight ||
        PlayerController.getAvPlayVideoDimensions?.()?.height ||
        0
    );
    const quality =
      height >= 4320
        ? "8K"
        : height >= 2160
          ? "4K"
          : height >= 1080
            ? "FHD"
            : height >= 720
              ? "HD"
              : height > 0
                ? "SD"
                : feedQuality(channel.name);
    const info = `<div class="live-player-logo">${image(channel.logo) || icon("tv")}</div><div class="live-player-programme"><div class="live-player-station">${esc([this.number(channel), channel.name].filter(Boolean).join("  "))}</div><strong class="mui-ellipsis">${esc(current?.title || "No programme information")}</strong><div class="live-player-timing"${current ? "" : " hidden"}><span>${start ? esc(time(start)) : ""}</span><div class="mui-progress"><span></span></div><span>${end ? esc(time(end)) : ""}</span></div>${next ? `<div class="live-player-next mui-ellipsis">Next · ${esc(time(next.start))} · ${esc(next.title)}</div>` : ""}</div>`;
    if (info !== this.infoMarkup) {
      this.info.innerHTML = info;
      this.infoMarkup = info;
    }
    this.info.querySelector(".mui-progress > span").style.width = `${progress}%`;
    this.clock.textContent = `${new Date(now).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} · ${time(now)}`;
    this.renderActions(quality, next);
    if (this.sheet === "reminder-popup") this.updateReminderHeading();
  }

  number(channel) {
    return (
      channel.number ||
      (channel === this.feed.channel ? this.data?.channels.indexOf(channel) + 1 || "" : "")
    );
  }

  renderActions(quality, next) {
    const { source, channel } = this.feed;
    const favorite = LiveTvChannelPrefs.isFavorite(source.id, channel);
    const old = this.actions?.[this.buttonIndex]?.id;
    const action = (id, glyph, label, run, text = false) => ({ id, glyph, label, run, text });
    this.actions = [
      action("back", "back", "Back", () => this.leave()),
      action("channels", "tv", "Channels", () => this.open("channels"), true),
      action(
        "favorite",
        favorite ? "star" : "starBorder",
        "Favorite",
        () => {
          LiveTvChannelPrefs.setFavorite(source.id, channel, !favorite);
          this.show();
        },
        true
      ),
      action(
        "audio",
        "headphones",
        "Languages",
        () => {
          if ((this.screen.getAudioEntries?.()?.length || 0) > 1)
            this.openNative("openAudioDialog");
          else this.notice("No other languages");
        },
        true
      ),
      action(
        "guide",
        "layers",
        "Guide",
        () => {
          if (this.screen.params.returnRoute === "liveTv") this.leave();
          else void Router.navigate("liveTv", {}, { replaceHistory: true });
        },
        true
      ),
      action("rewind", "rewind", "Back 30 seconds", () => this.seek(-30)),
      action(
        "pause",
        this.screen.paused ? "play" : "pause",
        this.screen.paused ? "Play" : "Pause",
        () => {
          this.screen.togglePause?.({ focusControls: false });
          this.show();
        }
      ),
      action("forward", "forward", "Forward 30 seconds", () => this.seek(30))
    ];
    if (this.backups.length)
      this.actions.push(action("backups", "swap", "Backup feeds", () => this.open("backups")));
    this.actions.push(action("remind", "bell", "Remind me", () => this.toggleReminder(next)));
    if (this.screen.sportsOverlay?.gameHere)
      this.actions.push(
        action("sports", "sports", "Sports", () => {
          this.screen.sportsOverlay?.openPanel();
          this.update();
        })
      );
    this.actions.push(
      action("recent", "history", "Recent channels", () => this.open("recent")),
      action("more", "more", "More", () => this.open("more"))
    );
    if (old) this.buttonIndex = this.actions.findIndex(({ id }) => id === old);
    const structure =
      this.actions.map(({ id, glyph, label }) => `${id}:${glyph}:${label}`).join("|") + quality;
    if (structure !== this.actionStructure) {
      this.actionStructure = structure;
      this.actionRail.innerHTML = this.actions
        .map(
          ({ id, glyph, label, text }, i) =>
            `${id === "guide" ? badge(quality) : ""}<button type="button" tabindex="-1" class="mui-focusable ${text ? "mui-pill" : "mui-round"} live-player-action live-player-${id}" data-live-action="bar" data-live-index="${i}" aria-label="${esc(label)}">${icon(glyph)}<span class="live-player-action-label">${esc(label)}</span></button>`
        )
        .join("");
    }
    this.actionRail
      .querySelectorAll("button")
      .forEach((node, i) =>
        node.classList.toggle("focused", !this.sheet && i === this.buttonIndex)
      );
  }

  seek(delta) {
    const position = PlayerController.getCurrentTimeSeconds?.();
    if (Number.isFinite(position)) this.screen.seekPlaybackSeconds?.(Math.max(0, position + delta));
    this.show();
  }

  openNative(method) {
    this.screen[method]?.();
    this.show();
  }

  notice(text) {
    clearTimeout(this.noticeTimer);
    this.noticeNode.hidden = false;
    this.noticeNode.textContent = text;
    this.noticeTimer = setTimeout(() => {
      this.noticeNode.hidden = true;
    }, 2200);
    this.show();
  }

  open(sheet) {
    this.sheet = sheet;
    if (sheet === "reminder-popup") this.reminderArmedAt = performance.now() + REMINDER_ARM_MS;
    this.cursor = 0;
    this.tab = "channels";
    this.panelMarkup = null;
    if (sheet === "channels") {
      this.groups = this.data?.groups || [
        { id: ALL_CHANNELS_GROUP, name: "All channels" },
        ...Array.from(new Set(this.channels.map((channel) => channel.group || "Other"))).map(
          (name) => ({ id: name, name })
        )
      ];
      this.groupCursor = Math.max(
        0,
        this.groups.findIndex((group) => group.id === this.groupId)
      );
      this.setChannelRows();
    }
    this.buildSheet();
    this.renderSheet();
    this.show();
  }

  close() {
    this.sheet = null;
    this.pendingReminder = null;
    this.host.textContent = "";
    this.show();
  }

  channelList() {
    if (this.groupId === ALL_CHANNELS_GROUP) return this.channels;
    return this.channels.filter((channel) => (channel.group || "Other") === this.groupId);
  }

  setChannelRows() {
    this.channelRows = this.channelList();
    this.cursor = Math.max(
      0,
      this.channelRows.findIndex(({ id }) => id === this.feed.channel.id)
    );
  }

  selectGroup(i) {
    const group = this.groups[i];
    if (!group) return;
    this.groupCursor = i;
    this.groupId = group.id;
    this.tab = "channels";
    this.setChannelRows();
    this.renderSheet();
  }

  buildSheet() {
    this.host.innerHTML = `<div class="live-player-sheet mui-card" data-sheet="${this.sheet}"><header><div><strong></strong><small></small></div><button type="button" tabindex="-1" data-live-action="close" aria-label="Close">${icon("close")}</button></header><div class="live-player-columns"><div class="live-player-groups"></div><div class="live-player-rows"></div></div></div>`;
    this.heading = this.host.querySelector("header strong");
    this.subtitle = this.host.querySelector("header small");
    this.groupColumn = this.host.querySelector(".live-player-groups");
    this.panelRows = this.host.querySelector(".live-player-rows");
  }

  channelRow(channel, index) {
    return {
      label:
        `${channel.number || (this.groupId === ALL_CHANNELS_GROUP ? index + 1 : "")}  ${channel.name}`.trim(),
      hint: this.programme(Date.now(), channel).current?.title || "No program information",
      logo: channel.logo,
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
      const start = clamp(this.groupCursor - 4, 0, Math.max(0, this.groups.length - ROWS));
      const groups = this.groups
        .slice(start, start + ROWS)
        .map(
          (group, i) =>
            `<button type="button" tabindex="-1" class="mui-focusable${group.id === this.groupId ? " selected" : ""}" data-live-action="group" data-live-index="${i + start}">${esc(group.name)}</button>`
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
      const feeds = [this.feed, ...this.backups];
      title = `Backups · ${feeds.length}`;
      this.rows = feeds.map((feed) => ({
        ...row(
          feed.channel.name,
          () => {
            if (!this.tune(feed)) this.close();
          },
          feed.source.name || "Playlist"
        ),
        tag: feedQuality(feed.channel.name),
        logo: feed.channel.logo,
        selected: feedKey(feed) === this.key
      }));
    } else if (this.sheet === "recent") {
      title = "Recent channels";
      this.rows = recent
        .filter((key) => key !== this.key)
        .map((key) => this.findFeed(key))
        .filter(Boolean)
        .map((feed) => ({
          ...row(feed.channel.name, () => this.tune(feed), feed.channel.group),
          logo: feed.channel.logo
        }));
    } else if (this.sheet === "more") {
      title = "More";
      this.rows = [
        row("Languages", () => this.openNative("openAudioDialog"), "", "headphones"),
        row("Subtitles", () => this.openNative("openSubtitleDialog"), "", "subtitles")
      ];
      if ((this.screen.aspectModes?.length || 0) > 1)
        this.rows.push(
          row(
            "Aspect ratio",
            () => {
              this.screen.cycleAspectMode?.();
              this.renderSheet();
            },
            this.screen.aspectModes[this.screen.aspectModeIndex]?.label,
            "aspect"
          )
        );
      this.rows.push(
        row(
          "Sleep timer",
          () => this.open("sleep"),
          getSleepTimerMinutes() == null ? "Off" : sleepTimerChoiceLabel(getSleepTimerMinutes()),
          "sleep"
        ),
        row("Stream info", () => this.openNative("showStreamInfo"), "", "info"),
        row("Reminders", () => this.open("reminders"), "", "bell")
      );
      const catchUp = catchUpAction(
        this.feed.source,
        this.feed.channel,
        this.programme(Date.now()).current
      );
      if (catchUp) this.rows.push(row(catchUp.label, catchUp.run, "", "rewind"));
    } else if (this.sheet === "sleep") {
      title = "Sleep timer";
      this.rows = [null, 15, 30, 45, 60, 90, 120].map((minutes) => ({
        ...row(minutes == null ? "Off" : sleepTimerChoiceLabel(minutes), () => {
          setSleepTimer(minutes);
          this.open("more");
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
              next.title
            )
          ]
        : [];
      this.rows.push(
        ...this.reminders().map((reminder) =>
          row(
            reminder.title,
            () => {
              this.saveReminders(this.reminders().filter((entry) => entry.id !== reminder.id));
              this.renderSheet();
            },
            `${time(reminder.start)} · ${reminder.name} · Remove`
          )
        )
      );
    } else if (this.sheet === "reminder-popup") {
      sub = `${this.pendingReminder.title} · ${this.pendingReminder.name}`;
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
    this.groupColumn.hidden = this.sheet !== "channels";
    const length = this.rows.length;
    this.cursor = clamp(this.cursor, 0, Math.max(0, length - 1));
    const start = clamp(this.cursor - 4, 0, Math.max(0, length - ROWS));
    const visible = this.rows.slice(start, start + ROWS);
    if (requestGuide && this.sheet === "channels") LiveTvGuide.request(visible);
    const markup =
      visible
        .map((entry, i) => {
          const index = start + i;
          const { label, hint, glyph, logo, tag, selected } =
            this.sheet === "channels" ? this.channelRow(entry, index) : entry;
          return `<button type="button" tabindex="-1" class="mui-focusable${selected ? " selected" : ""}" data-live-action="row" data-live-index="${index}">${image(logo) || (glyph ? `<span class="live-player-row-icon">${icon(glyph)}</span>` : "")}<span class="live-player-row-text"><strong class="mui-ellipsis">${esc(label)}</strong>${hint ? `<small class="mui-ellipsis">${esc(hint)}</small>` : ""}</span>${badge(tag)}${selected ? icon("play") : ""}</button>`;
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
          this.tab !== "groups" && Number(node.dataset.liveIndex) === this.cursor
        )
      );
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
            title: programme.title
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
    const channels = this.channelList();
    if (!channels.length) {
      this.show();
      return;
    }
    const index = channels.findIndex(({ id }) => id === this.feed.channel.id);
    const channel = channels[index < 0 ? 0 : (index + delta + channels.length) % channels.length];
    if (!this.tune({ source: this.feed.source, channel })) this.show();
  }

  commitDigits() {
    clearTimeout(this.digitTimer);
    const digits = this.digits;
    this.digits = "";
    const number = Number(digits);
    const channels = this.channels;
    const channel =
      channels.find((c) => c.number && Number(c.number) === number) ||
      (!channels[number - 1]?.number ? channels[number - 1] : null);
    if (!channel) this.notice(`No channel ${digits}`);
    else if (!this.tune({ source: this.feed.source, channel })) this.show();
  }

  onBack() {
    if (this.nativePanel()) return false;
    if (this.digits) {
      clearTimeout(this.digitTimer);
      this.digits = "";
      this.noticeNode.hidden = true;
      return true;
    }
    if (["sleep", "reminders"].includes(this.sheet)) {
      this.open("more");
      return true;
    }
    if (this.sheet) {
      this.close();
      return true;
    }
    if (this.visible) {
      this.hide();
      return true;
    }
    return this.leave();
  }

  onKeyDown(event, isBack) {
    if (this.nativePanel()) return false;
    const code = Number(event.keyCode || 0);
    const ok = code === 13 || code === 23 || code === 66 || event.key === "Enter";
    const digits = /^\d$/.test(event.key)
      ? event.key
      : code >= 48 && code <= 57
        ? String(code - 48)
        : code >= 96 && code <= 105
          ? String(code - 96)
          : "";
    const channelUp = code === 427 || event.key === "ChannelUp";
    const channelDown = code === 428 || event.key === "ChannelDown";
    const last = code === 10190 || event.key === "PreviousChannel" || event.key === "LastChannel";
    const arrow = code >= 37 && code <= 40;
    const media = this.screen.resolveMediaAction?.(event);
    if (!isBack && !ok && !digits && !channelUp && !channelDown && !last && !arrow && !media)
      return false;
    if (isBack) return false;
    swallow(event);
    if (this.switching) return true;
    if (digits) {
      if (event.repeat) return true;
      clearTimeout(this.digitTimer);
      this.digits = `${this.digits || ""}${digits}`.slice(-5);
      this.notice(this.digits);
      this.digitTimer = setTimeout(() => this.commitDigits(), 1200);
    } else if (last) {
      if (!event.repeat) this.tune(this.findFeed(recent.find((key) => key !== this.key)));
    } else if (channelUp || channelDown) {
      const direction = channelUp ? -1 : 1; // MuiPlayer: same order as Up / Down.
      if (!this.sheet) this.zap(direction);
      else if (this.sheet === "channels") {
        this.cursor = pick(this.rows, this.cursor, direction * 8);
        this.tab = "channels";
        this.renderSheet();
      }
    } else if (ok && this.digits) this.commitDigits();
    else if (this.sheet) {
      if (this.sheet === "channels" && (code === 37 || code === 39))
        this.tab = code === 37 ? "groups" : "channels";
      else if (ok && !event.repeat) {
        if (this.tab === "groups") this.selectGroup(this.groupCursor);
        else this.activateRow(this.cursor);
        return true;
      } else if (arrow) {
        const delta = code === 37 || code === 38 ? -1 : 1;
        if (this.tab === "groups") this.groupCursor = pick(this.groups, this.groupCursor, delta);
        else this.cursor = pick(this.rows, this.cursor, delta);
      }
      this.renderSheet();
    } else if (code === 38 || code === 40) this.zap(code === 38 ? -1 : 1);
    else if (code === 37 || code === 39) {
      this.buttonIndex =
        !this.visible || this.buttonIndex < 0
          ? 0
          : pick(this.actions, this.buttonIndex, code === 37 ? -1 : 1);
      this.show();
    } else if (ok && !event.repeat) {
      if (!this.visible) this.leave();
      else if (this.buttonIndex >= 0) this.actions[this.buttonIndex]?.run();
      else this.hide();
    } else if (media && !event.repeat) {
      this.screen.applyMediaAction?.(media, event);
      this.show();
    }
    return true;
  }

  activateRow(i) {
    if (this.sheet === "reminder-popup" && performance.now() < this.reminderArmedAt) return;
    const entry = this.rows[i];
    if (!entry) return;
    if (this.sheet === "channels") this.channelRow(entry, i).run();
    else entry.run();
  }
}
