// Music (fork): plays songs, and keeps playing while you look around the app.
//
// Only the sound of YouTube's video is fetched (about 1 MB a minute). Anything
// else that starts playing stops the music: these TVs have one player to share.
import { hlsJsEngine } from "../core/player/engines/hlsJsEngine.js";
import { ProfileManager } from "../core/profile/profileManager.js";
import { LocalStore } from "../core/storage/localStore.js";
import { YouTube, readThroughHelper } from "../nutube/youtubeClient.js";
import { openVideoRequest, switchToHelper } from "../nutube/youtubeVideo.js";
import { PlaylistLoader } from "../nutube/youtubePlaylistLoader.js";
import { loadStreamingLibs } from "../runtime/loadStreamingLibs.js";
import { isAmbientTrailerPlaying } from "../ui/ambient/ambientPlaybackPolicy.js";
import { Router } from "../ui/navigation/routerState.js";
import { mediaKey } from "../ui/screens/nutube/mediaKey.js";
import { Music } from "./musicClient.js";
import { soundOnlyPlaylist } from "./musicSound.js";
import { MUSIC_OFF, MusicSettings } from "./musicSettings.js";

const QUEUE_KEY = "musicQueues";
const QUEUE_KEPT = 100;
const TICK_MS = 500;
const RESTART_SECONDS = 4;
const FRESH_LINK_GAP_MS = 60000;
const MOST_FAILURES = 3;
const NEXT_READY_SECONDS = 25;
const REPEATS = ["off", "all", "one"];

const listeners = new Set();
const state = {
  queue: [],
  index: 0,
  shuffle: false,
  repeat: "off",
  status: "idle", // idle, loading, playing, paused, error
  message: "",
  radio: false
};
let profile = "";
let audio = null;
let hls = null;
let timer = null;
let request = 0;
let startAt = 0;
let failures = 0;
let freshLinkAt = 0;
let prepared = null;
let pendingSeek = null;
let seekTimer = null;
let extending = false;
let pausedByKey = false;

/** The order after a shuffle: the song that's on, then the rest mixed. */
export function shuffled(queue, index, random = Math.random) {
  const rest = queue.filter((_, i) => i !== index);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const other = Math.floor(random() * (i + 1));
    [rest[i], rest[other]] = [rest[other], rest[i]];
  }
  return queue[index] ? [queue[index], ...rest] : rest;
}

/** Where the next song is, or -1 when the queue is over. */
export function nextIndex({ index, length, repeat, byHand }) {
  if (!length) return -1;
  if (repeat === "one" && !byHand) return index;
  if (index + 1 < length) return index + 1;
  return repeat === "all" || repeat === "one" ? 0 : -1;
}

function announce() {
  listeners.forEach((listener) => listener());
}

function setStatus(status, message = "") {
  state.status = status;
  state.message = message;
  announce();
}

function saved() {
  const all = LocalStore.get(QUEUE_KEY, null);
  return all && typeof all === "object" && !Array.isArray(all) ? all : {};
}

function keepQueue() {
  if (!profile) return;
  const all = saved();
  if (state.queue.length) {
    const from = Math.max(0, Math.min(state.index - 10, state.queue.length - QUEUE_KEPT));
    all[profile] = {
      songs: state.queue.slice(from, from + QUEUE_KEPT),
      index: state.index - from,
      at: Math.floor(audio?.currentTime || startAt || 0),
      repeat: state.repeat,
      radio: state.radio
    };
  } else delete all[profile];
  LocalStore.set(QUEUE_KEY, all);
}

/** Lets go of the TV's player but remembers the place. */
function release() {
  request += 1;
  clearInterval(timer);
  clearTimeout(seekTimer);
  timer = null;
  pendingSeek = null;
  // First: the place in the song is gone once hls.js lets go.
  if (audio?.currentTime > 0) startAt = audio.currentTime;
  hls?.destroy();
  hls = null;
  if (!audio) return;
  const old = audio;
  audio = null;
  old.pause();
  old.removeAttribute("src");
  old.load();
  old.remove();
}

function song() {
  return state.queue[state.index] || null;
}

async function soundOf(videoId) {
  const info = await YouTube.playback(videoId);
  if (info.live) throw new Error("Live videos can't be played in Music.");
  const url = soundOnlyPlaylist(await readThroughHelper(info.url), MusicSettings.get().saveData);
  if (!url) throw new Error("This song has no sound-only version.");
  return url;
}

function soundFor(item) {
  if (prepared?.id === item.id) {
    const { url } = prepared;
    prepared = null;
    return url;
  }
  return soundOf(item.id);
}

