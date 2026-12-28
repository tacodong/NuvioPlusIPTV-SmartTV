// NuTube (fork): the full-screen YouTube player, after Android's NuTubePlayBar.kt.
//
// It always plays through hls.js. On an LG G2 the TV's own HLS player stalls on
// YouTube after a few seconds, and the app's media relay can't fetch YouTube's
// segments. The playlists come through the helper service; a packaged LG app may
// fetch the segments itself.
import { hlsJsEngine } from "../../../core/player/engines/hlsJsEngine.js";
import { categoryName, createSkipper, loadSegments } from "../../../nutube/sponsorBlock.js";
import { NuTubeSettings } from "../../../nutube/nutubeSettings.js";
import {
  captionAt,
  orderCaptionTracks,
  pickCaptionTrack
} from "../../../nutube/youtubeCaptions.js";
import { YouTube, readThroughHelper } from "../../../nutube/youtubeClient.js";
import {
  levelForHeight,
  qualityChoices,
  qualityHeight,
  tidyMasterPlaylist
} from "../../../nutube/youtubePlaylist.js";
import { loadStreamingLibs } from "../../../runtime/loadStreamingLibs.js";
import { escapeHtml } from "../home/homeUtils.js";

const BACK_SECONDS = 10;
const FORWARD_SECONDS = 30;
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const TICK_MS = 250;
const BAR_MS = 5000;
const SEEK_DELAY_MS = 450;
const NOTICE_MS = 3000;
const FRESH_LINK_GAP_MS = 60000;
// A first guess that starts at a clear picture; later videos use what was measured.
const FIRST_BANDWIDTH = 12000000;
const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const BUTTONS = ["play", "back", "forward", "captions", "quality", "speed"];

let measuredBandwidth = 0;

