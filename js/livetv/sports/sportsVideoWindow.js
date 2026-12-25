// One surface outside SportsScreen's replaced HTML, like Android's VideoLayer.
// Coordinates are in the app's 1920 x 1080 canvas (also AVPlay's coordinate space).
import { hlsJsEngine } from "../../core/player/engines/hlsJsEngine.js";
import { tizenAvplayEngine } from "../../core/player/engines/platformAvplayEngine.js";
import { normalizeHttpHeaderEntries } from "../../core/player/httpHeaderValidation.js";
import { ProfileManager } from "../../core/profile/profileManager.js";
import { Platform } from "../../platform/index.js";
import { loadStreamingLibs } from "../../runtime/loadStreamingLibs.js";
import { Router } from "../../ui/navigation/routerState.js";
import { isLockedParams, unlockParams } from "../../ui/screens/livetv/liveTvLockGate.js";
import { SportsRepository } from "./sportsRepository.js";

export const SPORTS_VIDEO_RECTS = {
  hub: { x: 1196, y: 132, width: 668, height: 376 },
  game: { x: 220, y: 192, width: 606, height: 341 }
};

export function sportsVideoRect(rect) {
  const clamp = (value, max) => Math.max(0, Math.min(max, Math.round(Number(value) || 0)));
  const x = clamp(rect.x, 1919);
  const y = clamp(rect.y, 1079);
  return {
    x,
    y,
    width: clamp(rect.width, 1920 - x) || 1,
    height: clamp(rect.height, 1080 - y) || 1
  };
}

function optional(action) {
  try {
    action();
  } catch (_) {
    /* Unsupported header, detached listener or closed decoder. */
  }
}