function makeAudio() {
  audio = document.createElement("audio");
  audio.id = "music-audio";
  const own = audio;
  const on = (name, run) =>
    own.addEventListener(name, () => {
      if (audio === own) run();
    });
  on("playing", () => {
    failures = 0;
    setStatus("playing");
  });
  on("waiting", () => setStatus("loading"));
  on("pause", () => {
    if (!own.ended && state.status !== "loading") setStatus("paused");
  });
  on("ended", () => void MusicPlayer.next({ byHand: false }));
  document.body.appendChild(audio);
}

function attach(url) {
  const Hls = hlsJsEngine.getConstructor();
  makeAudio();
  hls = hlsJsEngine.create({
    pLoader: PlaylistLoader,
    xhrSetup: openVideoRequest,
    startPosition: startAt > 0 ? startAt : -1,
    maxBufferLength: 60,
    backBufferLength: 30
  });
  let recovered = false;
  const own = hls;
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (hls !== own) return;
    // Without waiting for hls.js to give up on the link.
    if (switchToHelper(data)) {
      release();
      void begin();
      return;
    }
    if (!data?.fatal) return;
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
      recovered = true;
      hls.recoverMediaError();
      return;
    }
    // YouTube's links run out: ask for new ones, but not over and over.
    if (Date.now() - freshLinkAt > FRESH_LINK_GAP_MS) {
      freshLinkAt = Date.now();
      release();
      void begin();
      return;
    }
    release();
    setStatus("error", "This song stopped loading. Check the TV's connection and try again.");
  });
  hls.loadSource(url);
  hls.attachMedia(audio);
  audio.play()?.catch?.(() => {});
  timer = setInterval(tick, TICK_MS);
}

async function begin() {
  const item = song();
  if (!item) return;
  release();
  const mine = request;
  setStatus("loading");
  try {
    const [url] = await Promise.all([
      soundFor(item),
      loadStreamingLibs({ hls: true, dash: false })
    ]);
    if (mine !== request) return;
    if (!hlsJsEngine.isSupported()) throw new Error("This TV can't play YouTube's music.");
    attach(url);
    keepQueue();
  } catch (error) {
    if (mine !== request) return;
    const message = String(error?.message || error?.errorText || "This song can't be played.");
    failures += 1;
    // Some songs aren't allowed outside YouTube. Skip them, but don't race down the queue.
    if (failures < MOST_FAILURES && state.index + 1 < state.queue.length) {
      state.index += 1;
      startAt = 0;
      void begin();
      return;
    }
    setStatus("error", message);
  }
}

function go(index) {
  release();
  state.index = index;
  startAt = 0;
  freshLinkAt = 0;
  void begin();
}

/** More songs like the last one, when the queue is about to end. */
async function extend() {
  const last = state.queue[state.queue.length - 1];
  if (extending || !last) return;
  extending = true;
  const queue = state.queue;
  try {
    const known = new Set(queue.map((item) => item.id));
    const more = (await Music.radio(last.id)).filter((item) => !known.has(item.id));
    if (state.queue === queue) {
      state.queue = queue.concat(more);
      announce();
    }
  } catch (_) {
    // The queue just ends.
  }
  extending = false;
}

function tick() {
  if (!audio) return;
  // Someone else's profile was opened: it shouldn't get this one's music.
  if (String(ProfileManager.getActiveProfileId()) !== profile) {
    MusicPlayer.stopForVideo();
    return;
  }
  // A trailer in YouTube's own frame doesn't tell the page that it plays.
  if (Router.current !== "music" && isAmbientTrailerPlaying(Router.getCurrentScreen?.())) {
    MusicPlayer.stopForVideo();
    return;
  }
  const left = audio.duration - audio.currentTime;
  if (left < NEXT_READY_SECONDS && !audio.paused) {
    const at = nextIndex({ ...state, length: state.queue.length });
    const item = state.queue[at];
    if (item && at !== state.index && prepared?.id !== item.id) {
      const url = soundOf(item.id);
      url.catch(() => {});
      prepared = { id: item.id, url };
    }
    if (at < 0 && MusicSettings.get().autoplay) void extend();
  }
}

function onOtherVideo(event) {
  if (audio && event.target !== audio) MusicPlayer.stopForVideo();
}

function onHidden() {
  if (!document.hidden || !audio) return;
  audio.pause();
  keepQueue();
}

/** The remote's play and pause work anywhere in the app while music is loaded. */
function onKey(event) {
  if (!audio || Router.current === "music" || event.repeat) return;
  const key = mediaKey(event);
  const pause = (key === "toggle" || key === "pause") && !audio.paused;
  const play = (key === "toggle" || key === "play") && audio.paused && pausedByKey;
  if (!pause && !play) return;
  pausedByKey = pause;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (pause) audio.pause();
  else audio.play()?.catch?.(() => {});
}