export function formatClock(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const two = (number) => (number < 10 ? "0" : "") + number;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)}`;
}

function playlistStats() {
  return {
    aborted: false,
    loaded: 0,
    retry: 0,
    total: 0,
    chunkCount: 0,
    bwEstimate: 0,
    loading: { start: 0, first: 0, end: 0 },
    parsing: { start: 0, end: 0 },
    buffering: { start: 0, first: 0, end: 0 }
  };
}

/** hls.js asks this for playlists. */
export function PlaylistLoader() {
  this.stats = playlistStats();
  this.context = null;
  this.stopped = false;
}
PlaylistLoader.prototype = {
  load(context, _config, callbacks) {
    const stats = this.stats;
    this.context = context;
    stats.loading.start = performance.now();
    readThroughHelper(context.url).then(
      (text) => {
        if (this.stopped) return;
        const data = tidyMasterPlaylist(text);
        stats.loading.first = performance.now();
        stats.loading.end = stats.loading.first;
        stats.loaded = data.length;
        stats.total = data.length;
        callbacks.onSuccess({ url: context.url, data, code: 200 }, stats, context, null);
      },
      (error) => {
        if (this.stopped) return;
        callbacks.onError(
          { code: Number(error?.status || 0), text: String(error?.message || "") },
          context,
          null,
          stats
        );
      }
    );
  },
  abort() {
    this.stopped = true;
    this.stats.aborted = true;
  },
  destroy() {
    this.stopped = true;
  },
  getCacheAge() {
    return null;
  },
  getResponseHeader() {
    return null;
  }
};

export class NuTubePlayer {
  constructor(host, item, { onClose }) {
    this.item = item;
    this.onClose = onClose;
    this.settings = NuTubeSettings.get();
    this.destroyed = false;
    this.speed = 1;
    this.cues = [];
    this.captionTrack = null;
    this.skipper = null;
    this.sheet = null;
    this.focus = "play";
    this.pending = null;
    this.freshLinkAt = 0;
    this.mediaRecoveries = 0;
    this.loading = true;
    this.error = "";

    this.root = document.createElement("div");
    this.root.className = "nutube-player";
    this.root.innerHTML = `
      <video class="nutube-video" playsinline></video>
      <div class="nutube-caption"></div>
      <div class="nutube-status"></div>
      <div class="nutube-notice"></div>
      <div class="nutube-bar"></div>
      <div class="nutube-sheet-layer"></div>`;
    host.appendChild(this.root);
    this.video = this.root.querySelector("video");
    this.parts = {};
    ["caption", "status", "notice", "bar", "sheet-layer"].forEach((name) => {
      this.parts[name] = this.root.querySelector(`.nutube-${name}`);
    });

    this.onVideo = (event) => this.handleVideo(event);
    ["playing", "pause", "waiting", "ended", "error"].forEach((name) =>
      this.video.addEventListener(name, this.onVideo)
    );
    this.onVisibility = () => {
      if (document.hidden) this.video.pause();
    };
    document.addEventListener("visibilitychange", this.onVisibility);
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.renderStatus();
    void this.start(0);
    void this.loadSponsors();
  }

  async start(position) {
    try {
      const [info] = await Promise.all([
        YouTube.playback(this.item.id),
        loadStreamingLibs({ hls: true, dash: false })
      ]);
      if (this.destroyed) return;
      this.info = info;
      info.captions = orderCaptionTracks(info.captions, navigator.language);
      if (!hlsJsEngine.isSupported()) throw new Error("This TV can't play YouTube videos.");
      this.attach(position);
      if (!this.captionTrack && this.settings.captions)
        void this.setCaptions(pickCaptionTrack(info.captions, this.settings.captions), false);
      this.showBar();
    } catch (error) {
      this.fail(error);
    }
  }

  attach(position) {
    this.hls?.destroy();
    const Hls = hlsJsEngine.getConstructor();
    const hls = hlsJsEngine.create({
      pLoader: PlaylistLoader,
      autoStartLoad: false,
      startPosition: position > 0 ? position : -1,
      testBandwidth: false,
      abrEwmaDefaultEstimate: measuredBandwidth || FIRST_BANDWIDTH,
      maxBufferLength: 30,
      backBufferLength: 10
    });
    this.hls = hls;
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      const level = levelForHeight(hls.levels, this.settings.quality);
      if (level >= 0) hls.loadLevel = level;
      hls.startLoad(position > 0 ? position : -1);
      this.play();
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, () => this.renderBar());
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data?.fatal) this.recover(data, Hls);
    });
    hls.loadSource(this.info.url);
    hls.attachMedia(this.video);
  }

  recover(data, Hls) {
    if (this.destroyed) return;
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this.mediaRecoveries < 2) {
      this.mediaRecoveries += 1;
      this.hls.recoverMediaError();
      return;
    }
    // YouTube's links run out: ask for new ones, but not over and over.
    if (Date.now() - this.freshLinkAt > FRESH_LINK_GAP_MS) {
      this.freshLinkAt = Date.now();
      this.loading = true;
      this.renderStatus();
      void this.start(this.info.live ? 0 : this.video.currentTime);
      return;
    }
    this.fail(new Error("This video stopped loading. Check the TV's connection and try again."));
  }

  fail(error) {
    if (this.destroyed) return;
    this.loading = false;
    this.error = String(error?.message || "This video can't be played.");
    this.hls?.destroy();
    this.hls = null;
    this.hideBar();
    this.renderStatus();
  }

  play() {
    this.video.playbackRate = this.speed;
    const started = this.video.play();
    started?.catch?.(() => {});
  }

  handleVideo(event) {
    if (event.type === "ended") {
      this.onClose();
      return;
    }
    if (event.type === "error" && !this.hls) return;
    if (event.type === "waiting") this.loading = true;
    if (event.type === "playing") {
      this.loading = false;
      this.video.playbackRate = this.speed;
    }
    if (event.type === "pause") this.showBar();
    this.renderStatus();
    this.renderBar();
  }

  // ---- time ----------------------------------------------------------------

  range() {
    const seekable = this.video.seekable;
    if (this.info?.live && seekable?.length)
      return { start: seekable.start(0), end: seekable.end(seekable.length - 1) };
    const duration = this.video.duration;
    return { start: 0, end: Number.isFinite(duration) ? duration : 0 };
  }

  seekBy(seconds) {
    const { start, end } = this.range();
    if (end <= start) return;
    const from = this.pending === null ? this.video.currentTime : this.pending;
    this.pending = Math.max(start, Math.min(end - 1, from + seconds));
    clearTimeout(this.seekTimer);
    this.seekTimer = setTimeout(() => {
      const to = this.pending;
      this.pending = null;
      this.seekTo(to);
    }, SEEK_DELAY_MS);
    this.showBar();
  }

  seekTo(seconds) {
    // Without this, automatic quality drops to a blurry picture after a jump.
    if (this.hls?.autoLevelEnabled && this.hls.currentLevel >= 0)
      this.hls.nextLoadLevel = this.hls.currentLevel;
    this.video.currentTime = seconds;
  }

  tick() {
    if (this.destroyed || !this.info) return;
    const now = this.video.currentTime;
    if (this.hls?.bandwidthEstimate > 0 && !this.video.paused)
      measuredBandwidth = Math.min(60000000, Math.max(1000000, this.hls.bandwidthEstimate));
    const text = this.captionTrack ? captionAt(this.cues, now) : "";
    if (text !== this.captionText) {
      this.captionText = text;
      this.parts.caption.innerHTML = text
        ? `<span>${escapeHtml(text).replace(/\n/g, "<br>")}</span>`
        : "";
    }
    if (this.skipper && !this.video.paused && !this.video.seeking && this.pending === null) {
      const part = this.skipper.at(now);
      if (part) {
        const { end } = this.range();
        this.seekTo(end ? Math.min(part.end, end - 0.1) : part.end);
        this.notice(`Skipped: ${categoryName(part.category)}`);
      }
    }
    if (this.barShown) {
      if (Date.now() > this.barUntil && !this.video.paused && !this.sheet && this.pending === null)
        this.hideBar();
      else this.renderTime();
    }
  }

  async loadSponsors() {
    if (!this.settings.sponsorBlock || this.item.live) return;
    try {
      const parts = await loadSegments(this.item.id, this.settings.sponsorCategories);
      if (this.destroyed || !parts.length) return;
      this.skipper = createSkipper(parts);
      this.renderBar();
    } catch (error) {
      console.warn("SponsorBlock lookup failed", error?.message);
    }
  }

  async setCaptions(track, remember = true) {
    this.captionTrack = track || null;
    this.cues = [];
    if (remember) NuTubeSettings.set({ captions: track ? track.language : "" });
    if (track) {
      try {
        const cues = await YouTube.captions(track);
        if (this.destroyed || this.captionTrack !== track) return;
        this.cues = cues;
        if (!cues.length) throw new Error("empty");
      } catch (_) {
        if (this.destroyed || this.captionTrack !== track) return;
        this.captionTrack = null;
        if (remember) this.notice("These captions couldn't be loaded.");
      }
    }
    this.renderBar();
  }

  // ---- what's drawn --------------------------------------------------------

  notice(text) {
    this.parts.notice.textContent = text;
    this.parts.notice.classList.add("is-shown");
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.parts.notice.classList.remove("is-shown"), NOTICE_MS);
  }

  renderStatus() {
    this.parts.status.innerHTML = this.error
      ? `<div class="nutube-error"><strong>Can't play this video</strong><span>${escapeHtml(
          this.error
        )}</span><em>Press OK to try again, or Back to return.</em></div>`
      : this.loading
        ? '<div class="nutube-spinner"></div>'
        : "";
  }

  showBar() {
    if (this.error || !this.info) return;
    this.barUntil = Date.now() + BAR_MS;
    if (!this.barShown) {
      this.barShown = true;
      this.root.classList.add("has-bar");
    }
    this.renderBar();
  }

  hideBar() {
    this.barShown = false;
    this.focus = "play";
    this.root.classList.remove("has-bar");
  }

  qualityLabel() {
    const auto = !this.hls || this.hls.autoLevelEnabled;
    // A quality you picked shows at once, though the picture takes a moment.
    const level = this.hls?.levels?.[auto ? this.hls.currentLevel : this.hls.loadLevel];
    const height = level ? `${qualityHeight(level)}p` : "";
    if (auto) return height ? `Auto · ${height}` : "Auto";
    return height || "Quality";
  }

  buttonLabel(id) {
    if (id === "play") return this.video.paused ? "Play" : "Pause";
    if (id === "back") return `−${BACK_SECONDS}s`;
    if (id === "forward") return `+${FORWARD_SECONDS}s`;
    if (id === "captions")
      return this.captionTrack
        ? `Captions · ${this.captionTrack.name.replace("(auto-generated)", "(auto)")}`
        : "Captions";
    if (id === "quality") return this.qualityLabel();
    return `Speed · ${this.speed}×`;
  }

  buttons() {
    return BUTTONS.filter((id) => id !== "captions" || this.info?.captions.length);
  }

  renderBar() {
    if (!this.barShown || !this.info) return;
    const { end } = this.range();
    const parts =
      !this.info.live && end && this.skipper
        ? this.skipper.segments
            .map(
              (part) =>
                `<i style="left:${(part.start / end) * 100}%;width:${
                  ((Math.min(end, part.end) - part.start) / end) * 100
                }%"></i>`
            )
            .join("")
        : "";
    this.parts.bar.innerHTML = `
      <div class="nutube-bar-title">${escapeHtml(this.info.title || this.item.title)}</div>
      <div class="nutube-bar-channel">${escapeHtml(this.info.channel || this.item.channel || "")}${
        this.info.live ? '<b class="nutube-live">LIVE</b>' : ""
      }</div>
      <div class="nutube-seek${this.focus === "seek" ? " is-focused" : ""}">
        <span class="nutube-time"></span>
        <div class="nutube-track"><div class="nutube-buffered"></div><div class="nutube-played"></div>${parts}</div>
        <span class="nutube-length"></span>
      </div>
      <div class="nutube-buttons">${this.buttons()
        .map(
          (id) =>
            `<button class="nutube-pill${this.focus === id ? " focused" : ""}" data-player="${id}" tabindex="-1">${escapeHtml(
              this.buttonLabel(id)
            )}</button>`
        )
        .join("")}</div>`;
    this.renderTime();
  }

  renderTime() {
    const played = this.parts.bar.querySelector(".nutube-played");
    if (!played) return;
    const { start, end } = this.range();
    const now = this.pending === null ? this.video.currentTime : this.pending;
    const share = (value) =>
      end > start ? Math.max(0, Math.min(100, ((value - start) / (end - start)) * 100)) : 0;
    const buffered = this.video.buffered;
    let ready = now;
    for (let i = 0; i < buffered.length; i += 1)
      if (buffered.start(i) <= now + 0.5 && buffered.end(i) > ready) ready = buffered.end(i);
    played.style.width = `${share(now)}%`;
    this.parts.bar.querySelector(".nutube-buffered").style.width = `${share(ready)}%`;
    const behind = end - now;
    this.parts.bar.querySelector(".nutube-time").textContent = this.info.live
      ? behind > 30
        ? `−${formatClock(behind)}`
        : ""
      : formatClock(now);
    this.parts.bar.querySelector(".nutube-length").textContent = this.info.live
      ? "Live"
      : formatClock(end);
  }

  // ---- the lists: captions, quality, speed ----------------------------------

  openSheet(id) {
    let rows = [];
    let title = "Speed";
    if (id === "captions") {
      title = "Captions";
      rows = [{ label: "Off", on: !this.captionTrack, run: () => void this.setCaptions(null) }];
      this.info.captions.forEach((track) =>
        rows.push({
          label: track.name,
          on: this.captionTrack === track,
          run: () => void this.setCaptions(track)
        })
      );
    } else if (id === "quality") {
      if (!this.hls) return;
      title = "Quality";
      const manual = this.hls.autoLevelEnabled
        ? 0
        : qualityHeight(this.hls.levels[this.hls.loadLevel]);
      rows = [{ label: "Auto", on: !manual, run: () => this.setQuality(-1) }];
      qualityChoices(this.hls.levels).forEach(({ height, level }) =>
        rows.push({
          label: height >= 2160 ? `${height}p (4K)` : `${height}p`,
          on: manual === height,
          run: () => this.setQuality(level)
        })
      );
    } else {
      rows = SPEEDS.map((speed) => ({
        label: speed === 1 ? "Normal" : `${speed}×`,
        on: speed === this.speed,
        run: () => {
          this.speed = speed;
          this.video.playbackRate = speed;
        }
      }));
    }
    this.sheet = {
      title,
      rows,
      index: Math.max(
        0,
        rows.findIndex((row) => row.on)
      )
    };
    this.renderSheet();
  }

  setQuality(level) {
    // Keeps what's already loaded, so the picture doesn't stop.
    this.hls.nextLevel = level;
  }

  renderSheet() {
    if (!this.sheet) {
      this.parts["sheet-layer"].innerHTML = "";
      return;
    }
    const { title, rows, index } = this.sheet;
    const shown = 9;
    const top = Math.max(0, Math.min(index - 4, rows.length - shown));
    this.parts["sheet-layer"].innerHTML = `<div class="nutube-sheet"><h2>${title}</h2>${rows
      .slice(top, top + shown)
      .map(
        (row, i) =>
          `<button class="nutube-sheet-row${top + i === index ? " focused" : ""}" data-sheet="${
            top + i
          }" tabindex="-1"><span>${escapeHtml(row.label)}</span>${row.on ? "<b>✓</b>" : ""}</button>`
      )
      .join("")}</div>`;
  }

  chooseSheet(index) {
    const row = this.sheet?.rows[index];
    this.sheet = null;
    this.renderSheet();
    row?.run();
    this.showBar();
  }

  // ---- the remote ----------------------------------------------------------

  toggle() {
    if (this.video.paused) this.play();
    else this.video.pause();
    this.showBar();
  }

  press(id) {
    if (id === "play") this.toggle();
    else if (id === "back") this.seekBy(-BACK_SECONDS);
    else if (id === "forward") this.seekBy(FORWARD_SECONDS);
    else this.openSheet(id);
  }

  retry() {
    this.error = "";
    this.loading = true;
    this.freshLinkAt = 0;
    this.mediaRecoveries = 0;
    this.renderStatus();
    void this.start(this.info && !this.info.live ? this.video.currentTime : 0);
  }

  onKeyDown(event, media) {
    const code = Number(event?.keyCode || 0);
    if (this.error) {
      if (code === KEY.ENTER && !event.repeat) this.retry();
      return;
    }
    if (this.sheet) {
      if (code === KEY.UP || code === KEY.DOWN) {
        const last = this.sheet.rows.length - 1;
        this.sheet.index = Math.max(
          0,
          Math.min(last, this.sheet.index + (code === KEY.UP ? -1 : 1))
        );
        this.renderSheet();
      } else if (code === KEY.ENTER && !event.repeat) this.chooseSheet(this.sheet.index);
      return;
    }
    if (!this.info) return;
    if (media === "toggle") this.toggle();
    else if (media === "play") this.play();
    else if (media === "pause") this.video.pause();
    else if (media === "forward") this.seekBy(FORWARD_SECONDS);
    else if (media === "rewind") this.seekBy(-BACK_SECONDS);
    if (media) return;

    const across = code === KEY.LEFT ? -1 : code === KEY.RIGHT ? 1 : 0;
    if (!this.barShown) {
      if (across) {
        this.focus = "seek";
        this.seekBy(across < 0 ? -BACK_SECONDS : FORWARD_SECONDS);
      } else if (code === KEY.ENTER && !event.repeat) this.toggle();
      else if (code === KEY.UP || code === KEY.DOWN) this.showBar();
      return;
    }
    if (across && this.focus === "seek") {
      this.seekBy(across < 0 ? -BACK_SECONDS : FORWARD_SECONDS);
      return;
    }
    if (across) {
      const list = this.buttons();
      const at = Math.max(0, list.indexOf(this.focus));
      this.focus = list[Math.max(0, Math.min(list.length - 1, at + across))];
    } else if (code === KEY.UP) this.focus = "seek";
    else if (code === KEY.DOWN && this.focus === "seek") this.focus = "play";
    else if (code === KEY.ENTER && !event.repeat) {
      this.press(this.focus === "seek" ? "play" : this.focus);
      return;
    }
    this.showBar();
  }

  onClick(target) {
    const row = target.closest?.("[data-sheet]");
    const button = target.closest?.("[data-player]");
    if (row) this.chooseSheet(Number(row.dataset.sheet));
    else if (button) {
      this.focus = button.dataset.player;
      this.press(this.focus);
    } else if (this.error) this.retry();
    else if (this.barShown) this.hideBar();
    else this.showBar();
  }

  /** Back closes a list, then the bar; false means the player itself should close. */
  onBack() {
    if (this.sheet) {
      this.sheet = null;
      this.renderSheet();
      this.showBar();
      return true;
    }
    if (this.barShown && !this.video.paused) {
      this.hideBar();
      return true;
    }
    return false;
  }

  snapshot() {
    return { paused: this.video.paused, loading: this.loading };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearInterval(this.timer);
    clearTimeout(this.seekTimer);
    clearTimeout(this.noticeTimer);
    document.removeEventListener("visibilitychange", this.onVisibility);
    ["playing", "pause", "waiting", "ended", "error"].forEach((name) =>
      this.video.removeEventListener(name, this.onVideo)
    );
    this.hls?.destroy();
    this.hls = null;
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    this.root.remove();
  }
}