function attemptsFor(candidates, av) {
  const attempts = [];
  candidates.forEach(({ url, behaviorHints }) => {
    if (!url) return;
    const headers = normalizeHttpHeaderEntries(behaviorHints?.proxyHeaders?.request);
    const add = (engine) => attempts.push({ engine, url, headers });
    const hls = /\.m3u8?(?:$|[?#])|[?&](?:output|format)=m3u8(?:&|$)/i.test(url);
    if (hls) add("hls");
    if (av) add("av");
    if (!av || hls) add("native");
    // An M3U entry need not have a file extension. Try HLS after native
    // playback fails, but don't feed known raw transport streams to hls.js.
    if (!hls && !/\.ts(?:$|[?#])/i.test(url)) add("hls");
  });
  return attempts;
}

const listeners = new Set();
let host, layer, active, pending;
let rect = SPORTS_VIDEO_RECTS.hub;
let channel = null;
let state = "idle";
let nextReturn = 0;

function publish(next) {
  state = next;
  listeners.forEach((listener) => optional(() => listener(next, channel)));
}

function release() {
  const previous = active;
  active = null; // Invalidate callbacks before destroying the old pipeline.
  if (previous) {
    clearTimeout(previous.timer);
    previous.dispose?.();
  }
  layer?.parentNode?.removeChild(layer);
  layer = null;
}

function position() {
  if (!layer) return;
  const { x, y, width, height } = rect;
  Object.assign(layer.style, {
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`
  });
  active?.av?.setDisplayRect(x, y, width, height);
}

function openAv(session, av, { url, headers }, playing, fail) {
  // Borrow the app's sole AVPlay object from the hidden player screen. Restore
  // it before navigation so the shared player never inherits a small surface.
  const object = document.getElementById("avPlayerObject");
  const parent = object.parentNode;
  const sibling = object.nextSibling;
  // The full-screen player pins the object to 1920 x 1080 inline, which beats the
  // window's stylesheet: without this the picture ignores the window's size.
  const fullScreenStyle = object.style.cssText;
  object.style.cssText = "";
  layer.appendChild(object);
  session.dispose = () => {
    optional(() => av.stop());
    optional(() => av.close());
    object.style.cssText = fullScreenStyle;
    parent.insertBefore(object, sibling?.parentNode === parent ? sibling : null);
  };
  av.open(url);
  av.setListener({ onerror: fail, onstreamcompleted: fail });
  headers.forEach(([name, value]) => {
    if (name.toLowerCase() === "user-agent")
      optional(() => av.setStreamingProperty("USER_AGENT", value));
  });
  optional(() => av.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX"));
  session.av = av;
  position();
  session.pause = () => av.pause();
  session.resume = () => {
    av.play();
    playing();
  };
  av.prepareAsync(() => {
    if (active !== session) return;
    try {
      position();
      session.resume();
    } catch (_) {
      fail();
    }
  }, fail);
}

async function openVideo(session, { url, headers, engine }, playing, fail) {
  if (engine === "hls") {
    await loadStreamingLibs({ dash: false });
    if (active !== session) return;
    if (!hlsJsEngine.isSupported()) return fail();
  }
  const video = document.createElement("video");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  video.tabIndex = -1;
  let hls;
  session.dispose = () => {
    video.onplaying = video.onerror = video.onended = null;
    optional(() => hls?.destroy());
    optional(() => video.pause());
    video.removeAttribute("src");
    optional(() => video.load());
  };
  session.pause = () => video.pause();
  session.resume = () => video.play()?.catch(fail);
  video.onplaying = () => {
    if (!video.paused) playing();
  };
  video.onerror = video.onended = fail;
  layer.appendChild(video);
  if (engine === "hls") {
    const events = hlsJsEngine.getConstructor().Events;
    hls = hlsJsEngine.create({
      capLevelToPlayerSize: true,
      xhrSetup(xhr) {
        headers.forEach(([name, value]) => optional(() => xhr.setRequestHeader(name, value)));
      }
    });
    hls.on(events.ERROR, (_, data) => {
      if (data.fatal) fail();
    });
    hls.on(events.MANIFEST_PARSED, () => {
      if (active === session) session.resume();
    });
    hls.attachMedia(video);
    hls.loadSource(url);
  } else {
    video.src = url;
    session.resume();
  }
}

function start(attempts, av) {
  release();
  const attempt = attempts.shift();
  if (!attempt) {
    publish("error");
    return;
  }
  const session = {};
  active = session;
  const fail = () => {
    if (active === session) start(attempts, av);
  };
  const playing = () => {
    if (active !== session) return;
    clearTimeout(session.timer);
    if (state !== "playing") publish("playing");
  };
  session.fail = fail;
  session.timer = setTimeout(fail, 15000);
  layer = document.createElement("div");
  layer.className = "sports-video-window";
  layer.setAttribute("aria-hidden", "true");
  host.appendChild(layer);
  position();
  publish("starting");
  if (active !== session) return;
  try {
    if (attempt.engine === "av") openAv(session, av, attempt, playing, fail);
    else void openVideo(session, attempt, playing, fail).catch(fail);
  } catch (_) {
    fail();
  }
}

export const SportsVideoWindow = {
  get state() {
    return state;
  },
  current() {
    return channel;
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  attach(element = document.getElementById("app")) {
    if (host !== element && active) this.stop();
    host = element;
  },
  move(target) {
    const next = sportsVideoRect(target);
    if (
      next.x === rect.x &&
      next.y === rect.y &&
      next.width === rect.width &&
      next.height === rect.height
    )
      return;
    rect = next;
    try {
      position();
    } catch (_) {
      active?.fail();
    }
  },
  // params: Live TV (fork) passes its own playback params; Sports' are looked up.
  play(next, { rect: target = rect, params: given = null } = {}) {
    const params = given || (next && SportsRepository.playbackParams(next));
    if (!params?.streamUrl || !host) return false;
    if (isLockedParams(params)) {
      // The PIN dialog is up: nothing plays until it's right.
      void unlockParams(params).then((open) => {
        if (open && host) this.play(next, { rect: target, params: open });
      });
      return true;
    }
    pending = null;
    if (active && next.id === channel.id) {
      this.move(target);
      return true;
    }
    channel = next;
    rect = sportsVideoRect(target);
    const av = Platform.isTizen() && tizenAvplayEngine.getApi();
    start(attemptsFor(params.streamCandidates, av), av);
    return true;
  },
  pause() {
    if (state !== "playing") return;
    try {
      active.pause();
      publish("paused");
    } catch (_) {
      /* Live pause not supported. */
    }
  },
  resume() {
    if (state !== "paused") return;
    try {
      active.resume();
    } catch (_) {
      active.fail();
    }
  },
  stop() {
    release();
    channel = null;
    if (state !== "idle") publish("idle");
  },
  // The player route creates its own pipeline. Pass a one-use token, never a
  // channel URL, back to Sports. Resolve against the loaded playlist on mount.
  goFullScreen(next = channel) {
    const params = next && SportsRepository.playbackParams(next);
    if (!params?.streamUrl) return false;
    pending = {
      token: ++nextReturn,
      profile: ProfileManager.getActiveProfileId(),
      source: SportsRepository.source()?.id,
      id: next.id,
      name: next.name
    };
    params.returnRouteParams = { sportsVideoReturn: pending.token };
    this.stop();
    return Router.navigate("player", params);
  },
  // The token for the way back from full screen, when one is waiting. The
  // router's history return brings Sports back with its old params, so the
  // screen asks for it when it comes back from the player.
  returnToken() {
    return pending ? pending.token : 0;
  },
  restore(params, target = rect) {
    if (!pending || pending.token !== params?.sportsVideoReturn || channel) return false;
    const request = pending;
    pending = null;
    if (
      request.profile !== ProfileManager.getActiveProfileId() ||
      request.source !== SportsRepository.source()?.id
    )
      return false;
    // M3U IDs are positional, so check the name too after a playlist refresh.
    const next = SportsRepository.sportsChannels().channels.find(
      (c) => c.id === request.id && c.name === request.name
    );
    return this.play(next, { rect: target });
  }
};
