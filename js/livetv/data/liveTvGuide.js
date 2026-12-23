// Programme guide for the Live TV grid.
// M3U playlists: the XMLTV link from the playlist (or the one saved with it),
// read in a stream and kept only for this playlist's channels, from 2 hours
// ago to 14 hours ahead. Xtream logins: the provider's short guide, fetched
// for the rows on screen and kept for 10 minutes.

import { createXmltvReader, normalizeGuideKey } from "./xmltvParser.js";
import { LiveTvRequestError, xtreamArchiveEpg, xtreamShortEpg } from "./xtreamClient.js";

const PAST_MS = 2 * 60 * 60 * 1000;
const AHEAD_MS = 24 * 60 * 60 * 1000;
const XMLTV_TIMEOUT_MS = 180000;
const XMLTV_REFRESH_MS = 6 * 60 * 60 * 1000;
const XTREAM_TTL_MS = 10 * 60 * 1000;
const XTREAM_LIMIT = 12;
const XTREAM_PARALLEL = 3;
const XTREAM_CACHE_LIMIT = 400;
// Home's rows: from now to a few hours ahead, for so many channels at most.
const HOME_AHEAD_MS = 6 * 60 * 60 * 1000;
const HOME_REFRESH_MS = 3 * 60 * 60 * 1000;
const HOME_RETRY_MS = 5 * 60 * 1000;
export const HOME_GUIDE_CHANNELS = 1000;

let state = null; // { sourceId, kind, status, error, programmes, loadedAt, epgUrl }
const listeners = new Set();
let xtreamQueue = [];
let xtreamActive = 0;
const sportsStates = new Map();
let homeState = null;

function notify() {
  listeners.forEach((listener) => {
    try {
      listener(state);
    } catch (_) {
      // A screen that has gone away shouldn't stop the others.
    }
  });
}

export function guideKeyFor(channel) {
  if (!channel) return "";
  if (
    channel.streamId != null &&
    channel.id &&
    String(channel.originalId || channel.id).indexOf("xt:") === 0
  ) {
    return `xt:${channel.streamId}`;
  }
  const tvgId = String(channel.tvgId || "")
    .trim()
    .toLowerCase();
  return tvgId || `n:${normalizeGuideKey(channel.name)}`;
}

function wantedFor(channels) {
  const ids = new Set();
  const names = new Map();
  channels.forEach((channel) => {
    const key = guideKeyFor(channel);
    if (!key) return;
    if (key.indexOf("n:") !== 0) ids.add(key);
    const name = normalizeGuideKey(channel.name);
    if (name && !names.has(name)) names.set(name, key);
  });
  return { ids, names };
}

