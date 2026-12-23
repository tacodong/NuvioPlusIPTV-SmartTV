// Sports (Nuvio + IPTV): Multiview's pane players. Android plays each pane
// in its own ExoPlayer (MultiviewPlaybackSession.kt). A TV web app has no
// such guarantee, so this tries, and falls back:
//   - Samsung: one AVPlay instance per pane from webapis.avplaystore (the
//     docs allow up to four instances; whether the TV shows four decoded
//     pictures is not documented), each in its own application/avplayer
//     object with its own display rectangle.
//   - LG and browsers: one <video> per pane (hls.js for HLS, the TV's own
//     player otherwise), all muted but the pane with the sound.
// When a second picture can't be decoded (a pane never starts while another
// plays, or a playing pane stalls as soon as another one starts), Multiview
// switches to one live picture: the highlighted pane plays, the others show
// live scoreboards. That answer is remembered for the next visit.

import { hlsJsEngine } from "../../core/player/engines/hlsJsEngine.js";
import { tizenAvplayEngine } from "../../core/player/engines/platformAvplayEngine.js";
import { normalizeHttpHeaderEntries } from "../../core/player/httpHeaderValidation.js";
import { LocalStore } from "../../core/storage/localStore.js";
import { Platform } from "../../platform/index.js";
import { loadStreamingLibs } from "../../runtime/loadStreamingLibs.js";
import { isLockedParams, unlockParams } from "../../ui/screens/livetv/liveTvLockGate.js";
import { SportsRepository } from "./sportsRepository.js";

const PICTURES_KEY = "nuvioIptv.sportsMultiviewPictures.v1";
const START_TIMEOUT_MS = 15000;
const STALL_MS = 6000;
const CONFLICT_WINDOW_MS = 12000;
const WATCH_MS = 1000;

function optional(action) {
  try {
    return action();
  } catch (_) {
    return undefined;
  }
}

/** "many" (try a live picture in every pane) or "one" (remembered or forced). */
export function savedPictureMode() {
  const saved = LocalStore.get(PICTURES_KEY, null);
  return saved && saved.mode === "one" ? "one" : "many";
}

export function savePictureMode(mode, reason) {
  LocalStore.set(PICTURES_KEY, {
    mode: mode === "one" ? "one" : "many",
    reason: reason || "",
    at: Date.now()
  });
}

/** What this TV offers for several pictures (before trying). */
export function pictureSupport() {
  if (Platform.isTizen()) {
    const store = globalThis.webapis?.avplaystore;
    return store && typeof store.getPlayer === "function"
      ? { kind: "avplaystore", max: 4 }
      : { kind: "avplay", max: 1 };
  }
  return { kind: "video", max: 4 };
}

/**
 * Decides from what the panes did whether the TV can't show another picture
 * (pure, for tests). panes: [{ id, status, startedAt, playingSince, stalledSince }]
 * "stall": a playing pane stopped just after another started (the TV's
 * decoder limit, remembered); "stuck": a pane never started while another
 * plays (could also be a dead stream, so only for this visit); null: fine.
 */
export function decoderConflict(panes, now) {
  const playing = panes.filter((p) => p.status === "playing" && !p.stalledSince);
  const started = panes.filter((p) => p.startedAt);
  // A pane that never started while another one plays.
  const stuck = panes.some(
    (p) => p.status === "starting" && now - p.startedAt > START_TIMEOUT_MS && playing.length > 0
  );
  // A playing pane that stalled just after another pane started.
  const stalled = panes.some(
    (p) =>
      p.stalledSince &&
      now - p.stalledSince > STALL_MS &&
      started.some(
        (o) =>
          o.id !== p.id &&
          o.startedAt <= p.stalledSince &&
          p.stalledSince - o.startedAt < CONFLICT_WINDOW_MS
      )
  );
  if (stalled) return "stall";
  return stuck ? "stuck" : null;
}