let watching = false;
function watchTheApp() {
  if (watching) return;
  watching = true;
  document.addEventListener("play", onOtherVideo, true);
  document.addEventListener("visibilitychange", onHidden);
  document.addEventListener(MUSIC_OFF, () => MusicPlayer.stopForVideo());
  window.addEventListener("keydown", onKey, true);
}

export const MusicPlayer = {
  state,

  onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  song,

  time() {
    const now = pendingSeek === null ? (audio?.currentTime ?? startAt) : pendingSeek;
    const length = Number.isFinite(audio?.duration) ? audio.duration : 0;
    return { now: now || 0, length };
  },

  /** The profile that's open: its own queue, and nothing left playing from another one. */
  useProfile() {
    const now = String(ProfileManager.getActiveProfileId());
    if (now === profile) return;
    if (profile) release();
    profile = now;
    prepared = null;
    const kept = saved()[now];
    const songs = Array.isArray(kept?.songs) ? kept.songs.filter((item) => item?.id) : [];
    state.queue = songs;
    state.index = Math.max(0, Math.min(songs.length - 1, Number(kept?.index) || 0));
    state.repeat = REPEATS.includes(kept?.repeat) ? kept.repeat : "off";
    state.radio = kept?.radio === true;
    state.shuffle = false;
    startAt = Number(kept?.at) || 0;
    setStatus(songs.length ? "paused" : "idle");
  },

  play(songs, index = 0, { shuffle = false } = {}) {
    if (!songs.length) return null;
    watchTheApp();
    this.useProfile();
    const start = shuffle && index < 0 ? Math.floor(Math.random() * songs.length) : index;
    state.shuffle = shuffle;
    state.radio = false;
    state.queue = shuffle ? shuffled(songs, start) : songs.slice();
    failures = 0;
    go(shuffle ? 0 : start);
    return state.queue;
  },

  /** The rest of a long playlist, once it has loaded, unless something else is on by then. */
  append(token, songs) {
    if (state.queue !== token || !songs.length) return token;
    state.queue = token.concat(state.shuffle ? shuffled(songs, -1) : songs);
    keepQueue();
    announce();
    return state.queue;
  },

  /** One song, then more like it. */
  async radio(item) {
    this.play([item]);
    state.radio = true;
    if (MusicSettings.get().autoplay) await extend();
  },

  toggle() {
    if (!song()) return;
    watchTheApp();
    if (!audio) {
      failures = 0;
      void begin();
    } else if (audio.paused) audio.play()?.catch?.(() => {});
    else {
      audio.pause();
      keepQueue();
    }
  },

  pause() {
    if (audio && !audio.paused) this.toggle();
  },

  resume() {
    if (!audio || audio.paused) this.toggle();
  },

  async next({ byHand = true } = {}) {
    if (byHand) failures = 0;
    let at = nextIndex({ ...state, length: state.queue.length, byHand });
    if (at < 0 && MusicSettings.get().autoplay) {
      const queue = state.queue;
      await extend();
      // Something else was picked meanwhile.
      if (state.queue !== queue && state.queue[state.index] !== queue[queue.length - 1]) return;
      at = nextIndex({ ...state, length: state.queue.length, byHand });
    }
    if (at < 0) {
      release();
      startAt = 0;
      setStatus("paused");
      return;
    }
    go(at);
  },

  previous() {
    failures = 0;
    if (this.time().now > RESTART_SECONDS || state.index === 0) this.seekTo(0);
    else go(state.index - 1);
  },

  jump(index) {
    failures = 0;
    if (state.queue[index]) go(index);
  },

  seekBy(seconds) {
    const { now, length } = this.time();
    if (!audio || !length) return;
    pendingSeek = Math.max(0, Math.min(length - 1, now + seconds));
    clearTimeout(seekTimer);
    seekTimer = setTimeout(() => this.seekTo(pendingSeek), 400);
    announce();
  },

  seekTo(seconds) {
    pendingSeek = null;
    startAt = seconds;
    if (audio) audio.currentTime = seconds;
    announce();
  },

  toggleShuffle() {
    state.shuffle = !state.shuffle;
    // Songs already played stay where they are.
    if (state.shuffle)
      state.queue = state.queue
        .slice(0, state.index)
        .concat(shuffled(state.queue.slice(state.index), 0));
    prepared = null;
    keepQueue();
    announce();
  },

  cycleRepeat() {
    state.repeat = REPEATS[(REPEATS.indexOf(state.repeat) + 1) % REPEATS.length];
    prepared = null;
    keepQueue();
    announce();
  },

  /** A film, a channel or a trailer needs the TV's player. Music keeps its place. */
  stopForVideo() {
    if (!audio) return;
    release();
    keepQueue();
    setStatus("paused");
  }
};