function gzipUrl(url) {
  return /\.gz(?:$|[?#])/i.test(url);
}

function guideCandidates(url) {
  if (gzipUrl(url) && typeof DecompressionStream !== "function") {
    // Older TVs can't unzip: most guide hosts also offer the plain .xml.
    return [url.replace(/\.gz(?=$|[?#])/i, ""), url];
  }
  return [url];
}

async function streamGuide(url, reader, isCurrent) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), XMLTV_TIMEOUT_MS);
  try {
    let response;
    try {
      response = await fetch(url, { signal: controller?.signal, credentials: "omit" });
    } catch (error) {
      throw new LiveTvRequestError(
        String(error?.name) === "AbortError"
          ? "The guide took too long to download."
          : "Couldn't reach the guide link.",
        { kind: String(error?.name) === "AbortError" ? "timeout" : "network" }
      );
    }
    if (!response.ok) {
      throw new LiveTvRequestError(
        `The guide link answered with an error (HTTP ${response.status}).`,
        {
          status: response.status,
          kind: "http"
        }
      );
    }
    let body = response.body || null;
    if (gzipUrl(url)) {
      if (!body || typeof DecompressionStream !== "function") {
        throw new LiveTvRequestError("This TV can't open zipped (.gz) guides.", { kind: "parse" });
      }
      body = body.pipeThrough(new DecompressionStream("gzip"));
    }
    if (body && typeof body.getReader === "function" && typeof TextDecoder === "function") {
      const decoder = new TextDecoder("utf-8");
      const chunks = body.getReader();
      for (;;) {
        const { done, value } = await chunks.read();
        if (!isCurrent()) {
          chunks.cancel().catch(() => {});
          return false;
        }
        if (done) break;
        reader.push(decoder.decode(value, { stream: true }));
      }
      reader.push(decoder.decode());
    } else {
      reader.push(await response.text());
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function loadXmltv(target, url, channels) {
  const { ids, names } = wantedFor(channels);
  const now = Date.now();
  let lastError = null;
  for (const candidate of guideCandidates(url)) {
    const reader = createXmltvReader({
      wantedIds: ids,
      wantedNames: names,
      from: target.home ? now : now - PAST_MS,
      to: now + (target.home ? HOME_AHEAD_MS : AHEAD_MS)
    });
    try {
      const finished = await streamGuide(candidate, reader, () => isCurrent(target));
      if (!finished) return;
      const { programmes } = reader.finish();
      if (!isCurrent(target)) return;
      Object.assign(target, { status: "ready", error: "", programmes, loadedAt: Date.now() });
      notify();
      return;
    } catch (error) {
      lastError = error;
    }
  }
  if (!isCurrent(target)) return;
  target.status = "error";
  target.error = String(lastError?.message || "Couldn't load the guide.");
  notify();
}

function pumpXtream() {
  while (xtreamActive < XTREAM_PARALLEL && xtreamQueue.length) {
    const job = xtreamQueue.shift();
    const target = job.target;
    if (!isCurrent(target)) continue;
    xtreamActive += 1;
    xtreamShortEpg(target.source, job.channel.streamId, XTREAM_LIMIT)
      .then(
        (listings) => listings,
        () => []
      )
      .then((listings) => {
        xtreamActive -= 1;
        if (isCurrent(target)) {
          target.programmes.set(job.key, listings);
          target.fetchedAt.set(job.key, Date.now());
          target.pending.delete(job.key);
          while (target.programmes.size > XTREAM_CACHE_LIMIT) {
            const oldest = target.programmes.keys().next().value;
            target.programmes.delete(oldest);
            target.fetchedAt.delete(oldest);
          }
          notify();
        }
        pumpXtream();
      });
  }
}

function isCurrent(target) {
  return state === target || homeState === target || sportsStates.get(target.sourceId) === target;
}

// Whether the guide's own listings can still be used as they are.
function isFresh(source, data, kind) {
  return Boolean(
    state &&
    state.sourceId === source.id &&
    state.kind === kind &&
    state.epgUrl === (data.epgUrl || "") &&
    (kind !== "xmltv" ||
      state.status === "loading" ||
      (state.status === "ready" && Date.now() - state.loadedAt < XMLTV_REFRESH_MS))
  );
}

function newState(source, data, kind) {
  return {
    sourceId: source.id,
    source: data.account?.server ? { ...source, server: data.account.server } : source,
    kind,
    epgUrl: data.epgUrl || "",
    status: kind === "xmltv" ? "idle" : kind === "xtream" ? "ready" : "none",
    error: "",
    programmes: new Map(),
    fetchedAt: new Map(),
    pending: new Set(),
    loadedAt: 0
  };
}

function kindOf(source, data) {
  return source.type === "xtream" ? "xtream" : data.epgUrl ? "xmltv" : "none";
}

function stateFor(channel) {
  return !channel.sourceId || state?.sourceId === channel.sourceId
    ? state
    : sportsStates.get(channel.sourceId) ||
        (homeState?.sourceId === channel.sourceId ? homeState : undefined);
}

export const LiveTvGuide = {
  // Call after a playlist's channels load. Starts the guide download for M3U.
  attach(source, data, { force = false } = {}) {
    if (!source || !data) {
      this.forget();
      return;
    }
    const kind = kindOf(source, data);
    if (homeState?.sourceId === source.id) homeState = null;
    if (isFresh(source, data, kind) && !force) return;
    const previous = state;
    xtreamQueue = xtreamQueue.filter((job) => job.target !== previous);
    state = newState(source, data, kind);
    if (kind === "xmltv") {
      state.status = "loading";
      void loadXmltv(state, data.epgUrl, data.channels || []);
    }
    notify();
  },

  // Live TV rows on Home. Uses the guide's own listings when it already has
  // them. An XMLTV guide is otherwise read for [channels] only, a few hours
  // ahead, so Home never holds the whole playlist's guide.
  attachHome(source, data, channels) {
    const kind = kindOf(source, data);
    if (kind !== "xmltv") {
      this.attach(source, data);
      return;
    }
    if (isFresh(source, data, kind)) {
      homeState = null;
      return;
    }
    const wanted = (channels || []).slice(0, HOME_GUIDE_CHANNELS);
    const keys = new Set(wanted.map(guideKeyFor));
    const current = homeState;
    if (
      current?.sourceId === source.id &&
      current.epgUrl === data.epgUrl &&
      (current.status === "loading" ||
        Date.now() - current.loadedAt <
          (current.status === "error" ? HOME_RETRY_MS : HOME_REFRESH_MS)) &&
      Array.from(keys).every((key) => current.keys.has(key))
    )
      return;
    if (!wanted.length) return;
    const target = Object.assign(newState(source, data, kind), {
      home: true,
      keys,
      status: "loading",
      loadedAt: Date.now()
    });
    // Until the new listings are in, the ones there are still say what's on.
    if (current?.sourceId === source.id) target.programmes = current.programmes;
    // The guide's own listings are old or never arrived: Home's take over, and
    // the guide reads its own again when it is next opened.
    if (state?.sourceId === source.id) {
      if (state.programmes.size) target.programmes = state.programmes;
      state = null;
    }
    homeState = target;
    void loadXmltv(target, target.epgUrl, wanted);
  },

  // Home closed: a guide still downloading stops, so it can't compete with
  // the video. Listings already read stay, they are small and coming back to
  // Home shouldn't download them again.
  leaveHome() {
    if (homeState?.status === "loading") homeState = null;
  },

  attachSports(source, data) {
    const kind = kindOf(source, data);
    this.removeSports(source.id);
    const target = newState(source, data, kind);
    if (kind === "xmltv") target.channels = data.channels;
    sportsStates.set(source.id, target);
  },

  removeSports(sourceId) {
    const target = sportsStates.get(sourceId);
    sportsStates.delete(sourceId);
    xtreamQueue = xtreamQueue.filter((job) => job.target !== target);
  },

  retainSports(ids) {
    sportsStates.forEach((_, id) => {
      if (!ids.includes(id)) this.removeSports(id);
    });
  },

  status() {
    return state ? { kind: state.kind, status: state.status, error: state.error } : null;
  },

  // Programmes for a channel: an array (empty when the guide has nothing),
  // or null while they are still on their way.
  programmesFor(channel) {
    const target = channel && stateFor(channel);
    if (!target) return [];
    const list = target.programmes.get(guideKeyFor(channel));
    if (list) return list;
    if (target.kind === "xtream" || target.status === "loading" || target.status === "idle")
      return null;
    return [];
  },

  request(channels) {
    const now = Date.now();
    (channels || []).forEach((channel) => {
      const target = channel && stateFor(channel);
      if (!target) return;
      if (target.kind === "xmltv" && target.status === "idle") {
        target.status = "loading";
        const wanted = target.channels;
        target.channels = null;
        void loadXmltv(target, target.epgUrl, wanted);
      }
      if (target.kind !== "xtream" || channel.streamId == null) return;
      const key = guideKeyFor(channel);
      if (target.pending.has(key)) return;
      const fetched = target.fetchedAt.get(key);
      if (fetched && now - fetched < XTREAM_TTL_MS) return;
      target.pending.add(key);
      xtreamQueue.push({ key, channel, target });
    });
    pumpXtream();
  },

  async archiveFor(channel) {
    const target = channel && stateFor(channel);
    if (target?.kind === "xtream" && channel.streamId != null) {
      try {
        return await xtreamArchiveEpg(target.source, channel.streamId);
      } catch (_) {
        /* Try cached listings. */
      }
    }
    if (target?.kind === "xmltv" && channel.catchup) {
      const { ids, names } = wantedFor([channel]);
      for (const candidate of guideCandidates(target.epgUrl)) {
        const reader = createXmltvReader({
          wantedIds: ids,
          wantedNames: names,
          from: Date.now() - Math.max(1, channel.catchup.days || 0) * 86400000,
          to: Date.now()
        });
        try {
          if (await streamGuide(candidate, reader, () => isCurrent(target))) {
            return reader.finish().programmes.get(guideKeyFor(channel)) || [];
          }
        } catch (_) {
          /* Try the next supported URL, then the existing listings. */
        }
      }
    }
    return this.programmesFor(channel) || [];
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  forget() {
    xtreamQueue = xtreamQueue.filter((job) => job.target !== state);
    state = null;
    homeState = null;
  }
};