function attemptsFor(candidates, useAv) {
  const out = [];
  (candidates || []).forEach(({ url, behaviorHints }) => {
    if (!url) return;
    const headers = normalizeHttpHeaderEntries(behaviorHints?.proxyHeaders?.request);
    const hls = /\.m3u8?(?:$|[?#])|[?&](?:output|format)=m3u8(?:&|$)/i.test(url);
    if (useAv) out.push({ engine: "av", url, headers });
    if (hls) out.push({ engine: "hls", url, headers });
    if (!useAv || hls) out.push({ engine: "native", url, headers });
    if (!hls && !/\.ts(?:$|[?#])/i.test(url)) out.push({ engine: "hls", url, headers });
  });
  return out;
}

function place(node, rect) {
  if (!node || !rect) return;
  node.style.left = `${rect.x}px`;
  node.style.top = `${rect.y}px`;
  node.style.width = `${rect.width}px`;
  node.style.height = `${rect.height}px`;
}

export class MultiviewPanes {
  constructor({ host, onChange }) {
    this.host = host;
    this.onChange = onChange || (() => {});
    this.panes = new Map();
    this.mode = savedPictureMode();
    this.support = pictureSupport();
    if (this.support.max < 2) this.mode = "one";
    this.audible = 0;
    this.livePane = 0;
    this.watchTimer = setInterval(() => this.watch(), WATCH_MS);
  }

  status(id) {
    const pane = this.panes.get(id);
    if (!pane?.channel) return "idle";
    if (this.mode === "one" && id !== this.livePane) return "tile";
    return pane.status;
  }

  pane(id) {
    return this.panes.get(id) || null;
  }

  /** Puts a channel in a pane (null clears it). */
  assign(id, channel, rect) {
    const pane = this.panes.get(id) || { id };
    this.stopPane(pane);
    pane.channel = channel || null;
    pane.rect = rect || pane.rect;
    pane.status = channel ? "starting" : "idle";
    this.panes.set(id, pane);
    if (channel && (this.mode === "many" || id === this.livePane)) this.startPane(pane);
    this.onChange();
  }

  setRect(id, rect, hidden) {
    const pane = this.panes.get(id);
    if (!pane) return;
    pane.rect = rect;
    pane.hidden = Boolean(hidden);
    place(pane.node, rect);
    if (pane.node) pane.node.style.visibility = hidden ? "hidden" : "visible";
    if (pane.av)
      optional(() =>
        hidden
          ? pane.av.setDisplayRect(0, 0, 1, 1)
          : pane.av.setDisplayRect(rect.x, rect.y, rect.width, rect.height)
      );
  }

  /** The pane with the sound (and, with one live picture, the one that plays). */
  setAudible(id) {
    this.audible = id;
    this.panes.forEach((pane) => {
      if (pane.video) pane.video.muted = pane.id !== id;
    });
    if (this.mode === "one" && id !== this.livePane) {
      clearTimeout(this.switchTimer);
      // Wait for the highlight to settle: one decoder, so each switch restarts it.
      this.switchTimer = setTimeout(() => this.moveLivePicture(id), 700);
    }
  }

  moveLivePicture(id) {
    if (this.mode !== "one") return;
    const old = this.panes.get(this.livePane);
    if (old) this.stopPane(old);
    this.livePane = id;
    const pane = this.panes.get(id);
    if (pane?.channel) {
      pane.status = "starting";
      this.startPane(pane);
    }
    this.onChange();
  }

  setMode(mode, reason, remember = true) {
    const next = mode === "one" || this.support.max < 2 ? "one" : "many";
    if (remember) savePictureMode(next, reason);
    this.reason = reason || "";
    if (next === this.mode) return;
    this.mode = next;
    this.livePane = this.audible;
    this.panes.forEach((pane) => {
      this.stopPane(pane);
      if (!pane.channel) return;
      pane.status = "starting";
      if (next === "many" || pane.id === this.livePane) this.startPane(pane);
    });
    this.onChange();
  }

  retry(id) {
    const pane = this.panes.get(id);
    if (pane?.channel) this.assign(id, pane.channel, pane.rect);
  }

  startPane(pane) {
    const params = SportsRepository.playbackParams(pane.channel);
    if (isLockedParams(params)) {
      const channel = pane.channel;
      pane.status = "error";
      void unlockParams(params).then((open) => {
        if (open && pane.channel === channel && this.panes.get(pane.id) === pane)
          this.startPane(pane);
      });
      this.onChange();
      return;
    }
    const useAv = Platform.isTizen() && Boolean(tizenAvplayEngine.getApi());
    pane.attempts = attemptsFor(params?.streamCandidates, useAv);
    pane.startedAt = Date.now();
    pane.playingSince = 0;
    pane.stalledSince = 0;
    pane.lastTime = -1;
    pane.token = (pane.token || 0) + 1;
    this.nextAttempt(pane);
  }

  nextAttempt(pane) {
    this.disposeMedia(pane);
    const attempt = pane.attempts.shift();
    if (!attempt) {
      pane.status = "error";
      this.onChange();
      return;
    }
    const token = pane.token;
    const fail = () => {
      if (pane.token === token && pane.attemptRef === attempt) this.nextAttempt(pane);
    };
    pane.attemptRef = attempt;
    pane.fail = fail;
    pane.status = "starting";
    try {
      if (attempt.engine === "av") this.openAv(pane, attempt, fail);
      else void this.openVideo(pane, attempt, fail).catch(fail);
    } catch (_) {
      fail();
    }
  }

  // Each AVPlay instance draws in its own application/avplayer object.
  openAv(pane, { url, headers }, fail) {
    const store = globalThis.webapis?.avplaystore;
    let av;
    if (this.mode === "many" && store?.getPlayer) {
      try {
        av = store.getPlayer();
      } catch (_) {
        // QUOTA_EXCEEDED_ERR ("Max player count reached"): one picture from here on.
        this.setMode("one", "avplaystore quota");
        return;
      }
    } else av = tizenAvplayEngine.getApi();
    // The app's own AVPlay draws in the player screen's object: borrow it (put
    // back on dispose). Extra instances get an object each.
    const shared =
      av === tizenAvplayEngine.getApi() ? document.getElementById("avPlayerObject") : null;
    const object = shared || document.createElement("object");
    if (shared) {
      const parent = shared.parentNode;
      const sibling = shared.nextSibling;
      pane.restoreObject = () => {
        if (parent) parent.insertBefore(shared, sibling?.parentNode === parent ? sibling : null);
      };
    } else object.setAttribute("type", "application/avplayer");
    object.classList.add("sports-mv-video");
    place(object, pane.rect);
    this.host.appendChild(object);
    pane.node = object;
    pane.av = av;
    av.open(url);
    av.setListener({ onerror: fail, onstreamcompleted: fail });
    headers.forEach(([name, value]) => {
      if (String(name).toLowerCase() === "user-agent")
        optional(() => av.setStreamingProperty("USER_AGENT", value));
    });
    optional(() => av.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX"));
    const r = pane.rect;
    if (r) av.setDisplayRect(r.x, r.y, r.width, r.height);
    av.prepareAsync(() => {
      if (pane.av !== av) return;
      try {
        av.play();
      } catch (_) {
        fail();
      }
    }, fail);
  }

  async openVideo(pane, { url, headers, engine }, fail) {
    if (engine === "hls") {
      await loadStreamingLibs({ dash: false });
      if (!hlsJsEngine.isSupported()) return fail();
    }
    if (pane.attemptRef?.url !== url) return undefined;
    const video = document.createElement("video");
    video.className = "sports-mv-video";
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.tabIndex = -1;
    video.muted = pane.id !== this.audible;
    place(video, pane.rect);
    this.host.appendChild(video);
    pane.node = video;
    pane.video = video;
    video.onerror = () => {
      // A decode error while another pane plays is the decoder limit, not the stream.
      const code = Number(video.error?.code || 0);
      if (this.mode === "many" && code === 3 && this.otherPlaying(pane.id))
        this.setMode("one", "decode error with another pane playing");
      else fail();
    };
    video.onended = fail;
    if (engine === "hls") {
      const events = hlsJsEngine.getConstructor().Events;
      const hls = hlsJsEngine.create({
        capLevelToPlayerSize: true,
        xhrSetup(xhr) {
          headers.forEach(([name, value]) => optional(() => xhr.setRequestHeader(name, value)));
        }
      });
      pane.hls = hls;
      hls.on(events.ERROR, (_, data) => {
        if (data?.fatal) fail();
      });
      hls.on(events.MANIFEST_PARSED, () => {
        optional(() => video.play()?.catch(() => {}));
      });
      hls.attachMedia(video);
      hls.loadSource(url);
    } else {
      video.src = url;
      optional(() => video.play()?.catch(() => {}));
    }
    return undefined;
  }

  otherPlaying(id) {
    let found = false;
    this.panes.forEach((pane) => {
      if (pane.id !== id && pane.status === "playing") found = true;
    });
    return found;
  }

  currentTime(pane) {
    if (pane.video) return Number(pane.video.currentTime) || 0;
    if (pane.av) return Number(optional(() => pane.av.getCurrentTime())) || 0;
    return 0;
  }

  // Once a second: is each picture moving? A pane counts as playing once its
  // clock moves; a playing pane whose clock stops has stalled.
  watch() {
    const now = Date.now();
    let changed = false;
    const live = [];
    this.panes.forEach((pane) => {
      if (
        !pane.channel ||
        !pane.startedAt ||
        pane.status === "error" ||
        this.status(pane.id) === "tile"
      )
        return;
      live.push(pane);
      const t = this.currentTime(pane);
      const moved = pane.lastTime >= 0 && t > pane.lastTime;
      pane.lastTime = t;
      if (moved) {
        pane.stalledSince = 0;
        if (pane.status !== "playing") {
          pane.status = "playing";
          pane.playingSince = now;
          changed = true;
        }
      } else if (pane.status === "playing" && !pane.stalledSince) pane.stalledSince = now;
      else if (
        pane.status === "starting" &&
        now - pane.startedAt > START_TIMEOUT_MS &&
        !this.otherPlaying(pane.id)
      ) {
        pane.startedAt = now;
        pane.fail?.();
      }
    });
    const conflict = this.mode === "many" && live.length > 1 ? decoderConflict(live, now) : null;
    if (conflict) {
      this.setMode(
        "one",
        conflict === "stall"
          ? "a picture stopped when another started"
          : "a second picture didn't start",
        conflict === "stall"
      );
      changed = true;
    }
    if (changed) this.onChange();
  }

  disposeMedia(pane) {
    if (pane.hls) optional(() => pane.hls.destroy());
    if (pane.video) {
      const v = pane.video;
      v.onerror = v.onended = null;
      optional(() => v.pause());
      v.removeAttribute("src");
      optional(() => v.load());
    }
    if (pane.av) {
      optional(() => pane.av.stop());
      optional(() => pane.av.close());
    }
    if (pane.restoreObject) {
      const object = pane.node;
      object.classList.remove("sports-mv-video");
      ["left", "top", "width", "height"].forEach((k) => (object.style[k] = ""));
      pane.restoreObject();
    } else pane.node?.parentNode?.removeChild(pane.node);
    pane.restoreObject = null;
    pane.node = pane.video = pane.hls = pane.av = null;
  }

  stopPane(pane) {
    pane.token = (pane.token || 0) + 1;
    pane.attempts = [];
    pane.startedAt = 0;
    this.disposeMedia(pane);
    if (pane.channel) pane.status = "starting";
  }

  release() {
    clearInterval(this.watchTimer);
    clearTimeout(this.switchTimer);
    this.panes.forEach((pane) => this.stopPane(pane));
    this.panes.clear();
  }
}
